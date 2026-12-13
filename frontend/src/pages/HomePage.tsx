import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';

/** ログイン後の仮の画面。タイムライン（SCR-03）を作るまで、ログインできたことだけを示す。 */
export function HomePage() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [sending, setSending] = useState(false);

  const onLogout = async () => {
    setSending(true);
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <main className="page">
      <h1>ログインしました</h1>
      <p>
        {user?.displayName}さん（@{user?.handle}）
      </p>
      <button className="btn" type="button" onClick={onLogout} disabled={sending}>
        {sending ? '送信中' : 'ログアウト'}
      </button>
    </main>
  );
}
