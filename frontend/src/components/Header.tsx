import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';

/**
 * ヘッダー（docs/screen-design.md「ヘッダー」）。アプリ名は同じURLでも移動として扱い、タイムラインが読み直す。
 * 虫眼鏡のアイコンはユーザー検索（SCR-07）へ、表示名とユーザーIDは自分のプロフィール（SCR-05）へのリンクにする。
 */
export function Header() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [sending, setSending] = useState(false);

  const onLogout = async () => {
    setSending(true);
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <header className="header">
      <Link className="app-name" to="/">
        RaiseTimeLine
      </Link>
      <Link className="search-link" to="/search" aria-label="ユーザーを探す" title="ユーザーを探す">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
          <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <line x1="15.5" y1="15.5" x2="21" y2="21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </Link>
      <span className="me">
        <Link to={`/users/${user?.handle ?? ''}`}>
          {user?.displayName} <span className="muted">@{user?.handle}</span>
        </Link>
      </span>
      <button className="btn" type="button" onClick={onLogout} disabled={sending}>
        {sending ? '送信中' : 'ログアウト'}
      </button>
    </header>
  );
}
