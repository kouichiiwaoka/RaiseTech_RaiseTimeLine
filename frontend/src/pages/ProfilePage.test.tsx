import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Post } from '../api/posts';
import type { Profile } from '../api/users';
import { AuthProvider } from '../auth/AuthContext';

type Reply = { status: number; body?: unknown; wait?: Promise<void> } | 'network';

const ME = { handle: 'hanako', displayName: '山田花子' };
const OTHER = { handle: 'taro', displayName: '佐藤太郎' };
const SIGNED_IN: Reply = {
  status: 200,
  body: { accessToken: 'a1', tokenType: 'Bearer', expiresIn: 300, user: { id: 1, email: 'hanako@example.com', ...ME } },
};
const FAIL: Reply = { status: 500, body: { message: 'x', errors: [] } };
const NOT_FOUND: Reply = { status: 404, body: { message: 'ユーザーが見つかりません', errors: [] } };
const ok = (body?: unknown): Reply => ({ status: body === undefined ? 204 : 200, body });
const ACTION_FAILED = '操作できませんでした。もう一度お試しください';
const SAVE_FAILED = '保存できませんでした。もう一度お試しください';

const profile = (over: Partial<Profile> = {}): Profile => ({
  ...OTHER,
  bio: 'Javaを勉強中です。\n2行目',
  createdAt: '2026-12-15T12:00:00Z',
  postCount: 24,
  followingCount: 8,
  followerCount: 12,
  following: false,
  ...over,
});
const post = (id: number, author = OTHER): Post => ({
  id,
  body: `投稿${id}`,
  createdAt: new Date(Date.now() - 10 * 60_000).toISOString(),
  author,
  likeCount: 0,
  liked: false,
  commentCount: 0,
  images: [],
});
/** idの大きい順にcount件。 */
const posts = (from: number, count: number, author = OTHER) => Array.from({ length: count }, (_, i) => post(from - i, author));
const ppage = (items: Post[], hasMore = false): Reply => ({ status: 200, body: { items, hasMore } });

function mockFetch(routes: Record<string, Reply[]>) {
  const calls: { key: string; init: RequestInit }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init = {}) => {
    const key = `${init.method ?? 'GET'} ${String(input)}`;
    calls.push({ key, init });
    const reply = routes[key]?.shift();
    if (!reply) throw new Error(`想定外の呼び出し: ${key}`);
    if (reply === 'network') throw new TypeError('Failed to fetch');
    if (reply.wait) await reply.wait;
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  return calls;
}

function deferred() {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  return { wait, release };
}

/** jsdomに無いIntersectionObserverの代わり。reveal()で最後に監視を始めた目印が見えたことにする。 */
class FakeObserver {
  static last: FakeObserver | null = null;
  active = false;
  constructor(readonly callback: IntersectionObserverCallback) {}
  observe() {
    this.active = true;
    FakeObserver.last = this;
  }
  disconnect() {
    this.active = false;
  }
  /** 一覧が出ても、読み込み中の印が消えて監視が付くのは次の描画のため、監視が付くまで待つ。 */
  static async reveal() {
    await waitFor(() => {
      if (!FakeObserver.last?.active) throw new Error('目印を監視していません');
    });
    const o = FakeObserver.last!;
    act(() => o.callback([{ isIntersecting: true } as IntersectionObserverEntry], o as unknown as IntersectionObserver));
  }
}

beforeEach(() => {
  FakeObserver.last = null;
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});
afterEach(() => vi.unstubAllGlobals());

function renderAt(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return router;
}

const keys = (calls: { key: string }[]) => calls.map((c) => c.key).filter((k) => !k.includes('/auth/'));
const followButton = () => screen.getByRole('button', { name: /フォロー/ });
const cardNames = () => screen.queryAllByRole('article').map((a) => a.querySelector('.name')?.textContent);

/** 佐藤太郎（taro）のプロフィールを読み終えた状態で開く。 */
async function openOther(routes: Record<string, Reply[]> = {}, p = profile(), first: Reply = ppage([])) {
  const calls = mockFetch({
    'POST /api/auth/refresh': [SIGNED_IN],
    'GET /api/users/taro': [ok(p)],
    'GET /api/users/taro/posts': [first],
    ...routes,
  });
  const router = renderAt('/users/taro');
  await screen.findByRole('heading', { level: 1, name: p.displayName });
  return { calls, router };
}

/** 自分（hanako）のプロフィールを、自分の投稿2件付きで開く。 */
async function openMine(routes: Record<string, Reply[]> = {}) {
  const calls = mockFetch({
    'POST /api/auth/refresh': [SIGNED_IN],
    'GET /api/users/hanako': [ok(profile({ ...ME, bio: '', postCount: 2 }))],
    'GET /api/users/hanako/posts': [ppage(posts(7, 2, ME))],
    ...routes,
  });
  const router = renderAt('/users/hanako');
  await screen.findByRole('heading', { level: 1, name: ME.displayName });
  return { calls, router };
}

describe('SCR-05 表示', () => {
  it('P-1 ほかの人：項目と「フォローする」を出し、編集は出さない。投稿が無ければその旨を出す', async () => {
    await openOther();
    expect(screen.getByText('@taro')).toBeInTheDocument();
    expect(screen.getByText(/Javaを勉強中です。/).textContent).toBe('Javaを勉強中です。\n2行目');
    expect(screen.getByText('2026年12月に登録')).toBeInTheDocument();
    expect(screen.getByText('投稿 24')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'フォロー中 8' })).toHaveAttribute('href', '/users/taro/following');
    expect(screen.getByRole('link', { name: 'フォロワー 12' })).toHaveAttribute('href', '/users/taro/followers');
    expect(followButton()).toHaveTextContent('フォローする');
    expect(screen.queryByRole('button', { name: '編集' })).not.toBeInTheDocument();
    expect(screen.getByText('まだ投稿がありません')).toBeInTheDocument();
  });

  it('P-1b 表示名と自己紹介にHTMLを書いても、文字のまま出す', async () => {
    const html = '<img src="x" onerror="alert(1)">';
    await openOther({}, profile({ displayName: `<b>${html}</b>`, bio: html }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(`<b>${html}</b>`);
    expect(screen.getByText(html)).toHaveClass('body');
    expect(document.querySelector('main img, main b')).toBeNull();
  });

  it('P-2 自分：編集を出し、フォローのボタンと空の自己紹介は出さない。投稿は新しい順', async () => {
    await openMine();
    expect(screen.getByRole('button', { name: '編集' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /フォロー/ })).not.toBeInTheDocument();
    expect(document.querySelector('.profile .body')).toBeNull();
    expect(screen.getAllByRole('article').map((a) => a.querySelector('.body')?.textContent)).toEqual(['投稿7', '投稿6']);
  });

  it('P-3 見つからないときは文言とタイムラインへのリンクを出す', async () => {
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN],
      'GET /api/users/nobody': [NOT_FOUND],
      'GET /api/users/nobody/posts': [NOT_FOUND],
    });
    renderAt('/users/nobody');
    expect(await screen.findByRole('heading', { name: 'このユーザーは見つかりません' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'タイムラインへ' })).toHaveAttribute('href', '/');
  });

  it('P-4 読み込みに失敗したら「もう一度読み込む」で読み直す', async () => {
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN],
      'GET /api/users/taro': [FAIL, ok(profile())],
      'GET /api/users/taro/posts': [ppage([]), ppage([])],
    });
    renderAt('/users/taro');
    await userEvent.click(await screen.findByRole('button', { name: 'もう一度読み込む' }));
    expect(await screen.findByRole('heading', { level: 1, name: '佐藤太郎' })).toBeInTheDocument();
  });

  it('P-5 下まで来たら続きの20件を足し、失敗したら「もう一度読み込む」を出す', async () => {
    const { calls } = await openOther(
      {
        'GET /api/users/taro/posts?before=81': [FAIL, ppage(posts(80, 1))],
      },
      profile(),
      ppage(posts(100, 20), true),
    );
    await FakeObserver.reveal();
    await userEvent.click(await screen.findByRole('button', { name: 'もう一度読み込む' }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(21));
    expect(keys(calls).filter((k) => k.includes('before'))).toHaveLength(2);
  });
});

describe('フォローのボタン', () => {
  it('F-1 押すとすぐ「フォロー中」と数を変え、応答の数に合わせる。もう一度押すと解除する', async () => {
    const gate = deferred();
    const { calls } = await openOther({
      'PUT /api/users/taro/follow': [{ status: 200, body: { following: true, followerCount: 20 }, wait: gate.wait }],
      'DELETE /api/users/taro/follow': [ok({ following: false, followerCount: 19 })],
    });
    await userEvent.click(followButton());
    expect(followButton()).toHaveTextContent('フォロー中');
    expect(screen.getByText('フォロワー 13')).toBeInTheDocument();
    // 応答待ちに押しても送らない
    await userEvent.click(followButton());
    expect(keys(calls).filter((k) => k.includes('/follow'))).toEqual(['PUT /api/users/taro/follow']);
    gate.release();
    expect(await screen.findByText('フォロワー 20')).toBeInTheDocument();
    await userEvent.click(followButton());
    expect(await screen.findByText('フォロワー 19')).toBeInTheDocument();
    expect(followButton()).toHaveTextContent('フォローする');
  });

  it.each([
    ['解除', '500', FAIL],
    ['解除', '404', NOT_FOUND],
    ['解除', '通信の失敗', 'network' as const],
    ['フォロー', '500', FAIL],
    ['フォロー', '通信の失敗', 'network' as const],
  ])('F-2 %sが失敗（%s）したら状態と数を戻し、操作できなかったと出す', async (kind, _, reply) => {
    const unfollow = kind === '解除';
    await openOther(
      { [`${unfollow ? 'DELETE' : 'PUT'} /api/users/taro/follow`]: [reply] },
      profile({ following: unfollow }),
    );
    await userEvent.click(followButton());
    expect(await screen.findByText(ACTION_FAILED)).toBeInTheDocument();
    expect(followButton()).toHaveTextContent(unfollow ? 'フォロー中' : 'フォローする');
    expect(screen.getByText('フォロワー 12')).toBeInTheDocument();
  });

  it('F-3 応答を待つ間に別の人へ移ったら、遅れた応答を新しい画面に混ぜない', async () => {
    const gate = deferred();
    const { router } = await openOther({
      'PUT /api/users/taro/follow': [{ status: 200, body: { following: true, followerCount: 99 }, wait: gate.wait }],
      'GET /api/users/jiro': [ok(profile({ handle: 'jiro', displayName: '鈴木次郎', followerCount: 3 }))],
      'GET /api/users/jiro/posts': [ppage([])],
    });
    await userEvent.click(followButton());
    await act(() => router.navigate('/users/jiro'));
    await screen.findByRole('heading', { level: 1, name: '鈴木次郎' });
    gate.release();
    await act(async () => {});
    expect(screen.getByText('フォロワー 3')).toBeInTheDocument();
    expect(followButton()).toHaveTextContent('フォローする');
  });

  it('F-4 前の人の読み込みが遅れて届いても、今の人の表示を変えない', async () => {
    const gate = deferred();
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN],
      'GET /api/users/taro': [{ status: 200, body: profile(), wait: gate.wait }],
      'GET /api/users/taro/posts': [ppage([])],
      'GET /api/users/jiro': [ok(profile({ handle: 'jiro', displayName: '鈴木次郎' }))],
      'GET /api/users/jiro/posts': [ppage([])],
    });
    const router = renderAt('/users/taro');
    await screen.findByText('読み込み中です');
    await act(() => router.navigate('/users/jiro'));
    await screen.findByRole('heading', { level: 1, name: '鈴木次郎' });
    gate.release();
    await act(async () => {});
    expect(screen.queryByText('佐藤太郎')).not.toBeInTheDocument();
  });
});

describe('MDL-04 プロフィールの編集', () => {
  it('E-1 今の値を入れて表示名にフォーカスを置き、保存するとプロフィール・ヘッダー・投稿の表示名を変え、編集へフォーカスを戻す', async () => {
    const { calls } = await openMine({
      'PUT /api/users/me': [ok(profile({ ...ME, displayName: '山田はなこ', bio: '自己紹介', postCount: 99 }))],
    });
    await userEvent.click(screen.getByRole('button', { name: '編集' }));
    const name = screen.getByLabelText('表示名');
    expect(name).toHaveFocus();
    expect(name).toHaveValue('山田花子');
    await userEvent.type(screen.getByLabelText('自己紹介'), ' 自己紹介 ');
    expect(screen.getByText('4/160')).toBeInTheDocument();
    await userEvent.clear(name);
    await userEvent.type(name, '  山田はなこ ');
    await userEvent.click(screen.getByRole('button', { name: '保存する' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const put = calls.find((c) => c.key === 'PUT /api/users/me');
    expect(JSON.parse(String(put?.init.body))).toEqual({ displayName: '山田はなこ', bio: '自己紹介' });
    expect(screen.getByRole('heading', { level: 1, name: '山田はなこ' })).toBeInTheDocument();
    expect(screen.getByText('自己紹介')).toBeInTheDocument();
    expect(screen.getByText('投稿 2')).toBeInTheDocument();
    expect(cardNames()).toEqual(['山田はなこ', '山田はなこ']);
    expect(document.querySelector('.header .me')).toHaveTextContent('山田はなこ @hanako');
    expect(screen.getByRole('button', { name: '編集' })).toHaveFocus();
  });

  it.each([
    ['空白だけ', '   ', '', '表示名を入力してください'],
    ['31文字', 'あ'.repeat(31), '', '表示名は30文字までです'],
    ['自己紹介161文字', '山田花子', 'い'.repeat(161), '自己紹介は160文字までです'],
  ])('E-2 %sは項目の下に理由を出し、送らない', async (_, nameValue, bioValue, message) => {
    const { calls } = await openMine();
    await userEvent.click(screen.getByRole('button', { name: '編集' }));
    await userEvent.clear(screen.getByLabelText('表示名'));
    await userEvent.type(screen.getByLabelText('表示名'), nameValue);
    if (bioValue) await userEvent.type(screen.getByLabelText('自己紹介'), bioValue);
    await userEvent.click(screen.getByRole('button', { name: '保存する' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(keys(calls)).not.toContain('PUT /api/users/me');
    // 入力を直し始めたら理由を消す
    await userEvent.type(screen.getByLabelText(bioValue ? '自己紹介' : '表示名'), 'x');
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it('E-3 境界の30文字と160文字は送る', async () => {
    const { calls } = await openMine({ 'PUT /api/users/me': [ok(profile({ ...ME, displayName: 'あ'.repeat(30) }))] });
    await userEvent.click(screen.getByRole('button', { name: '編集' }));
    await userEvent.clear(screen.getByLabelText('表示名'));
    await userEvent.type(screen.getByLabelText('表示名'), 'あ'.repeat(30));
    await userEvent.type(screen.getByLabelText('自己紹介'), 'い'.repeat(160));
    await userEvent.click(screen.getByRole('button', { name: '保存する' }));
    await waitFor(() => expect(keys(calls)).toContain('PUT /api/users/me'));
  });

  it('E-4 400は項目の下にAPIの理由を出す', async () => {
    await openMine({
      'PUT /api/users/me': [{ status: 400, body: { message: 'x', errors: [{ field: 'displayName', message: '表示名に改行や使えない文字は使えません' }] } }],
    });
    await userEvent.click(screen.getByRole('button', { name: '編集' }));
    await userEvent.click(screen.getByRole('button', { name: '保存する' }));
    expect(await screen.findByText('表示名に改行や使えない文字は使えません')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('表示名')).toHaveFocus());
  });

  it('E-5 送信中は閉じられず、失敗したら入力を残して保存できなかったと出す', async () => {
    const gate = deferred();
    await openMine({ 'PUT /api/users/me': [{ ...(FAIL as { status: number; body: unknown }), wait: gate.wait }] });
    await userEvent.click(screen.getByRole('button', { name: '編集' }));
    await userEvent.type(screen.getByLabelText('自己紹介'), '書きかけ');
    await userEvent.click(screen.getByRole('button', { name: '保存する' }));
    expect(screen.getByRole('button', { name: '送信中' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'キャンセル' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    gate.release();
    expect(await screen.findByText(SAVE_FAILED)).toBeInTheDocument();
    expect(screen.getByLabelText('自己紹介')).toHaveValue('書きかけ');
    expect(screen.getByRole('heading', { level: 1, name: '山田花子' })).toBeInTheDocument();
  });

  it('E-6 Escで閉じて編集へフォーカスを戻し、Tabはダイアログの中を回る', async () => {
    await openMine();
    await userEvent.click(screen.getByRole('button', { name: '編集' }));
    await userEvent.tab({ shift: true });
    expect(screen.getByRole('button', { name: '保存する' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByLabelText('表示名')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '編集' })).toHaveFocus();
  });
});

describe('投稿の削除とリンク', () => {
  it('D-1 自分の投稿を消すと投稿の数を減らし、失敗では減らさない', async () => {
    await openMine({ 'DELETE /api/posts/7': [ok()], 'DELETE /api/posts/6': [FAIL] });
    const del = () => screen.getAllByRole('button', { name: '削除' });
    await userEvent.click(del()[0]);
    await userEvent.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
    expect(screen.getByText('投稿 1')).toBeInTheDocument();
    await userEvent.click(del()[0]);
    await userEvent.click(screen.getByRole('button', { name: '削除する' }));
    expect(await screen.findByText(ACTION_FAILED)).toBeInTheDocument();
    expect(screen.getByText('投稿 1')).toBeInTheDocument();
  });

  it('D-3 続きの読み込み中に消した投稿は、遅れて届いた続きに含まれていても戻さない', async () => {
    const gate = deferred();
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN],
      'GET /api/users/hanako': [ok(profile({ ...ME, bio: '', postCount: 21 }))],
      'GET /api/users/hanako/posts': [ppage(posts(30, 20, ME), true)],
      'GET /api/users/hanako/posts?before=11': [{ status: 200, body: { items: [post(30, ME), post(10, ME)], hasMore: false }, wait: gate.wait }],
      'DELETE /api/posts/30': [ok()],
    });
    renderAt('/users/hanako');
    await screen.findByRole('heading', { level: 1, name: ME.displayName });
    await FakeObserver.reveal();
    await userEvent.click(screen.getAllByRole('button', { name: '削除' })[0]);
    await userEvent.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(screen.getByText('投稿 20')).toBeInTheDocument());
    gate.release();
    await waitFor(() => expect(screen.getByText('投稿10')).toBeInTheDocument());
    expect(screen.getAllByRole('article')).toHaveLength(20);
    expect(screen.queryByText('投稿30')).not.toBeInTheDocument();
  });

  it('D-4 URLのユーザーIDの大文字小文字が違っても、自分のプロフィールなら編集を出す', async () => {
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN],
      'GET /api/users/HANAKO': [ok(profile({ ...ME, bio: '' }))],
      'GET /api/users/HANAKO/posts': [ppage([])],
    });
    renderAt('/users/HANAKO');
    await screen.findByRole('heading', { level: 1, name: ME.displayName });
    expect(screen.getByRole('button', { name: '編集' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /フォロー/ })).not.toBeInTheDocument();
  });

  it('D-2 投稿カードの表示名と、ヘッダーの自分からプロフィールを開く', async () => {
    const { router } = await openOther(
      {
        'GET /api/users/hanako': [ok(profile({ ...ME, bio: '' }))],
        'GET /api/users/hanako/posts': [ppage([])],
      },
      profile(),
      ppage([post(3)]),
    );
    expect(within(screen.getByRole('article')).getByRole('link', { name: /佐藤太郎/ })).toHaveAttribute('href', '/users/taro');
    await userEvent.click(within(document.querySelector('.header') as HTMLElement).getByRole('link', { name: /山田花子/ }));
    expect(await screen.findByRole('heading', { level: 1, name: '山田花子' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/users/hanako');
  });
});
