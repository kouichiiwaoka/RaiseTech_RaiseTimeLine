import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';

/**
 * ヘッダー（docs/screen-design.md「ヘッダー」）。アプリ名は同じURLでも移動として扱い、タイムラインが読み直す。
 * 「探す」（SCR-07）と自分のプロフィール（SCR-05）へのリンクは、それぞれの画面を作るときに足す。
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
      <span className="me">
        {user?.displayName} <span className="muted">@{user?.handle}</span>
      </span>
      <button className="btn" type="button" onClick={onLogout} disabled={sending}>
        {sending ? '送信中' : 'ログアウト'}
      </button>
    </header>
  );
}
