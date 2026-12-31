import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { signup, type SignupInput } from '../api/auth';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Field } from '../components/Field';
import { validateSignup, type SignupErrors } from './validation';

const FIELDS: (keyof SignupInput)[] = ['email', 'password', 'handle', 'displayName', 'inviteCode'];
const CONFLICT: Partial<Record<keyof SignupInput, string>> = {
  email: 'このメールアドレスは使えません',
  handle: 'このユーザーIDは使えません',
};
export const SEND_FAILED = '送信できませんでした。もう一度お試しください';

/** SCR-01 ユーザー登録（docs/design/screen-design.md）。 */
export function SignupPage() {
  const { signIn, signingOut, whileSigningIn } = useAuth();
  const navigate = useNavigate();
  const [values, setValues] = useState<SignupInput>({ email: '', password: '', handle: '', displayName: '', inviteCode: '' });
  const [errors, setErrors] = useState<SignupErrors>({});
  const [formError, setFormError] = useState('');
  const [sending, setSending] = useState(false);
  const refs = useRef<Partial<Record<keyof SignupInput, HTMLInputElement | null>>>({});

  const focusFirst = (e: SignupErrors) => {
    const first = FIELDS.find((f) => e[f]);
    // Stryker disable next-line ConditionalExpression, OptionalChaining: 理由があるときだけ呼ぶ。入力欄が無いのは画面を移った後だけで、見た目は変わらない
    if (first) refs.current[first]?.focus();
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    // ログイン画面でのログアウトの送り直しが終わるまで送らない（AuthContextのsigningOut）
    if (sending || signingOut) return;
    const input: SignupInput = {
      email: values.email.trim().toLowerCase(),
      password: values.password,
      handle: values.handle.trim(),
      displayName: values.displayName.trim(),
      inviteCode: values.inviteCode.trim(),
    };
    const found = validateSignup(input);
    setErrors(found);
    setFormError('');
    if (Object.keys(found).length > 0) {
      focusFirst(found);
      return;
    }
    setSending(true);
    try {
      signIn(await whileSigningIn(() => signup(input)));
      navigate('/', { replace: true });
    } catch (err) {
      setSending(false);
      if (err instanceof ApiError && (err.status === 400 || err.status === 409)) {
        const fromApi: SignupErrors = {};
        for (const fe of err.errors) {
          const key = fe.field as keyof SignupInput;
          if (FIELDS.includes(key)) fromApi[key] = err.status === 409 ? (CONFLICT[key] ?? fe.message) : fe.message;
        }
        if (Object.keys(fromApi).length > 0) {
          setErrors(fromApi);
          focusFirst(fromApi);
          return;
        }
      }
      setFormError(SEND_FAILED);
    }
  };

  const bind = (key: keyof SignupInput) => ({
    ref: (el: HTMLInputElement | null) => {
      refs.current[key] = el;
    },
    value: values[key],
    error: errors[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [key]: e.target.value })),
  });

  return (
    <main className="page">
      <form className="form" noValidate onSubmit={onSubmit}>
        <h1>ユーザー登録</h1>
        <p className="error" role="alert">
          {formError}
        </p>
        <Field id="email" label="メールアドレス" hint="ほかのユーザーには表示されません" type="email" autoComplete="email" autoFocus {...bind('email')} />
        <Field id="password" label="パスワード" hint="半角の英字・数字・記号で8文字以上" type="password" autoComplete="new-password" {...bind('password')} />
        <Field id="handle" label="ユーザーID" hint="半角の英小文字・数字・_で3〜15文字" autoComplete="username" {...bind('handle')} />
        <Field id="displayName" label="表示名" hint="30文字まで" {...bind('displayName')} />
        <Field id="inviteCode" label="招待コード" hint="運営から案内されたコード。大文字と小文字を区別します" autoComplete="off" autoCapitalize="none" spellCheck={false} {...bind('inviteCode')} />
        <button className="btn primary" type="submit" disabled={sending || signingOut}>
          {sending ? '送信中' : '登録する'}
        </button>
        <p>
          アカウントをお持ちの方 <Link to="/login">ログインへ</Link>
        </p>
      </form>
    </main>
  );
}
