import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import type { Send } from '../api/posts';
import type { UserPage, UserSummary } from '../api/users';
import { useUserList } from './useUserList';

/** 一覧のフックだけのテスト。目印が見えたら続きを読む動きはSearchPage.test.tsxで確かめる。 */
const person = (handle: string): UserSummary => ({ handle, displayName: handle, bio: '', following: false });
const page = (handles: string[], hasMore = false): UserPage => ({ items: handles.map(person), hasMore });

/** 読み込みを送った順にためておき、settle(番号, 結果)で好きな順に応答を返す。 */
function setup() {
  const replies: { resolve: (p: UserPage) => void; reject: (err: unknown) => void }[] = [];
  const fetchPage = vi.fn((_last?: UserSummary) => new Promise<UserPage>((resolve, reject) => replies.push({ resolve, reject })));
  const send = vi.fn();
  const onFail = vi.fn();
  const { result } = renderHook(() => useUserList(send as unknown as Send, fetchPage, onFail));
  const settle = (i: number, value: UserPage | Error) =>
    act(async () => (value instanceof Error ? replies[i].reject(value) : replies[i].resolve(value)));
  const run = (action: 'load' | 'loadMore') => act(async () => void result.current[action]());
  const now = () => {
    const { items, hasMore, status, more } = result.current;
    return { handles: items.map((u) => u.handle), hasMore, status, more };
  };
  return { fetchPage, send, onFail, result, settle, run, now };
}

describe('useUserList', () => {
  it.each([
    [404, 'notFound'],
    [400, 'invalid'],
    [500, 'failed'],
  ])('HK-5 最初の読み込みが%iなら%sにする', async (status, expected) => {
    const t = setup();
    expect(t.now().status).toBe('loading');
    await t.settle(0, new ApiError(status, 'x'));
    expect(t.now().status).toBe(expected);
  });

  it.each([
    ['成功', page(['old'], true)],
    ['失敗', new Error('x')],
  ])('HK-4 読み直した後に届いた前の読み込みの%sは捨てる', async (_, late) => {
    const t = setup();
    await t.run('load');
    await t.settle(1, page(['new']));
    await t.settle(0, late);
    expect(t.now()).toEqual({ handles: ['new'], hasMore: false, status: 'ready', more: 'idle' });
  });

  it.each([
    ['成功', page(['old'], true)],
    ['失敗', new Error('x')],
  ])('HK-4 読み直した後に届いた前の続きの%sは捨てる', async (_, late) => {
    const t = setup();
    await t.settle(0, page(['a'], true));
    await t.run('loadMore');
    expect(t.now().more).toBe('loading');
    await t.run('load');
    await t.settle(2, page(['new']));
    await t.settle(1, late);
    expect(t.now()).toEqual({ handles: ['new'], hasMore: false, status: 'ready', more: 'idle' });
  });

  it('HK-6 0人なら続きを送らず、続きに重なる人がいれば1回だけ出す', async () => {
    const t = setup();
    await t.run('loadMore');
    expect(t.fetchPage).toHaveBeenCalledTimes(1);
    await t.settle(0, page(['a', 'b'], true));
    await t.run('loadMore');
    expect(t.fetchPage).toHaveBeenLastCalledWith(person('b'));
    await t.settle(1, page(['b', 'c'], true));
    expect(t.now()).toMatchObject({ handles: ['a', 'b', 'c'], hasMore: true, more: 'idle' });
  });

  it('HK-7 続きに失敗したら一覧を残し、新しい人がいない続きなら続きなしにする', async () => {
    const t = setup();
    await t.settle(0, page(['a'], true));
    await t.run('loadMore');
    await t.settle(1, new Error('x'));
    expect(t.now()).toEqual({ handles: ['a'], hasMore: true, status: 'ready', more: 'failed' });
    await t.run('loadMore');
    expect(t.fetchPage.mock.calls.slice(1)).toEqual([[person('a')], [person('a')]]);
    await t.settle(2, page(['a'], true));
    expect(t.now()).toEqual({ handles: ['a'], hasMore: false, status: 'ready', more: 'idle' });
  });

  it('HK-8 フォローはその行だけを変え、失敗したら戻して知らせる', async () => {
    const t = setup();
    await t.settle(0, page(['a', 'b']));
    const following = () => t.result.current.items.map((u) => u.following);
    t.send.mockResolvedValueOnce({ following: true, followerCount: 9 });
    await act(async () => void t.result.current.toggleFollow(t.result.current.items[1]));
    expect(t.send).toHaveBeenLastCalledWith('/api/users/b/follow', { method: 'PUT' });
    expect(following()).toEqual([false, true]);
    expect(t.onFail).not.toHaveBeenCalled();
    t.send.mockRejectedValueOnce(new Error('x'));
    await act(async () => void t.result.current.toggleFollow(t.result.current.items[0]));
    expect(following()).toEqual([false, true]);
    expect(t.onFail).toHaveBeenCalledTimes(1);
  });
});
