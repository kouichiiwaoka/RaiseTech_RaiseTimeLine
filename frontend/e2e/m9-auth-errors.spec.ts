import { expect, test } from '@playwright/test';
import { card, fillLogin, newUser, signupByApi } from './helpers';
import { INVITE_CODE } from './invite-code';

/**
 * M-9 登録とログインの失敗の表示と、期限が切れた後の操作の継続（docs/testing/test-cases.md）。
 * E2Eではアクセストークンの期限を5秒にしている（playwright.config.ts）。
 */
test('M-9 登録の重複とログインの失敗の理由が出て、期限が切れても操作を続けられる', async ({ page, request }) => {
  const user = newUser('M9');
  await signupByApi(request, user);

  // 1. 登録済みのメールアドレスとユーザーIDで登録すると、2つの項目に理由が出る
  await page.goto('/signup');
  await page.getByLabel('メールアドレス').fill(user.email);
  await page.getByLabel('パスワード').fill(user.password);
  await page.getByLabel('ユーザーID').fill(user.handle);
  await page.getByLabel('表示名').fill(user.displayName);
  await page.getByLabel('招待コード').fill(INVITE_CODE);
  await page.getByRole('button', { name: '登録する' }).click();
  await expect(page.locator('#email-err')).toHaveText('このメールアドレスは使えません');
  await expect(page.locator('#handle-err')).toHaveText('このユーザーIDは使えません');
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByLabel('ユーザーID')).toHaveValue(user.handle);

  // 2. 登録の無いメールアドレスで5回失敗した後にログインすると、しばらくログインできないことが出て、入力が残る。
  //    ほかの人は、違うパスワードなら理由が出て、正しいパスワードならログインできる
  const unknown = newUser('M9未登録');
  for (let i = 1; i <= 5; i += 1) {
    const res = await request.post('/api/auth/login', { data: { email: unknown.email, password: unknown.password } });
    expect(res.status(), `${i}回目の失敗`).toBe(401);
  }
  await page.goto('/login');
  await fillLogin(page, unknown);
  await expect(page.getByRole('alert')).toContainText('しばらくログインできません');
  await expect(page.getByLabel('メールアドレス')).toHaveValue(unknown.email);
  await expect(page.getByLabel('パスワード')).toHaveValue(unknown.password);
  await fillLogin(page, { ...user, password: 'e2e-wrong-9999' });
  await expect(page.getByRole('alert')).toHaveText('メールアドレスかパスワードが違います');
  await expect(page).toHaveURL(/\/login$/);
  await fillLogin(page, user);
  await expect(page.getByRole('heading', { name: 'タイムライン' })).toBeAttached();

  // 3. 期限の5秒を過ぎてから、読み込み直さずに投稿する。401の後にトークンを取り直し、送り直して1件だけ増える
  const seen: string[] = [];
  page.on('response', (r) => {
    if (r.request().method() === 'POST') seen.push(`${new URL(r.url()).pathname} ${r.status()}`);
  });
  await page.waitForTimeout(6_000);
  await page.getByLabel('投稿の本文').fill('M9の期限が切れた後の投稿');
  await page.getByRole('button', { name: '投稿する' }).click();
  await expect(card(page, 'M9の期限が切れた後の投稿')).toHaveCount(1);
  expect(seen).toEqual(['/api/posts 401', '/api/auth/refresh 200', '/api/posts 201']);
  await page.reload();
  await expect(card(page, 'M9の期限が切れた後の投稿')).toHaveCount(1);
});
