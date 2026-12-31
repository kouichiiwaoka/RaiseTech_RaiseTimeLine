import { useCallback, useEffect, useRef, useState } from 'react';
import type { Send } from '../api/posts';
import { setFollow, type FollowState } from '../api/users';

/**
 * フォローの付け外し（docs/design/functional-specification.md「フォロー（F-15）」）。押すとすぐ表示を変え、応答の状態と数に合わせ、
 * 失敗したら押す前の値に戻してonFailを呼ぶ。応答を待つ間は同じ相手を押せなくするため、戻す値が後の操作を上書きしない。
 * 画面が消えた後に届いた応答は捨てる。
 */
export function useFollow(send: Send, update: (handle: string, state: FollowState) => void, onFail: (err: unknown) => void) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const busyRef = useRef(new Set<string>());
  // Stryker disable next-line BooleanLiteral: 描画の直後に下の効果がtrueにする
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const toggle = useCallback(
    async (handle: string, before: FollowState) => {
      if (busyRef.current.has(handle)) return;
      busyRef.current.add(handle);
      setBusy(new Set(busyRef.current));
      const next = !before.following;
      update(handle, { following: next, followerCount: Math.max(0, before.followerCount + (next ? 1 : -1)) });
      try {
        const res = await setFollow(send, handle, next);
        if (alive.current) update(handle, { following: res.following, followerCount: res.followerCount });
      } catch (err) {
        if (!alive.current) return;
        update(handle, before);
        onFail(err);
      } finally {
        busyRef.current.delete(handle);
        // Stryker disable next-line ConditionalExpression: 画面が消えた後の状態の更新はReactが無視する
        if (alive.current) setBusy(new Set(busyRef.current));
      }
    },
    [send, update, onFail],
  );

  return { busy, toggle };
}
