import { Link } from 'react-router';
import type { Post } from '../api/posts';
import { fullTime, relativeTime } from '../lib/time';

/**
 * 投稿カード（docs/screen-design.md「投稿カード」）。linkedなら本文とコメントの数を詳細（SCR-04）へのリンクにする。
 * 画像と表示名のリンク（SCR-05）は、それぞれの画面を作るときに足す。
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
        <span className="who">
          <span className="name">{post.author.displayName}</span> <span className="muted">@{post.author.handle}</span>
        </span>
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
