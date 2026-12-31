/**
 * 本番で、想定した人数が使ったときの速さを測るシナリオと目標（k6）。
 * scripts/run-perf-production.sh（本番）と scripts/run-perf.sh rehearsal（ローカルでの試し）から実行し、直接は実行しない。
 *
 * DBに直接つなげないため、架空の利用者と投稿はAPIで作る。操作の割合と待ち時間は perf/scenarios.ts の load に合わせる。
 * 段は、慣らし、20人の操作（main。ここだけを目標と比べる）、20人の操作に画像の投稿を重ねる段（image）の順。
 */
import http from 'k6/http';
import exec from 'k6/execution';
import { check, sleep } from 'k6';

const BASE = __ENV.PERF_BASE_URL;
const PASSWORD = __ENV.PERF_PASSWORD;
/** メールアドレスとユーザーIDに入れる、実行ごとの文字。やり直したときに重ならないようにする。 */
const RUN = __ENV.PERF_RUN;
const MAIN_SECONDS = Number(__ENV.PERF_MAIN_SECONDS);
const IMAGE_SECONDS = Number(__ENV.PERF_IMAGE_SECONDS);
/** ローカルでの試しか。応答の中身の確認が1つでも失敗したら、失敗にする。 */
const REHEARSAL = __ENV.PERF_REHEARSAL === '1';
if (!BASE || !PASSWORD || !RUN || !MAIN_SECONDS || !IMAGE_SECONDS) {
  throw new Error('scripts/run-perf-production.sh か scripts/run-perf.sh rehearsal から実行してください');
}

/** 同時に使う人数（docs/design/requirements.md「想定する人数と速さ」）。 */
const ACTIVE = 20;
/** ログインの測定だけに使う人。同じ人のログインを重ねない。 */
const LOGIN_ONLY = 5;
const USERS = ACTIVE + LOGIN_ONLY;
const POSTS = 300;
const IMAGE_POSTS = 3;
const WARMUP_SECONDS = 30;

/** 95%の時間の目標（ミリ秒）。 */
const LIMITS = { read: 1000, write: 1000, login: 2000 };

const READ_OPS = ['timeline', 'timeline_next', 'following', 'post', 'comments', 'profile', 'profile_posts', 'search'];
const WRITE_OPS = ['like', 'unlike', 'create_post', 'create_comment'];
const OPS = [...READ_OPS, ...WRITE_OPS, 'login', 'refresh', 'get_image', 'create_image'];
const PHASES = { main: '', image: '画像の投稿中 ' };

const image = open(__ENV.PERF_IMAGE, 'b');

type Phase = 'warmup' | 'main' | 'image';
type Kind = 'read' | 'write' | 'login' | 'record';
interface Data { postIds: number[]; imageIds: number[] }
interface Session { token: string; refresh: string; renewAt: number }

// ---------- シナリオと目標 ----------

const ROWS = Object.values(PHASES).flatMap((prefix) => OPS.map((op) => prefix + op));

function thresholds(): Record<string, unknown[]> {
  const t: Record<string, unknown[]> = {};
  for (const row of ROWS) {
    t[`http_req_duration{row:${row}}`] = ['max>=0']; // 集計に出すためだけの、必ず通る条件
    t[`http_req_failed{row:${row}}`] = ['rate>=0'];
  }
  for (const op of READ_OPS) {
    t[`http_req_duration{row:${op}}`] = [`p(95)<${LIMITS.read}`];
    t[`http_reqs{row:${op}}`] = ['count>0']; // 1件も測っていないのに合格にしない
  }
  // 書き込みは操作ごとの回数が少ないため、まとめて比べる
  for (const kind of ['write', 'login'] as const) {
    t[`http_req_duration{kind:${kind}}`] = [`p(95)<${LIMITS[kind]}`];
    t[`http_reqs{kind:${kind}}`] = ['count>0'];
  }
  // 回数の少ない操作が丸ごと失敗しても全体の1%に届かないため、操作ごとにも見る
  for (const op of [...READ_OPS, ...WRITE_OPS, 'login', 'refresh', 'get_image']) {
    t[`http_req_failed{row:${op}}`] = ['rate<0.1'];
  }
  // 失敗が続くときは、本番に送り続けずに止める。待つ時間はテストの始めから数えるため、慣らしの分を足す
  t['http_req_failed{phase:main}'] = [
    'rate<0.01', { threshold: 'rate<0.2', abortOnFail: true, delayAbortEval: `${WARMUP_SECONDS + 20}s` },
  ];
  t['checks{phase:main}'] = ['rate>0.99'];
  if (REHEARSAL) {
    // 試しでは、慣らしと画像の段も含めて、1つの失敗も見逃さない
    t.checks = ['rate==1'];
    for (const row of [...WRITE_OPS, 'refresh', 'get_image', `${PHASES.image}create_image`]) {
      t[`http_reqs{row:${row}}`] = ['count>0'];
    }
  }
  return t;
}

const total = WARMUP_SECONDS + MAIN_SECONDS + IMAGE_SECONDS;
export const options = {
  scenarios: {
    // 1人が1つのトークンを持ち続けるよう、段ごとにシナリオを分けない
    users: { executor: 'constant-vus', vus: ACTIVE, duration: `${total}s`, gracefulStop: '30s', exec: 'browse' },
    login: {
      executor: 'constant-arrival-rate', rate: 1, timeUnit: '3s', duration: `${MAIN_SECONDS}s`,
      startTime: `${WARMUP_SECONDS}s`, preAllocatedVUs: LOGIN_ONLY, exec: 'loginOnly',
    },
    // 1件に30秒近くかかるため、終わりを長く待つ
    images: {
      executor: 'constant-vus', vus: 1, duration: `${IMAGE_SECONDS}s`,
      startTime: `${WARMUP_SECONDS + MAIN_SECONDS}s`, gracefulStop: '75s', exec: 'postImage',
    },
  },
  thresholds: thresholds(),
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max', 'count'],
  setupTimeout: '10m',
  batch: 10,
  batchPerHost: 10,
};

// ---------- リクエスト ----------

interface Call {
  op: string; kind: Kind; method: string; path: string; status?: number; token?: string; body?: any; type?: string;
  cookies?: Record<string, unknown>; binary?: boolean;
}

/** 始めた時刻から段を決める。シナリオのusersの中だけで使う。 */
function phaseNow(): Phase {
  const seconds = (Date.now() - exec.scenario.startTime) / 1000;
  return seconds < WARMUP_SECONDS ? 'warmup' : seconds < WARMUP_SECONDS + MAIN_SECONDS ? 'main' : 'image';
}

function send(c: Call, phase: Phase, ok: (res: any) => boolean): any {
  const tags = {
    name: c.op, // URLごとに集計を分けず、結果にも本番のURLを残さない
    phase,
    // 目標と比べるのは main だけ
    kind: phase === 'main' ? c.kind : 'record',
    row: phase === 'warmup' ? 'warmup' : PHASES[phase] + c.op,
  };
  const headers: Record<string, string> = {};
  if (c.token) headers.Authorization = `Bearer ${c.token}`;
  if (c.type) headers['Content-Type'] = c.type;
  const res = http.request(c.method, `${BASE}${c.path}`, c.body ?? null, {
    headers, tags, cookies: c.cookies as any, timeout: '70s', responseType: c.binary ? 'none' : 'text',
  });
  const passed = check(res, { [`${c.op}の応答`]: (r) => r.status === (c.status ?? 200) && ok(r) }, tags);
  return passed ? res : null;
}

const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
const handleOf = (n: number) => `p${RUN}_${n}`;
const emailOf = (n: number) => `perf-${RUN}-${n}@example.com`;
const JSON_TYPE = 'application/json';
const fullPage = (r: any) => r.json('items').length === 20 && r.json('hasMore') === true;
const somePage = (r: any) => Array.isArray(r.json('items')) && typeof r.json('hasMore') === 'boolean';

/** 応答からトークンを読む。期限の8割が過ぎたら取り直す。 */
function sessionOf(res: any): Session {
  return {
    token: res.json('accessToken'),
    refresh: res.cookies.refresh_token[0].value,
    renewAt: Date.now() + res.json('expiresIn') * 800,
  };
}

function login(n: number, phase: Phase): any {
  return send({
    op: 'login', kind: 'login', method: 'POST', path: '/api/auth/login', type: JSON_TYPE,
    body: JSON.stringify({ email: emailOf(n), password: PASSWORD }),
  }, phase, (r) => r.json('expiresIn') > 0 && r.json('user.email') === emailOf(n));
}

/** 仮想ユーザーごとに1つ。ほかの仮想ユーザーと分け合うと、取り直しが使用済みのトークンの再使用になる。 */
let session: Session | null = null;

/** 画面と同じく、期限が近づいたらリフレッシュトークンで取り直す。 */
function myToken(phase: Phase): string | null {
  if (session && Date.now() >= session.renewAt) {
    const res = send({
      op: 'refresh', kind: 'record', method: 'POST', path: '/api/auth/refresh',
      cookies: { refresh_token: { value: session.refresh, replace: true } },
    }, phase, (r) => r.json('expiresIn') > 0);
    session = res ? sessionOf(res) : null;
  }
  if (!session) {
    const res = login(exec.vu.idInTest % ACTIVE, phase);
    session = res ? sessionOf(res) : null;
  }
  return session ? session.token : null;
}

/** 本文だけの投稿。k6はファイルが無いとmultipartにしないため、手で組み立てる。 */
const BOUNDARY = 'perf-boundary';
const POST_TYPE = `multipart/form-data; boundary=${BOUNDARY}`;
const postBody = (text: string) =>
  `--${BOUNDARY}\r\nContent-Disposition: form-data; name="body"\r\n\r\n${text}\r\n--${BOUNDARY}--\r\n`;

/** 測定中に作った投稿はすぐ消し、一覧の中身を変えない。結果と合否には入れない。 */
function removePost(token: string, created: any) {
  if (!created) return;
  http.del(`${BASE}/api/posts/${created.json('id')}`, null, {
    headers: { Authorization: `Bearer ${token}` }, tags: { name: 'cleanup', kind: 'cleanup', phase: 'cleanup', row: 'cleanup' },
  });
}

// ---------- 準備 ----------

/** 架空の利用者と投稿をAPIで作る。1つでも失敗したら、測らずに止める。 */
export function setup(): Data {
  const tags = { name: 'setup', kind: 'setup', phase: 'setup', row: 'setup' };
  const auth = (token: string, type?: string) => ({
    headers: { Authorization: `Bearer ${token}`, ...(type ? { 'Content-Type': type } : {}) }, tags, timeout: '70s',
  });
  const stop = (what: string, status: number) => exec.test.abort(`準備に失敗しました（${what}、状態コード${status}）`);
  const all = (what: string, status: number, requests: any[]): any[] => {
    const responses: any[] = [];
    for (let i = 0; i < requests.length; i += 100) {
      const part = http.batch(requests.slice(i, i + 100)) as any[];
      const bad = part.find((r) => r.status !== status);
      if (bad) stop(what, bad.status);
      responses.push(...part);
    }
    return responses;
  };
  const range = (n: number) => Array.from({ length: n }, (_, i) => i);

  const tokens = range(USERS).map((n) => {
    const res = http.post(`${BASE}/api/auth/signup`, JSON.stringify({
      email: emailOf(n), password: PASSWORD, handle: handleOf(n), displayName: `架空の利用者${n}`,
      inviteCode: __ENV.PERF_INVITE_CODE,
    }), { headers: { 'Content-Type': JSON_TYPE }, tags });
    if (res.status !== 201) stop('登録。400なら招待コードが違う', res.status);
    return res.json('accessToken') as string;
  });

  all('フォロー', 200, range(USERS * 5).map((i) => {
    const n = i % USERS;
    return ['PUT', `${BASE}/api/users/${handleOf((n + 1 + Math.floor(i / USERS)) % USERS)}/follow`, null, auth(tokens[n])];
  }));
  const postIds = all('投稿', 201, range(POSTS).map((i) =>
    ['POST', `${BASE}/api/posts`, postBody('架空の投稿です。'.repeat(1 + i % 30)), auth(tokens[i % USERS], POST_TYPE)],
  )).map((r) => r.json('id') as number);
  all('いいね', 200, range(POSTS * 3).map((i) =>
    ['PUT', `${BASE}/api/posts/${postIds[i % POSTS]}/like`, null, auth(tokens[(i + Math.floor(i / POSTS) * 7) % USERS])]));
  all('コメント', 201, range(POSTS).map((i) =>
    ['POST', `${BASE}/api/posts/${postIds[i]}/comments`, JSON.stringify({ body: '架空のコメントです。' }),
      auth(tokens[(i + 3) % USERS], JSON_TYPE)]));
  // 画像は1件に時間がかかるため、1件ずつ送る
  const imageIds = range(IMAGE_POSTS).map((n) => {
    const res = http.post(`${BASE}/api/posts`, {
      body: '架空の画像の投稿です。', images: http.file(image, 'perf.jpg', 'image/jpeg'),
    }, auth(tokens[n]));
    if (res.status !== 201) stop('画像の投稿', res.status);
    return res.json('images.0.id') as number;
  });
  return { postIds, imageIds };
}

// ---------- シナリオの中身 ----------

/** 1人の操作。割合は、タイムライン50、フォロー中15、詳細15、プロフィール8、検索5、いいね5、投稿とコメント2。 */
export function browse(d: Data) {
  const phase = phaseNow();
  const token = myToken(phase);
  if (token) operate(d, phase, token);
  sleep(1 + Math.random() * 2);
}

function operate(d: Data, phase: Phase, token: string) {
  const get = (op: string, path: string, ok: (r: any) => boolean) =>
    send({ op, kind: 'read', method: 'GET', path, token }, phase, ok);
  const r = Math.random() * 100;
  const half = Math.random() < 0.5;
  const id = pick(d.postIds);
  if (r < 50) {
    const page = get('timeline', '/api/posts', fullPage);
    if (page && half) get('timeline_next', `/api/posts?before=${page.json('items.19.id')}`, fullPage);
    // 画面は画像も取りに行く。時間は回線の速さで決まるため、記録だけにする
    if (Math.random() < 0.1) {
      send({ op: 'get_image', kind: 'record', method: 'GET', path: `/api/images/${pick(d.imageIds)}`, token, binary: true },
        phase, () => true);
    }
  } else if (r < 65) {
    get('following', '/api/posts?scope=following', fullPage);
  } else if (r < 80) {
    get('post', `/api/posts/${id}`, (res) => res.json('id') === id);
    get('comments', `/api/posts/${id}/comments`, somePage);
  } else if (r < 88) {
    const handle = handleOf(Math.floor(Math.random() * USERS));
    get('profile', `/api/users/${handle}`, (res) => res.json('handle') === handle);
    get('profile_posts', `/api/users/${handle}/posts`, somePage);
  } else if (r < 93) {
    get('search', `/api/users?handlePrefix=p${RUN}`, (res) => res.json('items').length === 20);
  } else if (r < 98) {
    send({
      op: half ? 'like' : 'unlike', kind: 'write', method: half ? 'PUT' : 'DELETE', path: `/api/posts/${id}/like`, token,
    }, phase, (res) => res.json('liked') === half);
  } else if (half) {
    removePost(token, send({
      op: 'create_post', kind: 'write', method: 'POST', path: '/api/posts', status: 201, token,
      body: postBody('測定中の架空の投稿です。'), type: POST_TYPE,
    }, phase, (res) => res.json('id') > 0));
  } else {
    send({
      op: 'create_comment', kind: 'write', method: 'POST', path: `/api/posts/${id}/comments`, status: 201, token,
      body: JSON.stringify({ body: '測定中の架空のコメントです。' }), type: JSON_TYPE,
    }, phase, (res) => res.json('id') > 0);
  }
}

export function loginOnly() {
  login(ACTIVE + exec.scenario.iterationInTest % LOGIN_ONLY, 'main');
}

export function postImage() {
  const token = myToken('image');
  const created = token && send({
    op: 'create_image', kind: 'record', method: 'POST', path: '/api/posts', status: 201, token,
    body: { body: '測定中の架空の画像です。', images: http.file(image, 'perf.jpg', 'image/jpeg') },
  }, 'image', (r) => r.json('images').length === 1);
  if (token && created) removePost(token, created);
  else sleep(5); // すぐ失敗が返るときに、間を置かずに送り続けない
}

// ---------- 結果 ----------

/** 表と数値だけを書く。dataには準備の値も入るため、metricsのほかは書き出さない。 */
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
  lines.push('', '時間の単位はミリ秒。', '', '| 目標 | 条件 | 実際 | 判定 |', '|---|---|---|---|');
  for (const [name, m] of Object.entries<any>(metrics)) {
    for (const [rule, t] of Object.entries<any>(m.thresholds ?? {})) {
      if (rule.endsWith('>=0')) continue; // 集計に出すためだけの条件は載せない
      const counted = rule.startsWith('count');
      const v = counted ? m.values.count : m.values['p(95)'] ?? m.values.rate ?? 0;
      // 1回も流れなかった操作を、0ミリ秒や失敗0%の合格に見せない
      const empty = !counted && (m.values.count === 0 || (m.values.passes === 0 && m.values.fails === 0));
      const verdict = empty ? '測定なし' : t.ok ? '合格' : '外れた';
      lines.push(`| ${name} | ${rule} | ${empty ? '-' : Number((v ?? 0).toFixed(4))} | ${verdict} |`);
    }
  }
  const checks = metrics.checks?.values;
  if (checks) lines.push('', `応答の中身の確認: 成功${checks.passes}件、失敗${checks.fails}件`);
  const text = `${lines.join('\n')}\n`;
  return {
    stdout: `\n${text}`,
    [__ENV.PERF_SUMMARY]: text,
    [__ENV.PERF_JSON]: JSON.stringify({ metrics }, null, 1),
  };
}
