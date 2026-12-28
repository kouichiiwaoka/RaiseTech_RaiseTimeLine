import { expect, test } from '@playwright/test';
import { card, commentByApi, expectNoUnbuiltFeatures, followByApi, headerName, newUser, openAs, postByApi, signupByApi } from './helpers';

/** M-5 検索とフォロー、数と一覧、解除の保持、フォロー中のタブ、表示名の変更、ダイアログのフォーカス（docs/testing/test-cases.md）。 */

test('M-5 検索してフォローし、数と一覧が合い、解除と表示名の変更が保たれる', async ({ browser, request }) => {
  const a = newUser('M5探す人');
  const b = newUser('M5探される人');
  const others = [newUser('M5の1'), newUser('M5の2'), newUser('M5の3'), newUser('M5の4')];
  const aToken = await signupByApi(request, a);
  const bToken = await signupByApi(request, b);
  const otherTokens = [];
  for (const u of others) otherTokens.push(await signupByApi(request, u));

  // 前提：Bに投稿とコメントがあり、Bのフォロー中とフォロワーが、Aのほかに2人ずついる。Aにも過去の投稿とコメントがある
  const bPost = await postByApi(request, bToken, 'M5のBの投稿');
  await commentByApi(request, bToken, bPost, 'M5のBのコメント');
  await followByApi(request, bToken, others[0].handle);
  await followByApi(request, bToken, others[1].handle);
  await followByApi(request, otherTokens[2], b.handle);
  await followByApi(request, otherTokens[3], b.handle);
  const aPost = await postByApi(request, aToken, 'M5のAの投稿');
  // Aがフォローしない人の投稿。「フォロー中」のタブに出ないことを確かめる
  await postByApi(request, otherTokens[0], 'M5のフォローしない人の投稿');
  await commentByApi(request, aToken, aPost, 'M5のAのコメント');

  // 1. AがBを検索してフォローし、「フォロー中」のタブを開くと、Bの投稿が出る
  //    （A-50：このタブにはフォロー中の人と自分の投稿だけが出る。自分の投稿が出るのを待ってから、ほかの人の投稿が無いことを見る）
  const page = await openAs(browser, a);
  await page.getByRole('link', { name: 'ユーザーを探す' }).click();
  await page.getByLabel('ユーザーID').fill(b.handle);
  await page.getByRole('button', { name: '検索' }).click();
  await page.getByRole('button', { name: `${b.displayName}をフォローする` }).click();
  await expect(page.getByRole('button', { name: `${b.displayName}をフォロー中。押すと解除` })).toBeVisible();
  await expectNoUnbuiltFeatures(page); // ST-45-1（検索）
  await page.goto('/');
  await page.getByRole('tab', { name: 'フォロー中' }).click();
  await expect(card(page, 'M5のAの投稿')).toBeVisible();
  await expect(card(page, 'M5のBの投稿')).toBeVisible();
  await expect(card(page, 'M5のフォローしない人の投稿')).toHaveCount(0);
  await expectNoUnbuiltFeatures(page); // ST-45-1（タイムライン）

  // 2. Bのプロフィールのフォロー中とフォロワーの数が、それぞれの一覧の人数と一致する
  await page.goto(`/users/${b.handle}`);
  await expect(page.getByRole('link', { name: 'フォロー中 2' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'フォロワー 3' })).toBeVisible();
  await expectNoUnbuiltFeatures(page); // ST-45-1（プロフィール）
  await page.getByRole('link', { name: 'フォロー中 2' }).click();
  await expect(page.locator('article.user-row')).toHaveCount(2);
  await page.getByRole('navigation', { name: 'フォローの一覧' }).getByRole('link', { name: 'フォロワー' }).click();
  await expect(page.locator('article.user-row')).toHaveCount(3);
  await expect(page.locator('article.user-row', { hasText: `@${a.handle}` })).toHaveCount(1);
  await expectNoUnbuiltFeatures(page); // ST-45-1（フォローの一覧）

  // 3. Bのコメントの表示名からプロフィールを開いて解除し、読み込み直すと、解除した状態のままで、フォロワーの数が1減っている
  await page.goto(`/posts/${bPost}`);
  await expect(card(page, 'M5のBのコメント')).toBeVisible();
  await expectNoUnbuiltFeatures(page); // ST-45-1（投稿の詳細）
  await card(page, 'M5のBのコメント').getByRole('link', { name: new RegExp(b.displayName) }).click();
  await expect(page).toHaveURL(`/users/${b.handle}`);
  await page.getByRole('button', { name: `${b.displayName}をフォロー中。押すと解除` }).click();
  await expect(page.getByRole('button', { name: `${b.displayName}をフォローする` })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: `${b.displayName}をフォローする` })).toBeVisible();
  await expect(page.getByRole('link', { name: 'フォロワー 2' })).toBeVisible();

  // 4. 「フォロー中」のタブを更新すると、Bの投稿が出ない
  await page.goto('/?tab=following');
  await page.getByRole('button', { name: '更新' }).click();
  await expect(page.getByRole('tab', { name: 'フォロー中', selected: true })).toBeVisible();
  await expect(card(page, 'M5のAの投稿')).toBeVisible();
  await expect(card(page, 'M5のBの投稿')).toHaveCount(0);

  // 5. Aが表示名を変えると、ヘッダーと、過去の投稿とコメントが新しい表示名で出る
  const renamed = 'M5探す人の新しい名前';
  await page.goto(`/users/${a.handle}`);
  await page.getByRole('button', { name: '編集' }).click();
  await expectNoUnbuiltFeatures(page); // ST-45-1（プロフィールの編集）
  await page.getByRole('dialog').getByLabel('表示名').fill(renamed);
  await page.getByRole('dialog').getByRole('button', { name: '保存する' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(headerName(page)).toContainText(renamed);
  await expect(card(page, 'M5のAの投稿').locator('.name')).toHaveText(renamed);
  await page.goto(`/posts/${aPost}`);
  await expect(page.locator('main article.card:not(.comment) .name')).toHaveText(renamed);
  await expect(card(page, 'M5のAのコメント').locator('.name')).toHaveText(renamed);
  await page.goto('/');
  await expect(card(page, 'M5のAの投稿').locator('.name')).toHaveText(renamed);

  // 6. 編集と削除の確認で、外側や中の文字を押しても、フォーカスがダイアログの中に残る
  await page.goto(`/users/${a.handle}`);
  const dialog = page.getByRole('dialog');
  const outside = () => page.mouse.click(5, 5);
  await page.getByRole('button', { name: '編集' }).click();
  await expect(dialog.getByLabel('表示名')).toBeFocused();
  await outside();
  await expect(dialog.getByLabel('表示名')).toBeFocused();
  await dialog.getByRole('heading', { name: 'プロフィールの編集' }).click();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: '保存する' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: '編集' })).toBeFocused();

  await card(page, 'M5のAの投稿').getByRole('button', { name: '削除' }).click();
  await expect(dialog.getByRole('button', { name: 'キャンセル' })).toBeFocused();
  await outside();
  await expect(dialog.getByRole('button', { name: 'キャンセル' })).toBeFocused();
  await dialog.getByText('この投稿を削除しますか？').click();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: '削除する' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(card(page, 'M5のAの投稿').getByRole('button', { name: '削除' })).toBeFocused();

  // 7. 編集を開いている間にいいねが失敗し、出たトーストを押しても、フォーカスが動かない
  let failLike = () => {};
  const opened = new Promise<void>((resolve) => (failLike = resolve));
  await page.route('**/api/posts/*/like', async (route) => {
    await opened;
    await route.fulfill({ status: 500, json: { message: 'x', errors: [] } });
  });
  await card(page, 'M5のAの投稿').getByRole('button', { name: 'いいねする 0' }).click();
  await page.getByRole('button', { name: '編集' }).click();
  await expect(dialog.getByLabel('表示名')).toBeFocused();
  failLike();
  const toast = page.locator('.toast');
  await expect(toast).toHaveText('操作できませんでした。もう一度お試しください');
  const box = (await toast.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(dialog.getByLabel('表示名')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
