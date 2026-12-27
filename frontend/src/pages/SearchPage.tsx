import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { searchUsers, type UserSummary } from '../api/users';
import { useAuth } from '../auth/AuthContext';
import { ACTION_FAILED, LoadFailed, TOAST_MS } from '../components/Feedback';
import { Header } from '../components/Header';
import { UserRows } from '../components/UserList';
import { useUserList } from '../lib/useUserList';

export const HANDLE_RULE = 'ユーザーIDは半角の英数字と_で15文字までです';
const BEFORE_SEARCH = 'ユーザーIDの先頭の文字を入力してください';

/** APIと同じく、前後の空白と先頭の@を1つ取り除き、英大文字を小文字に直す。 */
export function normalizePrefix(raw: string): string {
  let s = raw.trim();
  if (s.startsWith('@')) s = s.slice(1);
  return s.toLowerCase();
}
const VALID = /^[a-z0-9_]{1,15}$/;

/**
 * SCR-07 ユーザー検索（docs/screen-design.md、F-17）。検索した文字はURLの?q=に入れ、プロフィールから戻ったときも同じ結果を出す。
 * 読んでいた位置までは戻さず、最初の20人から読み直す。同じ文字でもう一度検索したときも読み直すよう、移動のたびに作り直す。
 */
export function SearchRoute() {
  const location = useLocation();
  return <SearchPage key={location.key} />;
}

function SearchPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // Stryker disable next-line StringLiteral: ?q=が無いときの文字は、検索にも誤りの判定にも使わない
  const q = normalizePrefix(params.get('q') ?? '');
  const [input, setInput] = useState(params.get('q') ?? '');
  // 「@」だけのように、整えると空になる文字で開いたときも入力の誤りとして扱う
  const rawFilled = (params.get('q') ?? '').trim() !== '';
  const [inputError, setInputError] = useState(rawFilled && !VALID.test(q) ? HANDLE_RULE : '');
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Stryker disable next-line OptionalChaining: 描画の後なので要素は必ずある
    field.current?.focus();
  }, []);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (input.trim() === '') return;
    const next = normalizePrefix(input);
    if (!VALID.test(next)) {
      setInputError(HANDLE_RULE);
      return;
    }
    navigate(`/search?q=${encodeURIComponent(next)}`);
  };

  return (
    <>
      <Header />
      <main className="main">
        <h1 className="visually-hidden">ユーザー検索</h1>
        <form className="section search-form" onSubmit={onSubmit} noValidate>
          <div className="search-bar">
            <label className="visually-hidden" htmlFor="search-handle">
              ユーザーID
            </label>
            <input
              id="search-handle"
              ref={field}
              type="search"
              placeholder="ユーザーIDを入力"
              value={input}
              aria-invalid={inputError ? true : undefined}
              aria-describedby="search-error"
              onChange={(e) => {
                setInput(e.target.value);
                setInputError('');
              }}
            />
            <button className="btn primary" type="submit" disabled={input.trim() === ''}>
              検索
            </button>
          </div>
          <p id="search-error" className="error" role="alert">
            {inputError}
          </p>
        </form>
        {!rawFilled && <p className="section center muted">{BEFORE_SEARCH}</p>}
        {VALID.test(q) &&
          // Stryker disable next-line ConditionalExpression, StringLiteral: 空の文字はVALIDにも合わない
          q !== '' && <SearchResults prefix={q} />}
      </main>
    </>
  );
}

function SearchResults({ prefix }: { prefix: string }) {
  const { user, authedRequest } = useAuth();
  const [toast, setToast] = useState('');
  const onActionFailed = useCallback(() => setToast(ACTION_FAILED), []);
  const fetchPage = useCallback(
    (last?: UserSummary) => searchUsers(authedRequest, prefix, last?.handle),
    // Stryker disable next-line ArrayDeclaration: authedRequestは作り直されず、検索の文字が変わると画面ごと作り直す
    [authedRequest, prefix],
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
      {list.status === 'failed' && <LoadFailed onRetry={list.load} />}
      {/* 画面で確かめた後もAPIが400を返したときは、APIの文言ではなく画面の文言を出す */}
      {list.status === 'invalid' && (
        <p className="section center error" role="alert">
          {HANDLE_RULE}
        </p>
      )}
      {list.status === 'ready' && (
        <>
          {list.items.length === 0 && !list.hasMore && (
            <p className="section center muted" role="status">
              該当するユーザーはいません
            </p>
          )}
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
