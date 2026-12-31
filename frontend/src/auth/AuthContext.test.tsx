import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AuthResponse } from '../api/auth';
import { ApiError } from '../api/client';
import { deferred, FAIL, mockFetch, ok, SIGNED_IN, type Reply } from '../test/harness';
import { AuthProvider, useAuth } from './AuthContext';

/** ログインの状態だけのテスト。401の後の送り直しの、起きにくい順番を確かめる。 */
const UNAUTHORIZED: Reply = { status: 401, body: { message: 'ログインしてください', errors: [] } };

async function signedIn(routes: Record<string, Reply[]>, refresh: Reply) {
  const calls = mockFetch({ 'POST /api/auth/refresh': [SIGNED_IN, refresh], ...routes });
  const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.status).toBe('signedIn'));
  const send = () => result.current.authedRequest('/api/x', { method: 'GET' }).catch((err: unknown) => err);
  const sent = () => calls.filter((c) => c.key === 'GET /api/x').length;
  return { result, send, sent, calls };
}

describe('authedRequest', () => {
  it('AU-1 作り直したトークンでも401なら、期限切れとしてログアウトする', async () => {
    const { result, send, sent } = await signedIn({ 'GET /api/x': [UNAUTHORIZED, UNAUTHORIZED] }, SIGNED_IN);
    let err: unknown;
    await act(async () => void (err = await send()));
    expect(err).toMatchObject({ status: 401, message: 'ログインしてください' });
    expect(sent()).toBe(2);
    expect(result.current).toMatchObject({ status: 'signedOut', expired: true, user: null, token: null });
  });

  it('AU-2 送り直しの失敗が401でなければ、ログインを失わない', async () => {
    const { result, send } = await signedIn({ 'GET /api/x': [UNAUTHORIZED, FAIL] }, SIGNED_IN);
    let err: unknown;
    await act(async () => void (err = await send()));
    expect(err).toMatchObject({ status: 500 });
    expect(result.current).toMatchObject({ status: 'signedIn', expired: false });
  });

  it.each([
    { name: '成功', reply: SIGNED_IN, message: 'ログアウトしました' },
    { name: '401', reply: UNAUTHORIZED, message: 'ログインしてください' },
  ])('AU-3 トークンの作り直しを待つ間にログアウトしたら、作り直しが$nameでも送り直さず、期限切れにもしない', async ({ reply, message }) => {
    const wait = deferred();
    const { result, send, sent, calls } = await signedIn(
      { 'GET /api/x': [UNAUTHORIZED], 'POST /api/auth/logout': [ok()] },
      { ...(reply as object), wait: wait.wait } as Reply,
    );
    let pending!: Promise<unknown>;
    act(() => void (pending = send()));
    await waitFor(() => expect(calls.filter((c) => c.key === 'POST /api/auth/refresh')).toHaveLength(2));
    await act(() => result.current.signOut());
    let err: unknown;
    await act(async () => {
      wait.release();
      err = await pending;
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401, message });
    expect(sent()).toBe(1);
    expect(result.current).toMatchObject({ status: 'signedOut', expired: false, signedOutByUser: true, token: null });
  });
});

describe('ログインした人が変わったとき', () => {
  const TARO = { accessToken: 'b1', tokenType: 'Bearer', expiresIn: 300, user: { id: 2, email: 'taro@example.com', handle: 'taro', displayName: '太郎' } };
  const refreshes = (calls: { key: string }[]) => calls.filter((c) => c.key === 'POST /api/auth/refresh').length;

  it('AU-7 別のタブで別の人がログインしていたら、同時の要求をどれも送り直さず、知らせてログアウトする', async () => {
    const { result, send, sent, calls } = await signedIn({ 'GET /api/x': [UNAUTHORIZED, UNAUTHORIZED] }, ok(TARO));
    let errs: unknown[] = [];
    await act(async () => void (errs = await Promise.all([send(), send()])));
    for (const err of errs) expect(err).toMatchObject({ status: 401 });
    expect(sent()).toBe(2);
    expect(refreshes(calls)).toBe(2);
    expect(result.current).toMatchObject({ status: 'signedOut', replaced: true, expired: false, user: null, token: null });

    act(() => result.current.signIn(TARO));
    expect(result.current).toMatchObject({ status: 'signedIn', replaced: false });
  });

  it('AU-8 作り直しを待つ間に同じタブで別の人がログインしたら、遅れた結果で前の人に戻さず、送り直さない', async () => {
    const wait = deferred();
    const { result, send, sent, calls } = await signedIn(
      { 'GET /api/x': [UNAUTHORIZED], 'POST /api/auth/logout': [ok()] },
      { ...(SIGNED_IN as object), wait: wait.wait } as Reply,
    );
    let pending!: Promise<unknown>;
    act(() => void (pending = send()));
    await waitFor(() => expect(refreshes(calls)).toBe(2));
    await act(() => result.current.signOut());
    act(() => result.current.signIn(TARO));
    await act(async () => {
      wait.release();
      await pending;
    });
    expect(sent()).toBe(1);
    expect(result.current).toMatchObject({ status: 'signedIn', token: 'b1', user: TARO.user });
  });

  it('AU-9 前の人の要求の401が、別の人のログインの後に届いても、作り直さずログインを残す', async () => {
    const wait = deferred();
    const { result, send, calls } = await signedIn(
      { 'GET /api/x': [{ ...(UNAUTHORIZED as object), wait: wait.wait } as Reply], 'POST /api/auth/logout': [ok()] },
      ok(TARO),
    );
    const pending = send();
    await act(() => result.current.signOut());
    act(() => result.current.signIn(TARO));
    let err: unknown;
    await act(async () => {
      wait.release();
      err = await pending;
    });
    expect(err).toMatchObject({ status: 401 });
    expect(refreshes(calls)).toBe(1);
    expect(result.current).toMatchObject({ status: 'signedIn', token: 'b1' });
  });

  it('AU-10 前の人の作り直しが終わる前にログインした人の要求は、その結果を使わず、自分で作り直す', async () => {
    const wait = deferred();
    const calls = mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN, { ...(SIGNED_IN as object), wait: wait.wait } as Reply, ok({ ...TARO, accessToken: 'b2' })],
      'GET /api/x': [UNAUTHORIZED, UNAUTHORIZED, ok({ done: true })],
      'POST /api/auth/logout': [ok()],
    });
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    const send = () => result.current.authedRequest('/api/x', { method: 'GET' }).catch((err: unknown) => err);
    const old = send();
    await waitFor(() => expect(refreshes(calls)).toBe(2));
    await act(() => result.current.signOut());
    act(() => result.current.signIn(TARO));
    let res: unknown;
    await act(async () => void (res = await send()));
    expect(res).toEqual({ done: true });
    await act(async () => {
      wait.release();
      await old;
    });
    expect(result.current).toMatchObject({ status: 'signedIn', token: 'b2', user: TARO.user });
  });

  it('AU-11 送り直しの401が、別の人のログインの後に届いても、ログインを残す', async () => {
    const wait = deferred();
    const { result, send, sent } = await signedIn(
      { 'GET /api/x': [UNAUTHORIZED, { ...(UNAUTHORIZED as object), wait: wait.wait } as Reply], 'POST /api/auth/logout': [ok()] },
      SIGNED_IN,
    );
    let pending!: Promise<unknown>;
    act(() => void (pending = send()));
    await waitFor(() => expect(sent()).toBe(2));
    await act(() => result.current.signOut());
    act(() => result.current.signIn(TARO));
    await act(async () => {
      wait.release();
      await pending;
    });
    expect(result.current).toMatchObject({ status: 'signedIn', token: 'b1' });
  });
});

describe('遅れて届いた結果', () => {
  const TARO = { accessToken: 'b1', tokenType: 'Bearer', expiresIn: 300, user: { id: 2, email: 'taro@example.com', handle: 'taro', displayName: '太郎' } };
  const count = (calls: { key: string }[], key: string) => calls.filter((c) => c.key === key).length;

  it('AU-12 前の人の作り直しが先に終わっても、今の人の作り直しは1本のまま共用する', async () => {
    const old = deferred();
    const own = deferred();
    const calls = mockFetch({
      'POST /api/auth/refresh': [
        SIGNED_IN,
        { ...(SIGNED_IN as object), wait: old.wait } as Reply,
        { ...(ok({ ...TARO, accessToken: 'b2' }) as object), wait: own.wait } as Reply,
      ],
      'GET /api/x': [UNAUTHORIZED, UNAUTHORIZED, UNAUTHORIZED, ok(1), ok(2)],
      'POST /api/auth/logout': [ok()],
    });
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    const send = () => result.current.authedRequest('/api/x', { method: 'GET' }).catch((err: unknown) => err);
    const before = send();
    await waitFor(() => expect(count(calls, 'POST /api/auth/refresh')).toBe(2));
    await act(() => result.current.signOut());
    act(() => result.current.signIn(TARO));
    const first = send();
    await waitFor(() => expect(count(calls, 'POST /api/auth/refresh')).toBe(3));
    await act(async () => {
      old.release();
      await before;
    });
    const second = send();
    await waitFor(() => expect(count(calls, 'GET /api/x')).toBe(3));
    let results: unknown[] = [];
    await act(async () => {
      // 2つ目の401の処理が終わってから、作り直しの応答を返す
      await new Promise((r) => setTimeout(r, 0));
      own.release();
      results = await Promise.all([first, second]);
    });
    expect(results).toEqual([1, 2]);
    expect(count(calls, 'POST /api/auth/refresh')).toBe(3);
  });

  it('AU-13 別の人のログインに気付いてログイン画面へ移した後に、残りの要求の401が届いても、作り直さない', async () => {
    const late = deferred();
    const { result, send, calls } = await signedIn(
      { 'GET /api/x': [{ ...(UNAUTHORIZED as object), wait: late.wait } as Reply, UNAUTHORIZED] },
      ok(TARO),
    );
    const slow = send();
    await act(async () => void (await send()));
    expect(result.current.replaced).toBe(true);
    let err: unknown;
    await act(async () => {
      late.release();
      err = await slow;
    });
    expect(err).toMatchObject({ status: 401 });
    expect(count(calls, 'POST /api/auth/refresh')).toBe(2);
    expect(result.current).toMatchObject({ status: 'signedOut', replaced: true, expired: false });
  });

  it('AU-14 ログアウトの応答を待つ間にもう一度ログアウトしても、1回だけ送る', async () => {
    const wait = deferred();
    const { result, calls } = await signedIn({ 'POST /api/auth/logout': [{ ...(ok() as object), wait: wait.wait } as Reply, ok()] }, SIGNED_IN);
    let first!: Promise<void>;
    act(() => void (first = result.current.signOut()));
    await act(() => result.current.signOut());
    expect(count(calls, 'POST /api/auth/logout')).toBe(1);
    await act(async () => {
      wait.release();
      await first;
    });
    expect(result.current).toMatchObject({ status: 'signedOut', signedOutByUser: true });
  });
});

describe('起動時のrefresh', () => {
  it('AU-5 未ログインなら、期限切れとも自分のログアウトとも扱わない', async () => {
    mockFetch({ 'POST /api/auth/refresh': [UNAUTHORIZED] });
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    expect(result.current).toMatchObject({ expired: false, signedOutByUser: false, user: null, token: null });
  });

  it('AU-6 応答を待つ間にログインしたら、遅れて届いた失敗でログインを消さない', async () => {
    const wait = deferred();
    mockFetch({ 'POST /api/auth/refresh': [{ ...(UNAUTHORIZED as object), wait: wait.wait } as Reply] });
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    act(() => result.current.signIn((SIGNED_IN as { body: AuthResponse }).body));
    await act(async () => {
      wait.release();
      // 遅れた応答の処理が終わるまで待つ
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(result.current).toMatchObject({ status: 'signedIn', token: 'a1' });
  });
});

describe('useAuth', () => {
  it('AU-4 AuthProviderの外で使うと、理由の分かる例外にする', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useAuth())).toThrow('AuthProviderの中で使います');
  });
});
