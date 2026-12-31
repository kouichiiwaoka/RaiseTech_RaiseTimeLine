import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { login } from '../api/auth';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Field } from '../components/Field';
import { SEND_FAILED } from './SignupPage';

const WRONG = 'メールアドレスかパスワードが違います';
const EXPIRED = 'もう一度ログインしてください';
const REPLACED = '別の人がログインしたため、この画面のログインを終わりました';
const SIGN_OUT_FAILED = 'ログアウトを確かめられませんでした。この端末にログインの状態が残っていることがあります';

/** SCR-02 ログイン（docs/design/screen-design.md）。メールアドレスかパスワードが違えば、メールアドレスを残し、パスワードを空にする。 */
export function LoginPage() {
  const { signIn, expired, replaced, signOutFailed, signingOut, signingIn, whileSigningIn, retrySignOut } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState(replaced ? REPLACED : expired ? EXPIRED : '');
  const [sending, setSending] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const onRetrySignOut = async () => {
    // 成功すると押したボタンが消えるため、フォーカスを入力欄へ移す
    // Stryker disable next-line OptionalChaining: 入力欄が無いのは画面を移った後だけで、見た目は変わらない
    if (await retrySignOut()) emailRef.current?.focus();
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending || signingOut) return;
    setFormError('');
    setSending(true);
    try {
      // 移る先（?next=）はログイン済みになったときにGate（App.tsx）が決める
      signIn(await whileSigningIn(() => login({ email: email.trim().toLowerCase(), password })));
    } catch (err) {
      setSending(false);
      // 空の項目の400も、どちらが違うかを明かさない401と同じ文言にする
      if (err instanceof ApiError && (err.status === 401 || err.status === 400)) {
        setFormError(WRONG);
        setPassword('');
        // Stryker disable next-line OptionalChaining: 入力欄が無いのは画面を移った後だけで、フォーカスを移さなくても見た目は変わらない
        passwordRef.current?.focus();
      } else if (err instanceof ApiError && err.status === 429) {
        // 失敗が続いて断られた。断る時間はAPIが決めるため、APIの文言を出す。入力の誤りとは限らないため、入力は残す
        setFormError(err.message || SEND_FAILED);
      } else {
        setFormError(SEND_FAILED);
      }
    }
  };

  return (
    <main className="page">
      <form className="form" noValidate onSubmit={onSubmit}>
        <h1>ログイン</h1>
        {signOutFailed && (
          <div className="notice">
            <p role="alert">{SIGN_OUT_FAILED}</p>
            {/* disabledにするとフォーカスが外れるため、aria-disabledで示す */}
            <button className="btn" type="button" aria-disabled={signingIn || signingOut} onClick={onRetrySignOut}>
              {signingOut ? '送信中' : 'もう一度ログアウトする'}
            </button>
          </div>
        )}
        <p className="error" role="alert">
          {formError}
        </p>
        <Field ref={emailRef} id="email" label="メールアドレス" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          ref={passwordRef}
          id="password"
          label="パスワード"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button className="btn primary" type="submit" disabled={sending || signingOut}>
          {sending ? '送信中' : 'ログイン'}
        </button>
        <p>
          アカウントをお持ちでない方 <Link to="/signup">新規登録へ</Link>
        </p>
      </form>
    </main>
  );
}
