import type { Post } from '../api/posts';
import { fullTime, relativeTime } from '../lib/time';

/**
 * 投稿カード（docs/screen-design.md「投稿カード」）。画像・いいね・コメントはAPIができてから足す。
 * 表示名と本文のリンク（SCR-05・SCR-04）も、それぞれの画面を作るときに付ける。
 */
export function PostCard({ post, mine, onDelete }: { post: Post; mine: boolean; onDelete: (opener: HTMLButtonElement) => void }) {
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
      <p className="body">{post.body}</p>
    </article>
  );
}
