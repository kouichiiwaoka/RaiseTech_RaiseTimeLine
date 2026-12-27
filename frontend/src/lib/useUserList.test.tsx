import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import type { Send } from '../api/posts';
import type { UserPage, UserSummary } from '../api/users';
import { FakeObserver, useFakeObserver } from '../test/harness';
import { useUserList } from './useUserList';

/** 一覧のフックだけのテスト。目印を出すかどうかと、ページでの続きの読み込みはSearchPage.test.tsxで確かめる。 */
const person = (handle: string): UserSummary => ({ handle, displayName: handle, bio: '', following: false });
const page = (handles: string[], hasMore = false): UserPage => ({ items: handles.map(person), hasMore });

/** 読み込みを送った順にためておき、settle(番号, 結果)で好きな順に応答を返す。 */
function setup(options: { strict?: boolean } = {}) {
  const replies: { resolve: (p: UserPage) => void; reject: (err: unknown) => void }[] = [];
  const fetchPage = vi.fn((_last?: UserSummary) => new Promise<UserPage>((resolve, reject) => replies.push({ resolve, reject })));
  const send = vi.fn();
  const onFail = vi.fn();
  const mark = document.createElement('div');
  /** 描画ごとの状態。最初の1つは、効果が動く前の値 */
  const renders: object[] = [];
  const { result, rerender, unmount } = renderHook(
    (props: { onFail: () => void }) => {
      const list = useUserList(send as unknown as Send, fetchPage, props.onFail);
      // 目印がいつもあることにして、監視するかどうかをフックだけに決めさせる
      list.sentinel.current = mark;
      renders.push({ items: list.items, hasMore: list.hasMore, status: list.status, more: list.more });
      return list;
    },
    { initialProps: { onFail }, wrapper: options.strict ? StrictMode : undefined },
  );
  const settle = (i: number, value: UserPage | Error) =>
    act(async () => (value instanceof Error ? replies[i].reject(value) : replies[i].resolve(value)));
  const run = (action: 'load' | 'loadMore') => act(async () => void result.current[action]());
  const now = () => {
    const { items, hasMore, status, more } = result.current;
    return { handles: items.map((u) => u.handle), hasMore, status, more };
  };
  return { fetchPage, send, onFail, result, rerender, unmount, renders, mark, settle, run, now };
}

describe('useUserList', () => {
  useFakeObserver();
  const observer = () => FakeObserver.last!;

  it('HK-10 最初の描画から、続きなしの読み込み中にする', () => {
    expect(setup().renders[0]).toEqual({ items: [], hasMore: false, status: 'loading', more: 'idle' });
  });

  it('HK-4 StrictModeで2回読んでも、後から届いた1回目の応答は捨てる', async () => {
    const t = setup({ strict: true });
    expect(t.fetchPage).toHaveBeenCalledTimes(2);
    await t.settle(1, page(['new']));
    await t.settle(0, page(['old'], true));
    expect(t.now()).toEqual({ handles: ['new'], hasMore: false, status: 'ready', more: 'idle' });
  });

  it('HK-11 続きがあって待っている間だけ、目印を監視する', async () => {
    const t = setup();
    expect(FakeObserver.watching()).toBe(false);
    await t.settle(0, page(['a'], true));
    expect(FakeObserver.watching()).toBe(true);
    expect(observer().target).toBe(t.mark);
    await t.run('loadMore');
    expect(FakeObserver.watching()).toBe(false);
    await t.settle(1, new Error('x'));
    expect(FakeObserver.watching()).toBe(false);
    await t.run('loadMore');
    await t.settle(2, page(['b'], true));
    expect(FakeObserver.watching()).toBe(true);
    await t.run('load');
    expect(t.now()).toMatchObject({ hasMore: true, status: 'loading', more: 'idle' });
    expect(FakeObserver.watching()).toBe(false);
  });

  it('HK-11 続きが無ければ、目印を監視しない', async () => {
    const t = setup();
    await t.settle(0, page(['a']));
    expect(FakeObserver.last).toBeNull();
  });

  it('HK-12 見えていない通知では読まず、見えた通知が混ざればその場で監視をやめて1回だけ読む', async () => {
    const t = setup();
    await t.settle(0, page(['a'], true));
    observer().notify(false);
    expect(t.fetchPage).toHaveBeenCalledTimes(1);
    act(() => {
      const watched = observer();
      watched.deliver([false, true]);
      // 描画が進むと後片付けでも監視が止まるため、その前に確かめる
      expect(watched.active).toBe(false);
    });
    expect(t.fetchPage).toHaveBeenCalledTimes(2);
    expect(t.now().more).toBe('loading');
  });

  it('HK-12 画面が消えたら監視をやめる', async () => {
    const t = setup();
    await t.settle(0, page(['a'], true));
    const watched = observer();
    t.unmount();
    expect(watched.active).toBe(false);
  });

  it('HK-13 知らせる関数が変わった後にフォローに失敗したら、新しい関数を呼ぶ', async () => {
    const t = setup();
    await t.settle(0, page(['a']));
    const onFail = vi.fn();
    t.rerender({ onFail });
    t.send.mockRejectedValueOnce(new Error('x'));
    await act(async () => void t.result.current.toggleFollow(t.result.current.items[0]));
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(t.onFail).not.toHaveBeenCalled();
  });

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
