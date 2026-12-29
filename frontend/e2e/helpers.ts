import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { E2E_INVITE_CODE } from './invite-code';

/** E2Eテストの共通の補助。データは架空で、ユーザーIDはテストごとに作り直す。 */

export interface TestUser {
  email: string;
  password: string;
  handle: string;
  displayName: string;
}

let seq = 0;

/** 1回の実行の中で重ならないユーザーを作る。ユーザーIDは英小文字・数字・_の15文字まで。 */
export function newUser(label: string): TestUser {
  seq += 1;
  const id = `${Date.now().toString(36).slice(-6)}${seq}`;
  const handle = `e2e_${id}`.slice(0, 15);
  return {
    email: `${handle}@example.com`,
    password: 'e2e-pass-1234',
    handle,
    displayName: `${label}さん`,
  };
}

/** APIで登録し、アクセストークンを返す。前提のデータを作るときだけ使う。 */
export async function signupByApi(request: APIRequestContext, user: TestUser): Promise<string> {
  const res = await request.post('/api/auth/signup', { data: { ...user, inviteCode: E2E_INVITE_CODE } });
  expect(res.status(), `登録 ${user.handle}`).toBe(201);
  return (await res.json()).accessToken as string;
}

/** 登録画面で入力して送る。 */
export async function fillSignup(page: Page, user: TestUser, inviteCode = E2E_INVITE_CODE): Promise<void> {
  await page.getByLabel('メールアドレス').fill(user.email);
  await page.getByLabel('パスワード').fill(user.password);
  await page.getByLabel('ユーザーID').fill(user.handle);
  await page.getByLabel('表示名').fill(user.displayName);
  await page.getByLabel('招待コード').fill(inviteCode);
  await page.getByRole('button', { name: '登録する' }).click();
}

/** APIでログインし、アクセストークンを返す。 */
export async function loginByApi(request: APIRequestContext, user: TestUser): Promise<string> {
  const res = await request.post('/api/auth/login', { data: { email: user.email, password: user.password } });
  expect(res.status(), `ログイン ${user.handle}`).toBe(200);
  return (await res.json()).accessToken as string;
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** APIで本文だけの投稿を作り、idを返す。 */
export async function postByApi(request: APIRequestContext, token: string, body: string): Promise<number> {
  const res = await request.post('/api/posts', { headers: bearer(token), multipart: { body } });
  expect(res.status(), `投稿 ${body}`).toBe(201);
  return (await res.json()).id as number;
}

export async function commentByApi(request: APIRequestContext, token: string, postId: number, body: string): Promise<void> {
  const res = await request.post(`/api/posts/${postId}/comments`, { headers: bearer(token), data: { body } });
  expect(res.status(), `コメント ${body}`).toBe(201);
}

export async function followByApi(request: APIRequestContext, token: string, handle: string): Promise<void> {
  const res = await request.put(`/api/users/${handle}/follow`, { headers: bearer(token) });
  expect(res.ok(), `フォロー ${handle}`).toBe(true);
}

/** ログイン画面で入力してログインする。 */
export async function fillLogin(page: Page, user: TestUser): Promise<void> {
  await page.getByLabel('メールアドレス').fill(user.email);
  await page.getByLabel('パスワード').fill(user.password);
  await page.getByRole('button', { name: 'ログイン' }).click();
}

/** 新しいブラウザのコンテキスト（Cookieを分けた利用者）でログインし、タイムラインを開いたページを返す。 */
export async function openAs(browser: Browser, user: TestUser): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/login');
  await fillLogin(page, user);
  await expect(page.getByRole('heading', { name: 'タイムライン' })).toBeAttached();
  return page;
}

/** ヘッダーの自分の表示名。 */
export const headerName = (page: Page) => page.locator('header .me');

/** A-45で作らない機能の言葉。 */
const NOT_BUILT = /インプレッション|リツイート|リポスト|retweet|repost|impression/i;

/**
 * ST-45-1：今の画面に、作らない機能（インプレッション数とリツイート）の表示も操作も無いことを確かめる。
 * 見える文字に加え、ボタンやリンクの名前になるaria-label・title・altも見る。
 */
export async function expectNoUnbuiltFeatures(page: Page): Promise<void> {
  const texts = await page.evaluate(() => {
    const attrs = [...document.querySelectorAll('[aria-label], [title], [alt]')].flatMap((el) =>
      ['aria-label', 'title', 'alt'].map((a) => el.getAttribute(a) ?? ''),
    );
    return [document.body.innerText, ...attrs];
  });
  expect(texts.filter((t) => NOT_BUILT.test(t)), `${page.url()}に作らない機能の言葉がある`).toEqual([]);
}

/** 本文で投稿カード（またはコメント）を選ぶ。 */
export const card = (page: Page, body: string) => page.locator('article.card').filter({ has: page.locator('.body', { hasText: body }) });
