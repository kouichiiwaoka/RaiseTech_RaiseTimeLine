import { StrictMode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Post } from '../api/posts';
import { AuthProvider } from '../auth/AuthContext';
import { CHECK_INTERVAL_MS } from './TimelinePage';

type Reply = { status: number; body?: unknown; wait?: Promise<void> } | 'network';

const ME = { handle: 'hanako', displayName: '山田花子' };
const OTHER = { handle: 'taro', displayName: '佐藤太郎' };
const auth = (token: string) => ({
  accessToken: token,
  tokenType: 'Bearer',
  expiresIn: 300,
  user: { id: 1, email: 'hanako@example.com', ...ME },
});
const UNAUTHORIZED: Reply = { status: 401, body: { message: 'ログインしてください', errors: [] } };
const FAIL: Reply = { status: 500, body: { message: 'x', errors: [] } };

const post = (id: number, author = OTHER, body = `投稿${id}`): Post => ({
  id,
  body,
  createdAt: new Date(Date.now() - 10 * 60_000).toISOString(),
  author,
  likeCount: 0,
  liked: false,
  commentCount: 0,
  images: [],
});
/** idの大きい順にcount件。 */
const posts = (from: number, count: number, author = OTHER) => Array.from({ length: count }, (_, i) => post(from - i, author));
const page = (items: Post[], hasMore = false): Reply => ({ status: 200, body: { items, hasMore } });

/** 「メソッド パス」ごとの応答を順に返すfetchの代わり。 */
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
  callback: IntersectionObserverCallback;
  active = false;
  constructor(cb: IntersectionObserverCallback) {
    this.callback = cb;
  }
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
  static watching() {
    return !!FakeObserver.last?.active;
  }
}

let hidden = false;
beforeEach(() => {
  FakeObserver.last = null;
  hidden = false;
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (hidden ? 'hidden' : 'visible'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderAt(path: string, strict = false) {
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  const tree = (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  );
  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  return router;
}

const cards = () => screen.queryAllByRole('article');
const cardTexts = () => cards().map((c) => c.querySelector('.body')?.textContent);
const keys = (calls: { key: string }[]) => calls.map((c) => c.key).filter((k) => !k.includes('/auth/'));

describe('SCR-03 一覧', () => {
  it('T-1 開くと読み込み中の後、新しい順に出す。全員はscopeとbeforeを付けず、Bearerを付ける', async () => {
    const slow = deferred();
    const calls = mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [{ ...(page(posts(30, 20), true) as object), wait: slow.wait } as Reply],
    });
    renderAt('/');
    await screen.findByRole('heading', { name: 'タイムライン' });
    expect(screen.getByText('読み込み中です')).toBeInTheDocument();
    slow.release();
    await waitFor(() => expect(cards()).toHaveLength(20));
    expect(cardTexts()[0]).toBe('投稿30');
    expect(cardTexts()[19]).toBe('投稿11');
    const get = calls.find((c) => c.key === 'GET /api/posts')!;
    expect((get.init.headers as Record<string, string>).Authorization).toBe('Bearer a1');
    expect(within(cards()[0]).getByText('10分前')).toBeInTheDocument();
  });

  it('T-2 失敗なら「読み込めませんでした」、もう一度読み込むで読める', async () => {
    mockFetch({ 'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }], 'GET /api/posts': ['network', FAIL, page([post(1)])] });
    const user = userEvent.setup();
    renderAt('/');
    await screen.findByText('読み込めませんでした');
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    await screen.findByText('読み込めませんでした');
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    await waitFor(() => expect(cards()).toHaveLength(1));
  });

  it('T-3 0件なら、全員とフォロー中でそれぞれの文言を出す', async () => {
    mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [page([])],
      'GET /api/posts?scope=following': [page([])],
    });
    const user = userEvent.setup();
    renderAt('/');
    expect(await screen.findByText('まだ投稿がありません。最初の投稿をしてみましょう')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryByRole('link', { name: 'ユーザーを探す' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'フォロー中' }));
    expect(await screen.findByText('フォロー中の人の投稿がここに出ます')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'ユーザーを探す' })).toHaveAttribute('href', '/search');
  });

  it('T-4 タブでURLとscopeが変わる。?tab=followingで開くとフォロー中、全員に戻すとtabが消え、不正な値は全員', async () => {
    const calls = mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts?scope=following': [page([post(5, ME)])],
      'GET /api/posts': [page([post(9)]), page([post(9)])],
    });
    const user = userEvent.setup();
    const router = renderAt('/?tab=following');
    await waitFor(() => expect(cardTexts()).toEqual(['投稿5']));
    expect(screen.getByRole('tab', { name: 'フォロー中' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('tab', { name: '全員' }));
    await waitFor(() => expect(cardTexts()).toEqual(['投稿9']));
    expect(router.state.location.search).toBe('');
    await act(() => router.navigate('/?tab=xxx'));
    await waitFor(() => expect(keys(calls)).toEqual(['GET /api/posts?scope=following', 'GET /api/posts', 'GET /api/posts']));
    expect(screen.getByRole('tab', { name: '全員' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('SCR-03 続きの読み込み', () => {
  it('T-5 目印が見えたらbefore=最後のidで取り、重複を除いて下に足す。続きが無ければ目印を消す', async () => {
    const more = deferred();
    const calls = mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [page(posts(40, 20), true)],
      // 21番を重ねて返しても1回だけ出す
      'GET /api/posts?before=21': [{ ...(page([post(21), ...posts(20, 5)], false) as object), wait: more.wait } as Reply],
    });
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(20));
    await FakeObserver.reveal();
    expect(await screen.findByText('読み込み中…')).toBeInTheDocument();
    more.release();
    await waitFor(() => expect(cards()).toHaveLength(25));
    expect(cardTexts()[20]).toBe('投稿20');
    expect(keys(calls)).toEqual(['GET /api/posts', 'GET /api/posts?before=21']);
    expect(screen.queryByText('読み込み中…')).not.toBeInTheDocument();
    expect(FakeObserver.watching()).toBe(false);
  });

  it('T-6 続きが失敗したら一覧を残し、自動では取り直さず、もう一度読み込むで同じbeforeを取る', async () => {
    const calls = mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [page(posts(40, 20), true)],
      'GET /api/posts?before=21': [FAIL, page(posts(20, 3))],
    });
    const user = userEvent.setup();
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(20));
    await FakeObserver.reveal();
    expect(await screen.findByText('読み込めませんでした')).toBeInTheDocument();
    expect(cards()).toHaveLength(20);
    expect(FakeObserver.watching()).toBe(false);
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    await waitFor(() => expect(cards()).toHaveLength(23));
    expect(keys(calls)).toEqual(['GET /api/posts', 'GET /api/posts?before=21', 'GET /api/posts?before=21']);
  });

  it('T-16 続きの読み込み中に更新したら、遅れて届いた続きを混ぜない。更新中は続きを取らない', async () => {
    const more = deferred();
    const reload = deferred();
    mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [page(posts(40, 20), true), { ...(page(posts(41, 20), true) as object), wait: reload.wait } as Reply],
      'GET /api/posts?before=21': [{ ...(page(posts(20, 5)) as object), wait: more.wait } as Reply],
    });
    const user = userEvent.setup();
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(20));
    await FakeObserver.reveal();
    await user.click(screen.getByRole('button', { name: '更新' }));
    expect(FakeObserver.watching()).toBe(false);
    more.release();
    await act(async () => {});
    expect(cards()).toHaveLength(20);
    reload.release();
    await waitFor(() => expect(cardTexts()[0]).toBe('投稿41'));
    expect(cards()).toHaveLength(20);
  });

  it('T-16b 全員の読み込み中にフォロー中へ切り替えたら、遅れて届いた全員の結果を出さない', async () => {
    const slow = deferred();
    mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [{ ...(page([post(9)]) as object), wait: slow.wait } as Reply],
      'GET /api/posts?scope=following': [page([post(3, ME)])],
    });
    const user = userEvent.setup();
    renderAt('/');
    await screen.findByText('読み込み中です');
    await user.click(screen.getByRole('tab', { name: 'フォロー中' }));
    await waitFor(() => expect(cardTexts()).toEqual(['投稿3']));
    slow.release();
    await act(async () => {});
    expect(cardTexts()).toEqual(['投稿3']);
  });
});

describe('SCR-03 更新と新着', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  const tick = () => act(() => vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS));

  it('T-7 60秒後に他人の新しい投稿があれば案内を出し、一覧は変えない。選ぶと最新を読み案内が消える（T-8）', async () => {
    mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [page([post(5)]), page([post(5)]), page([post(6), post(5)]), page([post(6), post(5)])],
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(1));
    await tick();
    expect(screen.queryByRole('button', { name: '新しい投稿があります' })).not.toBeInTheDocument();
    await tick();
    const banner = await screen.findByRole('button', { name: '新しい投稿があります' });
    expect(cardTexts()).toEqual(['投稿5']);
    await user.click(banner);
    await waitFor(() => expect(cardTexts()).toEqual(['投稿6', '投稿5']));
    expect(screen.queryByRole('button', { name: '新しい投稿があります' })).not.toBeInTheDocument();
  });

  it('T-7b 自分の投稿だけなら出さず、その後に他人の投稿が来れば出す', async () => {
    mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [page([post(5)]), page([post(6, ME), post(5)]), page([post(7), post(6, ME), post(5)])],
    });
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(1));
    await tick();
    expect(screen.queryByRole('button', { name: '新しい投稿があります' })).not.toBeInTheDocument();
    await tick();
    expect(await screen.findByRole('button', { name: '新しい投稿があります' })).toBeInTheDocument();
  });

  it('T-7c 確かめの失敗では何も出さず、画面が裏の間は取りに行かない', async () => {
    const calls = mockFetch({ 'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }], 'GET /api/posts': [page([post(5)]), FAIL] });
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(1));
    await tick();
    expect(screen.queryByText('読み込めませんでした')).not.toBeInTheDocument();
    hidden = true;
    await tick();
    await tick();
    expect(keys(calls)).toEqual(['GET /api/posts', 'GET /api/posts']);
  });

  it('T-7d 先頭の自分の投稿を削除しても、残った投稿を新着と数えない', async () => {
    mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [page([post(6, ME), post(5)]), page([post(5)])],
      'DELETE /api/posts/6': [{ status: 204 }],
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(2));
    await user.click(screen.getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(cards()).toHaveLength(1));
    await tick();
    expect(screen.queryByRole('button', { name: '新しい投稿があります' })).not.toBeInTheDocument();
  });

  it('T-19 StrictModeで効果が2回走っても、一覧は1回分だけ出し、新着の確かめも60秒に1回だけ送る', async () => {
    const calls = mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [page([post(5)]), page([post(5)]), page([post(5)]), page([post(5)])],
    });
    renderAt('/', true);
    await waitFor(() => expect(cards()).toHaveLength(1));
    const before = keys(calls).length;
    await tick();
    expect(keys(calls).length - before).toBe(1);
    expect(calls.filter((c) => c.key === 'POST /api/auth/refresh')).toHaveLength(1);
  });

  it('T-8c 更新の読み込み中に投稿したら、届いた一覧に投稿を残す', async () => {
    const slow = deferred();
    mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [page([post(5)]), { ...(page([post(5)]) as object), wait: slow.wait } as Reply],
      'POST /api/posts': [{ status: 201, body: post(9, ME, '途中の投稿') }],
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: '更新' }));
    await user.type(screen.getByLabelText('投稿の本文'), 'x');
    await user.click(screen.getByRole('button', { name: '投稿する' }));
    await waitFor(() => expect(cardTexts()).toEqual(['途中の投稿', '投稿5']));
    slow.release();
    await act(async () => {});
    await waitFor(() => expect(screen.getByRole('button', { name: '更新' })).toBeEnabled());
    expect(cardTexts()).toEqual(['途中の投稿', '投稿5']);
  });

  it('T-8b 更新が失敗しても一覧を残し、失敗を出す', async () => {
    mockFetch({ 'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }], 'GET /api/posts': [page([post(5)]), FAIL] });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: '更新' }));
    expect(await screen.findByText('読み込めませんでした')).toBeInTheDocument();
    expect(cardTexts()).toEqual(['投稿5']);
  });

  it('T-15 フォロー中でアプリ名を選ぶと全員の先頭を読み直し、全員のままでも読み直す', async () => {
    const calls = mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts?scope=following': [page([])],
      'GET /api/posts': [page([post(5)]), page([post(6), post(5)])],
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderAt('/?tab=following');
    await screen.findByText('フォロー中の人の投稿がここに出ます');
    expect(screen.getByRole('banner')).toHaveTextContent('山田花子 @hanako');
    // フォロー中が空のときだけ、本文に検索へのリンクを出す（ヘッダーの虫眼鏡とは別）
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'ユーザーを探す' })).toHaveAttribute('href', '/search');
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'ユーザーを探す' })).toHaveAttribute('href', '/search');
    await user.click(screen.getByRole('link', { name: 'RaiseTimeLine' }));
    await waitFor(() => expect(cardTexts()).toEqual(['投稿5']));
    expect(within(screen.getByRole('main')).queryByRole('link', { name: 'ユーザーを探す' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'RaiseTimeLine' }));
    await waitFor(() => expect(cardTexts()).toEqual(['投稿6', '投稿5']));
    expect(keys(calls)).toEqual(['GET /api/posts?scope=following', 'GET /api/posts', 'GET /api/posts']);
  });
});

describe('SCR-03 投稿', () => {
  async function open(routes: Record<string, Reply[]> = {}) {
    const calls = mockFetch({ 'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }], 'GET /api/posts': [page([post(5)])], ...routes });
    const user = userEvent.setup();
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(1));
    return { calls, user, area: screen.getByLabelText('投稿の本文'), send: () => screen.getByRole('button', { name: /投稿する|送信中/ }) };
  }

  it('T-9 空白だけは0/280で押せない。280文字は押せ、281文字は押せず文言と色を出す', async () => {
    const { user, area, send } = await open();
    await user.type(area, '   ');
    expect(screen.getByText('0/280')).toBeInTheDocument();
    expect(send()).toBeDisabled();
    await user.clear(area);
    await user.click(area);
    await user.paste('あ'.repeat(280));
    expect(screen.getByText('280/280')).toBeInTheDocument();
    expect(send()).toBeEnabled();
    await user.type(area, 'い');
    expect(screen.getByText('281/280')).toHaveClass('over');
    expect(screen.getByText('280文字以内で入力してください')).toBeInTheDocument();
    expect(send()).toBeDisabled();
  });

  it('T-10 成功すると整えた本文をmultipartで送り、送信中は読み取り専用で、空にして先頭に足す', async () => {
    const wait = deferred();
    const { calls, user, area, send } = await open({ 'POST /api/posts': [{ status: 201, body: post(6, ME, 'こんにちは\n世界'), wait: wait.wait }] });
    await user.type(area, '  こんにちは{Enter}世界  ');
    await user.click(send());
    expect(screen.getByRole('button', { name: '送信中' })).toBeDisabled();
    expect(area).toHaveAttribute('readonly');
    wait.release();
    await waitFor(() => expect(cardTexts()).toEqual(['こんにちは\n世界', '投稿5']));
    expect(area).toHaveValue('');
    const sent = calls.find((c) => c.key === 'POST /api/posts')!;
    expect(sent.init.body).toBeInstanceOf(FormData);
    expect((sent.init.body as FormData).get('body')).toBe('こんにちは\n世界');
    expect((sent.init.headers as Record<string, string>)['Content-Type']).toBeUndefined();
  });

  it.each([
    ['400の本文の理由', { status: 400, body: { message: 'x', errors: [{ field: 'body', message: '本文に使えない文字があります' }] } } as Reply, '本文に使えない文字があります'],
    ['400のほかの項目', { status: 400, body: { message: 'x', errors: [{ field: 'image', message: 'a' }] } } as Reply, '保存できませんでした。もう一度お試しください'],
    ['500', FAIL, '保存できませんでした。もう一度お試しください'],
    ['通信の失敗', 'network' as Reply, '保存できませんでした。もう一度お試しください'],
  ])('T-11 %sなら文言を出し、本文を残す', async (_, reply, message) => {
    const { user, area, send } = await open({ 'POST /api/posts': [reply] });
    await user.type(area, 'テスト');
    await user.click(send());
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(area).toHaveValue('テスト');
    expect(send()).toBeEnabled();
    expect(cards()).toHaveLength(1);
  });
});

describe('SCR-03 いいねと詳細へのリンク（F-09）', () => {
  const likeOf = (i: number) => within(cards()[i]).getByRole('button', { name: /いいね/ });
  async function open(routes: Record<string, Reply[]>) {
    const calls = mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [page([{ ...post(6), likeCount: 4, commentCount: 3 }, { ...post(5), liked: true, likeCount: 1 }])],
      ...routes,
    });
    const user = userEvent.setup();
    const router = renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(2));
    return { calls, user, router };
  }

  it('T-20 いいねの数とコメントの数を出す。押すとすぐ変え応答に合わせ、付いている投稿はDELETEで外す', async () => {
    const slow = deferred();
    const { calls, user } = await open({
      'PUT /api/posts/6/like': [{ status: 200, body: { liked: true, likeCount: 6 }, wait: slow.wait }],
      'DELETE /api/posts/5/like': [{ status: 200, body: { liked: false, likeCount: 0 } }],
    });
    expect(within(cards()[0]).getByRole('link', { name: /コメント/ })).toHaveTextContent('3');
    await user.click(likeOf(0));
    expect(likeOf(0)).toHaveAccessibleName('いいねを外す 5');
    await user.click(likeOf(0));
    slow.release();
    await waitFor(() => expect(likeOf(0)).toHaveTextContent('6'));
    await user.click(likeOf(1));
    await waitFor(() => expect(likeOf(1)).toHaveAccessibleName('いいねする 0'));
    expect(keys(calls).filter((k) => k.includes('/like'))).toEqual(['PUT /api/posts/6/like', 'DELETE /api/posts/5/like']);
  });

  it('T-21 いいねに失敗したら元に戻してトーストを出す', async () => {
    const { user } = await open({ 'PUT /api/posts/6/like': ['network'] });
    await user.click(likeOf(0));
    expect(await screen.findByText('操作できませんでした。もう一度お試しください')).toBeInTheDocument();
    expect(likeOf(0)).toHaveAccessibleName('いいねする 4');
  });

  it('T-22 本文とコメントの数を選ぶと詳細へ移る', async () => {
    const { user, router } = await open({
      'GET /api/posts/6': [{ status: 200, body: post(6) }],
      'GET /api/posts/6/comments': [{ status: 200, body: { items: [], hasMore: false } }],
    });
    await user.click(within(cards()[0]).getByRole('link', { name: '投稿6' }));
    expect(router.state.location.pathname).toBe('/posts/6');
    expect(await screen.findByText('まだコメントがありません')).toBeInTheDocument();
  });
});

describe('SCR-03 削除（MDL-01）', () => {
  async function open(routes: Record<string, Reply[]> = {}) {
    mockFetch({ 'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }], 'GET /api/posts': [page([post(6, ME), post(5)])], ...routes });
    const user = userEvent.setup();
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(2));
    return user;
  }

  it('T-12 自分の投稿だけに削除がある。開くとキャンセルにフォーカスし、Tabは中を回り、Escで閉じて元のボタンへ戻る', async () => {
    const user = await open();
    expect(within(cards()[1]).queryByRole('button', { name: '削除' })).not.toBeInTheDocument();
    const del = within(cards()[0]).getByRole('button', { name: '削除' });
    await user.click(del);
    const dialog = screen.getByRole('dialog', { name: /この投稿を削除しますか/ });
    expect(within(dialog).getByRole('button', { name: 'キャンセル' })).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole('button', { name: '削除する' })).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole('button', { name: 'キャンセル' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(within(dialog).getByRole('button', { name: '削除する' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(del).toHaveFocus());
    await user.click(del);
    await user.click(screen.getByRole('button', { name: 'キャンセル' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(cards()).toHaveLength(2);
  });

  it.each([
    ['204', { status: 204 } as Reply],
    ['404', { status: 404, body: { message: 'x', errors: [] } } as Reply],
  ])('T-12b %sなら一覧から消す', async (_, reply) => {
    const user = await open({ 'DELETE /api/posts/6': [reply] });
    await user.click(screen.getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(cardTexts()).toEqual(['投稿5']));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'タイムライン' })).toHaveFocus());
  });

  it.each([
    ['403', { status: 403, body: { message: 'x', errors: [] } } as Reply],
    ['500', FAIL],
    ['通信の失敗', 'network' as Reply],
  ])('T-12c %sなら一覧に残し、画面下部に文言を出す。送信中はEscで閉じない', async (_, reply) => {
    const wait = deferred();
    const r = reply === 'network' ? reply : { ...reply, wait: wait.wait };
    const user = await open({ 'DELETE /api/posts/6': [r] });
    await user.click(screen.getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    if (reply !== 'network') {
      expect(screen.getByRole('button', { name: '送信中' })).toBeDisabled();
      await user.keyboard('{Escape}');
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      wait.release();
    }
    expect(await screen.findByText('操作できませんでした。もう一度お試しください')).toBeInTheDocument();
    expect(cards()).toHaveLength(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('アクセストークンの期限切れ', () => {
  it('T-13 一覧が401ならrefreshして新しいトークンで送り直す', async () => {
    const calls = mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }, { status: 200, body: auth('a2') }],
      'GET /api/posts': [UNAUTHORIZED, page([post(5)])],
    });
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(1));
    const gets = calls.filter((c) => c.key === 'GET /api/posts');
    expect(gets.map((c) => (c.init.headers as Record<string, string>).Authorization)).toEqual(['Bearer a1', 'Bearer a2']);
  });

  it('T-13b 投稿と削除も送り直す。投稿は同じ本文を送る', async () => {
    const calls = mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }, { status: 200, body: auth('a2') }, { status: 200, body: auth('a3') }],
      'GET /api/posts': [page([post(6, ME)])],
      'POST /api/posts': [UNAUTHORIZED, { status: 201, body: post(7, ME, 'ok') }],
      'DELETE /api/posts/6': [UNAUTHORIZED, { status: 204 }],
    });
    const user = userEvent.setup();
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(1));
    await user.type(screen.getByLabelText('投稿の本文'), 'ok');
    await user.click(screen.getByRole('button', { name: '投稿する' }));
    await waitFor(() => expect(cards()).toHaveLength(2));
    const posted = calls.filter((c) => c.key === 'POST /api/posts');
    expect(posted.map((c) => (c.init.body as FormData).get('body'))).toEqual(['ok', 'ok']);
    await user.click(within(cards()[1]).getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(cardTexts()).toEqual(['ok']));
    const dels = calls.filter((c) => c.key === 'DELETE /api/posts/6');
    expect(dels.map((c) => (c.init.headers as Record<string, string>).Authorization)).toEqual(['Bearer a2', 'Bearer a3']);
  });

  it('T-13c refreshも401ならログイン画面へ移り「もう一度ログインしてください」を出す', async () => {
    mockFetch({ 'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }, UNAUTHORIZED], 'GET /api/posts': [UNAUTHORIZED] });
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'ログイン' })).toBeInTheDocument();
    expect(screen.getByText('もう一度ログインしてください')).toBeInTheDocument();
  });

  it('T-13d refreshが500なら期限切れにせず、読み込みの失敗として出す', async () => {
    mockFetch({ 'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }, FAIL], 'GET /api/posts': [UNAUTHORIZED] });
    renderAt('/');
    expect(await screen.findByText('読み込めませんでした')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'タイムライン' })).toBeInTheDocument();
  });

  it('T-13f ログアウトの後に届いた401では、refreshせず期限切れの文言も出さない', async () => {
    const slow = deferred();
    const calls = mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }],
      'GET /api/posts': [{ ...UNAUTHORIZED, wait: slow.wait }],
      'POST /api/auth/logout': [{ status: 204 }],
    });
    const user = userEvent.setup();
    renderAt('/');
    await screen.findByText('読み込み中です');
    await user.click(screen.getByRole('button', { name: 'ログアウト' }));
    await screen.findByRole('heading', { name: 'ログイン' });
    slow.release();
    await act(async () => {});
    expect(screen.queryByText('もう一度ログインしてください')).not.toBeInTheDocument();
    expect(calls.filter((c) => c.key === 'POST /api/auth/refresh')).toHaveLength(1);
  });

  it('T-13e 新着の確かめが401でもrefreshして確かめる', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockFetch({
      'POST /api/auth/refresh': [{ status: 200, body: auth('a1') }, { status: 200, body: auth('a2') }],
      'GET /api/posts': [page([post(5)]), UNAUTHORIZED, page([post(6), post(5)])],
    });
    renderAt('/');
    await waitFor(() => expect(cards()).toHaveLength(1));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS));
    expect(await screen.findByRole('button', { name: '新しい投稿があります' })).toBeInTheDocument();
  });
});
