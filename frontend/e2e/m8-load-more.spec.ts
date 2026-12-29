import { expect, test, type Locator, type Page } from '@playwright/test';
import { commentByApi, followByApi, loginByApi, newUser, openAs, postByApi, signupByApi } from './helpers';

/** M-8 一覧の続きの読み込み（docs/testing/test-cases.md）。どの一覧も20件ずつ読む。 */

const numbered = (label: string, from: number, to: number) => {
  const step = from <= to ? 1 : -1;
  return Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => `${label}${String(from + i * step).padStart(2, '0')}`);
};

/** 最初は20件だけ出ていて、下へ動かすたびに続きが足され、count件以上になるまで読む。 */
async function readTo(page: Page, rows: Locator, count: number): Promise<void> {
  await expect(rows).toHaveCount(20);
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await rows.count()).toBeGreaterThanOrEqual(count);
  }).toPass({ timeout: 30_000 });
}

test('M-8 投稿、コメント、ユーザーの一覧を、重複も抜けも無く最後まで読める', async ({ browser, request }) => {
  const a = newUser('M8読む人');
  const b = newUser('M8書く人');
  const aToken = await signupByApi(request, a);
  await signupByApi(request, b);
  await followByApi(request, aToken, b.handle);
  // 検索でほかのテストのユーザーが混ざらないよう、このテストだけの文字で始める
  const prefix = `m8${Date.now().toString(36).slice(-6)}`;
  const fans = numbered(`${prefix}_`, 1, 21);
  for (const handle of fans) {
    const token = await signupByApi(request, { ...newUser('M8フォロワー'), email: `${handle}@example.com`, handle });
    await followByApi(request, token, b.handle);
  }
  // アクセストークンの期限が5秒のため、まとめて作る前に取り直す
  const postToken = await loginByApi(request, b);
  let lastPost = 0;
  for (const body of numbered('M8の投稿', 1, 45)) lastPost = await postByApi(request, postToken, body);
  const commentToken = await loginByApi(request, b);
  for (const body of numbered('M8のコメント', 1, 21)) await commentByApi(request, commentToken, lastPost, body);
  const newestFirst = numbered('M8の投稿', 45, 1);

  const page = await openAs(browser, a);
  const bodies = page.locator('main article.card .body');

  // 1. 全員のタイムライン。ほかのテストの投稿が下に続くため、先頭の45件を比べる
  await readTo(page, bodies, 45);
  expect((await bodies.allTextContents()).slice(0, 45)).toEqual(newestFirst);
  const links = await page.locator('main a.body-link').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  expect(new Set(links).size, '同じ投稿が2回出ない').toBe(links.length);

  // 2. フォロー中のタイムラインと、プロフィールの投稿
  for (const path of ['/?tab=following', `/users/${b.handle}`]) {
    await page.goto(path);
    await readTo(page, bodies, 45);
    await expect(bodies, path).toHaveText(newestFirst);
  }

  // 3. コメントは古い順
  await page.goto(`/posts/${lastPost}`);
  const comments = page.locator('article.comment');
  await readTo(page, comments, 21);
  await expect(comments.locator('.body')).toHaveText(numbered('M8のコメント', 1, 21));

  // 4. 検索の結果はユーザーIDの順、フォロワーは新しい順（Aが最初にフォローしたため、最後に出る）
  const handles = page.locator('article.user-row .user-line .muted');
  await page.goto(`/search?q=${prefix}`);
  await readTo(page, handles, 21);
  await expect(handles).toHaveText(fans.map((h) => `@${h}`));
  await page.goto(`/users/${b.handle}/followers`);
  await readTo(page, handles, 22);
  await expect(handles).toHaveText([...[...fans].reverse(), a.handle].map((h) => `@${h}`));
});
