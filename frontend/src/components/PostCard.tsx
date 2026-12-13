import { Link } from 'react-router';
import type { Post } from '../api/posts';
import { fullTime, relativeTime } from '../lib/time';

/**
 * 投稿カード（docs/screen-design.md「投稿カード」）。linkedなら本文とコメントの数を詳細（SCR-04）へのリンクにする。
 * 表示名とユーザーIDはプロフィール（SCR-05）へのリンクにする。画像は画像の表示を作るときに足す。
 */
export function PostCard({
  post,
  mine,
  linked,
  likeBusy,
  onLike,
  onDelete,
}: {
  post: Post;
  mine: boolean;
  linked: boolean;
  likeBusy: boolean;
  onLike: () => void;
  onDelete: (opener: HTMLButtonElement) => void;
}) {
  const detail = `/posts/${post.id}`;
  const comments = (
    <>
      <span aria-hidden="true">💬</span> <span className="visually-hidden">コメント</span>
      {post.commentCount}
    </>
  );
  return (
    <article className="card">
      <div className="card-head">
        <Link className="who" to={`/users/${post.author.handle}`}>
          <span className="name">{post.author.displayName}</span> <span className="muted">@{post.author.handle}</span>
        </Link>
        <time className="time" dateTime={post.createdAt} title={fullTime(post.createdAt)}>
          {relativeTime(post.createdAt)}
        </time>
        {mine && (
          <button className="btn del" type="button" onClick={(e) => onDelete(e.currentTarget)}>
            削除
          </button>
        )}
      </div>
      {linked ? (
        <Link className="body body-link" to={detail}>
          {post.body}
        </Link>
      ) : (
        <p className="body">{post.body}</p>
      )}
      <div className="card-actions">
        {linked ? (
          <Link className="action" to={detail}>
            {comments}
          </Link>
        ) : (
          <span className="action">{comments}</span>
        )}
        <button
          className={post.liked ? 'action like liked' : 'action like'}
          type="button"
          aria-label={`${post.liked ? 'いいねを外す' : 'いいねする'} ${post.likeCount}`}
          aria-disabled={likeBusy || undefined}
          onClick={() => {
            // 押せなくするとフォーカスが外れるため、応答待ちはdisabledにせず押しても何もしない
            if (!likeBusy) onLike();
          }}
        >
          <span aria-hidden="true">{post.liked ? '♥' : '♡'}</span>
          {post.likeCount}
        </button>
      </div>
    </article>
  );
}
