import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ApiError } from '../api/client';
import { deletePost, listPosts, type Post, type Scope } from '../api/posts';
import { useAuth } from '../auth/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Header } from '../components/Header';
import { PostCard } from '../components/PostCard';
import { ACTION_FAILED, DELETE_POST_MESSAGE as DELETE_MESSAGE, LoadFailed } from '../components/Feedback';
import { useLike } from '../lib/useLike';
import { useToast } from '../lib/useToast';
import { Composer } from './Composer';

export const CHECK_INTERVAL_MS = 60_000;

/** 同じidを2回出さないよう、足す側から既にあるidを除く。 */
function merge(base: Post[], extra: Post[]): Post[] {
  const seen = new Set(base.map((p) => p.id));
  return [...base, ...extra.filter((p) => !seen.has(p.id))];
}

const maxId = (posts: Post[]) => posts.reduce((m, p) => Math.max(m, p.id), 0);

/**
 * SCR-03 タイムライン（docs/design/screen-design.md、F-04・F-05・F-07）。
 * 一覧の取得には世代番号を付け、タブの切り替え・更新の後に遅れて届いた古い応答は捨てる。
 */
export function TimelinePage() {
  const { user, authedRequest } = useAuth();
  // Stryker disable next-line OptionalChaining: ログインしている間だけ描画するため、ユーザーは必ずある
  const me = user?.handle;
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const scope: Scope = params.get('tab') === 'following' ? 'following' : 'all';

  const [items, setItems] = useState<Post[]>([]);
  // Stryker disable next-line BooleanLiteral: 描画の直後に動くloadが同じ値を入れる
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  // Stryker disable next-line BooleanLiteral: 読み終えるまでは更新をstatusで止めていて、読み終えると同じ値が入る
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  // Stryker disable next-line StringLiteral: 描画の直後に動くloadが同じ値を入れる
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  // Stryker disable next-line BooleanLiteral: 同上
  const [hasNew, setHasNew] = useState(false);
  const [toast, setToast] = useToast();
  const [deleting, setDeleting] = useState<{ post: Post; opener: HTMLButtonElement } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const gen = useRef(0);
  // 新着の基準。これまでに読んだ一覧の最大のid。削除しても下げず、この画面で投稿した分では上げない（その前の他人の投稿を知らせるため）
  const newestSeen = useRef(0);
  // 直近の新着の確かめで見つけた、他人の新しい投稿の最大のid。一覧を読み始めたら0に戻す
  const newestFound = useRef(0);
  // 続きを読む起点。読んだ投稿を消しても位置を失わないよう、一覧とは別に持つ
  const lastRead = useRef<number | null>(null);
  // この画面で消した投稿。消す前に送った更新の応答に含まれていても、一覧へ戻さない
  const removed = useRef(new Set<number>());
  // 直近に付け外ししたいいね。押す前の状態の投稿が後から届いても、表示を戻さないために使う。次に読み始めるとき、応答の済んだ分を忘れる
  const likeChanges = useRef(new Map<number, Partial<Post>>());
  // 押す直前の、応答の済んだ変更。続けて押したいいねが失敗したときに、likeChangesをここへ戻す
  const likeConfirmed = useRef(new Map<number, Partial<Post>>());
  // いいねの応答を待っている投稿
  const likeBusy = useRef<ReadonlySet<number>>(new Set());
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const hasNewRef = useRef(hasNew);
  hasNewRef.current = hasNew;
  // この画面で投稿した投稿。読み込みの途中で投稿した分を、届いた一覧に残すために使う
  // Stryker disable next-line ArrayDeclaration: 読み込みを始めた時より後に足した分だけを使う
  const posted = useRef<Post[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);

  /** 一覧か続きを読み始めるときに、前の読み込みの間のいいねを忘れる。応答を待っている分は、これから届く投稿に入っているとは限らないため残す。 */
  const forgetLikes = () => {
    for (const id of likeChanges.current.keys()) if (!likeBusy.current.has(id)) likeChanges.current.delete(id);
    likeConfirmed.current.clear();
  };

  /** 届いた投稿に、読み込みの間の操作を反映する。消した投稿を除き、いいねの状態が違う投稿にだけ変更を重ねる（同じなら届いた数を使う）。 */
  const withChanges = (posts: Post[]) =>
    posts
      .filter((p) => !removed.current.has(p.id))
      .map((p) => {
        const change = likeChanges.current.get(p.id);
        return change && change.liked !== p.liked ? { ...p, ...change } : p;
      });

  /** 最新の20件を読む。clearならタブを開き直す扱いで一覧を空にしてから読む。 */
  const load = useCallback(
    async (clear: boolean) => {
      const g = ++gen.current;
      const target = scopeRef.current;
      const postedBefore = posted.current.length;
      const hadNew = hasNewRef.current;
      newestFound.current = 0;
      forgetLikes();
      setHasNew(false);
      setMore('idle');
      setReloadFailed(false);
      if (clear) {
        setItems([]);
        // Stryker disable next-line BooleanLiteral, CallExpression: 続きの目印は読み終えたときだけ描画し（下のstatusの条件）、読み終えると応答の値が入る。statusの条件と両方は消せない
        setHasMore(false);
        setStatus('loading');
        newestSeen.current = 0;
      } else {
        setReloading(true);
      }
      try {
        const page = await listPosts(authedRequest, target);
        if (g !== gen.current) return;
        // 読み込みの途中で投稿した分は、届いた一覧に無くても消さない（新しい順で先頭に置く）
        const during = posted.current.slice(postedBefore).reverse();
        setItems(withChanges(merge(during, page.items)));
        lastRead.current = page.items[page.items.length - 1]?.id ?? null;
        setHasMore(page.hasMore);
        setStatus('ready');
        newestSeen.current = Math.max(newestSeen.current, maxId(page.items));
        // 読み込みの間に見つけた新着は、届いた一覧より新しいときだけ知らせる
        setHasNew(newestFound.current > newestSeen.current);
      } catch {
        if (g !== gen.current) return;
        // 読み直しの失敗では、表示中の一覧と、前からの案内と、読み込みの間に出した案内を残す
        if (clear) setStatus('failed');
        else {
          setReloadFailed(true);
          setHasNew(hadNew || newestFound.current > 0);
        }
      } finally {
        if (g === gen.current) setReloading(false);
      }
    },
    // Stryker disable next-line ArrayDeclaration: authedRequestは作り直されない
    [authedRequest],
  );

  // タブの切り替えとアプリ名の選択は、URLの移動（location.key）として届く
  useEffect(() => {
    load(true);
  }, [location.key, load]);

  useEffect(
    // Stryker disable next-line ArrowFunction, BlockStatement: 画面が消えた後の状態の更新はReactが無視し、番号は次の読み込みでも増える
    () => () => {
      gen.current++;
    },
    [],
  );

  const loadMore = useCallback(async () => {
    const from = lastRead.current;
    // Stryker disable next-line ConditionalExpression: 続きがあるときだけ呼ぶため、起点は必ずある
    if (from === null) return;
    const g = gen.current;
    forgetLikes();
    setMore('loading');
    try {
      const page = await listPosts(authedRequest, scopeRef.current, from);
      if (g !== gen.current) return;
      const to = page.items[page.items.length - 1]?.id ?? from;
      lastRead.current = to;
      const next = withChanges(page.items);
      setItems((prev) => merge(prev, next));
      // 起点より古い投稿が無い応答で同じbeforeを読み続けないよう、続きは無いものとする
      setHasMore(page.hasMore && to < from);
      setMore('idle');
    } catch {
      if (g !== gen.current) return;
      // 失敗の後は、目印が見えていても自動では取り直さない
      setMore('failed');
    }
  },
  // Stryker disable next-line ArrayDeclaration: authedRequestは作り直されない
  [authedRequest]);

  // 一覧の下の目印が見えたら続きを読む。読み終えても見えていれば、付け直した監視がまた知らせる
  const sentinel = useRef<HTMLDivElement>(null);
  const canLoadMore =
    more === 'idle' &&
    !reloading &&
    // Stryker disable next-line ConditionalExpression: 目印は、読み終えたときだけ描画する
    status === 'ready' &&
    hasMore;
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

  // 60秒ごとに新しい投稿があるかを確かめる。画面が裏の間と、確かめの途中は送らない
  const checking = useRef(false);
  useEffect(() => {
    const timer = setInterval(async () => {
      if (document.visibilityState === 'hidden' || checking.current || status !== 'ready') return;
      const g = gen.current;
      checking.current = true;
      try {
        const page = await listPosts(authedRequest, scopeRef.current);
        if (g !== gen.current) return;
        const found = maxId(page.items.filter((p) => p.author.handle !== me));
        if (found > newestSeen.current) {
          newestFound.current = found;
          setHasNew(true);
        }
      } catch {
        // 失敗しても何も出さず、次の60秒後に確かめる
      } finally {
        checking.current = false;
      }
    }, CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [authedRequest, status, me]);

  const updateLike = useCallback((id: number, patch: Partial<Post>) => {
    likeChanges.current.set(id, patch);
    setItems((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }, []);
  const onLikeFailed = useCallback(
    (_: unknown, id: number) => {
      // 応答だけが失敗し、サーバーには付いていることがあるため、確定した変更が無ければ、押す前の値を届いた一覧に重ねない
      const confirmed = likeConfirmed.current.get(id);
      if (confirmed) likeChanges.current.set(id, confirmed);
      else likeChanges.current.delete(id);
      setToast(ACTION_FAILED);
    },
    [setToast],
  );
  const like = useLike(authedRequest, updateLike, onLikeFailed);
  likeBusy.current = like.busy;

  const onPosted = (post: Post) => {
    posted.current.push(post);
    setItems((prev) => merge([post], prev));
  };

  const closeDialog = () => {
    // Stryker disable next-line OptionalChaining: 確認を開いている間だけ呼ぶため、消す投稿は必ずある
    returnFocus.current = deleting?.opener ?? null;
    setDeleting(null);
  };

  // 閉じた後の描画が終わってから戻す。削除して元のボタンが一覧から消えたときは、画面の見出しへ移す
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    // Stryker disable next-line ConditionalExpression: 戻す先は閉じるときにだけ入るため、開いている間は下で終わる
    if (deleting) return;
    const opener = returnFocus.current;
    if (!opener) return;
    returnFocus.current = null;
    if (opener.isConnected) {
      opener.focus();
    } else {
      // Stryker disable next-line OptionalChaining: 描画の後なので見出しは必ずある
      heading.current?.focus();
    }
  });

  const onConfirmDelete = async () => {
    // Stryker disable next-line ConditionalExpression, LogicalOperator: 確認は消す投稿があるときだけ出て、送信中はボタンを押せない
    if (!deleting || deleteBusy) return;
    const { post } = deleting;
    setDeleteBusy(true);
    setToast('');
    const remove = () => {
      removed.current.add(post.id);
      setItems((prev) => prev.filter((p) => p.id !== post.id));
    };
    try {
      await deletePost(authedRequest, post.id);
      remove();
    } catch (err) {
      // 404はもう消えているため、一覧からも消す
      if (err instanceof ApiError && err.status === 404) remove();
      else setToast(ACTION_FAILED);
    } finally {
      setDeleteBusy(false);
      closeDialog();
    }
  };

  const selectTab = (next: Scope) => {
    if (next === scope) return;
    setParams(next === 'following' ? { tab: 'following' } : {});
  };

  return (
    <>
      <Header />
      <main className="main">
        <h1 ref={heading} className="visually-hidden" tabIndex={-1}>タイムライン</h1>
        <Composer onPosted={onPosted} />
        <div className="section tabs">
          <div role="tablist" aria-label="表示する投稿">
            <button className="tab" type="button" role="tab" aria-selected={scope === 'all'} onClick={() => selectTab('all')}>
              全員
            </button>
            <button className="tab" type="button" role="tab" aria-selected={scope === 'following'} onClick={() => selectTab('following')}>
              フォロー中
            </button>
          </div>
          <span className="spacer" />
          <button className="btn" type="button" onClick={() => load(false)} disabled={reloading || status !== 'ready'}>
            更新
          </button>
        </div>
        <div aria-live="polite">
          {hasNew && (
            <div className="section center">
              <button className="btn primary" type="button" onClick={() => load(false)}>
                新しい投稿があります
              </button>
            </div>
          )}
        </div>
        {reloadFailed && <LoadFailed onRetry={() => load(false)} />}
        {status === 'loading' && <p className="section center muted">読み込み中です</p>}
        {status === 'failed' && <LoadFailed onRetry={() => load(true)} />}
        {status === 'ready' && items.length === 0 && !hasMore && (
          <p className="section center muted">
            {scope === 'following' ? (
              <>
                フォロー中の人の投稿がここに出ます
                <br />
                <Link to="/search">ユーザーを探す</Link>
              </>
            ) : (
              'まだ投稿がありません。最初の投稿をしてみましょう'
            )}
          </p>
        )}
        {items.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            mine={post.author.handle === me}
            linked
            likeBusy={like.busy.has(post.id)}
            onLike={() => {
              setToast('');
              const confirmed = likeChanges.current.get(post.id);
              if (confirmed) likeConfirmed.current.set(post.id, confirmed);
              like.toggle(post);
            }}
            onDelete={(opener) => setDeleting({ post, opener })}
          />
        ))}
        <div aria-live="polite">
          {hasMore &&
            more !== 'failed' &&
            // Stryker disable next-line ConditionalExpression: loadがhasMoreを先に消すため、続きがあるのは読み終えたときだけ。loadのsetHasMore(false)と両方は消せない
            status === 'ready' && (
            <div ref={sentinel} className="section center muted">
              {more === 'loading' ? '読み込み中…' : ''}
            </div>
          )}
          {more === 'failed' && <LoadFailed onRetry={loadMore} />}
        </div>
      </main>
      {deleting && <ConfirmDialog message={DELETE_MESSAGE} busy={deleteBusy} onConfirm={onConfirmDelete} onCancel={closeDialog} />}
      <div className="toast" role="status">
        {toast}
      </div>
    </>
  );
}
