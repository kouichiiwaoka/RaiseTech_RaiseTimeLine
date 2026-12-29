/**
 * ブラウザのパフォーマンステスト（画面の表示の速さと、操作への反応）。scripts/run-perf.sh browser から実行し、直接は実行しない。
 * 利用者と投稿の番号の役割は perf/seed.sql の先頭にある。結果の読み方は operations/testing-rules.md 第10章。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error('scripts/run-perf.sh browser から実行してください');
  return value;
}
const WEB = env('PERF_WEB_URL');
const PASSWORD = env('PERF_PASSWORD');
const IMAGE = env('PERF_IMAGE');
const SUMMARY = env('PERF_SUMMARY');
const JSON_OUT = env('PERF_JSON');

const RUNS = 5;
/** Web Vitalsの「良好」の上限。中央値と比べる。 */
const LIMITS = { lcp: 2500, cls: 0.1, reaction: 200 };
/** Event Timingが記録する最も短い時間。これより短い操作は記録されない。 */
const EVENT_MIN = 16;

interface Condition { name: string; slow: boolean }
const CONDITIONS: Condition[] = [
  { name: 'そのまま', slow: false },
  { name: '低速', slow: true },
];

// ---------- ページの中で動かす計測 ----------

interface Probe {
  lcp: number;
  cls: number;
  reaction: number;
  start: number;
  until: (selector: string, min: number, from: 'open' | 'input') => Promise<number>;
}
declare global {
  interface Window { probe: Probe }
}

/** ページのスクリプトより先に動かす。 */
function installProbe(eventMin: number): void {
  const probe: Probe = {
    lcp: 0,
    cls: 0,
    reaction: 0,
    start: 0,
    // 条件に合う要素がmin個以上になるまで描画ごとに調べ、かかった時間を返す。画像は読み終えたものだけを数える
    until: (selector, min, from) =>
      new Promise((resolve) => {
        const check = () => {
          const found = [...document.querySelectorAll(selector)].filter(
            (el) => !(el instanceof HTMLImageElement) || (el.complete && el.naturalWidth > 0),
          );
          const started = from === 'open' || probe.start > 0;
          if (started && found.length >= min) resolve(performance.now() - (from === 'open' ? 0 : probe.start));
          else requestAnimationFrame(check);
        };
        check();
      }),
  };
  window.probe = probe;
  addEventListener('pointerdown', (e) => { probe.start = e.timeStamp; }, { capture: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) probe.lcp = e.startTime;
  }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
      if (!e.hadRecentInput) probe.cls += e.value;
    }
  }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as (PerformanceEntry & { interactionId: number })[]) {
      if (e.interactionId > 0) probe.reaction = Math.max(probe.reaction, e.duration);
    }
  }).observe({ type: 'event', durationThreshold: eventMin, buffered: true } as PerformanceObserverInit);
}

// ---------- 共通の準備 ----------

/** CPUを4倍遅くし、往復の遅れ150ミリ秒、下り1.6Mbps、上り750kbpsにする。帯域の単位はバイト毎秒。 */
async function slowDown(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

async function login(context: BrowserContext): Promise<string> {
  const res = await context.request.post(`${WEB}/api/auth/login`, { data: { email: 'perf1@example.com', password: PASSWORD } });
  if (res.status() !== 200) throw new Error(`準備のログインに失敗しました: ${res.status()}`);
  return (await res.json()).accessToken as string;
}

/**
 * 新しいコンテキスト（キャッシュとCookieが空）でページを用意する。
 * リフレッシュトークンは使うたびに作り直され、使い回すと失効するため、毎回ログインする。
 */
async function withPage<T>(browser: Browser, signedIn: boolean, run: (page: Page) => Promise<T>): Promise<T> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    context.setDefaultTimeout(60_000);
    if (signedIn) await login(context);
    const page = await context.newPage();
    const broken: string[] = [];
    page.on('pageerror', (e) => broken.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 500) broken.push(`${r.status()} ${new URL(r.url()).pathname}`);
    });
    await page.addInitScript(installProbe, EVENT_MIN);
    const result = await run(page);
    if (broken.length) throw new Error(`測定中にエラーがありました: ${broken.join('、')}`);
    return result;
  } finally {
    await context.close();
  }
}

/** 終わらない待ちで止まらないよう、時限を付ける。 */
async function within<T>(promise: Promise<T>, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`60秒以内に中身が出ませんでした: ${what}`)), 60_000);
  });
  try {
    return await Promise.race([promise, limit]);
  } finally {
    clearTimeout(timer);
  }
}

// ---------- 画面を開く ----------

interface Screen { name: string; path: string; selector: string; min: number; signedIn: boolean }
const CARD = 'main article.card';
const SCREENS: Screen[] = [
  { name: 'ログイン', path: '/login', selector: 'form.form button', min: 1, signedIn: false },
  { name: 'タイムライン', path: '/', selector: CARD, min: 20, signedIn: true },
  { name: '投稿の詳細', path: '/posts/100000', selector: `${CARD}.comment`, min: 20, signedIn: true },
  { name: 'プロフィール', path: '/users/haru_1', selector: CARD, min: 20, signedIn: true },
  { name: 'フォロワーの一覧', path: '/users/hana_1800/followers', selector: 'article.user-row', min: 20, signedIn: true },
  { name: '検索の結果', path: '/search?q=sakura', selector: 'article.user-row', min: 20, signedIn: true },
];
const IMAGE_SCREEN: Screen = {
  name: 'タイムライン（先頭に画像）', path: '/', selector: '.post-image img', min: 1, signedIn: true,
};

interface Opened { fcp: number; lcp: number; cls: number; shown: number; kb: number }

function openScreen(browser: Browser, screen: Screen, condition: Condition): Promise<Opened> {
  return withPage(browser, screen.signedIn, async (page) => {
    if (condition.slow) await slowDown(page);
    // 読み込みの完了を待つと、それより前に出た中身の時間が遅く記録されるため、待たずに調べ始める
    await page.goto(`${WEB}${screen.path}`, { waitUntil: 'commit' });
    const shown = await within(
      page.evaluate(([s, n]) => window.probe.until(s, n, 'open'), [screen.selector, screen.min] as const),
      screen.name,
    );
    // 遅れて届く画像と、最後の描画の記録を待つ
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);
    const rest = await page.evaluate(() => {
      const loads = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')] as PerformanceResourceTiming[];
      return {
        fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0,
        lcp: window.probe.lcp,
        cls: window.probe.cls,
        kb: loads.reduce((sum, e) => sum + e.transferSize, 0) / 1024,
      };
    });
    if (!rest.fcp || !rest.lcp) throw new Error(`表示の時間を記録できませんでした: ${screen.name}`);
    return { ...rest, shown };
  });
}

// ---------- 操作 ----------

interface Operated { reaction: number; done: number }
interface Operation { name: string; path: string; ready: string; readyMin: number; run: (page: Page, slow: () => Promise<void>) => Promise<Operated> }

/** 押してから、反応（次の描画まで）と、結果が出るまでの時間を測る。 */
async function press(page: Page, click: () => Promise<void>, selector: string, min: number, what: string): Promise<Operated> {
  await page.evaluate(() => {
    window.probe.start = 0;
    window.probe.reaction = 0;
  });
  const done = page.evaluate(([s, n]) => window.probe.until(s, n, 'input'), [selector, min] as const);
  const [, ms] = await within(Promise.all([click(), done]), what);
  await page.waitForTimeout(500);
  // 記録が無いのは、下限より短かったとき
  const reaction = await page.evaluate(() => window.probe.reaction);
  return { reaction: Math.max(reaction, EVENT_MIN), done: ms };
}

/** 画面の一番下へ動かし、続きが足されるまで待つ。かかった時間を返す。 */
async function scrollForMore(page: Page, count: number): Promise<number> {
  return within(
    page.evaluate(([s, n]) => {
      window.probe.start = performance.now();
      window.scrollTo(0, document.documentElement.scrollHeight);
      return window.probe.until(s, n, 'input');
    }, [CARD, count + 1] as const),
    '続きの読み込み',
  );
}

/** 付いていないいいねを1つ付ける。毎回同じ状態から測るため、測った後に外す。 */
async function like(page: Page, slow: () => Promise<void>): Promise<Operated> {
  const href = await page.locator(`${CARD}:has(button.like:not(.liked)) a.body-link`).first().getAttribute('href');
  const target = `${CARD}:has(a.body-link[href="${href}"]) button.like`;
  const button = page.locator(target);
  await button.scrollIntoViewIfNeeded();
  await slow();
  const saved = page.waitForResponse((r) => r.url().endsWith('/like') && r.request().method() === 'PUT');
  const result = await press(page, () => button.click(), `${target}.liked`, 1, 'いいね');
  if ((await saved).status() !== 200) throw new Error('いいねを付けられませんでした');
  await page.locator(`${target}:not([aria-disabled])`).waitFor();
  const removed = page.waitForResponse((r) => r.url().endsWith('/like') && r.request().method() === 'DELETE');
  await button.click();
  if ((await removed).status() !== 200) throw new Error('いいねを外せませんでした');
  return result;
}

const OPERATIONS: Operation[] = [
  { name: 'いいね（20件を表示）', path: '/', ready: CARD, readyMin: 20, run: like },
  {
    name: 'いいね（200件以上を表示）', path: '/', ready: CARD, readyMin: 20,
    run: async (page, slow) => {
      for (let count = 20; count < 200; count = await page.locator(CARD).count()) await scrollForMore(page, count);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForLoadState('networkidle');
      return like(page, slow);
    },
  },
  {
    name: '続きの読み込み', path: '/', ready: CARD, readyMin: 20,
    // スクロールはEvent Timingの対象ではないため、反応は測らない
    run: async (page, slow) => {
      await slow();
      return { reaction: Number.NaN, done: await scrollForMore(page, 20) };
    },
  },
  {
    name: '「フォロー中」のタブへ切り替え', path: '/', ready: CARD, readyMin: 20,
    run: async (page, slow) => {
      // 選んだ直後は前の一覧が残っていることがあるため、前の投稿に印を付け、新しく描画した投稿だけを数える
      await page.locator(CARD).evaluateAll((els) => els.forEach((el) => el.setAttribute('data-before', '')));
      await slow();
      return press(page, () => page.getByRole('tab', { name: 'フォロー中' }).click(), `${CARD}:not([data-before])`, 20, 'タブの切り替え');
    },
  },
  {
    name: '投稿の詳細へ移動', path: '/', ready: CARD, readyMin: 20,
    run: async (page, slow) => {
      await slow();
      return press(page, () => page.locator('a.body-link').first().click(), `${CARD}.comment`, 20, '詳細への移動');
    },
  },
  {
    name: 'ユーザーの検索', path: '/search', ready: '#search-handle', readyMin: 1,
    run: async (page, slow) => {
      await page.getByLabel('ユーザーID').fill('sakura');
      await slow();
      return press(page, () => page.getByRole('button', { name: '検索' }).click(), 'article.user-row', 20, '検索');
    },
  },
];

function operate(browser: Browser, op: Operation, condition: Condition): Promise<Operated> {
  return withPage(browser, true, async (page) => {
    await page.goto(`${WEB}${op.path}`);
    await within(page.evaluate(([s, n]) => window.probe.until(s, n, 'open'), [op.ready, op.readyMin] as const), op.name);
    await page.waitForLoadState('networkidle');
    // 準備は普通の速さで済ませ、測る操作だけを遅くする
    return op.run(page, async () => {
      if (condition.slow) await slowDown(page);
    });
  });
}

// ---------- 集計 ----------

interface Row { kind: 'open' | 'operate'; name: string; condition: string; samples: Record<string, number[]>; missed: string[] }

const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

async function measure<T extends object>(
  kind: Row['kind'], name: string, condition: Condition, once: () => Promise<T>,
): Promise<Row> {
  const samples: Record<string, number[]> = {};
  for (let i = 0; i < RUNS; i += 1) {
    for (const [key, value] of Object.entries(await once()) as [string, number][]) (samples[key] ??= []).push(value);
  }
  const missed = Object.entries(LIMITS)
    .filter(([key, limit]) => samples[key] && median(samples[key]) > limit)
    .map(([key]) => ({ lcp: 'LCP', cls: 'CLS', reaction: '反応' })[key] ?? key);
  console.log(`${condition.name} ${name}: ${missed.length ? `基準を外れた（${missed.join('、')}）` : '測りました'}`);
  return { kind, name, condition: condition.name, samples, missed };
}

function cell(list: number[], digits = 0): string {
  if (list.some(Number.isNaN)) return '対象外';
  const f = (v: number) => v.toFixed(digits);
  return `${f(median(list))}（${f(Math.min(...list))}〜${f(Math.max(...list))}）`;
}

function report(rows: Row[]): string {
  const verdict = (r: Row) => (r.missed.length ? `外れた（${r.missed.join('、')}）` : '合格');
  return [
    `各${RUNS}回の中央値（最小〜最大）。時間の単位はミリ秒。基準は中央値で、LCP ${LIMITS.lcp}以下、CLS ${LIMITS.cls}以下、反応 ${LIMITS.reaction}以下。`,
    '',
    '| 条件 | 開いた画面 | FCP | LCP | 中身が出るまで | CLS | 転送量（KB） | 判定 |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.filter((r) => r.kind === 'open').map(({ samples: s, ...r }) =>
      `| ${r.condition} | ${r.name} | ${cell(s.fcp)} | ${cell(s.lcp)} | ${cell(s.shown)} | ${cell(s.cls, 3)} | ${cell(s.kb)} | ${verdict({ samples: s, ...r })} |`),
    '',
    `| 条件 | 操作 | 反応（${EVENT_MIN}は${EVENT_MIN}以下） | 結果が出るまで | 判定 |`,
    '|---|---|---|---|---|',
    ...rows.filter((r) => r.kind === 'operate').map(({ samples: s, ...r }) =>
      `| ${r.condition} | ${r.name} | ${cell(s.reaction)} | ${cell(s.done)} | ${s.reaction.some(Number.isNaN) ? '判定なし' : verdict({ samples: s, ...r })} |`),
    '',
  ].join('\n');
}

/** 画像付きの投稿をAPIで1件作り、タイムラインの先頭に置く。ほかの測定に混ざらないよう、最後に行う。 */
async function postImage(browser: Browser): Promise<void> {
  const context = await browser.newContext();
  try {
    const token = await login(context);
    const res = await context.request.post(`${WEB}/api/posts`, {
      headers: { Authorization: `Bearer ${token}` },
      multipart: { body: '測定用の架空の画像です。', images: { name: 'perf.jpg', mimeType: 'image/jpeg', buffer: readFileSync(IMAGE) } },
      timeout: 60_000,
    });
    if (res.status() !== 201) throw new Error(`画像付きの投稿を作れませんでした: ${res.status()}`);
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const rows: Row[] = [];
let finished = false;
try {
  // 起動の直後はJavaが遅いため、結果に入れずに1回ずつ流す
  for (const screen of SCREENS) await openScreen(browser, screen, CONDITIONS[0]);
  for (const condition of CONDITIONS) {
    for (const screen of SCREENS) rows.push(await measure('open', screen.name, condition, () => openScreen(browser, screen, condition)));
    for (const op of OPERATIONS) rows.push(await measure('operate', op.name, condition, () => operate(browser, op, condition)));
  }
  await postImage(browser);
  for (const condition of CONDITIONS) {
    rows.push(await measure('open', IMAGE_SCREEN.name, condition, () => openScreen(browser, IMAGE_SCREEN, condition)));
  }
  finished = true;
} finally {
  // 途中で失敗しても、それまでに測った分は残す。例外はそのまま投げ、終了コードは1になる
  const text = `${finished ? '' : '途中で失敗したため、それまでに測った分だけを載せる。\n\n'}${report(rows)}`;
  writeFileSync(SUMMARY, text);
  writeFileSync(JSON_OUT, JSON.stringify({ finished, runs: RUNS, limits: LIMITS, rows }, null, 1));
  console.log(`\n${text}`);
  await browser.close();
}
process.exitCode = rows.some((r) => r.missed.length) ? 99 : 0;
