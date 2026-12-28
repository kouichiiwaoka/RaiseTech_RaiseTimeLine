/**
 * パフォーマンステストのシナリオと基準（k6）。scripts/run-perf.sh から実行し、直接は実行しない。
 * 利用者の番号の役割は perf/seed.sql の先頭にある。
 */
import http from 'k6/http';
import exec from 'k6/execution';
import { check, sleep } from 'k6';

const TYPE = __ENV.PERF_TYPE;
const BASE = __ENV.PERF_BASE_URL;
const PASSWORD = __ENV.PERF_PASSWORD;
const DURATION = __ENV.PERF_DURATION || '5m';
const MAX_USERS = Number(__ENV.PERF_MAX_USERS || 100);
if (!BASE || !PASSWORD) {
  throw new Error('scripts/run-perf.sh から実行してください');
}

/** perf/seed.sql が入れる投稿の数。最後のidと同じ。 */
const SEEDED_POSTS = 100000;
const LOAD_USERS = 20;
const WARMUP_SECONDS = 30;
const STRESS_LEVELS = [20, 50, 100, 150, 200].filter((n) => n <= MAX_USERS);
const STRESS_SECONDS = 120;
const IMAGE_LEVELS = [0, 1, 2, 4];
const IMAGE_SECONDS = 40;
const GAP_SECONDS = 10;

/**
 * 95%の時間の基準（ミリ秒）。loadの合否だけに使う。
 * 読み取りは操作ごとに比べる。まとめて比べると、回数の少ない操作だけが遅くなっても気付けないため。
 */
const LIMITS = { read: 100, write: 50, login: 200 };

type Kind = 'read' | 'write' | 'login';
interface Session { tokens: string[]; sparseTokens: string[]; recent: Post[] }
interface Post { id: number; author: { handle: string } }

const READ_OPS = [
  'timeline', 'timeline_next', 'following', 'following_sparse', 'post', 'comments', 'profile', 'profile_posts',
  'search', 'search_next',
];
const OPS = [
  ...READ_OPS, 'like', 'unlike', 'create_post', 'create_comment', 'create_image', 'login',
];

const image = TYPE === 'smoke' || TYPE === 'image' ? open(__ENV.PERF_IMAGE, 'b') : null;

// ---------- シナリオと閾値 ----------

function scenarios(): Record<string, unknown> {
  const at = (i: number, seconds: number) => `${WARMUP_SECONDS + i * (seconds + GAP_SECONDS)}s`;
  const users = (vus: number, duration: string, startTime = '0s') =>
    ({ executor: 'constant-vus', vus, duration, startTime, gracefulStop: `${GAP_SECONDS}s` });
  // 起動の直後はJavaが遅いため、慣らしてから測る
  const warmup = { ...users(LOAD_USERS, `${WARMUP_SECONDS}s`), gracefulStop: '0s', exec: 'browse' };
  switch (TYPE) {
    case 'smoke':
      return { smoke: { executor: 'per-vu-iterations', vus: 1, iterations: 1, exec: 'everything' } };
    case 'plan':
      // PostgreSQLが汎用のプランを検討するのは、同じ接続で10回ほど実行した後のため、十分に繰り返す
      return { plan: { executor: 'per-vu-iterations', vus: 1, iterations: 40, exec: 'reads' } };
    case 'load':
      return {
        warmup,
        load: { ...users(LOAD_USERS, DURATION, `${WARMUP_SECONDS}s`), exec: 'browse' },
        login: {
          executor: 'constant-arrival-rate', rate: 1, timeUnit: '3s', duration: DURATION,
          startTime: `${WARMUP_SECONDS}s`, preAllocatedVUs: 3, exec: 'loginOnly',
        },
      };
    case 'stress':
      return { warmup, ...Object.fromEntries(STRESS_LEVELS.map((n, i) =>
        [`users_${n}`, { ...users(n, `${STRESS_SECONDS}s`, at(i, STRESS_SECONDS)), exec: 'browse' }])) };
    case 'image':
      return { warmup, ...Object.fromEntries(IMAGE_LEVELS.flatMap((n, i) => {
        const slot = (vus: number) => users(vus, `${IMAGE_SECONDS}s`, at(i, IMAGE_SECONDS));
        const readers = [`readers_${n}`, { ...slot(5), exec: 'readTimeline' }];
        return n === 0 ? [readers] : [readers, [`images_${n}`, { ...slot(n), exec: 'postImage' }]];
      })) };
    default:
      throw new Error(`知らない種類です: ${TYPE}`);
  }
}

/** 段に分けて測る種類の、段の名前。シナリオの名前の末尾の数から決める。 */
function levelOf(scenario: string): string {
  const n = scenario.split('_')[1];
  return TYPE === 'stress' ? `${n}人` : TYPE === 'image' ? `画像${n}件` : '';
}

function levels(): string[] {
  if (TYPE === 'stress') return STRESS_LEVELS.map((n) => `${n}人`);
  if (TYPE === 'image') return IMAGE_LEVELS.map((n) => `画像${n}件`);
  return [''];
}

/** 結果の表の行。k6は、閾値を置いたタグだけを集計に出す。 */
const ROWS = levels().flatMap((level) => OPS.map((op) => (level ? `${level} ${op}` : op)));

function thresholds(): Record<string, string[]> {
  const t: Record<string, string[]> = {};
  for (const row of ROWS) {
    t[`http_req_duration{row:${row}}`] = ['max>=0']; // 集計に出すためだけの、必ず通る条件
    t[`http_req_failed{row:${row}}`] = ['rate>=0'];
  }
  if (TYPE === 'load') {
    for (const op of READ_OPS) t[`http_req_duration{row:${op}}`] = [`p(95)<${LIMITS.read}`];
    for (const kind of Object.keys(LIMITS) as Kind[]) {
      if (kind !== 'read') t[`http_req_duration{kind:${kind}}`] = [`p(95)<${LIMITS[kind]}`];
      t[`http_reqs{kind:${kind}}`] = ['count>0']; // 1件も測っていないのに合格にしない
    }
    t['http_req_failed{phase:main}'] = ['rate<0.01'];
    t['checks{phase:main}'] = ['rate>0.99'];
  }
  if (TYPE === 'smoke' || TYPE === 'plan') {
    t.checks = ['rate==1'];
    t['http_reqs{phase:main}'] = ['count>0'];
  }
  return t;
}

export const options = {
  scenarios: scenarios(),
  thresholds: thresholds(),
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max', 'count'],
  setupTimeout: '180s',
};

// ---------- リクエスト ----------

interface Call { op: string; kind: Kind; method: string; path: string; status?: number; token?: string; body?: any; type?: string }

/** 1回送り、状態コードと中身を確かめる。慣らしは別の印にし、結果と合否から外す。 */
function send(c: Call, ok: (json: any) => boolean): any {
  const scenario = exec.scenario.name;
  const warmup = scenario === 'warmup';
  const level = levelOf(scenario);
  const tags = {
    name: c.op, // URLごとに集計を分けると、メモリを使い過ぎる
    phase: warmup ? 'warmup' : 'main',
    kind: warmup ? 'warmup' : c.kind,
    row: warmup ? 'warmup' : level ? `${level} ${c.op}` : c.op,
  };
  const headers: Record<string, string> = {};
  if (c.token) headers.Authorization = `Bearer ${c.token}`;
  if (c.type) headers['Content-Type'] = c.type;
  const res = http.request(c.method, `${BASE}${c.path}`, c.body ?? null, { headers, tags });
  let json: any = null;
  const passed = check(res, {
    [`${c.op}の応答`]: (r) => {
      if (r.status !== (c.status ?? 200)) return false;
      json = r.json();
      return ok(json);
    },
  }, tags);
  return passed ? json : null;
}

const fullPage = (j: any) => j.items.length === 20 && j.hasMore === true;
const somePage = (j: any) => Array.isArray(j.items) && j.items.length <= 20 && typeof j.hasMore === 'boolean';
const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
const last = <T>(list: T[]): T => list[list.length - 1];
const email = (n: number) => `perf${n}@example.com`;

let recent: Post[] = [];
const myToken = (s: Session) => s.tokens[(exec.vu.idInTest - 1) % s.tokens.length];
const somePost = (s: Session) => pick(recent.length ? recent : s.recent);

/**
 * 測定中に作った投稿をすぐ消す。残すと、いいねの多い投稿が1ページ目から押し出され、後の方ほど一覧が軽くなるため。
 * 結果と合否には入れない。
 */
function removePost(s: Session, post: Post | null) {
  if (!post) return;
  const res = http.del(`${BASE}/api/posts/${post.id}`, null, {
    headers: { Authorization: `Bearer ${myToken(s)}` },
    tags: { kind: 'cleanup', phase: 'cleanup', row: 'cleanup', name: 'cleanup' },
  });
  if (res.status !== 204) console.error(`作った投稿を消せませんでした: ${res.status}`);
}

function timeline(s: Session, next: boolean) {
  const token = myToken(s);
  const page = send({ op: 'timeline', kind: 'read', method: 'GET', path: '/api/posts', token }, fullPage);
  if (!page) return;
  // 測定中に作られた投稿はすぐ消えるため、後で開く相手には選ばない
  recent = page.items.filter((p: Post) => p.id <= SEEDED_POSTS);
  if (next) {
    send({ op: 'timeline_next', kind: 'read', method: 'GET', path: `/api/posts?before=${last<Post>(page.items).id}`, token }, fullPage);
  }
}

/** sparseは、投稿の少ない人だけをフォローする人。古い投稿まで探すため重い。 */
function following(s: Session, sparse: boolean) {
  send({
    op: sparse ? 'following_sparse' : 'following', kind: 'read', method: 'GET', path: '/api/posts?scope=following',
    token: sparse ? pick(s.sparseTokens) : myToken(s),
  }, fullPage);
}

function detail(s: Session) {
  const token = myToken(s);
  const { id } = somePost(s);
  send({ op: 'post', kind: 'read', method: 'GET', path: `/api/posts/${id}`, token }, (j) => j.id === id);
  send({ op: 'comments', kind: 'read', method: 'GET', path: `/api/posts/${id}/comments`, token }, somePage);
}

/** 4回に1回は、フォロワーの多い人を見る。 */
function profile(s: Session) {
  const token = myToken(s);
  const handle = Math.random() < 0.25 ? 'hana_1800' : somePost(s).author.handle;
  send({ op: 'profile', kind: 'read', method: 'GET', path: `/api/users/${handle}`, token }, (j) => j.handle === handle);
  send({ op: 'profile_posts', kind: 'read', method: 'GET', path: `/api/users/${handle}/posts`, token }, somePage);
}

function search(s: Session, next: boolean) {
  const token = myToken(s);
  const path = `/api/users?handlePrefix=${pick(['ha', 's', 'sakura', 'yuki_1'])}`;
  const page = send({ op: 'search', kind: 'read', method: 'GET', path, token }, fullPage);
  if (page && next) {
    send({ op: 'search_next', kind: 'read', method: 'GET', path: `${path}&after=${last<any>(page.items).handle}`, token }, fullPage);
  }
}

function like(s: Session, on: boolean) {
  send({
    op: on ? 'like' : 'unlike', kind: 'write', method: on ? 'PUT' : 'DELETE',
    path: `/api/posts/${somePost(s).id}/like`, token: myToken(s),
  }, (j) => j.liked === on);
}

function createPost(s: Session) {
  // k6はファイルが無いとmultipartにしないため、手で組み立てる
  const b = 'perf-boundary';
  const body = `--${b}\r\nContent-Disposition: form-data; name="body"\r\n\r\n測定中の架空の投稿です。\r\n--${b}--\r\n`;
  removePost(s, send({
    op: 'create_post', kind: 'write', method: 'POST', path: '/api/posts', status: 201,
    token: myToken(s), body, type: `multipart/form-data; boundary=${b}`,
  }, (j) => j.id > 0 && j.images.length === 0));
}

function createComment(s: Session) {
  send({
    op: 'create_comment', kind: 'write', method: 'POST', path: `/api/posts/${somePost(s).id}/comments`, status: 201,
    token: myToken(s), body: JSON.stringify({ body: '測定中の架空のコメントです。' }), type: 'application/json',
  }, (j) => j.id > 0);
}

function login(n: number) {
  send({
    op: 'login', kind: 'login', method: 'POST', path: '/api/auth/login',
    body: JSON.stringify({ email: email(n), password: PASSWORD }), type: 'application/json',
  }, (j) => j.expiresIn > 0 && j.user.email === email(n));
}

// ---------- 準備と、シナリオの中身 ----------

/** 使う人のトークンを先に取る。ここのリクエストは、結果と合否に入れない。 */
export function setup(): Session {
  const params = { headers: { 'Content-Type': 'application/json' }, tags: { kind: 'setup', phase: 'setup', name: 'setup' } };
  const tokenOf = (n: number): string => {
    const res = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: email(n), password: PASSWORD }), params);
    if (res.status !== 200) exec.test.abort(`準備のログインに失敗しました: ${res.status}`);
    return res.json('accessToken') as string;
  };
  const vus = TYPE === 'stress' ? MAX_USERS : TYPE === 'load' ? LOAD_USERS : 10;
  const tokens = Array.from({ length: vus }, (_, i) => tokenOf(1 + i * 7));
  const sparseTokens = Array.from({ length: 5 }, (_, i) => tokenOf(1801 + i * 20));
  const res = http.get(`${BASE}/api/posts`, { headers: { Authorization: `Bearer ${tokens[0]}` }, tags: params.tags });
  return { tokens, sparseTokens, recent: res.json('items') as unknown as Post[] };
}

/** 1人の操作。割合はタイムライン50、フォロー中15、詳細15、プロフィール8、検索5、いいね5、投稿とコメント2。 */
export function browse(s: Session) {
  const r = Math.random() * 100;
  const half = Math.random() < 0.5;
  if (r < 50) timeline(s, half);
  else if (r < 65) following(s, Math.random() < 1 / 3);
  else if (r < 80) detail(s);
  else if (r < 88) profile(s);
  else if (r < 93) search(s, half);
  else if (r < 98) like(s, half);
  else if (half) createPost(s);
  else createComment(s);
  sleep(1 + Math.random() * 2);
}

export function reads(s: Session) {
  timeline(s, true);
  following(s, false);
  following(s, true);
  detail(s);
  profile(s);
  search(s, true);
}

export function everything(s: Session) {
  login(2);
  reads(s);
  like(s, true);
  like(s, false);
  createPost(s);
  createComment(s);
  postImage(s);
}

export function loginOnly() {
  login(1 + Math.floor(Math.random() * 2000));
}

export function readTimeline(s: Session) {
  timeline(s, false);
  sleep(1);
}

export function postImage(s: Session) {
  removePost(s, send({
    op: 'create_image', kind: 'write', method: 'POST', path: '/api/posts', status: 201, token: myToken(s),
    body: { body: '測定中の架空の画像です。', images: http.file(image as ArrayBuffer, 'perf.jpg', 'image/jpeg') },
  }, (j) => j.images.length === 1 && j.images[0].width === 4000));
}

// ---------- 結果 ----------

/** 表と、数値だけのJSONを書く。dataには準備で取ったトークンも入るため、metricsのほかは書き出さない。 */
export function handleSummary(data: any) {
  const metrics = data.metrics;
  const ms = (v: number) => v.toFixed(v < 10 ? 1 : 0);
  const lines = ['| 対象 | 回数 | 中央値 | 95% | 99%（参考） | 最大 | 失敗 |', '|---|---|---|---|---|---|---|'];
  for (const row of ROWS) {
    const v = metrics[`http_req_duration{row:${row}}`]?.values;
    if (!v?.count) continue;
    const failed = metrics[`http_req_failed{row:${row}}`].values.rate * 100;
    lines.push(`| ${row} | ${v.count} | ${ms(v.med)} | ${ms(v['p(95)'])} | ${ms(v['p(99)'])} | ${ms(v.max)} | ${failed.toFixed(1)}% |`);
  }
  lines.push('', '時間の単位はミリ秒。', '');

  const judged = Object.entries<any>(metrics)
    .filter(([, m]) => m.thresholds)
    .flatMap(([name, m]) => Object.entries<any>(m.thresholds)
      .filter(([rule]) => !rule.endsWith('>=0')) // 集計に出すためだけの条件は載せない
      .map(([rule, t]) => {
        const v = m.values['p(95)'] ?? m.values.rate ?? m.values.count;
        // 短く測ると、回数の少ない操作が1回も流れないことがある。合格と書かない
        const verdict = rule.startsWith('p(95)') && !m.values.count ? '測定なし' : t.ok ? '合格' : '外れた';
        return `| ${name} | ${rule} | ${rule.startsWith('count') ? m.values.count : Number((v ?? 0).toFixed(4))} | ${verdict} |`;
      }));
  if (judged.length) lines.push('| 基準 | 条件 | 実際 | 判定 |', '|---|---|---|---|', ...judged, '');
  const checks = metrics.checks?.values;
  if (checks) lines.push(`応答の中身の確認: 成功${checks.passes}件、失敗${checks.fails}件`, '');

  const text = lines.join('\n');
  return {
    stdout: `\n${text}`,
    [__ENV.PERF_SUMMARY]: text,
    [__ENV.PERF_JSON]: JSON.stringify({ metrics }, null, 1),
  };
}
