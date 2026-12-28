import { expect, test, type Page } from '@playwright/test';
import { card, fillLogin, newUser, postByApi, signupByApi } from './helpers';

/**
 * M-2 新しい投稿の案内と、読んでいる位置の保持（docs/testing/test-cases.md）。
 * 60秒ごとの確かめは、Aのページの時計（page.clock）を進めて起こす。
 */

/** 画面の一番上に見えている投稿の本文と、画面の上端からの位置。 */
const topVisible = (page: Page) =>
  page.evaluate(() => {
    const cards = [...document.querySelectorAll<HTMLElement>('main article.card')];
    const first = cards.find((c) => c.getBoundingClientRect().bottom > 0);
    return first ? { body: first.querySelector('.body')?.textContent ?? '', top: Math.round(first.getBoundingClientRect().top) } : null;
  });

test('M-2 下へスクロールしたまま新しい投稿の案内が出て、選ぶと先頭に出る', async ({ browser, request }) => {
  const a = newUser('M2読む人');
  const b = newUser('M2書く人');
  await signupByApi(request, a);
  const bToken = await signupByApi(request, b);
  // 前提：投稿が20件以上ある
  for (let i = 1; i <= 20; i += 1) await postByApi(request, bToken, `M2の前提の投稿${i}`);

  const aPage = await (await browser.newContext()).newPage();
  await aPage.clock.install();
  await aPage.goto('/login');
  await fillLogin(aPage, a);
  await expect(card(aPage, 'M2の前提の投稿20')).toBeVisible();

  // 1. Aが下へスクロールし、画面の一番上に見える投稿を控える
  await aPage.mouse.wheel(0, 1200);
  await expect.poll(() => aPage.evaluate(() => window.scrollY)).toBeGreaterThan(600);
  const before = await topVisible(aPage);
  expect(before?.body).toMatch(/^M2の前提の投稿/);
  expect(before?.body).not.toBe('M2の前提の投稿20');

  // 2. Bが投稿すると、Bの画面では先頭に出る
  const bPage = await (await browser.newContext()).newPage();
  await bPage.goto('/login');
  await fillLogin(bPage, b);
  await bPage.getByLabel('投稿の本文').fill('M2の新しい投稿');
  await bPage.getByRole('button', { name: '投稿する' }).click();
  await expect(bPage.locator('main article.card .body').first()).toHaveText('M2の新しい投稿');

  // 3. Aの画面を前面に出したまま60秒待つと案内が出て、一番上に見える投稿は控えたものと同じ
  await aPage.bringToFront();
  await aPage.clock.fastForward(59_000);
  await expect(aPage.getByRole('button', { name: '新しい投稿があります' }), '60秒より前には出ない').toHaveCount(0);
  await aPage.clock.fastForward(1_000);
  await expect(aPage.getByRole('button', { name: '新しい投稿があります' })).toBeAttached();
  expect(await topVisible(aPage)).toEqual(before);
  await expect(card(aPage, 'M2の新しい投稿')).toHaveCount(0);

  // 4. 案内を選ぶと、Bの投稿が先頭に出る
  await aPage.getByRole('button', { name: '新しい投稿があります' }).click();
  await expect(aPage.locator('main article.card .body').first()).toHaveText('M2の新しい投稿');
  await expect(aPage.getByRole('button', { name: '新しい投稿があります' })).toHaveCount(0);

  // 5. Bが投稿した後にAが投稿する。60秒待つと、Aの投稿より前のBの投稿も案内し、選ぶと両方が出る
  await postByApi(request, bToken, 'M2の間の投稿');
  await aPage.getByLabel('投稿の本文').fill('M2の自分の投稿');
  await aPage.getByRole('button', { name: '投稿する' }).click();
  await expect(aPage.locator('main article.card .body').first()).toHaveText('M2の自分の投稿');
  await expect(card(aPage, 'M2の間の投稿')).toHaveCount(0);
  await aPage.clock.fastForward(60_000);
  await aPage.getByRole('button', { name: '新しい投稿があります' }).click();
  await expect(card(aPage, 'M2の間の投稿')).toBeVisible();
  expect((await aPage.locator('main article.card .body').allTextContents()).slice(0, 3)).toEqual([
    'M2の自分の投稿',
    'M2の間の投稿',
    'M2の新しい投稿',
  ]);
});
