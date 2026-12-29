import { expect, test } from '@playwright/test';
import { bearer, expectNoUnbuiltFeatures, fillLogin, headerName, loginByApi, newUser, postByApi } from './helpers';
import { INVITE_CODE } from './invite-code';

/**
 * M-1 登録、ログインへの移動と元の画面への戻り、ログインの継続、アクセストークンの期限（docs/testing/test-cases.md）。
 * E2Eではアクセストークンの期限を5秒にしている（playwright.config.ts）。既定の5分そのものは確かめない。
 */
test('M-1 登録・ログイン・ログアウトと、トークンの期限', async ({ page, request }) => {
  const user = newUser('M1');

  // 1. 違う招待コードでは理由が出て入力が残り、正しい招待コードに直して登録すると、タイムラインが開く。ログアウトする
  await page.goto('/signup');
  await expect(page.getByRole('button', { name: '登録' })).toBeVisible();
  await expectNoUnbuiltFeatures(page); // ST-45-1（登録）
  await page.getByLabel('メールアドレス').fill(user.email);
  await page.getByLabel('パスワード').fill(user.password);
  await page.getByLabel('ユーザーID').fill(user.handle);
  await page.getByLabel('表示名').fill(user.displayName);
  await page.getByLabel('招待コード').fill('WrongInviteCode1');
  await page.getByRole('button', { name: '登録' }).click();
  await expect(page.locator('#inviteCode-err')).toHaveText('招待コードが違います');
  await expect(page.getByLabel('メールアドレス')).toHaveValue(user.email);
  await expect(page.getByLabel('パスワード')).toHaveValue(user.password);
  await expect(page.getByLabel('ユーザーID')).toHaveValue(user.handle);
  await expect(page.getByLabel('表示名')).toHaveValue(user.displayName);
  await page.getByLabel('招待コード').fill(INVITE_CODE);
  await page.getByRole('button', { name: '登録' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'タイムライン' })).toBeAttached();
  await expect(headerName(page)).toContainText(user.displayName);
  await page.getByRole('button', { name: 'ログアウト' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expectNoUnbuiltFeatures(page); // ST-45-1（ログイン）

  // 2. 詳細・プロフィール・フォローの一覧のURLは、ログイン画面へ移り、ログインすると開こうとした画面が開く
  const postId = await postByApi(request, await loginByApi(request, user), 'M1の投稿');
  const targets = [
    { path: `/posts/${postId}`, shown: page.locator('article.card .body', { hasText: 'M1の投稿' }) },
    { path: `/users/${user.handle}`, shown: page.locator('h1.profile-name', { hasText: user.displayName }) },
    { path: `/users/${user.handle}/following`, shown: page.getByRole('navigation', { name: 'フォローの一覧' }) },
  ];
  for (const { path, shown } of targets) {
    await page.goto(path);
    await expect(page, `${path}はログイン画面へ移る`).toHaveURL(/\/login/);
    await fillLogin(page, user);
    await expect(page, `ログイン後は${path}が開く`).toHaveURL(path);
    await expect(shown).toBeVisible();
    await page.getByRole('button', { name: 'ログアウト' }).click();
    await expect(page).toHaveURL(/\/login$/);
  }

  // 3. ログインし、読み込み直してもログインが続き、ヘッダーに自分の表示名が出る
  const loginResponse = page.waitForResponse((r) => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST');
  await fillLogin(page, user);
  const token = (await (await loginResponse).json()).accessToken as string;
  // 4. 手元のアクセストークンで投稿の一覧を取ると200（期限の5秒より前に送るため、受け取った直後に確かめる）
  expect((await request.get('/api/posts', { headers: bearer(token) })).status()).toBe(200);
  await expect(page).toHaveURL('/');
  await page.reload();
  await expect(page).toHaveURL('/');
  await expect(headerName(page)).toContainText(user.displayName);

  // 5. ログアウトし、期限を過ぎてから同じトークンで送ると401
  await page.getByRole('button', { name: 'ログアウト' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect
    .poll(async () => (await request.get('/api/posts', { headers: bearer(token) })).status(), { timeout: 20_000, intervals: [1_000] })
    .toBe(401);
});
