import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as api from '../api/auth';
import { ApiError } from '../api/client';

/**
 * ログインの状態。アクセストークンはメモリだけに持つ（docs/technical-architecture.md「ログインの方式」）。
 * 読み込み直したときは、refreshのCookieで取り直す。
 */
type Status = 'checking' | 'signedIn' | 'signedOut' | 'failed';

/**
 * 実行中のrefreshを1本にまとめる。同じリフレッシュトークンで2回送ると、遅れた方が再使用とみなされ
 * 系列ごと失効する（docs/technical-architecture.md「ログインの方式」）。StrictModeでは効果が2回走るため要る。
 */
let pendingRefresh: Promise<api.AuthResponse> | null = null;
function refreshOnce(): Promise<api.AuthResponse> {
  if (!pendingRefresh) {
    pendingRefresh = api.refresh().finally(() => {
      pendingRefresh = null;
    });
  }
  return pendingRefresh;
}

interface AuthValue {
  status: Status;
  user: api.Me | null;
  token: string | null;
  signIn: (res: api.AuthResponse) => void;
  signOut: () => Promise<void>;
  retry: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('checking');
  const [session, setSession] = useState<api.AuthResponse | null>(null);

  const signIn = useCallback((res: api.AuthResponse) => {
    setSession(res);
    setStatus('signedIn');
  }, []);

  // 401なら未ログイン。通信の失敗や500ではログインを失ったと扱わず、読み込み直せるようにする
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    refreshOnce()
      .then((res) => {
        if (active) signIn(res);
      })
      .catch((err) => {
        if (!active) return;
        const unauthorized = err instanceof ApiError && err.status === 401;
        setStatus((s) => (s === 'checking' ? (unauthorized ? 'signedOut' : 'failed') : s));
      });
    return () => {
      active = false;
    };
  }, [signIn, attempt]);

  const retry = useCallback(() => {
    setStatus('checking');
    setAttempt((n) => n + 1);
  }, []);

  const token = session?.accessToken ?? null;
  const signOut = useCallback(async () => {
    try {
      await api.logout(token);
    } catch {
      // 失敗しても、この画面のログイン状態は消す
    }
    setSession(null);
    setStatus('signedOut');
  }, [token]);

  const value = useMemo(
    () => ({ status, user: session?.user ?? null, token, signIn, signOut, retry }),
    [status, session, token, signIn, signOut, retry],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthProviderの中で使います');
  return value;
}
