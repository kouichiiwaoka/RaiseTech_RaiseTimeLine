import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as api from '../api/auth';
import { ApiError, request, type RequestOptions } from '../api/client';

/**
 * ログインの状態。アクセストークンはメモリだけに持つ（docs/design/technical-architecture.md「ログインの方式」）。
 * 読み込み直したときは、refreshのCookieで取り直す。
 */
type Status = 'checking' | 'signedIn' | 'signedOut' | 'failed';

/**
 * 実行中のrefreshを1本にまとめる。同じリフレッシュトークンで2回送ると、遅れた方が再使用とみなされ
 * 系列ごと失効する（docs/design/technical-architecture.md「ログインの方式」）。StrictModeでは効果が2回走るため要る。
 */
let pendingRefresh: Promise<api.AuthResponse> | null = null;
function refreshOnce(): Promise<api.AuthResponse> {
  if (!pendingRefresh) {
    const sent = api.refresh().finally(() => {
      if (pendingRefresh === sent) pendingRefresh = null;
    });
    pendingRefresh = sent;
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
  /** 別のタブで別の人がログインしたため、ログイン画面へ移ったか。戻る先（?next=）は付けない */
  replaced: boolean;
  /** 自分でログアウトしたか。ログイン画面へ移るときに、戻る先（?next=）を付けない */
  signedOutByUser: boolean;
  /** ログアウトがサーバーに届いたか確かめられず、この端末にログインの状態が残っているかもしれないか */
  signOutFailed: boolean;
  /** ログアウトを送り直しているか。成功の応答はCookieを消すため、終わるまでログインと登録を送らない */
  signingOut: boolean;
  /** ログインか登録の応答を待っているか。画面を移っても続くため、画面ごとではなくここで持つ */
  signingIn: boolean;
  /** ログインか登録を送る。応答を待つ間は、ログアウトを送り直せなくする */
  whileSigningIn: <T>(send: () => Promise<T>) => Promise<T>;
  signIn: (res: api.AuthResponse) => void;
  signOut: () => Promise<void>;
  /** 失敗したログアウトを同じトークンで送り直し、成功したかを返す */
  retrySignOut: () => Promise<boolean>;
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
  const [replaced, setReplaced] = useState(false);
  const [signedOutByUser, setSignedOutByUser] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const signingOutRef = useRef(false);
  // 画面を移って続けて送ることもあるため、数で持つ
  const [signingInCount, setSigningInCount] = useState(0);
  const signingInRef = useRef(0);
  // 失敗したログアウトを送り直すためのトークン。期限が切れていてもログアウトには使える
  const unfinishedRef = useRef<string | null>(null);
  // 送り直しでは、stateの反映を待たずに新しいトークンを使うため、refにも持つ
  const tokenRef = useRef<string | null>(null);
  // 自分でログアウトした後に届いた401では、refreshも期限切れの表示もしない
  // Stryker disable next-line BooleanLiteral: ログインするとfalseにするため、最初の値は使わない
  const loggedOutRef = useRef(false);
  const userIdRef = useRef<number | null>(null);
  // ログインするときと、期限切れなどでログイン画面へ移すときに進める。前のログインで始めた要求の結果で、今のログインを変えないため
  const generationRef = useRef(0);

  /** 同じ人のまま、作り直したトークンに替える。 */
  const renew = useCallback((res: api.AuthResponse) => {
    tokenRef.current = res.accessToken;
    setSession(res);
  }, []);

  const signIn = useCallback((res: api.AuthResponse) => {
    generationRef.current += 1;
    // 前の人のCookieで始めたrefreshの結果を、この人の要求に使わない
    pendingRefresh = null;
    loggedOutRef.current = false;
    userIdRef.current = res.user.id;
    renew(res);
    setExpired(false);
    setReplaced(false);
    setSignedOutByUser(false);
    // ログインするとCookieが新しいものに変わるため、前のログアウトの送り直しは要らない
    unfinishedRef.current = null;
    setSignOutFailed(false);
    setStatus('signedIn');
    // Stryker disable next-line ArrayDeclaration: 作り直されない
  }, [renew]);

  /** ログイン画面へ移す。期限切れか、別の人がログインしたか（byOther）で知らせを変える。 */
  const expire = useCallback((byOther = false) => {
    generationRef.current += 1;
    tokenRef.current = null;
    setSession(null);
    setExpired(!byOther);
    setReplaced(byOther);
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
  const sendLogout = useCallback(async (accessToken: string | null) => {
    try {
      await api.logout(accessToken);
      unfinishedRef.current = null;
      setSignOutFailed(false);
      return true;
    } catch {
      unfinishedRef.current = accessToken;
      setSignOutFailed(true);
      return false;
    }
  }, []);

  const signOut = useCallback(async () => {
    // 応答を待つ間に画面を移ると、もう一度押せる。2回送ると、後の応答が次のログインを消すため、1回だけにする
    if (loggedOutRef.current) return;
    loggedOutRef.current = true;
    // 失敗しても、この画面のログイン状態は消す
    await sendLogout(tokenRef.current);
    tokenRef.current = null;
    setSession(null);
    setExpired(false);
    setSignedOutByUser(true);
    setStatus('signedOut');
    // Stryker disable next-line ArrayDeclaration: 作り直されない
  }, [sendLogout]);

  const whileSigningIn = useCallback(async <T,>(send: () => Promise<T>): Promise<T> => {
    signingInRef.current += 1;
    setSigningInCount(signingInRef.current);
    try {
      return await send();
    } finally {
      signingInRef.current -= 1;
      setSigningInCount(signingInRef.current);
    }
  }, []);

  const retrySignOut = useCallback(async () => {
    // ログインの応答より後に届くと、ログアウトの応答が新しいログインのCookieまで消すため、重ねて送らない
    if (signingOutRef.current || signingInRef.current > 0) return false;
    signingOutRef.current = true;
    setSigningOut(true);
    const done = await sendLogout(unfinishedRef.current);
    signingOutRef.current = false;
    setSigningOut(false);
    return done;
    // Stryker disable next-line ArrayDeclaration: 作り直されない
  }, [sendLogout]);

  const authedRequest = useCallback(
    async <T,>(path: string, init: Omit<RequestOptions, 'token'>): Promise<T> => {
      const generation = generationRef.current;
      // 応答を待つ間に、このタブでログアウトかログインをしたか。したら送り直さず、今のログインも変えない
      const outdated = () => loggedOutRef.current || generationRef.current !== generation;
      try {
        return await request<T>(path, { ...init, token: tokenRef.current });
      } catch (err) {
        if (!isUnauthorized(err) || outdated()) throw err;
      }
      // refreshが500や通信の失敗なら、ログインは失わずに操作の失敗として返す
      let fresh: api.AuthResponse;
      try {
        fresh = await refreshOnce();
      } catch (err) {
        if (isUnauthorized(err) && !outdated()) expire();
        throw err;
      }
      if (outdated()) throw new ApiError(401, 'ログアウトしました');
      // Cookieはタブで共用するため、別のタブで別の人がログインすると、その人のトークンが返る。その人の名義で送らない
      if (fresh.user.id !== userIdRef.current) {
        expire(true);
        throw new ApiError(401, '別の人がログインしました');
      }
      renew(fresh);
      try {
        return await request<T>(path, { ...init, token: fresh.accessToken });
      } catch (err) {
        if (isUnauthorized(err) && !outdated()) expire();
        throw err;
      }
    },
    // Stryker disable next-line ArrayDeclaration: どちらの関数も作り直されない
    [renew, expire],
  );

  const value = useMemo(
    () => ({
      status, user: session?.user ?? null, token, expired, replaced, signedOutByUser, signOutFailed, signingOut, signingIn: signingInCount > 0,
      whileSigningIn, signIn, signOut, retrySignOut, updateUser, retry, authedRequest,
    }),
    [
      status, session, token, expired, replaced, signedOutByUser, signOutFailed, signingOut, signingInCount,
      whileSigningIn, signIn, signOut, retrySignOut, updateUser, retry, authedRequest,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthProviderの中で使います');
  return value;
}
