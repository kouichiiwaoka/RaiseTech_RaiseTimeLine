import { useCallback, useEffect, useRef, useState } from 'react';
import { setLike, type Post, type Send } from '../api/posts';

/**
 * いいねの付け外し（docs/design/functional-specification.md「いいね（F-09）」）。押すとすぐ表示を変え、応答の値に合わせ、
 * 失敗したら押す前の値に戻し、投稿のidを付けてonFailを呼ぶ。応答を待つ間は同じ投稿を押せなくするため、戻す値が後の操作を上書きしない。
 */
export function useLike(send: Send, update: (id: number, patch: Partial<Post>) => void, onFail: (err: unknown, id: number) => void) {
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());
  const busyRef = useRef(new Set<number>());
  // Stryker disable next-line BooleanLiteral: 描画の直後に下の効果がtrueにする
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const toggle = useCallback(
    async (post: Post) => {
      if (busyRef.current.has(post.id)) return;
      busyRef.current.add(post.id);
      setBusy(new Set(busyRef.current));
      const next = !post.liked;
      update(post.id, { liked: next, likeCount: Math.max(0, post.likeCount + (next ? 1 : -1)) });
      try {
        const res = await setLike(send, post.id, next);
        if (alive.current) update(post.id, { liked: res.liked, likeCount: res.likeCount });
      } catch (err) {
        if (!alive.current) return;
        update(post.id, { liked: post.liked, likeCount: post.likeCount });
        onFail(err, post.id);
      } finally {
        busyRef.current.delete(post.id);
        // Stryker disable next-line ConditionalExpression: 画面が消えた後の状態の更新はReactが無視する
        if (alive.current) setBusy(new Set(busyRef.current));
      }
    },
    [send, update, onFail],
  );

  return { busy, toggle };
}
