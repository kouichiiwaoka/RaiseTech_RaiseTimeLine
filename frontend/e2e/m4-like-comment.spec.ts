import { expect, test, type Locator } from '@playwright/test';
import { card, newUser, openAs, postByApi, signupByApi } from './helpers';

/** M-4 いいね、コメント、コメントの削除と数、表示名からプロフィール、投稿の削除（docs/testing/test-cases.md）。 */

const commentCount = (postCard: Locator) => postCard.locator('.card-actions .action').first();

test('M-4 いいねとコメントの数が読み込み直しても合い、投稿を消すと見つからない', async ({ browser, request }) => {
  const a = newUser('M4書いた人');
  const b = newUser('M4読む人');
  const aToken = await signupByApi(request, a);
  await signupByApi(request, b);
  // 削除後の一覧を読み終えたことを確かめるため、残す投稿を先に作っておく
  await postByApi(request, aToken, 'M4のAの残す投稿');
  const postId = await postByApi(request, aToken, 'M4のAの投稿');

  // 1. Aの投稿に、Bがいいねを付け、コメントを2件書く
  const bPage = await openAs(browser, b);
  await bPage.goto(`/posts/${postId}`);
  const post = bPage.locator('main article.card:not(.comment)');
  await expect(post.locator('.body')).toHaveText('M4のAの投稿');
  await post.getByRole('button', { name: 'いいねする 0' }).click();
  await expect(post.getByRole('button', { name: 'いいねを外す 1' })).toBeVisible();
  for (const body of ['M4のコメント1', 'M4のコメント2']) {
    await bPage.getByLabel('コメントの本文').fill(body);
    await bPage.getByRole('button', { name: 'コメントする' }).click();
    await expect(card(bPage, body)).toBeVisible();
  }

  // 2. Bがいいねを外して付け直し、読み込み直すと、いいねが付いた状態で数が1
  await post.getByRole('button', { name: 'いいねを外す 1' }).click();
  await expect(post.getByRole('button', { name: 'いいねする 0' })).toBeVisible();
  await post.getByRole('button', { name: 'いいねする 0' }).click();
  await expect(post.getByRole('button', { name: 'いいねを外す 1' })).toBeVisible();
  await bPage.reload();
  await expect(post.getByRole('button', { name: 'いいねを外す 1' })).toBeVisible();

  // 3. Bがコメントを1件削除し、詳細とタイムラインを開き直すと、どちらのコメントの数も1
  await card(bPage, 'M4のコメント1').getByRole('button', { name: '削除' }).click();
  await bPage.getByRole('dialog').getByRole('button', { name: '削除する' }).click();
  await expect(card(bPage, 'M4のコメント1')).toHaveCount(0);
  await bPage.goto(`/posts/${postId}`);
  await expect(card(bPage, 'M4のコメント2')).toBeVisible();
  await expect(card(bPage, 'M4のコメント1')).toHaveCount(0);
  await expect(commentCount(post)).toHaveText(/コメント\s*1$/);
  await bPage.goto('/');
  await expect(commentCount(card(bPage, 'M4のAの投稿'))).toHaveText(/コメント\s*1$/);

  // 4. 残ったコメントの表示名を選ぶと、Bのプロフィールが開く
  await bPage.goto(`/posts/${postId}`);
  await card(bPage, 'M4のコメント2').getByRole('link', { name: new RegExp(b.displayName) }).click();
  await expect(bPage).toHaveURL(`/users/${b.handle}`);
  await expect(bPage.locator('h1.profile-name')).toHaveText(b.displayName);

  // 5. Aが削除の確認を開いたまま、履歴を2つ戻って別の投稿の詳細へ移ると、確認が閉じる
  // 画面を読み込み直さずに移るよう、履歴は画面の中のリンクで作る
  const aPage = await openAs(browser, a);
  const aPost = aPage.locator('main article.card:not(.comment)');
  await card(aPage, 'M4のAの残す投稿').locator('.body').click();
  await expect(aPage).toHaveURL(/\/posts\/\d+$/);
  await aPage.getByRole('link', { name: '戻る' }).click();
  await card(aPage, 'M4のAの投稿').locator('.body').click();
  await expect(aPage).toHaveURL(`/posts/${postId}`);
  // URLは画面より先に変わる。投稿が2件ある一覧のボタンを押さないよう、詳細の1件に変わるのを待つ
  await expect(aPost).toHaveCount(1);
  await aPost.getByRole('button', { name: '削除' }).click();
  await expect(aPage.getByRole('dialog')).toBeVisible();
  await aPage.evaluate(() => history.go(-2));
  await expect(aPost.locator('.body')).toHaveText('M4のAの残す投稿');
  await expect(aPage.getByRole('dialog')).toHaveCount(0);
  await aPage.getByRole('link', { name: '戻る' }).click();

  // 6. Aが自分の投稿を削除すると、一覧から消え、詳細のURLを開くと見つからないと出る
  await card(aPage, 'M4のAの投稿').getByRole('button', { name: '削除' }).click();
  await aPage.getByRole('dialog').getByRole('button', { name: '削除する' }).click();
  await expect(card(aPage, 'M4のAの投稿')).toHaveCount(0);
  await aPage.reload();
  await expect(card(aPage, 'M4のAの残す投稿')).toBeVisible();
  await expect(card(aPage, 'M4のAの投稿')).toHaveCount(0);
  await aPage.goto(`/posts/${postId}`);
  await expect(aPage.getByText('この投稿は見つかりません')).toBeVisible();
});
