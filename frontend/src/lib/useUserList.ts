import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import type { Send } from '../api/posts';
import type { FollowState, UserPage, UserSummary } from '../api/users';
import { useFollow } from './useFollow';

/** 同じユーザーを2回出さないよう、足す側から既にいるユーザーIDを除く。 */
function merge(base: UserSummary[], extra: UserSummary[]): UserSummary[] {
  const seen = new Set(base.map((u) => u.handle));
  return [...base, ...extra.filter((u) => !seen.has(u.handle))];
}

export type ListStatus = 'loading' | 'ready' | 'notFound' | 'invalid' | 'failed';

/**
 * ユーザーの行の一覧（SCR-07・SCR-08）。最初の20人を読み、続きは一覧の下の目印が見えたら読む（タイムラインと同じ動き）。
 * fetchPageには前の結果の最後の1人を渡す（最初はundefined）。呼び出し側は検索の文字やタブが変わったらkeyで作り直すため、
 * ここでは世代番号で、作り直す前や読み直す前に送った遅い応答を捨てるだけにする。
 */
export function useUserList(send: Send, fetchPage: (last?: UserSummary) => Promise<UserPage>, onActionFailed: () => void) {
  const [items, setItems] = useState<UserSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<ListStatus>('loading');
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');

  const gen = useRef(0);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;

  const load = useCallback(async () => {
    const g = ++gen.current;
    setStatus('loading');
    setMore('idle');
    try {
      const page = await fetchRef.current();
      if (g !== gen.current) return;
      setItems(merge([], page.items));
      setHasMore(page.hasMore);
      setStatus('ready');
    } catch (err) {
      if (g !== gen.current) return;
      if (err instanceof ApiError && err.status === 404) setStatus('notFound');
      else if (err instanceof ApiError && err.status === 400) setStatus('invalid');
      else setStatus('failed');
    }
  }, []);

  useEffect(() => {
    load();
    // Stryker disable next-line BlockStatement: 画面が消えた後の状態の更新はReactが無視し、番号は次の読み込みでも増える
    return () => {
      // oxlint-disable-next-line react/exhaustive-deps -- DOMではなく読み込みの番号で、消えるときの最新の値を進める
      gen.current++;
    };
  },
  // Stryker disable next-line ArrayDeclaration: loadは作り直されない
  [load]);

  const loadMore = useCallback(async () => {
    const last = itemsRef.current[itemsRef.current.length - 1];
    if (!last) return;
    const g = gen.current;
    setMore('loading');
    try {
      const page = await fetchRef.current(last);
      if (g !== gen.current) return;
      const known = new Set(itemsRef.current.map((u) => u.handle));
      const added = page.items.some((u) => !known.has(u.handle));
      setItems((prev) => merge(prev, page.items));
      // 新しい人が1人もいない応答で同じ位置を読み続けないよう、続きは無いものとする
      setHasMore(page.hasMore && added);
      setMore('idle');
    } catch {
      if (g !== gen.current) return;
      setMore('failed');
    }
  }, []);

  const sentinel = useRef<HTMLDivElement>(null);
  const canLoadMore = status === 'ready' && hasMore && more === 'idle';
  useEffect(() => {
    const el = sentinel.current;
    if (!canLoadMore || !el) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        loadMore();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [canLoadMore, items, loadMore]);

  // 行にはフォロワーの数が無いため、useFollowへ渡す数は使わず、フォローしているかだけを行に写す
  const updateFollow = useCallback((handle: string, state: FollowState) => {
    setItems((prev) => prev.map((u) => (u.handle === handle ? { ...u, following: state.following } : u)));
  }, []);
  const follow = useFollow(send, updateFollow, onActionFailed);
  const toggleFollow = useCallback(
    (user: UserSummary) => follow.toggle(user.handle, { following: user.following, followerCount: 0 }),
    [follow],
  );

  return { items, hasMore, status, more, load, loadMore, sentinel, followBusy: follow.busy, toggleFollow };
}
