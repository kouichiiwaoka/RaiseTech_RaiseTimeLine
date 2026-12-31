import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

async function fillSignup(
  user: ReturnType<typeof userEvent.setup>,
  v: { email?: string; password?: string; handle?: string; displayName?: string; inviteCode?: string },
) {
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

  it('T-3c 招待コードの400なら招待コードの項目に理由を出し、入力を残す', async () => {
    mockFetch({
      '/api/auth/refresh': [UNAUTHORIZED],
      '/api/auth/signup': [{ status: 400, body: { message: '入力内容を確かめてください', errors: [{ field: 'inviteCode', message: '招待コードが違います' }] } }],
    });
    const user = userEvent.setup();
    renderAt('/signup');
    await screen.findByRole('heading', { name: 'ユーザー登録' });
    await fillSignup(user, { email: 'hanako@example.com', password: 'password123', handle: 'hanako', displayName: '花子', inviteCode: 'WrongInviteCode1' });
    await user.click(screen.getByRole('button', { name: '登録する' }));
    expect(await screen.findByText('招待コードが違います')).toHaveAttribute('id', 'inviteCode-err');
    expect(screen.getByLabelText('招待コード')).toHaveFocus();
    expect(screen.getByLabelText('招待コード')).toHaveValue('WrongInviteCode1');
    expect(screen.getByLabelText('パスワード')).toHaveValue('password123');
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

  it('T-5c 429なら、しばらくログインできないというAPIの文言を出し、入力を残す', async () => {
    const message = 'ログインの失敗が続いたため、しばらくログインできません。15分ほどたってからもう一度お試しください';
    mockFetch({ '/api/auth/refresh': [UNAUTHORIZED], '/api/auth/login': [{ status: 429, body: { message, errors: [] } }] });
    const user = userEvent.setup();
    renderAt('/login');
    await screen.findByRole('heading', { name: 'ログイン' });
    await user.type(screen.getByLabelText('メールアドレス'), 'hanako@example.com');
    await user.type(screen.getByLabelText('パスワード'), 'password123');
    await user.click(screen.getByRole('button', { name: 'ログイン' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText('パスワード')).toHaveValue('password123');
  });

  it('T-5b 空で送った400も同じ文言にする', async () => {
    mockFetch({ '/api/auth/refresh': [UNAUTHORIZED], '/api/auth/login': [{ status: 400, body: { message: 'x', errors: [] } }] });
    const user = userEvent.setup();
    renderAt('/login');
    await screen.findByRole('heading', { name: 'ログイン' });
    await user.click(screen.getByRole('button', { name: 'ログイン' }));
    expect(await screen.findByText('メールアドレスかパスワードが違います')).toBeInTheDocument();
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

});

describe('ログアウトの失敗', () => {
  const FAILED = 'ログアウトを確かめられませんでした。この端末にログインの状態が残っていることがあります';
  const again = () => screen.getByRole('button', { name: 'もう一度ログアウトする' });
  const logouts = (calls: { path: string; init: RequestInit }[]) => calls.filter((c) => c.path === '/api/auth/logout');

  /** ログイン済みで開き、ログアウトに失敗してログイン画面へ移った所まで進める。 */
  async function failedLogout(first: Reply, logout: Reply[] = [], more: Record<string, Reply[]> = {}) {
    const calls = mockFetch({ '/api/auth/refresh': [{ status: 200, body: AUTH }], '/api/auth/logout': [first, ...logout], ...more });
    const user = userEvent.setup();
    renderAt('/');
    await screen.findByRole('heading', { name: 'タイムライン' });
    await user.click(screen.getByRole('button', { name: 'ログアウト' }));
    await screen.findByRole('heading', { name: 'ログイン' });
    return { calls, user };
  }

  it.each<[string, Reply]>([
    ['通信の失敗', 'network'],
    ['500', { status: 500, body: { message: 'x', errors: [] } }],
    ['401', UNAUTHORIZED],
  ])('T-9b %sでも、この画面のログイン状態を消し、確かめられなかったと知らせる', async (_, reply) => {
    await failedLogout(reply);
    expect(screen.getByText(FAILED)).toHaveAttribute('role', 'alert');
    expect(again()).toBeEnabled();
  });

  it('T-9c 送り直しは同じトークンで送る。失敗すれば知らせが残り、成功すれば消えて入力とフォーカスが入力欄に残る', async () => {
    const { calls, user } = await failedLogout('network', ['network', { status: 204 }]);
    await user.type(screen.getByLabelText('メールアドレス'), 'taro@example.com');
    await user.click(again());
    expect(await screen.findByRole('button', { name: 'もう一度ログアウトする' })).toHaveFocus();
    expect(screen.getByText(FAILED)).toBeInTheDocument();

    await user.click(again());
    await waitFor(() => expect(screen.queryByText(FAILED)).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'もう一度ログアウトする' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('メールアドレス')).toHaveFocus();
    expect(screen.getByLabelText('メールアドレス')).toHaveValue('taro@example.com');
    expect(logouts(calls).map((c) => (c.init.headers as Record<string, string>).Authorization)).toEqual(Array(3).fill('Bearer access-1'));
  });

  it('T-9d 送り直しを待つ間は、二重に送れず、ログインも登録も送れない', async () => {
    let release!: () => void;
    const wait = new Promise<void>((r) => (release = r));
    const { calls, user } = await failedLogout('network', [{ status: 204, wait }]);
    await user.click(again());
    await user.click(screen.getByRole('button', { name: '送信中' }));
    expect(logouts(calls)).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'ログイン' })).toBeDisabled();
    fireEvent.submit(document.querySelector('form')!);

    await user.click(screen.getByRole('link', { name: '新規登録へ' }));
    expect(screen.getByRole('button', { name: '登録する' })).toBeDisabled();
    await fillSignup(user, { email: 'taro@example.com', password: 'password123', handle: 'taro', displayName: '太郎' });
    fireEvent.submit(document.querySelector('form')!);
    expect(calls.map((c) => c.path).filter((p) => p.includes('/auth/'))).toEqual(['/api/auth/refresh', '/api/auth/logout', '/api/auth/logout']);

    release();
    await waitFor(() => expect(screen.getByRole('button', { name: '登録する' })).toBeEnabled());
    await user.click(screen.getByRole('link', { name: 'ログインへ' }));
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
  });

  it('T-9e ログインの応答を待つ間は送り直せず、ログインすると知らせは消えて次のログアウトの後にも出ない', async () => {
    let release!: () => void;
    const wait = new Promise<void>((r) => (release = r));
    const { calls, user } = await failedLogout('network', [{ status: 204 }], { '/api/auth/login': [{ status: 200, body: AUTH, wait }] });
    // 登録画面と行き来しても、知らせは残る
    await user.click(screen.getByRole('link', { name: '新規登録へ' }));
    await user.click(screen.getByRole('link', { name: 'ログインへ' }));
    expect(screen.getByText(FAILED)).toBeInTheDocument();

    await user.type(screen.getByLabelText('メールアドレス'), 'hanako@example.com');
    await user.type(screen.getByLabelText('パスワード'), 'password123{Enter}');
    expect(again()).toHaveAttribute('aria-disabled', 'true');
    await user.click(again());
    expect(logouts(calls)).toHaveLength(1);
    // 登録画面と行き来してログイン画面が作り直されても、応答を待つ間は送り直せない
    await user.click(screen.getByRole('link', { name: '新規登録へ' }));
    await user.click(screen.getByRole('link', { name: 'ログインへ' }));
    expect(again()).toHaveAttribute('aria-disabled', 'true');
    await user.click(again());
    expect(logouts(calls)).toHaveLength(1);

    release();
    await screen.findByRole('heading', { name: 'タイムライン' });
    await user.click(screen.getByRole('button', { name: 'ログアウト' }));
    await screen.findByRole('heading', { name: 'ログイン' });
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
  });

  it('T-9f 登録の応答を待つ間にログイン画面へ移っても送り直せず、登録が失敗すると送り直せる', async () => {
    let release!: () => void;
    const wait = new Promise<void>((r) => (release = r));
    const failed: Reply = { status: 500, body: { message: 'x', errors: [] }, wait };
    const { calls, user } = await failedLogout('network', [{ status: 204 }], { '/api/auth/signup': [failed] });
    await user.click(screen.getByRole('link', { name: '新規登録へ' }));
    await fillSignup(user, { email: 'taro@example.com', password: 'password123', handle: 'taro', displayName: '太郎' });
    await user.click(screen.getByRole('button', { name: '登録する' }));
    await user.click(screen.getByRole('link', { name: 'ログインへ' }));
    await user.click(again());
    expect(logouts(calls)).toHaveLength(1);

    release();
    await waitFor(() => expect(again()).toHaveAttribute('aria-disabled', 'false'));
    await user.click(again());
    await waitFor(() => expect(screen.queryByText(FAILED)).not.toBeInTheDocument());
    expect(logouts(calls)).toHaveLength(2);
  });
});

describe('別のタブで別の人がログインしたとき', () => {
  const REPLACED = '別の人がログインしたため、この画面のログインを終わりました';
  const TARO = { ...AUTH, accessToken: 'taro-1', user: { id: 2, email: 'taro@example.com', handle: 'taro', displayName: '太郎' } };

  it('T-10c 画面を開いて気付くと、ログイン画面に知らせを出し、ログインすると前の人の画面ではなくタイムラインへ進む', async () => {
    mockFetch({
      '/api/auth/refresh': [{ status: 200, body: AUTH }, { status: 200, body: TARO }],
      '/api/posts/5': [UNAUTHORIZED],
      '/api/auth/login': [{ status: 200, body: TARO }],
    });
    const user = userEvent.setup();
    renderAt('/posts/5');
    expect(await screen.findByText(REPLACED)).toHaveAttribute('role', 'alert');
    expect(screen.queryByText('もう一度ログインしてください')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('メールアドレス'), 'taro@example.com');
    await user.type(screen.getByLabelText('パスワード'), 'password123{Enter}');
    expect(await screen.findByRole('heading', { name: 'タイムライン' })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toHaveTextContent('太郎 @taro');
  });
});

describe('SCR-06 見つからない画面', () => {
  it.each<[string, Reply]>([
    ['ログインしていない', UNAUTHORIZED],
    ['ログイン済み', { status: 200, body: AUTH }],
  ])('%sとき、無いURLを開くと知らせ、タイムラインへのリンクを出す', async (_, refresh) => {
    mockFetch({ '/api/auth/refresh': [refresh] });
    const user = userEvent.setup();
    renderAt('/no/such/page');
    expect(screen.getByRole('heading', { name: 'ページが見つかりません' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'タイムラインへ' }));
    expect(await screen.findByRole('heading', { name: refresh === UNAUTHORIZED ? 'ログイン' : 'タイムライン' })).toBeInTheDocument();
  });
});
