import { expect, test, type Locator, type Page } from '@playwright/test';
import { bearer, card, commentByApi, fillLogin, followByApi, newUser, signupByApi, type TestUser } from './helpers';

/** M-10 スマートフォンとPCの幅での横のはみ出しと、キーボードだけでの操作（docs/testing/test-cases.md）。 */

/** 画面が横にスクロールせず、ダイアログがあれば、その中の部品もすべて画面の幅に収まる。 */
async function expectNoOverflow(page: Page, label: string): Promise<void> {
  const found = await page.evaluate(() => {
    const root = document.documentElement;
    const out = root.scrollWidth > root.clientWidth ? [`画面の幅${root.clientWidth}に対して中身が${root.scrollWidth}`] : [];
    // ダイアログは画面に固定して重ねるため、はみ出しても画面の幅には表れない
    for (const el of document.querySelectorAll('[role="dialog"], [role="dialog"] *')) {
      const { left, right } = el.getBoundingClientRect();
      if (left < -0.5 || right > root.clientWidth + 0.5) out.push(`${el.tagName}.${el.className} ${left}〜${right}`);
    }
    return out;
  });
  expect(found, `${label}（${page.viewportSize()!.width}px）で横にはみ出す`).toEqual([]);
}

for (const { width, height } of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
  test(`M-10a 幅${width}pxで、長い文字があっても、どの画面とダイアログも横にはみ出さない`, async ({ page, request }) => {
    // 区切りの無い文字は折り返す場所が無く、最もはみ出しやすい
    const user: TestUser = { ...newUser('M10'), displayName: 'W'.repeat(30) };
    const other: TestUser = { ...newUser('M10'), displayName: 'M'.repeat(30) };
    const token = await signupByApi(request, user);
    const otherToken = await signupByApi(request, other);
    await followByApi(request, token, other.handle);
    await followByApi(request, otherToken, user.handle);
    const bio = { displayName: user.displayName, bio: 'W'.repeat(160) };
    expect((await request.put('/api/users/me', { headers: bearer(token), data: bio })).status()).toBe(200);

    await page.setViewportSize({ width, height });
    await page.goto('/signup');
    await page.getByRole('button', { name: '登録する' }).click();
    await expect(page.locator('#email-err')).not.toBeEmpty();
    await expectNoOverflow(page, '登録');

    await page.goto('/login');
    await fillLogin(page, user);
    await expect(page.getByRole('heading', { name: 'タイムライン' })).toBeAttached();
    // もう一方の幅のテストの投稿と取り違えないよう、始まりをユーザーIDにする
    const body = user.handle.padEnd(280, 'W');
    const png = Buffer.from(
      await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 1600;
        c.height = 400;
        return c.toDataURL('image/png').split(',')[1];
      }),
      'base64',
    );
    await page.getByTestId('post-images').setInputFiles([1, 2, 3, 4].map((n) => ({ name: `${n}.png`, mimeType: 'image/png', buffer: png })));
    const area = page.getByLabel('投稿の本文');
    const areaHeight = () => area.evaluate((el) => el.getBoundingClientRect().height);
    const emptyHeight = await areaHeight();
    await area.fill(body);
    expect(await areaHeight(), '長い本文で入力欄が伸びる').toBeGreaterThan(emptyHeight);
    await expect(page.locator('.picked li')).toHaveCount(4);
    await expectNoOverflow(page, '投稿の入力');
    const created = page.waitForResponse((r) => r.url().endsWith('/api/posts') && r.request().method() === 'POST');
    await page.getByRole('button', { name: '投稿する' }).click();
    const postId = (await (await created).json()).id as number;
    await expect(area).toHaveValue('');
    await expect.poll(areaHeight, { message: '投稿した後、入力欄が元の高さに戻る' }).toBe(emptyHeight);
    await commentByApi(request, token, postId, body);
    await expect(card(page, body).locator('.post-image img')).toHaveCount(4);
    await expectNoOverflow(page, 'タイムライン');

    const dialog = page.getByRole('dialog');
    await card(page, body).locator('.post-image').first().click();
    await expect(dialog.locator('img')).toBeVisible();
    await expectNoOverflow(page, '画像の拡大');
    await page.keyboard.press('Escape');

    await page.goto(`/posts/${postId}`);
    const comment = page.locator('article.comment');
    await expect(comment).toHaveCount(1);
    await expectNoOverflow(page, '投稿の詳細');
    await comment.getByRole('button', { name: '削除' }).click();
    await expect(dialog).toBeVisible();
    await expectNoOverflow(page, 'コメントの削除確認');
    await page.keyboard.press('Escape');
    await page.locator('article.card:not(.comment)').getByRole('button', { name: '削除' }).click();
    await expect(dialog).toBeVisible();
    await expectNoOverflow(page, '投稿の削除確認');

    await page.goto(`/users/${user.handle}`);
    await expect(card(page, body)).toHaveCount(1);
    await expectNoOverflow(page, 'プロフィール');
    await page.getByRole('button', { name: '編集' }).click();
    await expect(dialog).toBeVisible();
    await expectNoOverflow(page, 'プロフィールの編集');

    for (const path of [`/users/${other.handle}/following`, `/users/${other.handle}/followers`, `/search?q=${user.handle}`]) {
      await page.goto(path);
      await expect(page.locator('article.user-row')).toHaveCount(1);
      await expectNoOverflow(page, path);
    }

    await page.goto('/no/such/page');
    await expect(page.getByRole('heading', { name: 'ページが見つかりません' })).toBeVisible();
    await expect(page).toHaveURL('/no/such/page');
    await expectNoOverflow(page, '見つからない画面');

    // ログアウトの失敗の知らせ。送り直すと消える
    await page.goto('/');
    await page.route('**/api/auth/logout', (route) => route.abort());
    await page.getByRole('button', { name: 'ログアウト' }).click();
    const again = page.getByRole('button', { name: 'もう一度ログアウトする' });
    await expect(again).toBeVisible();
    await expectNoOverflow(page, 'ログイン');
    await page.unroute('**/api/auth/logout');
    await again.click();
    await expect(again).toHaveCount(0);
    await page.goto('/');
    await expect(page, 'ログアウトできているため、開き直してもログイン画面になる').toHaveURL(/\/login/);
  });
}

/** 目的の部品に届くまでTabキーを押す。 */
async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  for (let i = 0; i < 60; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tabキーで届かない: ${target}`);
}

test('M-10b キーボードだけで、ログインから投稿、いいね、コメント、削除、編集、検索、フォローまでできる', async ({ page, request }) => {
  const user = newUser('M10キー');
  const other = newUser('M10相手');
  await signupByApi(request, user);
  await signupByApi(request, other);
  const key = page.keyboard;
  const press = async (target: Locator, name = 'Enter') => {
    await tabTo(page, target);
    await key.press(name);
  };

  await page.goto('/login');
  await expect(page.getByLabel('メールアドレス')).toBeFocused();
  await key.type(user.email);
  await tabTo(page, page.getByLabel('パスワード'));
  await key.type(user.password);
  await key.press('Enter');
  await expect(page.getByRole('heading', { name: 'タイムライン' })).toBeAttached();

  // 投稿して、いいねを付ける
  const body = `${user.handle}のキーでの投稿`;
  await tabTo(page, page.getByLabel('投稿の本文'));
  await key.type(body);
  await press(page.getByRole('button', { name: '投稿する' }));
  const post = card(page, body);
  await expect(post).toHaveCount(1);
  await press(post.getByRole('button', { name: 'いいねする 0' }), 'Space');
  await expect(post.getByRole('button', { name: 'いいねを外す 1' })).toBeVisible();

  // 詳細を開いてコメントし、コメントと投稿を消す
  await press(post.locator('a.body-link'));
  await expect(page).toHaveURL(/\/posts\/\d+$/);
  await tabTo(page, page.getByLabel('コメントの本文'));
  await key.type('キーでのコメント');
  await press(page.getByRole('button', { name: 'コメントする' }));
  const comment = page.locator('article.comment');
  await expect(comment).toHaveCount(1);
  const dialog = page.getByRole('dialog');
  await press(comment.getByRole('button', { name: '削除' }));
  await expect(dialog.getByRole('button', { name: 'キャンセル' })).toBeFocused();
  await press(dialog.getByRole('button', { name: '削除する' }));
  await expect(comment).toHaveCount(0);
  await press(page.locator('article.card').getByRole('button', { name: '削除' }));
  await press(dialog.getByRole('button', { name: '削除する' }));
  await expect(page).toHaveURL('/');
  await expect(post).toHaveCount(0);

  // 自分のプロフィールを開いて、表示名を変える
  await press(page.locator('header .me a'));
  await press(page.getByRole('button', { name: '編集' }));
  await expect(dialog.getByLabel('表示名')).toBeFocused();
  await key.press('ControlOrMeta+a');
  await key.type('キーで変えた名前');
  await press(dialog.getByRole('button', { name: '保存する' }));
  await expect(page.locator('h1.profile-name')).toHaveText('キーで変えた名前');

  // 検索してフォローする
  await press(page.getByRole('link', { name: 'ユーザーを探す' }));
  await expect(page.getByLabel('ユーザーID')).toBeFocused();
  await key.type(other.handle);
  await key.press('Enter');
  await press(page.getByRole('button', { name: `${other.displayName}をフォローする` }));
  await expect(page.getByRole('button', { name: `${other.displayName}をフォロー中。押すと解除` })).toBeVisible();
});
