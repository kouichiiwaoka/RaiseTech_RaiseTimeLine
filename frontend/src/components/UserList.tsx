import type { RefObject } from 'react';
import { Link } from 'react-router';
import type { UserSummary } from '../api/users';
import { LoadFailed } from './Feedback';
import { FollowButton } from './FollowButton';

/**
 * ユーザーの行（docs/design/screen-design.md「ユーザーの行」）。表示名・ユーザーID・自己紹介をその人のSCR-05へのリンクにし、
 * 自分以外にフォローのボタンを出す。自己紹介は2行までに省略する。
 */
export function UserRow({
  user,
  mine,
  busy,
  onToggle,
}: {
  user: UserSummary;
  mine: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  return (
    <article className="card user-row">
      <Link className="who user-link" to={`/users/${encodeURIComponent(user.handle)}`}>
        <span className="user-line">
          <span className="name">{user.displayName}</span> <span className="muted">@{user.handle}</span>
        </span>
        {user.bio && <span className="user-bio">{user.bio}</span>}
      </Link>
      {!mine && <FollowButton following={user.following} name={user.displayName} busy={busy} onToggle={onToggle} />}
    </article>
  );
}

/** ユーザーの行を並べ、続きの目印と、続きの読み込みの失敗を出す。表示はSCR-03の「読み込み中…」と同じ。 */
export function UserRows({
  items,
  me,
  hasMore,
  more,
  sentinel,
  followBusy,
  onToggle,
  onRetryMore,
}: {
  items: UserSummary[];
  me: string | undefined;
  hasMore: boolean;
  more: 'idle' | 'loading' | 'failed';
  sentinel: RefObject<HTMLDivElement | null>;
  followBusy: ReadonlySet<string>;
  onToggle: (user: UserSummary) => void;
  onRetryMore: () => void;
}) {
  // ユーザーIDは小文字で保存されるが、自分かの判定は大文字小文字に左右されないようにする
  const self = me?.toLowerCase();
  return (
    <>
      {items.map((u) => (
        <UserRow
          key={u.handle}
          user={u}
          mine={u.handle.toLowerCase() === self}
          busy={followBusy.has(u.handle)}
          onToggle={() => onToggle(u)}
        />
      ))}
      <div aria-live="polite">
        {hasMore && more !== 'failed' && (
          <div ref={sentinel} className="section center muted">
            {more === 'loading' ? '読み込み中…' : ''}
          </div>
        )}
        {more === 'failed' && <LoadFailed onRetry={onRetryMore} />}
      </div>
    </>
  );
}
