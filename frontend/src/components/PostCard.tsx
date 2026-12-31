import { type RefObject, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Post } from '../api/posts';
import { fullTime, relativeTime } from '../lib/time';
import { useImageUrls } from '../lib/useImageUrl';
import { IMAGE_FAILED, ImageViewer } from './ImageViewer';

/**
 * 要素が画面に入った（手前200pxまで近づいた）らtrueにし、以後は監視をやめてtrueのままにする。
 * スクロールで空の枠を見せないよう少し手前から取る。IntersectionObserverが無ければすぐtrueにする。
 */
function useShown(ref: RefObject<HTMLElement | null>) {
  const [shown, setShown] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (shown || !el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          setShown(true);
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  },
  // Stryker disable next-line ArrayDeclaration: 見えたときにその場で監視をやめるため、効果が動き直さなくても変わらない
  [ref, shown]);
  return shown;
}

/**
 * 投稿の画像。1枚は幅いっぱい、2枚以上は2列に、切り抜いて大きさをそろえて並べる。
 * 選ぶとMDL-03を開き、閉じたら選んだ画像のボタンへフォーカスを戻す。
 */
function PostImages({ post }: { post: Post }) {
  const frame = useRef<HTMLDivElement>(null);
  const shown = useShown(frame);
  const states = useImageUrls(
    post.images.map((i) => i.id),
    shown,
  );
  const [open, setOpen] = useState<number | null>(null);
  // Stryker disable next-line ArrayDeclaration: 描画のときに画像の番号の場所へボタンを入れるため、最初の中身は使わない
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const alts = post.images.map((_, i) => `${post.author.displayName}さんの投稿の画像${i + 1}`);

  const close = () => {
    const opener = open;
    setOpen(null);
    // Stryker disable next-line ConditionalExpression, OptionalChaining: 拡大は画像のボタンからだけ開くため、番号とボタンは必ずある
    if (opener !== null) buttons.current[opener]?.focus();
  };

  return (
    <>
      <div ref={frame} data-lazy-images="" className={post.images.length === 1 ? 'post-images single' : 'post-images'}>
        {post.images.map((image, i) => {
          // Stryker disable next-line ObjectLiteral, StringLiteral: 取れた・失敗のどちらでもなければ、同じ空の枠を出す
          const state = states[i] ?? { status: 'loading' };
          return (
            <button
              key={image.id}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              className="post-image"
              type="button"
              aria-label={state.status === 'ready' ? undefined : alts[i]}
              onClick={() => setOpen(i)}
            >
              {state.status === 'ready' ? (
                <img src={state.url} alt={alts[i]} width={image.width} height={image.height} />
              ) : (
                <span className="post-image-message">{state.status === 'failed' ? IMAGE_FAILED : ''}</span>
              )}
            </button>
          );
        })}
      </div>
      {open !== null && <ImageViewer images={states} alts={alts} start={open} onClose={close} />}
    </>
  );
}

/**
 * 投稿カード（docs/design/screen-design.md「投稿カード」）。linkedなら本文とコメントの数を詳細（SCR-04）へのリンクにする。
 * 表示名とユーザーIDはプロフィール（SCR-05）へのリンクにする。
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
      {post.images.length > 0 && <PostImages post={post} />}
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
