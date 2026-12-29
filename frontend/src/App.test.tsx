import { StrictMode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { AuthProvider } from './auth/AuthContext';

type Reply = { status: number; body?: unknown; wait?: Promise<void> } | 'network';

const AUTH = {
  accessToken: 'access-1',
  tokenType: 'Bearer',
  expiresIn: 300,
  user: { id: 1, email: 'hanako@example.com', handle: 'hanako', displayName: '山田花子' },
};
const UNAUTHORIZED: Reply = { status: 401, body: { message: 'ログインしてください', errors: [] } };

/** パスごとの応答を順に返すfetchの代わり。呼ばれた内容はcallsに残る。 */
function mockFetch(routes: Record<string, Reply[]>) {
  const calls: { path: string; init: RequestInit }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init = {}) => {
    const path = String(input);
    calls.push({ path, init });
    const reply = routes[path]?.shift();
    if (!reply) throw new Error(`想定外の呼び出し: ${path}`);
    if (reply === 'network') throw new TypeError('Failed to fetch');
    if (reply.wait) await reply.wait;
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  return calls;
}

function renderAt(path: string) {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </StrictMode>,
  );
}

const bodyOf = (call: { init: RequestInit }) => JSON.parse(String(call.init.body));

type SignupValues = { email?: string; password?: string; handle?: string; displayName?: string; inviteCode?: string };
async function fillSignup(user: ReturnType<typeof userEvent.setup>, v: SignupValues) {
  if (v.email !== undefined) await user.type(screen.getByLabelText('メールアドレス'), v.email);
  if (v.password !== undefined) await user.type(screen.getByLabelText('パスワード'), v.password);
  if (v.handle !== undefined) await user.type(screen.getByLabelText('ユーザーID'), v.handle);
  if (v.displayName !== undefined) await user.type(screen.getByLabelText('表示名'), v.displayName);
  if (v.inviteCode !== undefined) await user.type(screen.getByLabelText('招待コード'), v.inviteCode);
}

describe('起動時のログイン状態', () => {
  it('T-7 refreshが401なら、/を開くとログイン画面になる', async () => {
    mockFetch({ '/api/auth/refresh': [UNAUTHORIZED] });
    renderAt('/');
    expect(screen.getByText('読み込み中です')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'ログイン' })).toBeInTheDocument();
  });

  it('T-8 refreshが成功すればログイン状態に戻り、StrictModeでもrefreshは1回だけ送る', async () => {
    const calls = mockFetch({ '/api/auth/refresh': [{ status: 200, body: AUTH }] });
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'タイムライン' })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toHaveTextContent('山田花子 @hanako');
    expect(calls.filter((c) => c.path === '/api/auth/refresh')).toHaveLength(1);
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it.each(['/login', '/signup'])('T-8b ログイン済みで%sを開くと/へ移る', async (path) => {
    mockFetch({ '/api/auth/refresh': [{ status: 200, body: AUTH }] });
    renderAt(path);
    expect(await screen.findByRole('heading', { name: 'タイムライン' })).toBeInTheDocument();
  });

  it('T-10a refreshが通信の失敗や500なら「読み込めませんでした」を出し、もう一度読み込める', async () => {
    mockFetch({ '/api/auth/refresh': ['network', { status: 500, body: { message: 'x', errors: [] } }, { status: 200, body: AUTH }] });
    const user = userEvent.setup();
    renderAt('/');
    expect(await screen.findByText('読み込めませんでした')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    expect(await screen.findByText('読み込めませんでした')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    expect(await screen.findByRole('heading', { name: 'タイムライン' })).toBeInTheDocument();
  });
});

describe('SCR-01 ユーザー登録', () => {
  it('T-1 全部空で送ると4項目に理由を出し、APIを呼ばず、最初の項目にフォーカスする', async () => {
    const calls = mockFetch({ '/api/auth/refresh': [UNAUTHORIZED] });
    const user = userEvent.setup();
    renderAt('/signup');
    await screen.findByRole('heading', { name: 'ユーザー登録' });
    await user.click(screen.getByRole('button', { name: '登録する' }));
    expect(screen.getByText('メールアドレスを入力してください')).toBeInTheDocument();
    expect(screen.getByText('パスワードを入力してください')).toBeInTheDocument();
    expect(screen.getByText('ユーザーIDを入力してください')).toBeInTheDocument();
    expect(screen.getByText('表示名を入力してください')).toBeInTheDocument();
    expect(screen.getByLabelText('招待コード')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('メールアドレス')).toHaveFocus();
    expect(calls.map((c) => c.path)).toEqual(['/api/auth/refresh']);
  });

  it('T-4 成功すると、整えた値を送り、送信中を出してからタイムラインへ移る。Enterでも送れる', async () => {
    let release!: () => void;
    const wait = new Promise<void>((r) => (release = r));
    const calls = mockFetch({ '/api/auth/refresh': [UNAUTHORIZED], '/api/auth/signup': [{ status: 201, body: AUTH, wait }] });
    const user = userEvent.setup();
    renderAt('/signup');
    await screen.findByRole('heading', { name: 'ユーザー登録' });
    await fillSignup(user, { email: ' Hanako@Example.com ', password: 'password123', handle: 'hanako', displayName: '  山田花子 ', inviteCode: ' DummyInviteCode1 ' });
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: '送信中' })).toBeDisabled();
    release();
    expect(await screen.findByRole('heading', { name: 'タイムライン' })).toBeInTheDocument();
    const sent = calls.find((c) => c.path === '/api/auth/signup')!;
    expect(sent.init.method).toBe('POST');
    expect(bodyOf(sent)).toEqual({
      email: 'hanako@example.com',
      password: 'password123',
      handle: 'hanako',
      displayName: '山田花子',
      inviteCode: 'DummyInviteCode1',
    });
  });

  it('T-3 409なら登録済みの項目に文言を出し、入力を残す', async () => {
    mockFetch({
      '/api/auth/refresh': [UNAUTHORIZED],
      '/api/auth/signup': [{ status: 409, body: { message: '登録済み', errors: [{ field: 'email', message: 'a' }, { field: 'handle', message: 'b' }] } }],
    });
    const user = userEvent.setup();
    renderAt('/signup');
    await screen.findByRole('heading', { name: 'ユーザー登録' });
    await fillSignup(user, { email: 'hanako@example.com', password: 'password123', handle: 'hanako', displayName: '花子' });
    await user.click(screen.getByRole('button', { name: '登録する' }));
    expect(await screen.findByText('このメールアドレスは使えません')).toBeInTheDocument();
    expect(screen.getByText('このユーザーIDは使えません')).toBeInTheDocument();
    expect(screen.getByLabelText('メールアドレス')).toHaveValue('hanako@example.com');
    expect(screen.getByLabelText('メールアドレス')).toHaveFocus();
    expect(screen.getByRole('button', { name: '登録する' })).toBeEnabled();
  });

  it('T-3b 400ならAPIの理由をdisplayNameの項目にも出す', async () => {
    mockFetch({
      '/api/auth/refresh': [UNAUTHORIZED],
      '/api/auth/signup': [{ status: 400, body: { message: '入力', errors: [{ field: 'displayName', message: '表示名に改行や使えない文字は使えません' }] } }],
    });
    const user = userEvent.setup();
    renderAt('/signup');
    await screen.findByRole('heading', { name: 'ユーザー登録' });
    await fillSignup(user, { email: 'hanako@example.com', password: 'password123', handle: 'hanako', displayName: '花子' });
    await user.click(screen.getByRole('button', { name: '登録する' }));
    expect(await screen.findByText('表示名に改行や使えない文字は使えません')).toBeInTheDocument();
    expect(screen.getByLabelText('表示名')).toHaveFocus();
  });

  it('T-3c 400で招待コードの理由が返ったら、招待コードの項目に出し、入力を残す', async () => {
    mockFetch({
      '/api/auth/refresh': [UNAUTHORIZED],
      '/api/auth/signup': [{ status: 400, body: { message: '入力内容を確かめてください', errors: [{ field: 'inviteCode', message: '招待コードが違います' }] } }],
    });
    const user = userEvent.setup();
    renderAt('/signup');
    await screen.findByRole('heading', { name: 'ユーザー登録' });
    await fillSignup(user, { email: 'hanako@example.com', password: 'password123', handle: 'hanako', displayName: '花子', inviteCode: 'WrongInviteCode1' });
    await user.click(screen.getByRole('button', { name: '登録する' }));
    expect(await screen.findByText('招待コードが違います')).toBeInTheDocument();
    expect(screen.getByLabelText('招待コード')).toHaveAccessibleDescription(expect.stringContaining('招待コードが違います'));
    expect(screen.getByLabelText('招待コード')).toHaveFocus();
    expect(screen.getByLabelText('招待コード')).toHaveValue('WrongInviteCode1');
    expect(screen.getByLabelText('メールアドレス')).toHaveValue('hanako@example.com');
    expect(screen.getByLabelText('パスワード')).toHaveValue('password123');
    expect(screen.getByLabelText('ユーザーID')).toHaveValue('hanako');
    expect(screen.getByLabelText('表示名')).toHaveValue('花子');
  });

  it('T-10b 通信に失敗したら文言を出し、入力を残してもう一度送れる', async () => {
    mockFetch({ '/api/auth/refresh': [UNAUTHORIZED], '/api/auth/signup': ['network'] });
    const user = userEvent.setup();
    renderAt('/signup');
    await screen.findByRole('heading', { name: 'ユーザー登録' });
    await fillSignup(user, { email: 'hanako@example.com', password: 'password123', handle: 'hanako', displayName: '花子' });
    await user.click(screen.getByRole('button', { name: '登録する' }));
    expect(await screen.findByText('送信できませんでした。もう一度お試しください')).toBeInTheDocument();
    expect(screen.getByLabelText('パスワード')).toHaveValue('password123');
    expect(screen.getByRole('button', { name: '登録する' })).toBeEnabled();
  });
});

describe('SCR-02 ログイン', () => {
  it('T-5 401なら文言を出し、メールアドレスを残してパスワードを空にし、パスワードにフォーカスする', async () => {
    mockFetch({ '/api/auth/refresh': [UNAUTHORIZED], '/api/auth/login': [UNAUTHORIZED] });
    const user = userEvent.setup();
    renderAt('/login');
    await screen.findByRole('heading', { name: 'ログイン' });
    await user.type(screen.getByLabelText('メールアドレス'), 'hanako@example.com');
    await user.type(screen.getByLabelText('パスワード'), 'wrongpass');
    await user.click(screen.getByRole('button', { name: 'ログイン' }));
    expect(await screen.findByText('メールアドレスかパスワードが違います')).toBeInTheDocument();
    expect(screen.getByLabelText('メールアドレス')).toHaveValue('hanako@example.com');
    expect(screen.getByLabelText('パスワード')).toHaveValue('');
    expect(screen.getByLabelText('パスワード')).toHaveFocus();
  });

  it('T-5b 空で送った400も同じ文言にする', async () => {
    mockFetch({ '/api/auth/refresh': [UNAUTHORIZED], '/api/auth/login': [{ status: 400, body: { message: 'x', errors: [] } }] });
    const user = userEvent.setup();
    renderAt('/login');
    await screen.findByRole('heading', { name: 'ログイン' });
    await user.click(screen.getByRole('button', { name: 'ログイン' }));
    expect(await screen.findByText('メールアドレスかパスワードが違います')).toBeInTheDocument();
  });

  it('T-5c 429ならAPIの文言を出し、入力を残す', async () => {
    const message = 'ログインの失敗が続いたため、しばらくログインできません。15分ほどたってからもう一度お試しください';
    mockFetch({ '/api/auth/refresh': [UNAUTHORIZED], '/api/auth/login': [{ status: 429, body: { message, errors: [] } }] });
    const user = userEvent.setup();
    renderAt('/login');
    await screen.findByRole('heading', { name: 'ログイン' });
    await user.type(screen.getByLabelText('メールアドレス'), 'hanako@example.com');
    await user.type(screen.getByLabelText('パスワード'), 'password123');
    await user.click(screen.getByRole('button', { name: 'ログイン' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText('メールアドレス')).toHaveValue('hanako@example.com');
    expect(screen.getByLabelText('パスワード')).toHaveValue('password123');
  });

  it('T-6・T-9 ログインして表示名が出て、ログアウトはトークンを付けて送りログイン画面へ戻る', async () => {
    const calls = mockFetch({
      '/api/auth/refresh': [UNAUTHORIZED],
      '/api/auth/login': [{ status: 200, body: AUTH }],
      '/api/auth/logout': [{ status: 204 }],
    });
    const user = userEvent.setup();
    renderAt('/login');
    await screen.findByRole('heading', { name: 'ログイン' });
    await user.type(screen.getByLabelText('メールアドレス'), 'Hanako@example.com');
    await user.type(screen.getByLabelText('パスワード'), 'password123');
    await user.click(screen.getByRole('button', { name: 'ログイン' }));
    expect(await screen.findByRole('banner')).toHaveTextContent('山田花子 @hanako');
    expect(bodyOf(calls.find((c) => c.path === '/api/auth/login')!)).toEqual({ email: 'hanako@example.com', password: 'password123' });

    await user.click(screen.getByRole('button', { name: 'ログアウト' }));
    expect(await screen.findByRole('heading', { name: 'ログイン' })).toBeInTheDocument();
    const logout = calls.find((c) => c.path === '/api/auth/logout')!;
    expect(logout.init.method).toBe('POST');
    expect((logout.init.headers as Record<string, string>).Authorization).toBe('Bearer access-1');
  });

  it('T-9b ログアウトが通信の失敗でも、この画面のログイン状態は消える', async () => {
    mockFetch({ '/api/auth/refresh': [{ status: 200, body: AUTH }], '/api/auth/logout': ['network'] });
    const user = userEvent.setup();
    renderAt('/');
    await screen.findByRole('heading', { name: 'タイムライン' });
    await user.click(screen.getByRole('button', { name: 'ログアウト' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'ログイン' })).toBeInTheDocument());
  });
});
