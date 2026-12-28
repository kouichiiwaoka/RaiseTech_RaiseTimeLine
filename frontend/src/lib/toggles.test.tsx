import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Post, Send } from '../api/posts';
import { useFollow } from './useFollow';
import { useLike } from './useLike';

/** いいね（useLike）とフォロー（useFollow）の付け外しのテスト。動きが同じため、同じ項目を両方で確かめる。 */
type Reply = { resolve: (value: unknown) => void; reject: (err: unknown) => void };

function setup(kind: 'like' | 'follow') {
  const replies: Reply[] = [];
  const send = vi.fn((_path: string, _init: { method: string }) => new Promise((resolve, reject) => replies.push({ resolve, reject })));
  const update = vi.fn();
  const onFail = vi.fn();
  const like = kind === 'like';
  const { result, unmount, rerender } = renderHook(
    (props: { update: typeof update }) => {
      const likes = useLike(send as unknown as Send, props.update, onFail);
      const follows = useFollow(send as unknown as Send, props.update, onFail);
      return like ? likes : follows;
    },
    { initialProps: { update } },
  );
  const target = (n: number) => (like ? n : `user${n}`);
  const state = (on: boolean, count: number) => (like ? { liked: on, likeCount: count } : { following: on, followerCount: count });
  const press = (n: number, on: boolean, count: number) =>
    act(async () => {
      if (like) void (result.current.toggle as (p: Post) => Promise<void>)({ id: n, ...state(on, count) } as Post);
      else void (result.current.toggle as ReturnType<typeof useFollow>['toggle'])(`user${n}`, state(on, count) as never);
    });
  const settle = (run: (reply: Reply) => void, i = 0) => act(async () => run(replies[i]));
  const busy = () => [...result.current.busy];
  return { send, update, onFail, unmount, rerender, target, state, press, settle, busy };
}

describe.each(['like', 'follow'] as const)('%sの付け外し', (kind) => {
  it.each([
    { on: false, count: 4, first: 5, method: 'PUT' },
    { on: true, count: 4, first: 3, method: 'DELETE' },
    { on: true, count: 0, first: 0, method: 'DELETE' },
  ])('HK-0・HK-3 今が「$on」で「$count」件なら、すぐ「$first」件にして「$method」を送り、応答の値に合わせる', async ({ on, count, first, method }) => {
    const t = setup(kind);
    await t.press(1, on, count);
    expect(t.update.mock.calls).toEqual([[t.target(1), t.state(!on, first)]]);
    expect(t.send.mock.calls.map(([, init]) => init.method)).toEqual([method]);
    expect(t.busy()).toEqual([t.target(1)]);
    await t.settle((r) => r.resolve(t.state(!on, 30)));
    expect(t.update).toHaveBeenLastCalledWith(t.target(1), t.state(!on, 30));
    expect(t.busy()).toEqual([]);
    expect(t.onFail).not.toHaveBeenCalled();
  });

  it('HK-0 失敗したら押す前の値に戻して知らせ、また押せる', async () => {
    const t = setup(kind);
    const error = new Error('x');
    await t.press(1, false, 4);
    await t.settle((r) => r.reject(error));
    expect(t.update).toHaveBeenLastCalledWith(t.target(1), t.state(false, 4));
    // いいねは、どの投稿の失敗かも渡す
    expect(t.onFail.mock.calls).toEqual([kind === 'like' ? [error, 1] : [error]]);
    expect(t.busy()).toEqual([]);
    await t.press(1, false, 4);
    expect(t.send).toHaveBeenCalledTimes(2);
  });

  it('HK-1 応答待ちに同じ相手を押しても送らず、別の相手なら送る', async () => {
    const t = setup(kind);
    await t.press(1, false, 4);
    await t.press(1, true, 5);
    expect(t.send).toHaveBeenCalledTimes(1);
    expect(t.update).toHaveBeenCalledTimes(1);
    await t.press(2, false, 0);
    expect(t.send).toHaveBeenCalledTimes(2);
    await t.settle((r) => r.resolve(t.state(true, 5)));
    expect(t.busy()).toEqual([t.target(2)]);
  });

  it.each([
    { name: '成功', run: (r: Reply) => r.resolve({}) },
    { name: '失敗', run: (r: Reply) => r.reject(new Error('x')) },
  ])('HK-2 画面が消えた後に届いた「$name」は捨てる', async ({ run }) => {
    const t = setup(kind);
    await t.press(1, false, 4);
    t.unmount();
    await t.settle(run);
    expect(t.update).toHaveBeenCalledTimes(1);
    expect(t.onFail).not.toHaveBeenCalled();
  });

  it('HK-9 渡す関数が変わった後に押すと、新しい関数を呼ぶ', async () => {
    const t = setup(kind);
    const update = vi.fn();
    t.rerender({ update });
    await t.press(1, false, 4);
    expect(update).toHaveBeenCalledWith(t.target(1), t.state(true, 5));
    expect(t.update).not.toHaveBeenCalled();
  });
});
