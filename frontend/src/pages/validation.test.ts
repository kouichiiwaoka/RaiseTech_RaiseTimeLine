import { describe, expect, it } from 'vitest';
import { validateSignup } from './validation';

// 招待コードはAPIだけが確かめるため、空でも誤りにしない
const ok = { email: 'a@example.com', password: 'password', handle: 'abc', displayName: '花子', inviteCode: '' };
const errorOf = (patch: Partial<typeof ok>) => validateSignup({ ...ok, ...patch });

describe('T-2 登録の入力ルールの境界', () => {
  it('正しい値なら誤りが無い', () => {
    expect(validateSignup(ok)).toEqual({});
  });

  it('パスワードは8〜72文字の半角の英字・数字・記号', () => {
    expect(errorOf({ password: 'a'.repeat(7) }).password).toBeDefined();
    expect(errorOf({ password: 'a'.repeat(8) }).password).toBeUndefined();
    expect(errorOf({ password: 'a'.repeat(72) }).password).toBeUndefined();
    expect(errorOf({ password: 'a'.repeat(73) }).password).toBeDefined();
    expect(errorOf({ password: 'pass word' }).password).toBeDefined();
    expect(errorOf({ password: 'パスワード12345' }).password).toBeDefined();
  });

  it('ユーザーIDは3〜15文字の英小文字・数字・_', () => {
    expect(errorOf({ handle: 'ab' }).handle).toBeDefined();
    expect(errorOf({ handle: 'a_1' }).handle).toBeUndefined();
    expect(errorOf({ handle: 'a'.repeat(15) }).handle).toBeUndefined();
    expect(errorOf({ handle: 'a'.repeat(16) }).handle).toBeDefined();
    expect(errorOf({ handle: 'Abc' }).handle).toBeDefined();
  });

  it('表示名は絵文字も1文字として30文字まで', () => {
    expect(errorOf({ displayName: '😀'.repeat(30) }).displayName).toBeUndefined();
    expect(errorOf({ displayName: '😀'.repeat(31) }).displayName).toBe('表示名は30文字までです');
  });

  it.each(['一行目\n二行目', '一行目\r二行目', 'a\0b', '\0'])('表示名に改行とNULは使えない（%j）', (displayName) => {
    expect(errorOf({ displayName })).toEqual({ displayName: '表示名に改行や使えない文字は使えません' });
  });

  it('見えない文字だけの表示名は、空と同じ理由で断る', () => {
    expect(errorOf({ displayName: '\u200B\u3164' })).toEqual({ displayName: '表示名を入力してください' });
    expect(errorOf({ displayName: '\u200B花子' })).toEqual({});
  });

  it('メールアドレスは形式と254文字まで', () => {
    expect(errorOf({ email: 'abc' }).email).toBe('メールアドレスの形式で入力してください');
    expect(errorOf({ email: 'あ@example.com' }).email).toBe('メールアドレスの形式で入力してください');
    expect(errorOf({ email: 'a@b@example.com' }).email).toBe('メールアドレスの形式で入力してください');
    expect(errorOf({ email: 'a@example.com@b' }).email).toBe('メールアドレスの形式で入力してください');
    const local = 'a'.repeat(254 - '@example.com'.length);
    expect(errorOf({ email: `${local}@example.com` }).email).toBeUndefined();
    expect(errorOf({ email: `a${local}@example.com` }).email).toBe('メールアドレスは254文字までです');
  });
});
