import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { deletePost, type Post } from '../api/posts';
import { getProfile, listUserPosts, updateMe, type FollowState, type Profile, type ProfileInput } from '../api/users';
import { useAuth } from '../auth/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ACTION_FAILED, DELETE_POST_MESSAGE, LoadFailed, TOAST_MS } from '../components/Feedback';
import { FollowButton } from '../components/FollowButton';
import { Header } from '../components/Header';
import { PostCard } from '../components/PostCard';
import { joinedMonth } from '../lib/time';
import { useFollow } from '../lib/useFollow';
import { useLike } from '../lib/useLike';
import { EditProfileDialog } from './EditProfileDialog';

/** 同じidを2回出さないよう、足す側から既にあるidを除く。 */
function merge(base: Post[], extra: Post[]): Post[] {
  const seen = new Set(base.map((p) => p.id));
  return [...base, ...extra.filter((p) => !seen.has(p.id))];
}

/** URLのユーザーIDが変わったら作り直し、前の人の遅れた応答を新しい画面に混ぜない。 */
export function ProfileRoute() {
  const { handle = '' } = useParams();
  return <ProfilePage key={handle} handle={handle} />;
}

/**
 * SCR-05 プロフィール（docs/screen-design.md、F-13・F-14・F-15）。プロフィールと最初の20件をそろえて読み、
 * 続きはタイムラインと同じく一覧の下の目印が見えたら読む。フォロー中・フォロワーの数はSCR-08へのリンクにする。
 */
function ProfilePage({ handle }: { handle: string }) {
  const { user, authedRequest, updateUser } = useAuth();
  const me = user?.handle;

  const [profile, setProfile] = useState<Profile | null>(null);
  const [items, setItems] = useState<Post[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'notFound' | 'failed'>('loading');
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [toast, setToast] = useState('');
  const [deleting, setDeleting] = useState<{ post: Post; opener: HTMLButtonElement } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const gen = useRef(0);
  const itemsRef = useRef(items);
  itemsRef.current = items;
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
      setItems(page.items);
      setHasMore(page.hasMore);
      setStatus('ready');
    } catch (err) {
      if (g !== gen.current) return;
      setStatus(err instanceof ApiError && err.status === 404 ? 'notFound' : 'failed');
    }
  }, [authedRequest, handle]);

  useEffect(() => {
    load();
    return () => {
      gen.current++;
    };
  }, [load]);

  const loadMore = useCallback(async () => {
    const last = itemsRef.current[itemsRef.current.length - 1];
    if (!last) return;
    const g = gen.current;
    setMore('loading');
    try {
      const page = await listUserPosts(authedRequest, handle, last.id);
      if (g !== gen.current) return;
      const known = new Set(itemsRef.current.map((p) => p.id));
      const added = page.items.some((p) => !known.has(p.id));
      setItems((prev) => merge(prev, page.items.filter((p) => !removed.current.has(p.id))));
      // 新しい投稿が1件も無い応答で同じbeforeを読み続けないよう、続きは無いものとする
      setHasMore(page.hasMore && added);
      setMore('idle');
    } catch {
      if (g !== gen.current) return;
      setMore('failed');
    }
  }, [authedRequest, handle]);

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

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const updatePost = useCallback((id: number, patch: Partial<Post>) => {
    setItems((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }, []);
  const onActionFailed = useCallback(() => setToast(ACTION_FAILED), []);
  const like = useLike(authedRequest, updatePost, onActionFailed);

  const updateFollow = useCallback((_: string, state: FollowState) => {
    setProfile((p) => (p ? { ...p, ...state } : p));
  }, []);
  const follow = useFollow(authedRequest, updateFollow, onActionFailed);

  // 閉じた後の描画が終わってから戻す。削除して元のボタンが一覧から消えたときは、画面の見出しへ移す
  const returnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (deleting || editing) return;
    const opener = returnFocus.current;
    if (!opener) return;
    returnFocus.current = null;
    if (opener.isConnected) opener.focus();
    else heading.current?.focus();
  });

  const closeDelete = () => {
    returnFocus.current = deleting?.opener ?? null;
    setDeleting(null);
  };

  const onConfirmDelete = async () => {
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
        {status === 'ready' && profile && (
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
