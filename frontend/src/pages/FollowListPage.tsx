import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { getProfile, listFollows, type FollowTab, type Profile, type UserSummary } from '../api/users';
import { useAuth } from '../auth/AuthContext';
import { ACTION_FAILED, LoadFailed, TOAST_MS } from '../components/Feedback';
import { Header } from '../components/Header';
import { UserRows } from '../components/UserList';
import { useUserList } from '../lib/useUserList';

const EMPTY: Record<FollowTab, string> = {
  following: 'まだ誰もフォローしていません',
  followers: 'まだフォロワーがいません',
};

/**
 * SCR-08 フォローの一覧（docs/screen-design.md、F-16）。持ち主のプロフィールはユーザーIDが変わったときだけ読み直し、
 * タブを切り替えたときは一覧だけを作り直す。見出しをちらつかせず、前のタブの遅い応答を新しいタブに混ぜないため。
 */
export function FollowListRoute({ tab }: { tab: FollowTab }) {
  // Stryker disable next-line StringLiteral: URLの形からユーザーIDは必ずある
  const { handle = '' } = useParams();
  return <FollowListPage key={handle} handle={handle} tab={tab} />;
}

function FollowListPage({ handle, tab }: { handle: string; tab: FollowTab }) {
  const { authedRequest } = useAuth();
  const [owner, setOwner] = useState<Profile | null>(null);
  // Stryker disable next-line StringLiteral: 描画の直後に動くloadが同じ値を入れる
  const [status, setStatus] = useState<'loading' | 'ready' | 'notFound' | 'failed'>('loading');
  const gen = useRef(0);

  const load = useCallback(async () => {
    const g = ++gen.current;
    setStatus('loading');
    try {
      const p = await getProfile(authedRequest, handle);
      if (g !== gen.current) return;
      setOwner(p);
      setStatus('ready');
    } catch (err) {
      if (g !== gen.current) return;
      setStatus(err instanceof ApiError && err.status === 404 ? 'notFound' : 'failed');
    }
  },
  // Stryker disable next-line ArrayDeclaration: authedRequestは作り直されず、handleが変わると画面ごと作り直す
  [authedRequest, handle]);

  useEffect(() => {
    load();
    // Stryker disable next-line BlockStatement: 画面が消えた後の状態の更新はReactが無視し、番号は次の読み込みでも増える
    return () => {
      gen.current++;
    };
  },
  // Stryker disable next-line ArrayDeclaration: loadは作り直されない
  [load]);

  const base = `/users/${encodeURIComponent(owner?.handle ?? handle)}`;

  return (
    <>
      <Header />
      <main className="main">
        {status === 'loading' && <p className="section center muted">読み込み中です</p>}
        {status === 'failed' && <LoadFailed onRetry={load} />}
        {status === 'notFound' && <NotFound />}
        {
          // Stryker disable next-line ConditionalExpression, LogicalOperator: 持ち主とreadyは同時に入り、その後にreadyから変わらない
          status === 'ready' && owner && (
          <>
            <div className="section">
              <div className="list-head">
                <Link className="btn back" to={base}>
                  戻る
                </Link>
                <h1 className="list-owner">
                  {owner.displayName} <span className="muted">@{owner.handle}</span>
                </h1>
              </div>
              <nav className="tabs" aria-label="フォローの一覧">
                <Link className="tab" to={`${base}/following`} aria-current={tab === 'following' ? 'page' : undefined}>
                  フォロー中
                </Link>
                <Link className="tab" to={`${base}/followers`} aria-current={tab === 'followers' ? 'page' : undefined}>
                  フォロワー
                </Link>
              </nav>
            </div>
            <FollowList key={tab} handle={owner.handle} tab={tab} />
          </>
        )}
      </main>
    </>
  );
}

function NotFound() {
  return (
    <div className="section center">
      <h1 className="page-title">このユーザーは見つかりません</h1>
      <Link to="/">タイムラインへ</Link>
    </div>
  );
}

function FollowList({ handle, tab }: { handle: string; tab: FollowTab }) {
  const { user, authedRequest } = useAuth();
  const [toast, setToast] = useState('');
  const onActionFailed = useCallback(() => setToast(ACTION_FAILED), []);
  const fetchPage = useCallback(
    (last?: UserSummary) => listFollows(authedRequest, handle, tab, last?.followId),
    // Stryker disable next-line ArrayDeclaration: authedRequestは作り直されず、handleとtabが変わると一覧ごと作り直す
    [authedRequest, handle, tab],
  );
  const list = useUserList(authedRequest, fetchPage, onActionFailed);

  useEffect(() => {
    // Stryker disable next-line ConditionalExpression: 空のときに時計を動かしても、空の文字を空にするだけになる
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <>
      {list.status === 'loading' && (
        <p className="section center muted" role="status">
          読み込み中です
        </p>
      )}
      {(list.status === 'failed' || list.status === 'invalid') && <LoadFailed onRetry={list.load} />}
      {/* プロフィールを読んだ後に持ち主が消えたとき */}
      {list.status === 'notFound' && <NotFound />}
      {list.status === 'ready' && (
        <>
          {list.items.length === 0 && !list.hasMore && (
            <p className="section center muted" role="status">
              {EMPTY[tab]}
            </p>
          )}
          {/* フォローを外しても行は消さず、ボタンを「フォローする」に変える。押し間違えをその場で戻せるように */}
          <UserRows
            items={list.items}
            // Stryker disable next-line OptionalChaining: ログインしている間だけ描画するため、ユーザーは必ずある
            me={user?.handle}
            hasMore={list.hasMore}
            more={list.more}
            sentinel={list.sentinel}
            followBusy={list.followBusy}
            onToggle={(u) => {
              setToast('');
              list.toggleFollow(u);
            }}
            onRetryMore={list.loadMore}
          />
        </>
      )}
      <div className="toast" role="status">
        {toast}
      </div>
    </>
  );
}
