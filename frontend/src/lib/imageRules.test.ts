import { afterEach, describe, expect, it, vi } from 'vitest';
import { readImageSize } from './imageRules';

/** 画像の縦横の読み取りのテスト。枚数・種類・大きさの境界は、画面と投稿のフォームのテストで確かめる。 */
const file = new File(['x'], 'a.png', { type: 'image/png' });
afterEach(() => vi.unstubAllGlobals());

describe('readImageSize', () => {
  it('IR-1 縦横を返し、展開した画像を解放する', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 30, height: 20, close })));
    expect(await readImageSize(file)).toEqual({ width: 30, height: 20 });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('IR-2 展開できないか、展開する機能が無ければnullを返す', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('x')));
    expect(await readImageSize(file)).toBeNull();
    vi.stubGlobal('createImageBitmap', undefined);
    expect(await readImageSize(file)).toBeNull();
  });
});
