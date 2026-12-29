import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { login } from '../api/auth';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Field } from '../components/Field';
import { SEND_FAILED } from './SignupPage';

const WRONG = 'メールアドレスかパスワードが違います';
const EXPIRED = 'もう一度ログインしてください';

/** SCR-02 ログイン（docs/screen-design.md）。メールアドレスかパスワードが違えば、メールアドレスを残し、パスワードを空にする。 */
export function LoginPage() {
  const { signIn, expired } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState(expired ? EXPIRED : '');
  const [sending, setSending] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    setFormError('');
    setSending(true);
    try {
      // 移る先（?next=）はログイン済みになったときにGate（App.tsx）が決める
      signIn(await login({ email: email.trim().toLowerCase(), password }));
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
        <p className="error" role="alert">
          {formError}
        </p>
        <Field id="email" label="メールアドレス" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          ref={passwordRef}
          id="password"
          label="パスワード"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button className="btn primary" type="submit" disabled={sending}>
          {sending ? '送信中' : 'ログイン'}
        </button>
        <p>
          アカウントをお持ちでない方 <Link to="/signup">新規登録へ</Link>
        </p>
      </form>
    </main>
  );
}
