import type { SignupInput } from '../api/auth';
import { hasVisible } from '../lib/text';

/**
 * 登録の入力チェック。ルールと文言はAPIのSignupRequestに合わせる（docs/design/functional-specification.md「入力のルール」）。
 * 画面で先に確かめ、APIの400・409が返った場合もその文言を項目の下に出す。
 * 招待コードは、要るかどうかがAPIの設定で変わるため、ここでは確かめない。
 */
export type SignupErrors = Partial<Record<keyof SignupInput, string>>;

const ASCII_VISIBLE = /^[\x21-\x7e]*$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateSignup(v: SignupInput): SignupErrors {
  const e: SignupErrors = {};
  if (!v.email) e.email = 'メールアドレスを入力してください';
  else if (v.email.length > 254) e.email = 'メールアドレスは254文字までです';
  else if (!ASCII_VISIBLE.test(v.email) || !EMAIL.test(v.email)) e.email = 'メールアドレスの形式で入力してください';

  if (!v.password) e.password = 'パスワードを入力してください';
  else if (!/^[\x21-\x7e]{8,72}$/.test(v.password)) e.password = 'パスワードは半角の英字・数字・記号で8文字以上72文字までです';

  if (!v.handle) e.handle = 'ユーザーIDを入力してください';
  else if (!/^[a-z0-9_]{3,15}$/.test(v.handle)) e.handle = 'ユーザーIDは半角の英小文字・数字・_で3文字以上15文字までです';

  if (!v.displayName) e.displayName = '表示名を入力してください';
  else if ([...v.displayName].length > 30) e.displayName = '表示名は30文字までです';
  else if (/[\r\n\0]/.test(v.displayName)) e.displayName = '表示名に改行や使えない文字は使えません';
  else if (!hasVisible(v.displayName)) e.displayName = '表示名を入力してください';
  return e;
}
