import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { useAuth } from './auth/AuthContext';
import { loginPath, safeNext } from './auth/next';
import { FollowListRoute } from './pages/FollowListPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SearchRoute } from './pages/SearchPage';
import { PostDetailPage } from './pages/PostDetailPage';
import { ProfileRoute } from './pages/ProfilePage';
import { SignupPage } from './pages/SignupPage';
import { TimelinePage } from './pages/TimelinePage';

/** ログインが要る画面は未ログインならログインへ、登録・ログインはログイン済みなら/へ移す。 */
function Gate({ need, children }: { need: 'signedIn' | 'signedOut'; children: ReactNode }) {
  const { status, retry, signedOutByUser, replaced } = useAuth();
  const location = useLocation();
  if (status === 'checking') return <p className="page">読み込み中です</p>;
  if (status === 'failed') {
    return (
      <div className="page">
        <p role="alert">読み込めませんでした</p>
        <button className="btn" type="button" onClick={retry}>
          もう一度読み込む
        </button>
      </div>
    );
  }
  if (status !== need) {
    // 自分でログアウトしたときと、別の人がログインしたときは戻る先を付けない。ログインしたら?next=の画面へ進む
    const to = need === 'signedIn' ? (signedOutByUser || replaced ? '/login' : loginPath(location.pathname, location.search)) : safeNext(location.search);
    return <Navigate to={to} replace />;
  }
  return children;
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Gate need="signedIn"><TimelinePage /></Gate>} />
      <Route path="/posts/:id" element={<Gate need="signedIn"><PostDetailPage /></Gate>} />
      <Route path="/users/:handle" element={<Gate need="signedIn"><ProfileRoute /></Gate>} />
      <Route path="/users/:handle/following" element={<Gate need="signedIn"><FollowListRoute tab="following" /></Gate>} />
      <Route path="/users/:handle/followers" element={<Gate need="signedIn"><FollowListRoute tab="followers" /></Gate>} />
      <Route path="/search" element={<Gate need="signedIn"><SearchRoute /></Gate>} />
      <Route path="/login" element={<Gate need="signedOut"><LoginPage /></Gate>} />
      <Route path="/signup" element={<Gate need="signedOut"><SignupPage /></Gate>} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
