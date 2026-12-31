import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { bearer, card, commentByApi, fillLogin, followByApi, loginByApi, postByApi, signupByApi, type TestUser } from '../e2e/helpers';

/**
 * ルートREADMEに載せる画像4枚と動画1本を、本物の画面・API・DBで撮る（playwright.readme.config.ts）。
 * 利用者、文章、画像はすべて架空のもの。画像はブラウザのcanvasで描く。
 */

const OUT = `${process.env.E2E_TMP_DIR}/readme-media`;

const user = (handle: string, displayName: string): TestUser => ({
  email: `${handle}@example.com`,
  password: 'readme-pass-1234',
  handle,
  displayName,
});
const hanako = user('hanako', '山田花子');
const taro = user('taro', '佐藤太郎');
const misaki = user('misaki', '鈴木美咲');
const kenta = user('kenta', '高橋健太');

type Scene = 'sea' | 'mountain' | 'night';

/** 架空の風景を描いたJPEGを作る。 */
async function scenery(page: Page, scene: Scene): Promise<Buffer> {
  const dataUrl = await page.evaluate((scene) => {
    const [w, h] = [1200, 900];
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    const colors = {
      sea: ['#ff9e6d', '#ffe3b0', '#fff4d6', '#2f6f8f', '#1d4a66'],
      mountain: ['#6db3f2', '#dff1ff', '#fffbe6', '#6f9f7a', '#3d6b4f'],
      night: ['#0b1437', '#3a3f7a', '#f6f1c9', '#1c2350', '#0a0f2a'],
    }[scene];
    const sky = g.createLinearGradient(0, 0, 0, h * 0.7);
    sky.addColorStop(0, colors[0]);
    sky.addColorStop(1, colors[1]);
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    if (scene === 'night') {
      g.fillStyle = '#ffffff';
      for (let i = 0; i < 120; i += 1) g.fillRect((i * 397) % w, (i * 211) % (h * 0.55), 3, 3);
    }
    g.fillStyle = colors[2];
    g.beginPath();
    g.arc(w * 0.68, h * 0.3, 80, 0, Math.PI * 2);
    g.fill();
    const ridge = (base: number, height: number, step: number, color: string) => {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w; x += 10) g.lineTo(x, base - Math.abs(Math.sin(x / step)) * height);
      g.lineTo(w, h);
      g.fill();
    };
    if (scene === 'sea') {
      g.fillStyle = colors[3];
      g.fillRect(0, h * 0.6, w, h * 0.4);
      g.fillStyle = 'rgba(255, 244, 214, 0.5)';
      for (let i = 0; i < 14; i += 1) g.fillRect(w * 0.68 - 90 + (i % 3) * 14, h * 0.62 + i * 22, 180 - i * 8, 5);
      ridge(h * 0.98, 40, 190, colors[4]);
    } else {
      ridge(h * 0.72, 300, 230, colors[3]);
      ridge(h * 0.9, 190, 150, colors[4]);
    }
    return c.toDataURL('image/jpeg', 0.9);
  }, scene);
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'image/jpeg', buffer });

/** 画像付きの投稿をAPIで作る。 */
async function postWithImages(request: APIRequestContext, token: string, body: string, images: Buffer[]): Promise<number> {
  const form = new FormData();
  form.append('body', body);
  images.forEach((b, i) => form.append('images', new File([new Uint8Array(b)], `photo${i + 1}.jpg`, { type: 'image/jpeg' })));
  const res = await request.post('/api/posts', { headers: bearer(token), multipart: form });
  expect(res.status(), `投稿 ${body}`).toBe(201);
  return (await res.json()).id as number;
}

/** 4人の利用者と、投稿・いいね・コメント・フォローを用意し、詳細を撮る投稿のidを返す。 */
async function seed(request: APIRequestContext, page: Page): Promise<number> {
  const bios: [TestUser, string][] = [
    [hanako, 'Webアプリを勉強中です。休みの日は海辺を散歩しています。'],
    [taro, 'Javaを勉強中です。山と珈琲が好きです。'],
    [misaki, 'デザインとReactを学んでいます。'],
    [kenta, 'AWSの構成を考えるのが好きです。'],
  ];
  for (const [u, bio] of bios) {
    const token = await signupByApi(request, u);
    const res = await request.put('/api/users/me', { headers: bearer(token), data: { displayName: u.displayName, bio } });
    expect(res.ok(), `自己紹介 ${u.handle}`).toBe(true);
  }
  // アクセストークンの期限が5秒のため、利用者が替わるたびに取り直す
  const as = (u: TestUser) => loginByApi(request, u);
  const like = async (u: TestUser, id: number) => {
    const res = await request.put(`/api/posts/${id}/like`, { headers: bearer(await as(u)) });
    expect(res.ok(), `いいね ${u.handle}`).toBe(true);
  };

  await postByApi(request, await as(hanako), '今日からSpring Bootの勉強を始めました。まずはAPIを1本動かすところまで。');
  await postByApi(request, await as(kenta), 'Terraformで作って、使い終わったら消す。この流れに慣れてきました。');
  const mountain = await postWithImages(request, await as(taro), '朝いちばんの山。空気が澄んでいて、遠くの尾根まで見えました。', [
    await scenery(page, 'mountain'),
    await scenery(page, 'night'),
  ]);
  const react = await postByApi(request, await as(misaki), 'Reactの状態の持ち方、少しずつ分かってきました。\n部品を小さく分けると読みやすいですね。');
  const sea = await postWithImages(request, await as(hanako), '夕方の海まで散歩。波の音を聞きながら、次に作る画面を考えていました。', [await scenery(page, 'sea')]);

  for (const u of [hanako, misaki, kenta]) await like(u, mountain);
  // 動画で山田花子がいいねするため、先に付けておかない
  for (const u of [taro, kenta]) await like(u, react);
  for (const u of [hanako, taro, misaki, kenta]) await like(u, sea);
  await commentByApi(request, await as(misaki), mountain, 'きれいですね。何時ごろに登ったんですか？');
  await commentByApi(request, await as(taro), sea, '夕焼けの色がいいですね。');
  await commentByApi(request, await as(misaki), sea, '次の画面、楽しみにしています！');
  await commentByApi(request, await as(hanako), sea, 'ありがとうございます。検索の画面を作る予定です。');

  await followByApi(request, await as(hanako), taro.handle);
  await followByApi(request, await as(hanako), kenta.handle);
  for (const u of [taro, misaki, kenta]) await followByApi(request, await as(u), hanako.handle);
  return sea;
}

/** ログインした状態のブラウザを開く。録画にログインの入力を残さないよう、ログインは別のコンテキストで済ませる。 */
async function openLoggedIn(browser: Browser, u: TestUser, options: Parameters<Browser['newContext']>[0]): Promise<[BrowserContext, Page]> {
  const login = await browser.newContext();
  const loginPage = await login.newPage();
  await loginPage.goto('/login');
  await fillLogin(loginPage, u);
  await expect(loginPage.getByRole('heading', { name: 'タイムライン' })).toBeAttached();
  const storageState = await login.storageState();
  await login.close();
  const context = await browser.newContext({ ...options, storageState });
  return [context, await context.newPage()];
}

/** 見えている投稿の画像が、すべて表示し終わるのを待つ。 */
async function imagesReady(page: Page, count: number): Promise<void> {
  const images = page.locator('.post-image img');
  await expect(images).toHaveCount(count);
  await expect.poll(() => images.evaluateAll((els) => (els as HTMLImageElement[]).every((i) => i.complete && i.naturalWidth > 0))).toBe(true);
}

/** 録画に映らないカーソルの代わりに、丸い目印を重ねる。押したときは輪を広げる。撮影のときだけ使う。 */
function showPointer(): void {
  document.addEventListener('DOMContentLoaded', () => {
    const dot = document.createElement('div');
    dot.style.cssText =
      'position:fixed;left:-50px;top:-50px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(230,60,60,.55);border:2px solid #fff;box-shadow:0 0 4px rgba(0,0,0,.4);z-index:99999;pointer-events:none';
    document.documentElement.append(dot);
    addEventListener(
      'mousemove',
      (e) => {
        dot.style.left = `${e.clientX}px`;
        dot.style.top = `${e.clientY}px`;
      },
      true,
    );
    addEventListener(
      'mousedown',
      () => dot.animate([{ transform: 'scale(1)' }, { transform: 'scale(2.2)', opacity: 0.4 }, { transform: 'scale(1)' }], { duration: 450 }),
      true,
    );
  });
}

/** 目印を対象まで動かしてから押す。 */
async function tap(page: Page, target: Locator, pause = 1200): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 30 });
  await page.waitForTimeout(350);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(pause);
}

test('READMEの画像と動画を撮る', async ({ browser, request, page }) => {
  await page.goto('/login');
  const seaId = await seed(request, page);

  // 画像：パソコンの幅
  const [desktop, d] = await openLoggedIn(browser, hanako, { viewport: { width: 720, height: 1080 }, deviceScaleFactor: 2 });
  await d.goto('/');
  await imagesReady(d, 3);
  await d.screenshot({ path: `${OUT}/timeline.png` });
  await d.goto(`/posts/${seaId}`);
  await imagesReady(d, 1);
  await expect(card(d, '検索の画面を作る予定です')).toBeVisible();
  await d.screenshot({ path: `${OUT}/post-detail.png` });
  await d.goto(`/users/${hanako.handle}`);
  await imagesReady(d, 1);
  await d.screenshot({ path: `${OUT}/profile.png` });
  await desktop.close();

  // 画像：スマートフォンの幅
  const [mobile, m] = await openLoggedIn(browser, hanako, { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
  await m.goto('/');
  await imagesReady(m, 3);
  await m.screenshot({ path: `${OUT}/timeline-mobile.png` });
  await mobile.close();

  // 動画：投稿、拡大、いいね、コメント、検索、フォロー
  const size = { width: 960, height: 720 };
  const photos = [file('sea.jpg', await scenery(page, 'sea')), file('mountain.jpg', await scenery(page, 'mountain'))];
  const [recording, v] = await openLoggedIn(browser, hanako, { viewport: size, recordVideo: { dir: `${OUT}/raw`, size } });
  await v.addInitScript(showPointer);
  await v.goto('/');
  // 画面が低く、下の投稿の画像は近づくまで読まないため、先頭の1枚だけを待つ
  await imagesReady(v, 1);
  await v.mouse.move(480, 400);
  await v.waitForTimeout(1500);

  const body = '週末に撮った2枚です。海も山も楽しめました。';
  await tap(v, v.getByLabel('投稿の本文'), 400);
  await v.getByLabel('投稿の本文').pressSequentially(body, { delay: 70 });
  const chooser = v.waitForEvent('filechooser');
  await tap(v, v.getByRole('button', { name: '画像を追加' }), 0);
  await (await chooser).setFiles(photos);
  await expect(v.getByRole('list', { name: '選んだ画像' }).getByRole('listitem')).toHaveCount(2);
  await v.waitForTimeout(1200);
  await tap(v, v.getByRole('button', { name: '投稿する' }));
  const posted = card(v, body);
  await expect(posted.locator('.post-image img')).toHaveCount(2);
  await v.waitForTimeout(1200);

  await tap(v, posted.locator('.post-image').first(), 1500);
  const viewer = v.getByRole('dialog', { name: '画像の拡大' });
  await tap(v, viewer.getByRole('button', { name: '次へ' }), 1500);
  await tap(v, viewer.getByRole('button', { name: '閉じる' }), 800);

  const misakiPost = card(v, '少しずつ分かってきました');
  await misakiPost.scrollIntoViewIfNeeded();
  await tap(v, misakiPost.getByRole('button', { name: /いいねする/ }), 1200);
  await expect(misakiPost.getByRole('button', { name: 'いいねを外す 3' })).toBeVisible();

  await tap(v, misakiPost.locator('.body'), 1200);
  await tap(v, v.getByLabel('コメントの本文'), 400);
  await v.getByLabel('コメントの本文').pressSequentially('分け方、参考になります！', { delay: 80 });
  await tap(v, v.getByRole('button', { name: 'コメントする' }));
  await expect(card(v, '参考になります')).toBeVisible();
  await v.waitForTimeout(1000);

  await tap(v, v.getByRole('link', { name: 'ユーザーを探す' }));
  await tap(v, v.getByLabel('ユーザーID'), 300);
  await v.getByLabel('ユーザーID').pressSequentially('mis', { delay: 180 });
  await tap(v, v.getByRole('button', { name: '検索' }));
  await tap(v, v.getByRole('button', { name: `${misaki.displayName}をフォローする` }), 1500);
  await tap(v, v.locator('article.user-row', { hasText: '@misaki' }).getByRole('link').first(), 2500);
  await expect(v).toHaveURL('/users/misaki');
  await recording.close();
  await v.video()!.saveAs(`${OUT}/demo.webm`);
});
