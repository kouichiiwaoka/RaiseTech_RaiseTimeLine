import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Header } from './Header';

const auth = vi.hoisted(() => ({ user: null as { handle: string; displayName: string } | null, signOut: () => Promise.resolve() }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));

beforeEach(() => {
  auth.user = { handle: 'hanako', displayName: '山田花子' };
  auth.signOut = () => Promise.resolve();
});
const show = () =>
  render(
    <MemoryRouter>
      <Header />
    </MemoryRouter>,
  );

describe('Header', () => {
  it('HD-1 アプリ名、検索、自分のプロフィールへのリンクを出す', () => {
    show();
    expect(screen.getByRole('link', { name: 'RaiseTimeLine' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'ユーザーを探す' })).toHaveAttribute('href', '/search');
    expect(screen.getByRole('link', { name: '山田花子 @hanako' })).toHaveAttribute('href', '/users/hanako');
  });

  it('HD-2 ログアウトを押すと1回だけ呼び、送信中は押せない', async () => {
    const signOut = vi.fn(() => new Promise<void>(() => {}));
    auth.signOut = signOut;
    show();
    await userEvent.click(screen.getByRole('button', { name: 'ログアウト' }));
    const busy = screen.getByRole('button', { name: '送信中' });
    expect(busy).toBeDisabled();
    await userEvent.click(busy);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('HD-3 ログインの情報が消えた直後に描画しても例外にならない', () => {
    auth.user = null;
    show();
    expect(screen.getByRole('link', { name: '@' })).toHaveAttribute('href', '/users/');
  });
});
