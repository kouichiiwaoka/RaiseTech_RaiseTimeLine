import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as api from '../api/auth';
import { ApiError, request, type RequestOptions } from '../api/client';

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

const isUnauthorized = (err: unknown) => err instanceof ApiError && err.status === 401;

interface AuthValue {
  status: Status;
  user: api.Me | null;
  token: string | null;
  /** 期限切れでログイン画面へ移ったか。ログイン画面で「もう一度ログインしてください」を出す */
  expired: boolean;
  /** 自分でログアウトしたか。ログイン画面へ移るときに、戻る先（?next=）を付けない */
  signedOutByUser: boolean;
  signIn: (res: api.AuthResponse) => void;
  signOut: () => Promise<void>;
  /** プロフィールの編集の後に、ヘッダーに出す自分の表示名を変える */
  updateUser: (patch: Pick<api.Me, 'displayName'>) => void;
  retry: () => void;
  /** アクセストークンを付けて送る。401なら1回だけrefreshして送り直し、refreshも401なら期限切れにする */
  authedRequest: <T>(path: string, init: Omit<RequestOptions, 'token'>) => Promise<T>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('checking');
  const [session, setSession] = useState<api.AuthResponse | null>(null);
  const [expired, setExpired] = useState(false);
  const [signedOutByUser, setSignedOutByUser] = useState(false);
  // 送り直しでは、stateの反映を待たずに新しいトークンを使うため、refにも持つ
  const tokenRef = useRef<string | null>(null);
  // 自分でログアウトした後に届いた401では、refreshも期限切れの表示もしない
  // Stryker disable next-line BooleanLiteral: ログインするとfalseにするため、最初の値は使わない
  const loggedOutRef = useRef(false);

  const signIn = useCallback((res: api.AuthResponse) => {
    loggedOutRef.current = false;
    tokenRef.current = res.accessToken;
    setSession(res);
    setExpired(false);
    setSignedOutByUser(false);
    setStatus('signedIn');
  }, []);

  const expire = useCallback(() => {
    if (loggedOutRef.current) return;
    tokenRef.current = null;
    setSession(null);
    setExpired(true);
    setStatus('signedOut');
  }, []);

  // 401なら未ログイン。通信の失敗や500ではログインを失ったと扱わず、読み込み直せるようにする
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    refreshOnce()
      .then((res) => {
        // 下のactiveの4か所：効果が2回動いても1本のrefreshを共用し、同じ結果を2回入れるだけになる。
        // 読み直し（retry）は前のrefreshが終わった後にだけ押せ、画面が消えた後の状態の更新はReactが無視する
        // Stryker disable next-line ConditionalExpression: 上の理由
        if (active) signIn(res);
      })
      .catch((err) => {
        // Stryker disable next-line ConditionalExpression: 同上
        if (!active) return;
        setStatus((s) => (s === 'checking' ? (isUnauthorized(err) ? 'signedOut' : 'failed') : s));
      });
    // Stryker disable next-line BlockStatement: 同上
    return () => {
      // Stryker disable next-line BooleanLiteral: 同上
      active = false;
    };
  }, [signIn, attempt]);

  const retry = useCallback(() => {
    setStatus('checking');
    // Stryker disable next-line ArithmeticOperator: 値が変わりさえすれば読み直す
    setAttempt((n) => n + 1);
  }, []);

  const updateUser = useCallback((patch: Pick<api.Me, 'displayName'>) => {
    setSession((s) => (s ? { ...s, user: { ...s.user, ...patch } } : s));
  }, []);

  const token = session?.accessToken ?? null;
  const signOut = useCallback(async () => {
    loggedOutRef.current = true;
    try {
      await api.logout(tokenRef.current);
    } catch {
      // 失敗しても、この画面のログイン状態は消す
    }
    tokenRef.current = null;
    setSession(null);
    setExpired(false);
    setSignedOutByUser(true);
    setStatus('signedOut');
  }, []);

  const authedRequest = useCallback(
    async <T,>(path: string, init: Omit<RequestOptions, 'token'>): Promise<T> => {
      try {
        return await request<T>(path, { ...init, token: tokenRef.current });
      } catch (err) {
        if (!isUnauthorized(err) || loggedOutRef.current) throw err;
      }
      // refreshが500や通信の失敗なら、ログインは失わずに操作の失敗として返す
      let fresh: api.AuthResponse;
      try {
        fresh = await refreshOnce();
      } catch (err) {
        if (isUnauthorized(err)) expire();
        throw err;
      }
      if (loggedOutRef.current) throw new ApiError(401, 'ログアウトしました');
      signIn(fresh);
      try {
        return await request<T>(path, { ...init, token: fresh.accessToken });
      } catch (err) {
        if (isUnauthorized(err)) expire();
        throw err;
      }
    },
    // Stryker disable next-line ArrayDeclaration: どちらの関数も作り直されない
    [signIn, expire],
  );

  const value = useMemo(
    () => ({ status, user: session?.user ?? null, token, expired, signedOutByUser, signIn, signOut, updateUser, retry, authedRequest }),
    [status, session, token, expired, signedOutByUser, signIn, signOut, updateUser, retry, authedRequest],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthProviderの中で使います');
  return value;
}
