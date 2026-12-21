import { expect, test, type Page } from '@playwright/test';
import { bearer, card, loginByApi, newUser, openAs, signupByApi } from './helpers';

/**
 * M-3 4枚の画像の投稿、向きの補正と撮影場所の削除、拡大表示、拡張子を変えた文字のファイル（docs/testing/test-cases.md）。
 * 画像はブラウザのcanvasで作った架空の単色のJPEGで、1枚目にだけ向きと撮影場所のEXIFを足す。
 */

const MARK = 'E2E-GPS-MARK';

/** ブラウザでw×hの単色のJPEGを作る。 */
async function jpeg(page: Page, w: number, h: number, color: string): Promise<Buffer> {
  const dataUrl = await page.evaluate(
    ([w, h, color]) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      return c.toDataURL('image/jpeg', 0.9);
    },
    [w, h, color] as const,
  );
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

/**
 * JPEGのAPP0の後ろに、向き（Orientation=6、右へ90度回す）と撮影場所（GPSの北緯の印）のEXIFを足す。
 * 撮影場所が消えたかを確かめる目印として、ImageDescriptionにMARKを入れる。
 */
function withExif(jpg: Buffer): Buffer {
  const tiff = Buffer.alloc(82);
  tiff.write('MM', 0, 'ascii');
  tiff.writeUInt16BE(0x2a, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(3, 8); // IFD0の項目の数
  const entry = (at: number, tag: number, type: number, count: number, value: number, short = false) => {
    tiff.writeUInt16BE(tag, at);
    tiff.writeUInt16BE(type, at + 2);
    tiff.writeUInt32BE(count, at + 4);
    if (short) tiff.writeUInt16BE(value, at + 8);
    else tiff.writeUInt32BE(value, at + 8);
  };
  entry(10, 0x010e, 2, MARK.length + 1, 50); // ImageDescription
  entry(22, 0x0112, 3, 1, 6, true); // Orientation
  entry(34, 0x8825, 4, 1, 64); // GPSInfoへの位置
  tiff.writeUInt32BE(0, 46); // 次のIFDは無い
  tiff.write(MARK, 50, 'ascii');
  tiff.writeUInt16BE(1, 64); // GPS IFDの項目の数
  tiff.writeUInt16BE(0x0001, 66); // GPSLatitudeRef
  tiff.writeUInt16BE(2, 68);
  tiff.writeUInt32BE(2, 70);
  tiff.write('N', 74, 'ascii');
  tiff.writeUInt32BE(0, 78);

  const header = Buffer.from('Exif\0\0', 'ascii');
  const app1 = Buffer.alloc(4);
  app1.writeUInt16BE(0xffe1, 0);
  app1.writeUInt16BE(2 + header.length + tiff.length, 2);
  // SOI(2バイト)の次がAPP0(FFE0)なら、その後ろに入れる
  const app0End = jpg.readUInt16BE(2) === 0xffe0 ? 4 + jpg.readUInt16BE(4) : 2;
  return Buffer.concat([jpg.subarray(0, app0End), app1, header, tiff, jpg.subarray(app0End)]);
}

test('M-3 4枚の画像を選んだ順・正しい向きで投稿し、拡大して行き来でき、偽の画像は断られる', async ({ browser, request }) => {
  const user = newUser('M3');
  await signupByApi(request, user);
  const page = await openAs(browser, user);

  // 1. 向きと撮影場所の情報を持つ写真を含む4枚を選んで投稿する。1枚目は60×30で、右へ90度回すと30×60になる
  const files = [
    { name: 'photo1.jpg', mimeType: 'image/jpeg', buffer: withExif(await jpeg(page, 60, 30, '#c33')) },
    { name: 'photo2.jpg', mimeType: 'image/jpeg', buffer: await jpeg(page, 40, 40, '#3c3') },
    { name: 'photo3.jpg', mimeType: 'image/jpeg', buffer: await jpeg(page, 50, 20, '#33c') },
    { name: 'photo4.jpg', mimeType: 'image/jpeg', buffer: await jpeg(page, 20, 50, '#cc3') },
  ];
  expect(files[0].buffer.includes(MARK)).toBe(true);
  await page.getByTestId('post-images').setInputFiles(files);
  await page.getByLabel('投稿の本文').fill('M3の画像の投稿');
  const created = page.waitForResponse((r) => r.url().endsWith('/api/posts') && r.request().method() === 'POST');
  await page.getByRole('button', { name: '投稿する' }).click();
  const post = await (await created).json();
  expect(post.images).toHaveLength(4);

  // 投稿カードに、選んだ順に、正しい向きで出る（表示した画像の実際の縦横で比べる）
  const images = card(page, 'M3の画像の投稿').locator('.post-image img');
  await expect(images).toHaveCount(4);
  await expect
    .poll(() => images.evaluateAll((els) => (els as HTMLImageElement[]).map((i) => (i.complete ? [i.naturalWidth, i.naturalHeight] : null))))
    .toEqual([
      [30, 60],
      [40, 40],
      [50, 20],
      [20, 50],
    ]);

  // 配信された1枚目には、EXIF（撮影場所の目印を含む）が残っていない
  const token = await loginByApi(request, user);
  const served = await (await request.get(`/api/images/${post.images[0].id}`, { headers: bearer(token) })).body();
  expect(served.includes(MARK)).toBe(false);
  expect(served.includes(Buffer.from('Exif\0\0', 'ascii'))).toBe(false);

  // 2. 画像を選んで拡大し、前後へ移ると、4枚を行き来できる
  await images.first().click();
  const viewer = page.getByRole('dialog', { name: '画像の拡大' });
  await expect(viewer).toContainText('1/4');
  for (const n of [2, 3, 4]) {
    await viewer.getByRole('button', { name: '次へ' }).click();
    await expect(viewer).toContainText(`${n}/4`);
  }
  await expect(viewer.getByRole('button', { name: '次へ' })).toBeDisabled();
  await viewer.getByRole('button', { name: '前へ' }).click();
  await expect(viewer).toContainText('3/4');
  await viewer.getByRole('button', { name: '閉じる' }).click();
  await expect(viewer).toHaveCount(0);

  // 3. 文字のファイルの拡張子を.jpgに変え、本文を付けて投稿すると、理由が出て投稿が増えない
  const countPosts = async () => (await (await request.get(`/api/users/${user.handle}/posts`, { headers: bearer(token) })).json()).items.length;
  expect(await countPosts()).toBe(1);
  await page.getByTestId('post-images').setInputFiles({ name: 'note.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('これは画像ではない文字のファイル') });
  await page.getByLabel('投稿の本文').fill('M3の偽の画像の投稿');
  const rejected = page.waitForResponse((r) => r.url().endsWith('/api/posts') && r.request().method() === 'POST');
  await page.getByRole('button', { name: '投稿する' }).click();
  expect((await rejected).status()).toBe(400);
  await expect(page.locator('#post-error')).not.toBeEmpty();
  await expect(card(page, 'M3の偽の画像の投稿')).toHaveCount(0);
  expect(await countPosts()).toBe(1);
});
