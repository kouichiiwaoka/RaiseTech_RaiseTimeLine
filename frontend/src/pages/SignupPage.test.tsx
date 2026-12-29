import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type FieldError } from '../api/client';
import { SignupPage } from './SignupPage';

/** 登録のフォームだけを描画するテスト。項目ごとの境界値はvalidation.test.tsで確かめる。 */
const mocks = vi.hoisted(() => ({ signup: vi.fn(), signIn: vi.fn() }));
vi.mock('../api/auth', () => ({ signup: mocks.signup }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ signIn: mocks.signIn }) }));

beforeEach(() => {
  mocks.signup.mockReset();
  mocks.signIn.mockReset();
});

const LABELS = { email: 'メールアドレス', password: 'パスワード', handle: 'ユーザーID', displayName: '表示名', inviteCode: '招待コード' };
type Key = keyof typeof LABELS;
const VALID: Record<Key, string> = {
  email: 'hanako@example.com',
  password: 'password123',
  handle: 'hanako',
  displayName: '山田花子',
  inviteCode: 'DummyInviteCode1',
};
const field = (key: Key) => screen.getByLabelText(LABELS[key]);
const alert = () => screen.getByRole('alert');
const fill = (key: Key, value: string) => fireEvent.change(field(key), { target: { value } });
const send = () => userEvent.click(screen.getByRole('button', { name: '登録する' }));

async function submit(patch: Partial<Record<Key, string>> = {}) {
  const router = createMemoryRouter([{ path: '/signup', element: <SignupPage /> }, { path: '/', element: <p>移った</p> }], {
    initialEntries: ['/signup'],
  });
  render(<RouterProvider router={router} />);
  for (const [key, value] of Object.entries({ ...VALID, ...patch })) fill(key as Key, value);
  await send();
  return router;
}
const reject = (status: number, errors: FieldError[] = []) => mocks.signup.mockRejectedValue(new ApiError(status, 'x', errors));

describe('SignupPage 入力の検証', () => {
  it.each<[Key, string, string]>([
    ['email', 'hanako', 'メールアドレスの形式で入力してください'],
    ['password', 'a'.repeat(7), 'パスワードは半角の英字・数字・記号で8文字以上72文字までです'],
    ['handle', 'ha', 'ユーザーIDは半角の英小文字・数字・_で3文字以上15文字までです'],
    ['displayName', 'あ'.repeat(31), '表示名は30文字までです'],
    ['displayName', ' 　 ', '表示名を入力してください'],
    ['displayName', 'a\0b', '表示名に改行や使えない文字は使えません'],
  ])('SU-1・SU-6 %sだけが誤り（%s）なら、その項目に理由を出してフォーカスし、送らない', async (key, value, message) => {
    await submit({ [key]: value });
    expect(field(key)).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(field(key)).toHaveFocus();
    expect(screen.getAllByRole('textbox', { hidden: true }).filter((el) => el.getAttribute('aria-invalid')).length).toBe(key === 'password' ? 0 : 1);
    expect(mocks.signup).not.toHaveBeenCalled();
  });

  it('SU-6 複数の誤りがあれば、上の項目にフォーカスする', async () => {
    await submit({ displayName: '', handle: '' });
    expect(field('displayName')).toBeInvalid();
    expect(field('handle')).toHaveFocus();
  });
});

describe('SignupPage 送信', () => {
  it('SU-2 整えた値を送り、応答をsignInへ渡してから/へ移り、履歴に登録画面を残さない', async () => {
    const response = { accessToken: 'a1' };
    mocks.signup.mockResolvedValue(response);
    // 半角の空白はtype="email"の入力欄が先に除くため、入力欄が除かない全角の空白で確かめる
    const router = await submit({ email: '　Hanako@Example.com　', handle: ' hanako ', displayName: ' 山田花子 ', inviteCode: '　DummyInviteCode1 ' });
    expect(await screen.findByText('移った')).toBeInTheDocument();
    expect(mocks.signup.mock.calls).toEqual([[VALID]]);
    expect(mocks.signIn.mock.calls).toEqual([[response]]);
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it.each<[number, Key, string]>([
    [409, 'email', 'このメールアドレスは使えません'],
    [409, 'handle', 'このユーザーIDは使えません'],
    [409, 'displayName', 'APIの文言'],
    [400, 'email', 'APIの文言'],
  ])('SU-3・SU-7 %iで%sなら、項目の下に「%s」を出してフォーカスする', async (status, key, message) => {
    reject(status, [{ field: key, message: 'APIの文言' }]);
    await submit();
    expect(field(key)).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(field(key)).toHaveFocus();
    expect(alert()).toBeEmptyDOMElement();
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  it('SU-9 招待コードが空でも送り、APIの理由を項目に出して入力を残す。直して送ると前の理由が消える', async () => {
    const invite = (message: string) => new ApiError(400, 'x', [{ field: 'inviteCode', message }]);
    mocks.signup
      .mockRejectedValueOnce(new ApiError(409, 'x', [{ field: 'email', message: 'x' }]))
      .mockRejectedValueOnce(invite('招待コードを入力してください'))
      .mockRejectedValueOnce(invite('招待コードが違います'))
      .mockReturnValue(new Promise(() => {}));
    await submit();
    expect(field('email')).toBeInvalid();

    fill('inviteCode', '');
    await send();
    expect(mocks.signup).toHaveBeenLastCalledWith({ ...VALID, inviteCode: '' });
    expect(field('inviteCode')).toHaveAccessibleDescription(expect.stringContaining('招待コードを入力してください'));
    expect(field('email')).not.toHaveAttribute('aria-invalid');

    fill('inviteCode', 'WrongInviteCode1');
    await send();
    expect(field('inviteCode')).toHaveAccessibleDescription(expect.stringContaining('招待コードが違います'));
    expect(field('inviteCode')).toHaveFocus();
    expect(alert()).toBeEmptyDOMElement();
    for (const key of Object.keys(VALID) as Key[]) {
      expect(field(key)).toHaveValue(key === 'inviteCode' ? 'WrongInviteCode1' : VALID[key]);
    }

    fill('inviteCode', VALID.inviteCode);
    await send();
    expect(field('inviteCode')).not.toHaveAttribute('aria-invalid');
    expect(mocks.signup).toHaveBeenLastCalledWith(VALID);
  });

  it('SU-6 APIが複数の項目を返したら、返った順ではなく上の項目にフォーカスする', async () => {
    reject(400, [
      { field: 'displayName', message: '理由1' },
      { field: 'password', message: '理由2' },
    ]);
    await submit();
    expect(screen.getByText('理由1')).toBeInTheDocument();
    expect(field('password')).toHaveFocus();
  });

  it.each<[string, Error]>([
    ['400で項目が無い', new ApiError(400, 'x')],
    ['400で知らない項目', new ApiError(400, 'x', [{ field: 'unknown', message: '知らない理由' }])],
    ['500', new ApiError(500, 'x', [{ field: 'email', message: '使わない理由' }])],
    ['通信の失敗', new ApiError(0, 'x')],
    ['想定外の例外', new Error('x')],
  ])('SU-4 %sなら送信できなかったと出し、入力を残して送り直せる', async (_, error) => {
    mocks.signup.mockRejectedValue(error);
    await submit();
    expect(alert()).toHaveTextContent('送信できませんでした。もう一度お試しください');
    for (const key of Object.keys(VALID) as Key[]) {
      expect(field(key)).toHaveValue(VALID[key]);
      expect(field(key)).not.toHaveAttribute('aria-invalid');
    }
    expect(screen.getByRole('button', { name: '登録する' })).toBeEnabled();
  });

  it('SU-5 誤りを直して送ると前の理由が消え、送信中は再度送れない', async () => {
    mocks.signup.mockRejectedValueOnce(new ApiError(500, 'x')).mockReturnValue(new Promise(() => {}));
    await submit({ handle: '' });
    expect(field('handle')).toBeInvalid();
    fill('handle', 'hanako');
    await send();
    expect(field('handle')).not.toHaveAttribute('aria-invalid');
    expect(alert()).not.toBeEmptyDOMElement();
    await send();
    expect(alert()).toBeEmptyDOMElement();
    expect(screen.getByRole('button', { name: '送信中' })).toBeDisabled();
    fireEvent.submit(document.querySelector('form')!);
    expect(mocks.signup).toHaveBeenCalledTimes(2);
  });

  it('SU-8 開いたときは何も出さず、送信ではブラウザの既定の送信を止める', () => {
    const router = createMemoryRouter([{ path: '/', element: <SignupPage /> }]);
    render(<RouterProvider router={router} />);
    expect(alert()).toBeEmptyDOMElement();
    // fireEventは、既定の動きが止められるとfalseを返す
    expect(fireEvent.submit(document.querySelector('form')!)).toBe(false);
  });
});
