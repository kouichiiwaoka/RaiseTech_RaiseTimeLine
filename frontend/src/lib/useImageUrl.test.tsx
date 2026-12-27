import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useImageUrls } from './useImageUrl';

/** 画像の取得のフックだけのテスト。URLの解放と、送り直しはPostImages.test.tsxで確かめる。 */
const mocks = vi.hoisted(() => ({ authedRequest: vi.fn() }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ authedRequest: mocks.authedRequest }) }));

type Reply = { resolve: (blob: Blob) => void; reject: (err: unknown) => void };
let replies: Record<string, Reply>;
beforeEach(() => {
  replies = {};
  mocks.authedRequest.mockReset();
  mocks.authedRequest.mockImplementation((path: string) => new Promise((resolve, reject) => (replies[path] = { resolve, reject })));
  let n = 0;
  // jsdomにはURL.createObjectURLが無いため、置いてから差し替える。setupのrestoreAllMocksで戻る
  URL.createObjectURL ??= () => '';
  URL.revokeObjectURL ??= () => {};
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++n}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

const LOADING = { status: 'loading' };
const FAILED = { status: 'failed' };
const settle = (id: number, run: (reply: Reply) => void) => act(async () => run(replies[`/api/images/${id}`]));
const succeed = (id: number) => settle(id, (r) => r.resolve(new Blob(['x'])));
const fail = (id: number) => settle(id, (r) => r.reject(new Error('x')));
const requested = () => mocks.authedRequest.mock.calls.map(([path]) => path);
const start = (ids: number[]) => renderHook((props: { ids: number[] }) => useImageUrls(props.ids), { initialProps: { ids } });

describe('useImageUrls', () => {
  it('IU-1 enabledがfalseの間は、枚数分を読み込み中にして取らない', () => {
    const { result } = renderHook(() => useImageUrls([1, 2], false));
    expect(result.current).toEqual([LOADING, LOADING]);
    expect(requested()).toEqual([]);
  });

  it('IU-2 enabledを省くとすぐ取り、届いた画像と失敗した画像の状態だけを変える', async () => {
    const { result } = start([1, 2, 3]);
    expect(requested()).toEqual(['/api/images/1', '/api/images/2', '/api/images/3']);
    expect(result.current).toEqual([LOADING, LOADING, LOADING]);
    await succeed(2);
    expect(result.current).toEqual([LOADING, { status: 'ready', url: 'blob:1' }, LOADING]);
    await fail(3);
    expect(result.current).toEqual([LOADING, { status: 'ready', url: 'blob:1' }, FAILED]);
  });

  it('IU-3 画像が変わったら枚数分を読み込み中に戻し、前の画像の遅い応答を捨てる', async () => {
    const { result, rerender } = start([1, 4]);
    await succeed(1);
    rerender({ ids: [2, 3] });
    expect(result.current).toEqual([LOADING, LOADING]);
    await fail(4);
    expect(result.current).toEqual([LOADING, LOADING]);
  });

  it('IU-4 画像が無ければ何も取らない', () => {
    expect(start([]).result.current).toEqual([]);
    expect(requested()).toEqual([]);
  });
});
