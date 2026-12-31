import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { createComment, deleteComment, listComments, type Comment } from '../api/comments';
import { deletePost, findPost, type Post } from '../api/posts';
import { useAuth } from '../auth/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ACTION_FAILED, DELETE_COMMENT_MESSAGE, DELETE_POST_MESSAGE, LoadFailed } from '../components/Feedback';
import { Header } from '../components/Header';
import { PostCard } from '../components/PostCard';
import { fullTime, relativeTime } from '../lib/time';
import { useLike } from '../lib/useLike';
import { useToast } from '../lib/useToast';
import { CommentForm } from './CommentForm';

const isNotFound = (err: unknown) => err instanceof ApiError && err.status === 404;

/** 同じidを2回出さないよう、足す側から既にあるidを除く。 */
function merge(base: Comment[], extra: Comment[]): Comment[] {
  const seen = new Set(base.map((c) => c.id));
  return [...base, ...extra.filter((c) => !seen.has(c.id))];
}

type Deleting = { kind: 'post' } | { kind: 'comment'; comment: Comment };

/** 別の投稿へ移った後に、前の投稿での削除の失敗が届いたときの文言。 */
const LATE_DELETE_FAILED = {
  post: '前の投稿を削除できませんでした',
  comment: '前の投稿のコメントを削除できませんでした',
};
/** 別の投稿へ移った後に、コメントの送信の失敗が届いたときの文言。COMMENT_FAILEDは、元の投稿へ戻っているとき。 */
const LATE_COMMENT_FAILED = '前の投稿にコメントできませんでした';
const COMMENT_FAILED = 'コメントできませんでした';

/**
 * SCR-04 投稿の詳細（docs/design/screen-design.md、F-07〜F-11）。
 * コメントは古い順に20件ずつ読み、自分が書いたコメントは、続きを読み終えてから最後に足して順番を崩さない。
 * 取得には世代番号を付け、別の投稿へ移った後に遅れて届いた応答は捨てる。削除とコメントの送信の失敗だけは、移った先でも知らせる。
 */
export function PostDetailPage() {
  const { user, authedRequest } = useAuth();
  // Stryker disable next-line OptionalChaining: ログインしている間だけ描画するため、ユーザーは必ずある
  const me = user?.handle;
  const navigate = useNavigate();
  const { id: rawId } = useParams();
  // Stryker disable next-line StringLiteral: URLの形からidは必ずある
  const postId = /^[1-9]\d*$/.test(rawId ?? '') ? Number(rawId) : null;

  const [post, setPost] = useState<Post | null>(null);
  // 下のwaitingまでと、loadingMoreの最初の値は、描画の直後に動くloadが同じ値を入れる
  // Stryker disable next-line StringLiteral: 上の理由
  const [status, setStatus] = useState<'loading' | 'ready' | 'notFound' | 'failed'>('loading');
  // Stryker disable next-line ArrayDeclaration: 同上
  const [comments, setComments] = useState<Comment[]>([]);
  // Stryker disable next-line BooleanLiteral: 同上
  const [hasMore, setHasMore] = useState(false);
  // Stryker disable next-line StringLiteral: 同上
  const [cStatus, setCStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  // Stryker disable next-line StringLiteral: 同上
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  // 書いたが、続きが残っているためまだ出していないコメント
  // Stryker disable next-line ArrayDeclaration: 同上
  const [waiting, setWaiting] = useState<Comment[]>([]);
  const [toast, setToast] = useToast();
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const gen = useRef(0);
  // 開いている投稿のid。待っていた応答が、今の投稿のものかを調べる。画面を離れたらnull
  const viewing = useRef<number | null>(null);
  // 続きを読む起点。読んだコメントを消しても位置を失わないよう、一覧とは別に持つ
  const lastRead = useRef<number | null>(null);
  const commentsRef = useRef(comments);
  commentsRef.current = comments;
  // Stryker disable next-line BooleanLiteral: 描画の直後に動くloadが同じ値を入れる
  const loadingMore = useRef(false);
  const deleted = useRef(new Set<number>());
  const postLoaded = useRef(false);
  // 届いた数が、前に開いたときに送った削除やコメントの前か後かを見分けられないときの印。付いている間は、足し引きをせずに取り直す
  const recounting = useRef(false);
  const recountNo = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);

  const loadComments = useCallback(
    async (g: number, id: number) => {
      setCStatus('loading');
      try {
        const page = await listComments(authedRequest, id);
        if (g !== gen.current) return;
        lastRead.current = page.items[page.items.length - 1]?.id ?? null;
        // 削除より前の状態で取った一覧が後から届いても、削除したコメントを戻さない
        setComments(page.items.filter((c) => !deleted.current.has(c.id)));
        setHasMore(page.hasMore);
        setCStatus('ready');
      } catch (err) {
        if (g !== gen.current) return;
        if (isNotFound(err)) setStatus('notFound');
        else setCStatus('failed');
      }
    },
    // Stryker disable next-line ArrayDeclaration: authedRequestは作り直されない
    [authedRequest],
  );

  /** コメントの数だけを取り直す。失敗しても知らせず、次に開いたときに合わせる。 */
  const recount = useCallback(
    async (id: number) => {
      const g = gen.current;
      // Stryker disable next-line UpdateOperator: 番号は毎回違えばよく、増やしても減らしても同じ
      const no = ++recountNo.current;
      const isLatest = () => g === gen.current && no === recountNo.current;
      try {
        const { commentCount } = await findPost(authedRequest, id);
        if (isLatest()) setPost((prev) => prev && { ...prev, commentCount });
      } catch (err) {
        if (isLatest() && isNotFound(err)) setStatus('notFound');
      }
    },
    // Stryker disable next-line ArrayDeclaration: authedRequestは作り直されない
    [authedRequest],
  );

  const load = useCallback(async () => {
    const g = ++gen.current;
    postLoaded.current = false;
    recounting.current = false;
    // Stryker disable next-line CallExpression: 読み込み中は投稿を出さず、出すときは届いた投稿に置き換わる
    setPost(null);
    setComments([]);
    // Stryker disable next-line BooleanLiteral, CallExpression: コメントを読み終えるまで使わず、読み終えたら応答の値が入る
    setHasMore(false);
    setWaiting([]);
    setMore('idle');
    loadingMore.current = false;
    viewing.current = postId;
    // 前の投稿の確認と知らせを残さない。確認を残すと、移った先の投稿を消せてしまう
    setDeleting(null);
    setDeleteBusy(false);
    setToast('');
    if (postId === null) {
      setStatus('notFound');
      return;
    }
    setStatus('loading');
    // Stryker disable next-line StringLiteral, CallExpression: 投稿が届くまで使わず、届いたらloadCommentsが同じ値を入れる
    setCStatus('loading');
    try {
      const found = await findPost(authedRequest, postId);
      if (g !== gen.current) return;
      setPost(found);
      setStatus('ready');
      postLoaded.current = true;
      if (recounting.current) recount(postId);
    } catch (err) {
      if (g !== gen.current) return;
      setStatus(isNotFound(err) ? 'notFound' : 'failed');
      return;
    }
    loadComments(g, postId);
  }, [authedRequest, postId, loadComments, recount, setToast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(
    () => () => {
      gen.current++;
      viewing.current = null;
    },
    [],
  );

  const loadMore = useCallback(async () => {
    const from = lastRead.current;
    // Stryker disable next-line ConditionalExpression: 続きがあるときだけ呼ぶため、起点とidは必ずある
    if (from === null || postId === null) return;
    if (loadingMore.current) return;
    const g = gen.current;
    loadingMore.current = true;
    setMore('loading');
    try {
      const page = await listComments(authedRequest, postId, from);
      if (g !== gen.current) return;
      const to = page.items[page.items.length - 1]?.id ?? from;
      lastRead.current = to;
      // 削除より前の状態で取った続きが後から届いても、削除したコメントを戻さない
      setComments((prev) => merge(prev, page.items.filter((c) => !deleted.current.has(c.id))));
      // 起点より後のコメントが無い応答で同じafterを読み続けないよう、続きは無いものとする
      setHasMore(page.hasMore && to > from);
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
    // 移って戻った後は、送信の応答より先に消していることや、後に書いたコメントが先に出ていることがある
    setComments((prev) => merge(prev, waiting.filter((c) => !deleted.current.has(c.id))).sort((a, b) => a.id - b.id));
    setWaiting([]);
  }, [cStatus, hasMore, waiting]);

  // 自分のコメントを待たせている間は、目印が見えなくても続きを読み進める
  useEffect(() => {
    if (
      waiting.length > 0 &&
      hasMore &&
      more === 'idle' &&
      // Stryker disable next-line ConditionalExpression: 続きありになるのは、コメントを読み終えたときだけ
      cStatus === 'ready'
    )
      loadMore();
  }, [waiting, hasMore, more, cStatus, comments, loadMore]);

  const sentinel = useRef<HTMLDivElement>(null);
  const canLoadMore =
    status === 'ready' &&
    // Stryker disable next-line ConditionalExpression: 続きありになるのは、コメントを読み終えたときだけ
    cStatus === 'ready' &&
    hasMore &&
    more === 'idle';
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

  const updatePost = useCallback((id: number, patch: Partial<Post>) => {
    setPost((prev) => (prev && prev.id === id ? { ...prev, ...patch } : prev));
  }, []);
  const onLikeFailed = useCallback((err: unknown, id: number) => {
    if (id !== viewing.current) return;
    if (isNotFound(err)) setStatus('notFound');
    else setToast(ACTION_FAILED);
  }, [setToast]);
  const like = useLike(authedRequest, updatePost, onLikeFailed);

  const addCommentCount = (diff: number, id: number) => {
    if (recounting.current) recount(id);
    else setPost((prev) => (prev ? { ...prev, commentCount: Math.max(0, prev.commentCount + diff) } : prev));
  };

  const sendComment = async (body: string) => {
    // Stryker disable next-line ConditionalExpression: 入力欄は投稿を読めたときだけ出るため、idは必ずある
    if (postId === null) return;
    const g = gen.current;
    let created: Comment;
    try {
      created = await createComment(authedRequest, postId, body);
    } catch (err) {
      const here = viewing.current === postId;
      if (here && isNotFound(err)) setStatus('notFound');
      // 移った後は、送った入力欄がもう無い
      else if (g !== gen.current) setToast(here ? COMMENT_FAILED : LATE_COMMENT_FAILED);
      throw err;
    }
    if (viewing.current !== postId) return;
    // 移って戻っていたら、届いた数に書いたコメントが入っているか分からない
    if (g !== gen.current) recounting.current = true;
    if (postLoaded.current) addCommentCount(1, postId);
    setWaiting((prev) => [...prev, created]);
  };

  const openDialog = (target: Deleting, opener: HTMLButtonElement) => {
    returnFocus.current = opener;
    setDeleting(target);
  };
  const closeDialog = () => setDeleting(null);

  // 閉じた後の描画が終わってから戻す。削除や別の投稿への移動で元のボタンが消えたときは、画面の見出しへ移す
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (deleting) return;
    const opener = returnFocus.current;
    if (!opener) return;
    returnFocus.current = null;
    if (opener.isConnected) opener.focus();
    else {
      // Stryker disable next-line OptionalChaining: 描画の後なので見出しは必ずある
      heading.current?.focus();
    }
  });

  const onConfirmDelete = async () => {
    if (!post || !deleting || deleteBusy) return;
    const g = gen.current;
    setDeleteBusy(true);
    setToast('');
    const onDeleted = () => {
      if (deleting.kind === 'comment') removeComment(deleting.comment.id, post.id);
      else if (viewing.current === post.id) navigate('/', { replace: true });
    };
    try {
      if (deleting.kind === 'post') await deletePost(authedRequest, post.id);
      else await deleteComment(authedRequest, deleting.comment.id);
      onDeleted();
    } catch (err) {
      // 404はもう消えているため、消せたときと同じにする
      if (isNotFound(err)) onDeleted();
      else setToast(viewing.current === post.id ? ACTION_FAILED : LATE_DELETE_FAILED[deleting.kind]);
    }
    // 別の投稿へ移った後は、移った先で開いた確認に触らない
    if (g !== gen.current) return;
    setDeleteBusy(false);
    closeDialog();
  };

  /** 削除を送った後に別の投稿へ移り、戻っていることもある。ownerはコメントの付いた投稿のid。 */
  const removeComment = (id: number, owner: number) => {
    // 戻った後にもう一度消したときは、先に届いた応答で済んでいる
    if (deleted.current.has(id)) return;
    deleted.current.add(id);
    if (viewing.current !== owner) return;
    const shown = commentsRef.current.some((c) => c.id === id);
    setComments((prev) => prev.filter((c) => c.id !== id));
    // 一覧に出ていれば、数にも入っている。出ていなければ、届いた数が削除の前か後か分からない
    // 例外は、送信を待つ間に移って戻り、応答より先に消したとき。数に入っていないことがあり、送信の応答が届いたら取り直して合わせる
    if (!shown) recounting.current = true;
    if (postLoaded.current) addCommentCount(-1, owner);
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
              onDelete={(opener) => openDialog({ kind: 'post' }, opener)}
            />
            <CommentForm send={sendComment} />
            <section aria-label="コメント">
              {cStatus === 'loading' && <p className="section center muted">読み込み中です</p>}
              {cStatus === 'failed' && <LoadFailed onRetry={() => loadComments(gen.current, post.id)} />}
              {cStatus === 'ready' && comments.length === 0 && !hasMore && waiting.length === 0 && (
                <p className="section center muted">まだコメントがありません</p>
              )}
              {comments.map((c) => (
                <CommentItem
                  key={c.id}
                  comment={c}
                  mine={c.author.handle === me}
                  onDelete={(opener) => openDialog({ kind: 'comment', comment: c }, opener)}
                />
              ))}
              <div aria-live="polite">
                {hasMore &&
                  // Stryker disable next-line ConditionalExpression: 続きありになるのは、コメントを読み終えたときだけ
                  cStatus === 'ready' &&
                  more !== 'failed' && (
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
