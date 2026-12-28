import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Comment } from '../api/comments';
import type { Post } from '../api/posts';
import { AuthProvider } from '../auth/AuthContext';

type Reply = { status: number; body?: unknown; wait?: Promise<void> } | 'network';

const ME = { handle: 'hanako', displayName: '山田花子' };
const OTHER = { handle: 'taro', displayName: '佐藤太郎' };
const SIGNED_IN: Reply = {
  status: 200,
  body: { accessToken: 'a1', tokenType: 'Bearer', expiresIn: 300, user: { id: 1, email: 'hanako@example.com', ...ME } },
};
const FAIL: Reply = { status: 500, body: { message: 'x', errors: [] } };
const NOT_FOUND: Reply = { status: 404, body: { message: '投稿が見つかりません', errors: [] } };
const ok = (body?: unknown): Reply => ({ status: body === undefined ? 204 : 200, body });

const post = (over: Partial<Post> = {}): Post => ({
  id: 5,
  body: '今日はログイン機能を作りました',
  createdAt: new Date(Date.now() - 10 * 60_000).toISOString(),
  author: OTHER,
  likeCount: 2,
  liked: false,
  commentCount: 0,
  images: [],
  ...over,
});
const comment = (id: number, author = OTHER, body = `コメント${id}`): Comment => ({
  id,
  body,
  createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  author,
});
/** idの小さい順にcount件。 */
const comments = (from: number, count: number, author = OTHER) => Array.from({ length: count }, (_, i) => comment(from + i, author));
const cpage = (items: Comment[], hasMore = false): Reply => ({ status: 200, body: { items, hasMore } });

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

const commentList = () => within(screen.getByRole('region', { name: 'コメント' }));
const commentTexts = () => commentList().queryAllByRole('article').map((a) => a.querySelector('.body')?.textContent);
const postCard = () => screen.getAllByRole('article')[0];
const likeButton = () => within(postCard()).getByRole('button', { name: /いいね/ });
const keys = (calls: { key: string }[]) => calls.map((c) => c.key).filter((k) => !k.includes('/auth/'));

/** 投稿5とコメントを読み終えた詳細を開く。 */
async function open(routes: Record<string, Reply[]>, p = post(), first: Reply = cpage([])) {
  const calls = mockFetch({
    'POST /api/auth/refresh': [SIGNED_IN],
    'GET /api/posts/5': [ok(p)],
    'GET /api/posts/5/comments': [first],
    ...routes,
  });
  const router = renderAt('/posts/5');
  await screen.findByText(p.body);
  return { calls, router };
}

describe('SCR-04 表示', () => {
  it('D-1 投稿とコメントを古い順に出し、本文は文字のまま、改行を保つ。数とリンクの無い本文を出す', async () => {
    const items = [comment(1), comment(2, ME, '<b>太字</b>\n2行目')];
    await open({}, post({ commentCount: 2 }), cpage(items));
    await waitFor(() => expect(commentTexts()).toEqual(['コメント1', '<b>太字</b>\n2行目']));
    expect(within(postCard()).getByText('コメント').parentElement).toHaveTextContent('2');
    // 詳細では本文とコメントの数はリンクにせず、リンクは表示名からプロフィールへの1つだけ
    expect(within(postCard()).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/users/taro']);
    expect(likeButton()).toHaveTextContent('2');
  });

  it('D-2 投稿が404なら「この投稿は見つかりません」とタイムラインへのリンク', async () => {
    mockFetch({ 'POST /api/auth/refresh': [SIGNED_IN], 'GET /api/posts/5': [NOT_FOUND] });
    renderAt('/posts/5');
    expect(await screen.findByText('この投稿は見つかりません')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'タイムラインへ' })).toHaveAttribute('href', '/');
  });

  it('D-2b 数字でないidは問い合わせずに見つからないと出す', async () => {
    const calls = mockFetch({ 'POST /api/auth/refresh': [SIGNED_IN] });
    renderAt('/posts/abc');
    expect(await screen.findByText('この投稿は見つかりません')).toBeInTheDocument();
    expect(keys(calls)).toEqual([]);
  });

  it('D-3 投稿の取得が失敗したら読み込めませんでした。もう一度読み込むで読める', async () => {
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN],
      'GET /api/posts/5': [FAIL, ok(post())],
      'GET /api/posts/5/comments': [cpage([])],
    });
    const user = userEvent.setup();
    renderAt('/posts/5');
    await screen.findByText('読み込めませんでした');
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    expect(await screen.findByText('まだコメントがありません')).toBeInTheDocument();
  });

  it('D-4 コメントだけ失敗したら投稿は出し、コメント欄で読み直せる', async () => {
    const user = userEvent.setup();
    await open({}, post(), FAIL);
    await waitFor(() => expect(commentList().getByText('読み込めませんでした')).toBeInTheDocument());
    mockFetch({ 'GET /api/posts/5/comments': [cpage([comment(1)])] });
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    await waitFor(() => expect(commentTexts()).toEqual(['コメント1']));
  });

  it('D-5 戻るでタイムラインへ移る', async () => {
    const user = userEvent.setup();
    const { router } = await open({ 'GET /api/posts': [{ status: 200, body: { items: [], hasMore: false } }] });
    await user.click(screen.getByRole('link', { name: '戻る' }));
    expect(router.state.location.pathname).toBe('/');
  });

  it('D-6 ログインしていなければログイン画面へ移る', async () => {
    mockFetch({ 'POST /api/auth/refresh': [{ status: 401, body: { message: 'x', errors: [] } }] });
    const router = renderAt('/posts/5');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });
});

describe('SCR-04 コメントの続き', () => {
  it('D-7 目印が見えたらafter=最後のidで続きを下に足す。失敗ならもう一度読み込むで同じafterを取る', async () => {
    const user = userEvent.setup();
    const { calls } = await open({ 'GET /api/posts/5/comments?after=20': [FAIL, cpage(comments(21, 3))] }, post(), cpage(comments(1, 20), true));
    await waitFor(() => expect(commentTexts()).toHaveLength(20));
    await FakeObserver.reveal();
    await screen.findByText('読み込めませんでした');
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    await waitFor(() => expect(commentTexts()).toHaveLength(23));
    expect(commentTexts()[22]).toBe('コメント23');
    expect(keys(calls).filter((k) => k.includes('after'))).toEqual(['GET /api/posts/5/comments?after=20', 'GET /api/posts/5/comments?after=20']);
  });
});

describe('SCR-04 コメントの投稿（F-10）', () => {
  it('D-8 成功するとJSONで整えた本文を送り、送信中は読み取り専用で送信中と出す。空にして最後に足し、数を1増やす', async () => {
    const slow = deferred();
    const { calls } = await open({ 'POST /api/posts/5/comments': [{ status: 201, body: comment(9, ME, 'はい'), wait: slow.wait }] });
    const user = userEvent.setup();
    const area = screen.getByLabelText('コメントの本文');
    await user.type(area, '  はい  ');
    await user.click(screen.getByRole('button', { name: 'コメントする' }));
    expect(area).toHaveAttribute('readonly');
    const busy = screen.getByRole('button', { name: '送信中' });
    expect(busy).toBeDisabled();
    await user.click(busy);
    slow.release();
    await waitFor(() => expect(commentTexts()).toEqual(['はい']));
    expect(area).toHaveValue('');
    expect(within(postCard()).getByText('コメント').parentElement).toHaveTextContent('1');
    const sent = calls.filter((c) => c.key === 'POST /api/posts/5/comments');
    expect(sent).toHaveLength(1);
    expect(sent[0].init.body).toBe(JSON.stringify({ body: 'はい' }));
  });

  it('D-9 空白だけは押せず文言も出さない。280文字は押せ、281文字は押せず文言を出す', async () => {
    await open({});
    const user = userEvent.setup();
    const area = screen.getByLabelText('コメントの本文');
    const button = screen.getByRole('button', { name: 'コメントする' });
    await user.type(area, '   ');
    expect(button).toBeDisabled();
    expect(screen.queryByText('280文字以内で入力してください')).not.toBeInTheDocument();
    await user.clear(area);
    await user.click(area);
    await user.paste('あ'.repeat(280));
    expect(button).toBeEnabled();
    await user.type(area, 'い');
    expect(button).toBeDisabled();
    expect(screen.getByText('280文字以内で入力してください')).toBeInTheDocument();
  });

  it('D-10 失敗したら本文を残して理由を出す。400はbodyの理由、それ以外は保存できませんでした', async () => {
    await open({
      'POST /api/posts/5/comments': [FAIL, 'network', { status: 400, body: { message: 'x', errors: [{ field: 'body', message: '本文を入力してください' }] } }],
    });
    const user = userEvent.setup();
    const area = screen.getByLabelText('コメントの本文');
    await user.type(area, 'こんにちは');
    for (const text of ['保存できませんでした。もう一度お試しください', '保存できませんでした。もう一度お試しください', '本文を入力してください']) {
      await user.click(screen.getByRole('button', { name: 'コメントする' }));
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(area).toHaveValue('こんにちは');
    }
    // 入力欄の下に出すため、画面の下部には出さない
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(commentTexts()).toEqual([]);
  });

  it('D-11 続きが残っていれば、残りを読み終えてから最後に足す。続きの失敗では足さず、読み直すと足す。数は1回だけ増える', async () => {
    const user = userEvent.setup();
    await open(
      {
        'POST /api/posts/5/comments': [{ status: 201, body: comment(30, ME, '新しい') }],
        // 書いたコメントが続きに入って返っても、1回だけ出す
        'GET /api/posts/5/comments?after=20': [FAIL, cpage([...comments(21, 9), comment(30, ME, '新しい')])],
      },
      post({ commentCount: 20 }),
      cpage(comments(1, 20), true),
    );
    await waitFor(() => expect(commentTexts()).toHaveLength(20));
    await user.type(screen.getByLabelText('コメントの本文'), '新しい');
    await user.click(screen.getByRole('button', { name: 'コメントする' }));
    await screen.findByText('読み込めませんでした');
    expect(commentTexts()).toHaveLength(20);
    expect(screen.getByLabelText('コメントの本文')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    await waitFor(() => expect(commentTexts()).toHaveLength(30));
    expect(commentTexts()[29]).toBe('新しい');
    expect(within(postCard()).getByText('コメント').parentElement).toHaveTextContent('21');
  });

  it('D-11b 最初のコメントの読み込み中に書いたら、読み終えた一覧の最後に足す（届いた一覧で消さない）', async () => {
    const slow = deferred();
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN],
      'GET /api/posts/5': [ok(post())],
      'GET /api/posts/5/comments': [{ ...(cpage([comment(1)]) as object), wait: slow.wait } as Reply],
      'POST /api/posts/5/comments': [{ status: 201, body: comment(9, ME, '先に書いた') }],
    });
    renderAt('/posts/5');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('コメントの本文'), '先に書いた');
    await user.click(screen.getByRole('button', { name: 'コメントする' }));
    await waitFor(() => expect(screen.getByLabelText('コメントの本文')).toHaveValue(''));
    slow.release();
    await waitFor(() => expect(commentTexts()).toEqual(['コメント1', '先に書いた']));
  });

  it('D-12 投稿が消えていて404なら見つからないと出す', async () => {
    await open({ 'POST /api/posts/5/comments': [NOT_FOUND] });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('コメントの本文'), 'こんにちは');
    await user.click(screen.getByRole('button', { name: 'コメントする' }));
    expect(await screen.findByText('この投稿は見つかりません')).toBeInTheDocument();
  });
});

describe('SCR-04 コメントの削除（F-11、MDL-02）', () => {
  const two = cpage([comment(1, ME), comment(2, OTHER)]);

  it('D-13 自分のコメントだけに削除がある。確認して削除すると消え、数が減り、フォーカスが見出しへ移る', async () => {
    const user = userEvent.setup();
    const { calls } = await open({ 'DELETE /api/comments/1': [ok()] }, post({ commentCount: 2 }), two);
    await waitFor(() => expect(commentTexts()).toHaveLength(2));
    const [mine, other] = commentList().getAllByRole('article');
    expect(within(other).queryByRole('button', { name: '削除' })).not.toBeInTheDocument();
    await user.click(within(mine).getByRole('button', { name: '削除' }));
    const dialog = screen.getByRole('dialog', { name: 'このコメントを削除しますか？元に戻せません' });
    expect(within(dialog).getByRole('button', { name: 'キャンセル' })).toHaveFocus();
    await user.keyboard('{Tab}{Enter}');
    await waitFor(() => expect(commentTexts()).toEqual(['コメント2']));
    expect(within(postCard()).getByText('コメント').parentElement).toHaveTextContent('1');
    await waitFor(() => expect(screen.getByRole('heading', { name: '投稿の詳細' })).toHaveFocus());
    expect(keys(calls)).toContain('DELETE /api/comments/1');
  });

  it('D-14 キャンセルでは送らず、元のボタンへフォーカスを戻す', async () => {
    const user = userEvent.setup();
    const { calls } = await open({}, post(), two);
    await waitFor(() => expect(commentTexts()).toHaveLength(2));
    const del = commentList().getByRole('button', { name: '削除' });
    await user.click(del);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(del).toHaveFocus());
    expect(keys(calls).some((k) => k.startsWith('DELETE'))).toBe(false);
  });

  it('D-15 失敗したら残してトーストを出す。404はもう無いため消す', async () => {
    const user = userEvent.setup();
    await open({ 'DELETE /api/comments/1': [FAIL, { status: 404, body: { message: 'x', errors: [] } }] }, post({ commentCount: 2 }), two);
    await waitFor(() => expect(commentTexts()).toHaveLength(2));
    await user.click(commentList().getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    expect(await screen.findByText('操作できませんでした。もう一度お試しください')).toBeInTheDocument();
    expect(commentTexts()).toHaveLength(2);
    await user.click(commentList().getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(commentTexts()).toEqual(['コメント2']));
  });
});

describe('SCR-04 コメントの削除と続きの競合', () => {
  it('D-15b 削除より前に取った続きが後から届いても、削除したコメントを戻さない', async () => {
    const more = deferred();
    const user = userEvent.setup();
    await open(
      {
        'GET /api/posts/5/comments?after=20': [{ ...(cpage([comment(20, ME), comment(21)]) as object), wait: more.wait } as Reply],
        'DELETE /api/comments/20': [ok()],
      },
      post({ commentCount: 21 }),
      cpage([...comments(1, 19), comment(20, ME)], true),
    );
    await waitFor(() => expect(commentTexts()).toHaveLength(20));
    await FakeObserver.reveal();
    await user.click(commentList().getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(commentTexts()).toHaveLength(19));
    more.release();
    await waitFor(() => expect(commentTexts()).toHaveLength(20));
    expect(commentTexts()).not.toContain('コメント20');
    expect(commentTexts()[19]).toBe('コメント21');
    expect(within(postCard()).getByText('コメント').parentElement).toHaveTextContent('20');
  });
});

describe('SCR-04 いいね（F-09）', () => {
  it('D-16 押すとすぐ塗り+1にし、応答の数に合わせる。応答待ちは押せず、PUTは1回', async () => {
    const slow = deferred();
    const { calls } = await open({ 'PUT /api/posts/5/like': [{ status: 200, body: { liked: true, likeCount: 7 }, wait: slow.wait }] });
    const user = userEvent.setup();
    await user.click(likeButton());
    expect(likeButton()).toHaveAccessibleName('いいねを外す 3');
    expect(likeButton()).toHaveAttribute('aria-disabled', 'true');
    expect(likeButton()).toHaveFocus();
    await user.click(likeButton());
    slow.release();
    await waitFor(() => expect(likeButton()).toHaveTextContent('7'));
    expect(likeButton()).not.toHaveAttribute('aria-disabled');
    expect(likeButton()).toHaveFocus();
    expect(keys(calls).filter((k) => k.includes('/like'))).toEqual(['PUT /api/posts/5/like']);
  });

  it('D-17 付いている投稿で押すとDELETEで外す', async () => {
    await open({ 'DELETE /api/posts/5/like': [{ status: 200, body: { liked: false, likeCount: 1 } }] }, post({ liked: true }));
    const user = userEvent.setup();
    await user.click(likeButton());
    await waitFor(() => expect(likeButton()).toHaveAccessibleName('いいねする 1'));
  });

  it('D-18 失敗したら元の状態と数に戻してトーストを出す', async () => {
    await open({ 'PUT /api/posts/5/like': [FAIL] });
    const user = userEvent.setup();
    await user.click(likeButton());
    expect(await screen.findByText('操作できませんでした。もう一度お試しください')).toBeInTheDocument();
    expect(likeButton()).toHaveAccessibleName('いいねする 2');
  });

  it('D-18b 投稿が消えていて404なら見つからないと出す', async () => {
    await open({ 'PUT /api/posts/5/like': [NOT_FOUND] });
    await userEvent.setup().click(likeButton());
    expect(await screen.findByText('この投稿は見つかりません')).toBeInTheDocument();
  });
});

describe('SCR-04 投稿の削除（F-07）', () => {
  it('D-19 確認して削除するとタイムラインへ移り、履歴に詳細を残さない', async () => {
    const { router } = await open(
      { 'DELETE /api/posts/5': [ok()], 'GET /api/posts': [{ status: 200, body: { items: [], hasMore: false } }] },
      post({ author: ME }),
    );
    const user = userEvent.setup();
    await user.click(within(postCard()).getByRole('button', { name: '削除' }));
    expect(screen.getByRole('dialog', { name: /この投稿を削除しますか/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('D-19b もう消えていて404でもタイムラインへ移る', async () => {
    const { router } = await open(
      { 'DELETE /api/posts/5': [NOT_FOUND], 'GET /api/posts': [{ status: 200, body: { items: [], hasMore: false } }] },
      post({ author: ME }),
    );
    const user = userEvent.setup();
    await user.click(within(postCard()).getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('D-20 失敗したら詳細に残してトーストを出す', async () => {
    await open({ 'DELETE /api/posts/5': [FAIL] }, post({ author: ME }));
    const user = userEvent.setup();
    await user.click(within(postCard()).getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    expect(await screen.findByText('操作できませんでした。もう一度お試しください')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText(post().body)).toBeInTheDocument();
  });
});
