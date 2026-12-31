import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { LoginPage } from './LoginPage';

/** ログインのフォームだけを描画するテスト。APIとログインの状態はモックにする。 */
const mocks = vi.hoisted(() => ({ login: vi.fn(), signIn: vi.fn(), expired: false }));
vi.mock('../api/auth', () => ({ login: mocks.login, signup: vi.fn() }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ signIn: mocks.signIn, expired: mocks.expired, whileSigningIn: (send: () => unknown) => send() }) }));

beforeEach(() => {
  mocks.login.mockReset();
  mocks.signIn.mockReset();
  mocks.expired = false;
});

const email = () => screen.getByLabelText('メールアドレス');
const password = () => screen.getByLabelText('パスワード');
const alert = () => screen.getByRole('alert');

async function submit(mail = 'hanako@example.com', pass = 'password123') {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
  await user.type(email(), mail);
  await user.type(password(), pass);
  await user.click(screen.getByRole('button', { name: 'ログイン' }));
  return user;
}

describe('LoginPage', () => {
  // 半角の空白はtype="email"の入力欄が値を渡す前に除くため、入力欄が除かない全角の空白で確かめる
  it('LG-1 メールアドレスの前後の空白を除いて小文字にし、パスワードはそのまま送り、応答をsignInへ渡す', async () => {
    const response = { accessToken: 'a1' };
    mocks.login.mockResolvedValue(response);
    await submit('　Hanako@Example.com　', ' Pass word ');
    expect(mocks.login.mock.calls).toEqual([[{ email: 'hanako@example.com', password: ' Pass word ' }]]);
    expect(mocks.signIn.mock.calls).toEqual([[response]]);
    expect(alert()).toBeEmptyDOMElement();
  });

  it.each([401, 400])('LG-2 %iなら同じ文言を出し、パスワードだけを空にしてフォーカスする', async (status) => {
    mocks.login.mockRejectedValue(new ApiError(status, 'APIの文言'));
    await submit();
    expect(alert()).toHaveTextContent('メールアドレスかパスワードが違います');
    expect(email()).toHaveValue('hanako@example.com');
    expect(password()).toHaveValue('');
    expect(password()).toHaveFocus();
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  it.each([
    ['500', new ApiError(500, 'x')],
    ['通信の失敗', new ApiError(0, 'x')],
    ['想定外の例外', new Error('x')],
  ])('LG-3 %sなら送信できなかったと出し、入力を残して送り直せる', async (_, error) => {
    mocks.login.mockRejectedValue(error);
    await submit();
    expect(alert()).toHaveTextContent('送信できませんでした。もう一度お試しください');
    expect(email()).toHaveValue('hanako@example.com');
    expect(password()).toHaveValue('password123');
    expect(screen.getByRole('button', { name: 'ログイン' })).toBeEnabled();
  });

  it.each([
    ['APIの文言', 'しばらくログインできません', 'しばらくログインできません'],
    ['文言が無ければ送信できなかった', '', '送信できませんでした。もう一度お試しください'],
  ])('LG-7 429なら%sと出し、入力を残してフォーカスを移さず、送り直せる', async (_, message, shown) => {
    mocks.login.mockRejectedValue(new ApiError(429, message));
    await submit();
    expect(alert().textContent).toBe(shown);
    expect(email()).toHaveValue('hanako@example.com');
    expect(password()).toHaveValue('password123');
    expect(password()).not.toHaveFocus();
    expect(screen.getByRole('button', { name: 'ログイン' })).toBeEnabled();
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  it('LG-4・LG-5 期限切れの文言は送ると消え、送信中は再度送れない', async () => {
    mocks.expired = true;
    mocks.login.mockReturnValue(new Promise(() => {}));
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    expect(alert()).toHaveTextContent('もう一度ログインしてください');
    const form = document.querySelector('form')!;
    fireEvent.submit(form);
    expect(alert()).toBeEmptyDOMElement();
    expect(screen.getByRole('button', { name: '送信中' })).toBeDisabled();
    fireEvent.submit(form);
    expect(mocks.login).toHaveBeenCalledTimes(1);
  });

  it('LG-6 期限切れでなければ何も出さずに開き、送信ではブラウザの既定の送信を止める', () => {
    mocks.login.mockReturnValue(new Promise(() => {}));
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    expect(alert()).toBeEmptyDOMElement();
    // fireEventは、既定の動きが止められるとfalseを返す
    expect(fireEvent.submit(document.querySelector('form')!)).toBe(false);
  });
});
