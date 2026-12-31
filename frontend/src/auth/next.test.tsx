import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockFetch, ok, renderAt, SIGNED_IN, type Reply } from '../test/harness';
import { safeNext } from './next';

/** ログイン前に開こうとした画面へ戻す（docs/design/screen-design.md「画面の移り方」）。 */

const UNAUTHORIZED: Reply = { status: 401, body: { message: 'ログインしてください', errors: [] } };
const here = (router: ReturnType<typeof renderAt>) => router.state.location.pathname + router.state.location.search;

async function logIn() {
  const user = userEvent.setup();
  await screen.findByRole('heading', { name: 'ログイン' });
  await user.type(screen.getByLabelText('メールアドレス'), 'hanako@example.com');
  await user.type(screen.getByLabelText('パスワード'), 'password123');
  await user.click(screen.getByRole('button', { name: 'ログイン' }));
  return user;
}

describe('safeNext', () => {
  it.each([
    ['?next=%2Fusers%2Ftaro%3Fx%3D1', '/users/taro?x=1'],
    ['?next=%2Fposts%2F5%23c', '/posts/5#c'],
    ['', '/'],
    ['?next=', '/'],
    ['?next=users', '/'],
    ['?next=%2F%2Fevil.example', '/'],
    ['?next=https%3A%2F%2Fevil.example', '/'],
    ['?next=%2F%5Cevil.example', '/'],
    ['?next=%2F%09%2Fevil.example', '/'],
    ['?next=%2Flogin', '/'],
    ['?next=%2FLogin%2F', '/'],
    ['?next=%2Fsignup%3Fnext%3D%252F', '/'],
    ['?next=%2Fsearch&next=%2F%2Fevil.example', '/search'],
    // 外部のURLにパスが付いても、パスだけを使わない
    ['?next=%2F%09%2Fevil.example%2Fusers', '/'],
    // URLとして読めない（タブが除かれて//[になる）
    ['?next=%2F%09%2F%5B', '/'],
    ['?next=%2Flogin%2F%2F', '/'],
    // .と..を解決した後に//で始まる
    ['?next=%2F.%2F%2Fevil.example%2Fx', '/'],
    ['?next=%2Fa%2F..%2F%2Fevil.example', '/'],
    // 断るのは先頭の//と/\だけ
    ['?next=%2Fusers%2F%2F', '/users//'],
    ['?next=%2Fusers%2F%5C', '/users//'],
  ])('T-11e %sは%sへ戻す', (search, expected) => {
    expect(safeNext(search)).toBe(expected);
  });
});

describe('ログイン後に戻る先', () => {
  it('T-11 未ログインで開こうとした画面へ、ログインしたら戻る', async () => {
    mockFetch({
      'POST /api/auth/refresh': [UNAUTHORIZED],
      'POST /api/auth/login': [SIGNED_IN],
      'GET /api/users?handlePrefix=taro': [ok({ items: [], hasMore: false })],
    });
    const router = renderAt('/search?q=taro');
    await waitFor(() => expect(here(router)).toBe('/login?next=%2Fsearch%3Fq%3Dtaro'));
    await logIn();
    await waitFor(() => expect(here(router)).toBe('/search?q=taro'));
  });

  it('T-11b 戻る先がアプリの外なら/へ移る', async () => {
    mockFetch({ 'POST /api/auth/refresh': [UNAUTHORIZED], 'POST /api/auth/login': [SIGNED_IN], 'GET /api/posts': [ok({ items: [], hasMore: false })] });
    const router = renderAt('/login?next=%2F%2Fevil.example');
    await logIn();
    await waitFor(() => expect(here(router)).toBe('/'));
  });

  it('T-11c /を開いたときは戻る先を付けない', async () => {
    mockFetch({ 'POST /api/auth/refresh': [UNAUTHORIZED] });
    const router = renderAt('/');
    await screen.findByRole('heading', { name: 'ログイン' });
    expect(here(router)).toBe('/login');
  });

  it('T-11d 自分でログアウトしたときは戻る先を付けない', async () => {
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN],
      'GET /api/users?handlePrefix=taro': [ok({ items: [], hasMore: false })],
      'POST /api/auth/logout': [ok()],
    });
    const user = userEvent.setup();
    const router = renderAt('/search?q=taro');
    await user.click(await screen.findByRole('button', { name: 'ログアウト' }));
    await screen.findByRole('heading', { name: 'ログイン' });
    expect(here(router)).toBe('/login');
  });

  it('T-11f 期限切れでログイン画面へ移ったら、ログイン後に元の画面へ戻る', async () => {
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN, UNAUTHORIZED],
      'GET /api/users?handlePrefix=taro': [UNAUTHORIZED, ok({ items: [], hasMore: false })],
      'POST /api/auth/login': [SIGNED_IN],
    });
    const router = renderAt('/search?q=taro');
    expect(await screen.findByText('もう一度ログインしてください')).toBeInTheDocument();
    expect(here(router)).toBe('/login?next=%2Fsearch%3Fq%3Dtaro');
    await logIn();
    await waitFor(() => expect(here(router)).toBe('/search?q=taro'));
  });
});
