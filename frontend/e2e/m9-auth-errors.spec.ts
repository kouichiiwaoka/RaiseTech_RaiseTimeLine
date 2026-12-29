import { expect, test } from '@playwright/test';
import { card, fillLogin, fillSignup, newUser, signupByApi } from './helpers';

/**
 * M-9 登録とログインの失敗の表示と、期限が切れた後の操作の継続（docs/testing/test-cases.md）。
 * E2Eではアクセストークンの期限を5秒にしている（playwright.config.ts）。
 */
test('M-9 登録の重複とログインの失敗の理由が出て、期限が切れても操作を続けられる', async ({ page, request }) => {
  const user = newUser('M9');
  await signupByApi(request, user);

  // 1. 登録済みのメールアドレスとユーザーIDで登録すると、2つの項目に理由が出る
  await page.goto('/signup');
  await fillSignup(page, user);
  await expect(page.locator('#email-err')).toHaveText('このメールアドレスは使えません');
  await expect(page.locator('#handle-err')).toHaveText('このユーザーIDは使えません');
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByLabel('ユーザーID')).toHaveValue(user.handle);

  // 2. 違うパスワードでログインすると理由が出て、正しいパスワードならログインできる
  await page.goto('/login');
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

  // 4. 別のユーザーで5回続けて失敗すると、正しいパスワードでも断られ、パスワードの誤りとは違う文言が出る
  const blocked = newUser('M9の断られる人');
  await signupByApi(request, blocked);
  await page.getByRole('button', { name: 'ログアウト' }).click();
  await expect(page).toHaveURL(/\/login$/);
  for (let i = 1; i <= 5; i++) {
    await fillLogin(page, { ...blocked, password: 'e2e-wrong-9999' });
    // 応答が届くとパスワードが空になる。待たずに次を入れると、入れた値が消えることがある
    await expect(page.getByLabel('パスワード'), `${i}回目の失敗`).toHaveValue('');
    await expect(page.getByRole('alert')).toHaveText('メールアドレスかパスワードが違います');
  }
  await fillLogin(page, blocked);
  await expect(page.getByRole('alert')).toHaveText(
    'ログインの失敗が続いたため、しばらくログインできません。15分ほどたってからもう一度お試しください',
  );
  await expect(page).toHaveURL(/\/login$/);
});
