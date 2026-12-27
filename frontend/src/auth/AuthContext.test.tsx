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
