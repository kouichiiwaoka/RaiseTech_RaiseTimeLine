import { describe, expect, it, vi } from 'vitest';
import { ApiError, request, type RequestOptions } from './client';

/** APIへの要求の共通部分のテスト。 */
const reply = (res: Response) => vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res);
const failure = (options: RequestOptions) => request('/api/x', options).catch((err: unknown) => err);
function form(image?: File) {
  const data = new FormData();
  data.append('body', '本文');
  if (image) data.append('images', image);
  return data;
}

describe('request', () => {
  it('AP-5 本文はJSONで、トークンはBearerで、Cookieは同じオリジンにだけ送る', async () => {
    const fetch = reply(new Response(null, { status: 204 }));
    await request('/api/x', { method: 'POST', body: { a: 1 }, token: 't' });
    expect(fetch.mock.calls).toEqual([
      ['/api/x', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' }, body: '{"a":1}', credentials: 'same-origin', signal: expect.any(AbortSignal) }],
    ]);
  });

  it('AP-5 本文とトークンが無ければ、それぞれのヘッダーを付けない', async () => {
    const fetch = reply(new Response(null, { status: 204 }));
    await request('/api/x', { method: 'GET', token: null });
    expect(fetch.mock.calls).toEqual([
      ['/api/x', { method: 'GET', headers: {}, body: undefined, credentials: 'same-origin', signal: expect.any(AbortSignal) }],
    ]);
  });

  it.each<[string, number, RequestOptions]>([
    ['JSON', 30_000, { method: 'POST', body: { a: 1 } }],
    ['本文だけの投稿', 30_000, { method: 'POST', body: form() }],
    ['画像のある投稿', 300_000, { method: 'POST', body: form(new File(['x'], 'a.png')) }],
    ['画像の取得', 300_000, { method: 'GET', responseType: 'blob' }],
  ])('AP-7 %sは、応答が無ければ%iミリ秒で打ち切り、通信の失敗として扱う', async (_, ms, options) => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      (_path, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))),
    );
    const pending = failure(options);
    limit.abort();
    expect(await pending).toMatchObject({ status: 0, message: '通信できませんでした' });
    expect(timeout.mock.calls).toEqual([[ms]]);
  });

  it('AP-8 成功の応答の本文がJSONとして読めなければ、通信の失敗として扱う', async () => {
    reply(new Response('{"a":', { status: 200 }));
    const err = await failure({ method: 'GET' });
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 0, message: '通信できませんでした' });
  });

  it('AP-6 通信できなければ、状態0の誤りにする', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const err = await failure({ method: 'GET' });
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 0, message: '通信できませんでした', errors: [] });
  });

  it('AP-2 誤りの本文がJSONでなければ、文言と項目を空にする', async () => {
    reply(new Response('<html>', { status: 502 }));
    expect(await failure({ method: 'GET' })).toMatchObject({ status: 502, message: '', errors: [] });
  });

  it('AP-1 画像の本文を読み取れなければ、通信の失敗として扱う', async () => {
    const res = new Response('bytes');
    vi.spyOn(res, 'blob').mockRejectedValueOnce(new TypeError('読み取りの失敗'));
    reply(res);
    const err = await failure({ method: 'GET', responseType: 'blob' });
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 0, message: '通信できませんでした', errors: [] });
  });

  it.each([{ message: 5, errors: 'x' }, {}, null])('AP-2 誤りの本文が決めた形でなければ（%j）、文言と項目を空にする', async (body) => {
    reply(new Response(JSON.stringify(body), { status: 409 }));
    expect(await failure({ method: 'POST' })).toMatchObject({ status: 409, message: '', errors: [] });
  });
});
