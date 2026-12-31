import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { deletePost, type Post } from '../api/posts';
import { getProfile, listUserPosts, updateMe, type FollowState, type Profile, type ProfileInput } from '../api/users';
import { useAuth } from '../auth/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ACTION_FAILED, DELETE_POST_MESSAGE, LoadFailed } from '../components/Feedback';
import { FollowButton } from '../components/FollowButton';
import { Header } from '../components/Header';
import { PostCard } from '../components/PostCard';
import { joinedMonth } from '../lib/time';
import { useFollow } from '../lib/useFollow';
import { useLike } from '../lib/useLike';
import { useToast } from '../lib/useToast';
import { EditProfileDialog } from './EditProfileDialog';

/** 同じidを2回出さないよう、足す側から既にあるidを除く。 */
function merge(base: Post[], extra: Post[]): Post[] {
  const seen = new Set(base.map((p) => p.id));
  return [...base, ...extra.filter((p) => !seen.has(p.id))];
}

/** URLのユーザーIDが変わったら作り直し、前の人の遅れた応答を新しい画面に混ぜない。 */
export function ProfileRoute() {
  // Stryker disable next-line StringLiteral: URLの形からユーザーIDは必ずある
  const { handle = '' } = useParams();
  return <ProfilePage key={handle} handle={handle} />;
}

/**
 * SCR-05 プロフィール（docs/design/screen-design.md、F-13・F-14・F-15）。プロフィールと最初の20件をそろえて読み、
 * 続きはタイムラインと同じく一覧の下の目印が見えたら読む。フォロー中・フォロワーの数はSCR-08へのリンクにする。
 */
function ProfilePage({ handle }: { handle: string }) {
  const { user, authedRequest, updateUser } = useAuth();
  // Stryker disable next-line OptionalChaining: ログインしている間だけ描画するため、ユーザーは必ずある
  const me = user?.handle;

  const [profile, setProfile] = useState<Profile | null>(null);
  // Stryker disable next-line ArrayDeclaration: 読み終えるまで使わず、読み終えたら応答の値が入る
  const [items, setItems] = useState<Post[]>([]);
  // Stryker disable next-line BooleanLiteral: 同上
  const [hasMore, setHasMore] = useState(false);
  // Stryker disable next-line StringLiteral: 描画の直後に動くloadが同じ値を入れる
  const [status, setStatus] = useState<'loading' | 'ready' | 'notFound' | 'failed'>('loading');
  // Stryker disable next-line StringLiteral: 同上
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [toast, setToast] = useToast();
  const [deleting, setDeleting] = useState<{ post: Post; opener: HTMLButtonElement } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const gen = useRef(0);
  // 続きを読む起点。読んだ投稿を消しても位置を失わないよう、一覧とは別に持つ
  const lastRead = useRef<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  // この画面で消した投稿。消す前に送った続きの読み込みの応答に含まれていても、一覧へ戻さない
  const removed = useRef(new Set<number>());
  // URLの大文字小文字に左右されないよう、サーバーが返したユーザーIDで自分かを決める
  const mine = profile?.handle === me;

  const load = useCallback(async () => {
    const g = ++gen.current;
    setStatus('loading');
    setMore('idle');
    try {
      const [p, page] = await Promise.all([getProfile(authedRequest, handle), listUserPosts(authedRequest, handle)]);
      if (g !== gen.current) return;
      setProfile(p);
      lastRead.current = page.items[page.items.length - 1]?.id ?? null;
      setItems(page.items);
      setHasMore(page.hasMore);
      setStatus('ready');
    } catch (err) {
      if (g !== gen.current) return;
      setStatus(err instanceof ApiError && err.status === 404 ? 'notFound' : 'failed');
    }
  },
  // Stryker disable next-line ArrayDeclaration: authedRequestは作り直されず、handleが変わると画面ごと作り直す
  [authedRequest, handle]);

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
    const from = lastRead.current;
    // Stryker disable next-line ConditionalExpression: 続きがあるときだけ呼ぶため、起点は必ずある
    if (from === null) return;
    const g = gen.current;
    setMore('loading');
    try {
      const page = await listUserPosts(authedRequest, handle, from);
      // Stryker disable next-line ConditionalExpression: 続きを読む間に番号が変わるのは画面が消えたときだけで、その後の状態の更新はReactが無視する
      if (g !== gen.current) return;
      const to = page.items[page.items.length - 1]?.id ?? from;
      lastRead.current = to;
      setItems((prev) => merge(prev, page.items.filter((p) => !removed.current.has(p.id))));
      // 起点より古い投稿が無い応答で同じbeforeを読み続けないよう、続きは無いものとする
      setHasMore(page.hasMore && to < from);
      setMore('idle');
    } catch {
      // Stryker disable next-line ConditionalExpression: 同上
      if (g !== gen.current) return;
      setMore('failed');
    }
  },
  // Stryker disable next-line ArrayDeclaration: authedRequestは作り直されず、handleが変わると画面ごと作り直す
  [authedRequest, handle]);

  const sentinel = useRef<HTMLDivElement>(null);
  const canLoadMore =
    more === 'idle' &&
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

  const updatePost = useCallback((id: number, patch: Partial<Post>) => {
    setItems((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }, []);
  const onActionFailed = useCallback(() => setToast(ACTION_FAILED), [setToast]);
  const like = useLike(authedRequest, updatePost, onActionFailed);

  const updateFollow = useCallback((_: string, state: FollowState) => {
    setProfile((p) => (p ? { ...p, ...state } : p));
  }, []);
  const follow = useFollow(authedRequest, updateFollow, onActionFailed);

  // 閉じた後の描画が終わってから戻す。削除して元のボタンが一覧から消えたときは、画面の見出しへ移す
  const returnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    // Stryker disable next-line ConditionalExpression, LogicalOperator: 戻す先は閉じるときにだけ入り、確認と編集は重ねて開けないため、開いている間は下の条件で終わる
    if (deleting || editing) return;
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

  const closeDelete = () => {
    // Stryker disable next-line OptionalChaining: 確認を開いている間だけ呼ぶため、消す投稿は必ずある
    returnFocus.current = deleting?.opener ?? null;
    setDeleting(null);
  };

  const onConfirmDelete = async () => {
    // Stryker disable next-line ConditionalExpression, LogicalOperator: 確認は消す投稿があるときだけ出て、送信中はボタンを押せない
    if (!deleting || deleteBusy) return;
    const { post } = deleting;
    setDeleteBusy(true);
    setToast('');
    const remove = () => {
      removed.current.add(post.id);
      setItems((prev) => prev.filter((p) => p.id !== post.id));
      setProfile((p) => (p ? { ...p, postCount: Math.max(0, p.postCount - 1) } : p));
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
      closeDelete();
    }
  };

  const closeEdit = () => {
    returnFocus.current = editButton.current;
    setEditing(false);
  };

  const save = (input: ProfileInput) => updateMe(authedRequest, input);
  const onSaved = (saved: Profile) => {
    // 数はこの画面で変えた値を保ち、表示名と自己紹介だけを応答に合わせる
    setProfile((p) => (p ? { ...p, displayName: saved.displayName, bio: saved.bio } : saved));
    setItems((prev) =>
      // Stryker disable next-line ConditionalExpression: 編集できるのは自分のプロフィールだけで、投稿はすべて自分のもの
      prev.map((p) => (p.author.handle === saved.handle ? { ...p, author: { ...p.author, displayName: saved.displayName } } : p)),
    );
    updateUser({ displayName: saved.displayName });
    closeEdit();
  };

  return (
    <>
      <Header />
      <main className="main">
        {status === 'loading' && <p className="section center muted">読み込み中です</p>}
        {status === 'failed' && <LoadFailed onRetry={load} />}
        {status === 'notFound' && (
          <div className="section center">
            <h1 ref={heading} className="page-title" tabIndex={-1}>
              このユーザーは見つかりません
            </h1>
            <Link to="/">タイムラインへ</Link>
          </div>
        )}
        {
          // Stryker disable next-line ConditionalExpression, LogicalOperator: プロフィールとreadyは同時に入り、その後にreadyから変わらない
          status === 'ready' && profile && (
          <>
            <section className="section profile">
              <div className="profile-head">
                <h1 ref={heading} className="profile-name" tabIndex={-1}>
                  {profile.displayName}
                </h1>
                {mine ? (
                  <button ref={editButton} className="btn" type="button" onClick={() => setEditing(true)}>
                    編集
                  </button>
                ) : (
                  <FollowButton
                    following={profile.following}
                    name={profile.displayName}
                    busy={follow.busy.has(profile.handle)}
                    onToggle={() => {
                      setToast('');
                      follow.toggle(profile.handle, { following: profile.following, followerCount: profile.followerCount });
                    }}
                  />
                )}
              </div>
              <p className="muted profile-handle">@{profile.handle}</p>
              {profile.bio && <p className="body">{profile.bio}</p>}
              <p className="muted profile-meta">
                <span>{joinedMonth(profile.createdAt)}</span>
                <span>投稿 {profile.postCount}</span>
              </p>
              <p className="profile-meta">
                <Link to={`/users/${encodeURIComponent(profile.handle)}/following`}>{`フォロー中 ${profile.followingCount}`}</Link>
                <Link to={`/users/${encodeURIComponent(profile.handle)}/followers`}>{`フォロワー ${profile.followerCount}`}</Link>
              </p>
            </section>
            {items.length === 0 && !hasMore && <p className="section center muted">まだ投稿がありません</p>}
            {items.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                mine={post.author.handle === me}
                linked
                likeBusy={like.busy.has(post.id)}
                onLike={() => {
                  setToast('');
                  like.toggle(post);
                }}
                onDelete={(opener) => setDeleting({ post, opener })}
              />
            ))}
            <div aria-live="polite">
              {hasMore && more !== 'failed' && (
                <div ref={sentinel} className="section center muted">
                  {more === 'loading' ? '読み込み中…' : ''}
                </div>
              )}
              {more === 'failed' && <LoadFailed onRetry={loadMore} />}
            </div>
          </>
        )}
      </main>
      {deleting && (
        <ConfirmDialog message={DELETE_POST_MESSAGE} busy={deleteBusy} onConfirm={onConfirmDelete} onCancel={closeDelete} />
      )}
      {editing && profile && <EditProfileDialog profile={profile} save={save} onSaved={onSaved} onCancel={closeEdit} />}
      <div className="toast" role="status">
        {toast}
      </div>
    </>
  );
}
