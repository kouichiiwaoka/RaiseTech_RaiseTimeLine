import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { createComment, deleteComment, listComments, type Comment } from '../api/comments';
import { deletePost, findPost, type Post } from '../api/posts';
import { useAuth } from '../auth/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ACTION_FAILED, DELETE_COMMENT_MESSAGE, DELETE_POST_MESSAGE, LoadFailed, TOAST_MS } from '../components/Feedback';
import { Header } from '../components/Header';
import { PostCard } from '../components/PostCard';
import { fullTime, relativeTime } from '../lib/time';
import { useLike } from '../lib/useLike';
import { CommentForm } from './CommentForm';

const isNotFound = (err: unknown) => err instanceof ApiError && err.status === 404;

/** 同じidを2回出さないよう、足す側から既にあるidを除く。 */
function merge(base: Comment[], extra: Comment[]): Comment[] {
  const seen = new Set(base.map((c) => c.id));
  return [...base, ...extra.filter((c) => !seen.has(c.id))];
}

type Deleting = { kind: 'post'; opener: HTMLButtonElement } | { kind: 'comment'; comment: Comment; opener: HTMLButtonElement };

/**
 * SCR-04 投稿の詳細（docs/screen-design.md、F-07〜F-11）。
 * コメントは古い順に20件ずつ読み、自分が書いたコメントは、続きを読み終えてから最後に足して順番を崩さない。
 * 取得には世代番号を付け、別の投稿へ移った後に遅れて届いた応答は捨てる。
 */
export function PostDetailPage() {
  const { user, authedRequest } = useAuth();
  const me = user?.handle;
  const navigate = useNavigate();
  const { id: rawId } = useParams();
  const postId = /^[1-9]\d*$/.test(rawId ?? '') ? Number(rawId) : null;

  const [post, setPost] = useState<Post | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'notFound' | 'failed'>('loading');
  const [comments, setComments] = useState<Comment[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [cStatus, setCStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  // 書いたが、続きが残っているためまだ出していないコメント
  const [waiting, setWaiting] = useState<Comment[]>([]);
  const [toast, setToast] = useState('');
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const gen = useRef(0);
  const commentsRef = useRef(comments);
  commentsRef.current = comments;
  const loadingMore = useRef(false);
  const deleted = useRef(new Set<number>());
  const heading = useRef<HTMLHeadingElement>(null);

  const loadComments = useCallback(
    async (g: number, id: number) => {
      setCStatus('loading');
      try {
        const page = await listComments(authedRequest, id);
        if (g !== gen.current) return;
        setComments(page.items);
        setHasMore(page.hasMore);
        setCStatus('ready');
      } catch (err) {
        if (g !== gen.current) return;
        if (isNotFound(err)) setStatus('notFound');
        else setCStatus('failed');
      }
    },
    [authedRequest],
  );

  const load = useCallback(async () => {
    const g = ++gen.current;
    setPost(null);
    setComments([]);
    setHasMore(false);
    setWaiting([]);
    setMore('idle');
    loadingMore.current = false;
    if (postId === null) {
      setStatus('notFound');
      return;
    }
    setStatus('loading');
    setCStatus('loading');
    try {
      const found = await findPost(authedRequest, postId);
      if (g !== gen.current) return;
      setPost(found);
      setStatus('ready');
    } catch (err) {
      if (g !== gen.current) return;
      setStatus(isNotFound(err) ? 'notFound' : 'failed');
      return;
    }
    loadComments(g, postId);
  }, [authedRequest, postId, loadComments]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(
    () => () => {
      gen.current++;
    },
    [],
  );

  const loadMore = useCallback(async () => {
    const last = commentsRef.current[commentsRef.current.length - 1];
    if (!last || postId === null || loadingMore.current) return;
    const g = gen.current;
    loadingMore.current = true;
    setMore('loading');
    try {
      const page = await listComments(authedRequest, postId, last.id);
      if (g !== gen.current) return;
      const known = new Set(commentsRef.current.map((c) => c.id));
      const added = page.items.some((c) => !known.has(c.id));
      // 削除より前の状態で取った続きが後から届いても、削除したコメントを戻さない
      setComments((prev) => merge(prev, page.items.filter((c) => !deleted.current.has(c.id))));
      // 新しいコメントが1件も無い応答で同じafterを読み続けないよう、続きは無いものとする
      setHasMore(page.hasMore && added);
      setMore('idle');
    } catch (err) {
      if (g !== gen.current) return;
      if (isNotFound(err)) setStatus('notFound');
      // 失敗の後は、目印が見えていても自動では取り直さない
      else setMore('failed');
    } finally {
      if (g === gen.current) loadingMore.current = false;
    }
  }, [authedRequest, postId]);

  // 続きを読み終えたら、待たせていた自分のコメントを最後に足す
  // 最初の一覧を読み終える前に足すと、届いた一覧で置き換わって消えるため、読み終えてから足す
  useEffect(() => {
    if (cStatus !== 'ready' || hasMore || waiting.length === 0) return;
    setComments((prev) => merge(prev, waiting));
    setWaiting([]);
  }, [cStatus, hasMore, waiting]);

  // 自分のコメントを待たせている間は、目印が見えなくても続きを読み進める
  useEffect(() => {
    if (waiting.length > 0 && hasMore && more === 'idle' && cStatus === 'ready') loadMore();
  }, [waiting, hasMore, more, cStatus, comments, loadMore]);

  const sentinel = useRef<HTMLDivElement>(null);
  const canLoadMore = status === 'ready' && cStatus === 'ready' && hasMore && more === 'idle';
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
  }, [canLoadMore, comments, loadMore]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const updatePost = useCallback((id: number, patch: Partial<Post>) => {
    setPost((prev) => (prev && prev.id === id ? { ...prev, ...patch } : prev));
  }, []);
  const onLikeFailed = useCallback((err: unknown) => {
    if (isNotFound(err)) setStatus('notFound');
    else setToast(ACTION_FAILED);
  }, []);
  const like = useLike(authedRequest, updatePost, onLikeFailed);

  const addCommentCount = (diff: number) => setPost((prev) => (prev ? { ...prev, commentCount: Math.max(0, prev.commentCount + diff) } : prev));

  const sendComment = async (body: string) => {
    if (postId === null) return;
    const g = gen.current;
    let created: Comment;
    try {
      created = await createComment(authedRequest, postId, body);
    } catch (err) {
      if (g === gen.current && isNotFound(err)) setStatus('notFound');
      throw err;
    }
    if (g !== gen.current) return;
    addCommentCount(1);
    setWaiting((prev) => [...prev, created]);
  };

  const closeDialog = () => {
    returnFocus.current = deleting?.opener ?? null;
    setDeleting(null);
  };

  // 閉じた後の描画が終わってから戻す。削除して元のボタンが消えたときは、画面の見出しへ移す
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (deleting) return;
    const opener = returnFocus.current;
    if (!opener) return;
    returnFocus.current = null;
    if (opener.isConnected) opener.focus();
    else heading.current?.focus();
  });

  const onConfirmDelete = async () => {
    if (!deleting || deleteBusy || !post) return;
    setDeleteBusy(true);
    setToast('');
    if (deleting.kind === 'post') {
      try {
        await deletePost(authedRequest, post.id);
        navigate('/', { replace: true });
        return;
      } catch (err) {
        if (isNotFound(err)) {
          navigate('/', { replace: true });
          return;
        }
        setToast(ACTION_FAILED);
      } finally {
        setDeleteBusy(false);
      }
      closeDialog();
      return;
    }
    const { comment } = deleting;
    try {
      await deleteComment(authedRequest, comment.id);
      removeComment(comment.id);
    } catch (err) {
      // 404はもう消えているため、一覧からも消す
      if (isNotFound(err)) removeComment(comment.id);
      else setToast(ACTION_FAILED);
    } finally {
      setDeleteBusy(false);
      closeDialog();
    }
  };

  const removeComment = (id: number) => {
    deleted.current.add(id);
    if (!commentsRef.current.some((c) => c.id === id)) return;
    setComments((prev) => prev.filter((c) => c.id !== id));
    addCommentCount(-1);
  };

  return (
    <>
      <Header />
      <main className="main">
        <h1 ref={heading} className="visually-hidden" tabIndex={-1}>
          投稿の詳細
        </h1>
        <div className="section">
          <Link className="btn back" to="/">
            戻る
          </Link>
        </div>
        {status === 'loading' && <p className="section center muted">読み込み中です</p>}
        {status === 'failed' && <LoadFailed onRetry={load} />}
        {status === 'notFound' && (
          <div className="section center">
            <p>この投稿は見つかりません</p>
            <Link to="/">タイムラインへ</Link>
          </div>
        )}
        {status === 'ready' && post && (
          <>
            <PostCard
              post={post}
              mine={post.author.handle === me}
              linked={false}
              likeBusy={like.busy.has(post.id)}
              onLike={() => {
                setToast('');
                like.toggle(post);
              }}
              onDelete={(opener) => setDeleting({ kind: 'post', opener })}
            />
            <CommentForm send={sendComment} />
            <section aria-label="コメント">
              {cStatus === 'loading' && <p className="section center muted">読み込み中です</p>}
              {cStatus === 'failed' && <LoadFailed onRetry={() => loadComments(gen.current, post.id)} />}
              {cStatus === 'ready' && comments.length === 0 && waiting.length === 0 && (
                <p className="section center muted">まだコメントがありません</p>
              )}
              {comments.map((c) => (
                <CommentItem
                  key={c.id}
                  comment={c}
                  mine={c.author.handle === me}
                  onDelete={(opener) => setDeleting({ kind: 'comment', comment: c, opener })}
                />
              ))}
              <div aria-live="polite">
                {cStatus === 'ready' && hasMore && more !== 'failed' && (
                  <div ref={sentinel} className="section center muted">
                    {more === 'loading' ? '読み込み中…' : ''}
                  </div>
                )}
                {more === 'failed' && <LoadFailed onRetry={loadMore} />}
              </div>
            </section>
          </>
        )}
      </main>
      {deleting && (
        <ConfirmDialog
          message={deleting.kind === 'post' ? DELETE_POST_MESSAGE : DELETE_COMMENT_MESSAGE}
          busy={deleteBusy}
          onConfirm={onConfirmDelete}
          onCancel={closeDialog}
        />
      )}
      <div className="toast" role="status">
        {toast}
      </div>
    </>
  );
}

function CommentItem({ comment, mine, onDelete }: { comment: Comment; mine: boolean; onDelete: (opener: HTMLButtonElement) => void }) {
  return (
    <article className="card comment">
      <div className="card-head">
        <Link className="who" to={`/users/${comment.author.handle}`}>
          <span className="name">{comment.author.displayName}</span> <span className="muted">@{comment.author.handle}</span>
        </Link>
        <time className="time" dateTime={comment.createdAt} title={fullTime(comment.createdAt)}>
          {relativeTime(comment.createdAt)}
        </time>
        {mine && (
          <button className="btn del" type="button" onClick={(e) => onDelete(e.currentTarget)}>
            削除
          </button>
        )}
      </div>
      <p className="body">{comment.body}</p>
    </article>
  );
}
