import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Post } from '../api/posts';
import { App } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { TOAST_MS } from '../components/Feedback';
import { ACTION_FAILED, deferred, FAIL, FakeObserver, keys, ME, mockFetch, ok, renderAt, SIGNED_IN, useFakeObserver, type Reply } from '../test/harness';
import { CHECK_INTERVAL_MS } from './TimelinePage';

/** タイムライン（SCR-03）の、読み込みの途中、続き、新着の確かめ、応答を待つ間の表示のテスト。主な操作はTimelinePage.test.tsxで確かめる。 */
const OTHER = { handle: 'taro', displayName: '佐藤太郎' };
const LOADING = '読み込み中です';
const NONE = 'まだ投稿がありません。最初の投稿をしてみましょう';
const LOAD_FAILED = '読み込めませんでした';
const ALL = 'GET /api/posts';
const FOLLOWING = 'GET /api/posts?scope=following';

const post = (id: number, author = OTHER): Post => ({
  id,
  body: `投稿${id}`,
  createdAt: new Date().toISOString(),
  author,
  likeCount: 2,
  liked: false,
  commentCount: 0,
  images: [],
});
const page = (items: Post[], hasMore = false): Reply => ok({ items, hasMore });
const after = (reply: Reply, wait: Promise<void>): Reply => ({ ...(reply as Exclude<Reply, 'network'>), wait });
const never = new Promise<void>(() => {});

const bodies = () => screen.queryAllByRole('article').map((a) => a.querySelector('.body')?.textContent);
const card = (id: number) => within(screen.getByText(`投稿${id}`).closest('article')!);
const likeButton = (id: number) => card(id).getByRole('button', { name: /いいね/ });
const toast = () => document.querySelector<HTMLElement>('.toast')!;
const tab = (name: string) => screen.getByRole('tab', { name });
const reloadButton = () => screen.getByRole('button', { name: '更新' });
const retryButton = () => screen.getByRole('button', { name: 'もう一度読み込む' });
const banner = () => screen.queryByRole('button', { name: '新しい投稿があります' });
/** 投稿の下の、目印か失敗の表示が入る場所。新着の案内の場所と同じ属性のため、最後のものを使う。 */
const tail = () => [...document.querySelectorAll<HTMLElement>('main [aria-live="polite"]')].at(-1)!;
/** 届いた応答の後の処理と描画を、最後まで進める。 */
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const release = async (d: { release: () => void }) => {
  d.release();
  await settle();
};
const confirmDelete = async (user: ReturnType<typeof userEvent.setup>, id: number) => {
  await user.click(card(id).getByRole('button', { name: '削除' }));
  await user.click(screen.getByRole('button', { name: '削除する' }));
};

function start(routes: Record<string, Reply[]>, path = '/') {
  const calls = mockFetch({ 'POST /api/auth/refresh': [SIGNED_IN], ...routes });
  const router = renderAt(path);
  return { router, asked: (part = ALL) => keys(calls).filter((k) => k.includes(part)) };
}

/** 最初の一覧を読み終えるまで待つ。 */
async function open(first: Reply, routes: Record<string, Reply[]> = {}) {
  const { [ALL]: rest = [], ...others } = routes;
  const opened = start({ [ALL]: [first, ...rest], ...others });
  await waitFor(() => expect(bodies()).not.toEqual([]));
  return { ...opened, user: userEvent.setup() };
}

useFakeObserver();

describe('SCR-03 読み込みの途中の表示', () => {
  it.each([
    ['/', ALL, '全員', 'フォロー中'],
    ['/?tab=following', FOLLOWING, 'フォロー中', '全員'],
  ])('TL-1 %sを読む間だけ読み込み中と出し、読み終えたら余分な表示を残さない', async (path, key, current, other) => {
    const slow = deferred();
    start({ [key]: [after(page([post(3)]), slow.wait)] }, path);
    // ログインの確かめの間も同じ文言が出るため、画面が開くまで待つ
    await screen.findByRole('tablist');
    expect(screen.getByText(LOADING)).toBeInTheDocument();
    for (const text of [NONE, 'フォロー中の人の投稿がここに出ます', LOAD_FAILED]) expect(screen.queryByText(text)).not.toBeInTheDocument();
    expect(reloadButton()).toBeDisabled();
    expect(toast()).toBeEmptyDOMElement();
    await release(slow);
    expect(bodies()).toEqual(['投稿3']);
    for (const text of [LOADING, NONE, 'フォロー中の人の投稿がここに出ます', LOAD_FAILED]) expect(screen.queryByText(text)).not.toBeInTheDocument();
    expect(reloadButton()).toBeEnabled();
    expect(tail()).toBeEmptyDOMElement();
    expect(toast()).toBeEmptyDOMElement();
    expect(tab(current)).toHaveAttribute('aria-selected', 'true');
    expect(tab(other)).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('tabindex', '-1');
  });

  it('TL-2 失敗したら失敗だけを出し、読み直す間は読み込み中だけを出す', async () => {
    start({ [ALL]: [FAIL, after(page([]), never)] });
    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
    expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
    await userEvent.click(retryButton());
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
    expect(screen.getByText(LOADING)).toBeInTheDocument();
  });

  it.each([
    ['タブの切り替え', () => tab('フォロー中')],
    ['アプリ名', () => screen.getByRole('link', { name: 'RaiseTimeLine' })],
  ])('TL-3 「%s」では、前の一覧を消して読み込み中と出す', async (_, target) => {
    const { user } = await open(page([post(5)]), { [ALL]: [after(page([]), never)], [FOLLOWING]: [after(page([]), never)] });
    await user.click(target());
    expect(bodies()).toEqual([]);
    expect(screen.getByText(LOADING)).toBeInTheDocument();
  });

  it('TL-4 選択中のタブを押しても読み直さない', async () => {
    const { user, asked } = await open(page([post(5)]), { [ALL]: [page([post(6)])] });
    await user.click(tab('全員'));
    await settle();
    expect(asked()).toHaveLength(1);
    expect(bodies()).toEqual(['投稿5']);
  });

  it.each([
    ['成功', page([post(9)])],
    ['失敗', FAIL],
  ])('TL-8 StrictModeで2回読んだとき、後から届いた1回目の「%s」は捨てる', async (_, late) => {
    const slow = deferred();
    mockFetch({ 'POST /api/auth/refresh': [SIGNED_IN, SIGNED_IN], [ALL]: [after(late, slow.wait), page([post(5)])] });
    render(
      <StrictMode>
        <AuthProvider>
          <MemoryRouter initialEntries={['/']}>
            <App />
          </MemoryRouter>
        </AuthProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(bodies()).toEqual(['投稿5']));
    await release(slow);
    expect(bodies()).toEqual(['投稿5']);
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
  });
});

describe('SCR-03 更新の途中の表示', () => {
  it('TL-5 更新を待つ間は一覧を残して押せなくし、失敗しても一覧を残して、そこから読み直せる', async () => {
    const slow = deferred();
    const { user } = await open(page([post(5)]), { [ALL]: [after(FAIL, slow.wait), after(page([post(6)]), never)] });
    await user.click(reloadButton());
    expect(reloadButton()).toBeDisabled();
    expect(bodies()).toEqual(['投稿5']);
    expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
    await release(slow);
    expect(screen.getByText(LOAD_FAILED)).toBeInTheDocument();
    expect(reloadButton()).toBeEnabled();
    await user.click(retryButton());
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
    expect(bodies()).toEqual(['投稿5']);
    expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
  });

  it('TL-19 投稿した後の更新で、届いた一覧に無い投稿は消えたままにする', async () => {
    const { user } = await open(page([post(5)]), { [ALL]: [page([post(5)])], 'POST /api/posts': [ok(post(9, ME))] });
    await user.type(screen.getByLabelText('投稿の本文'), 'x');
    await user.click(screen.getByRole('button', { name: '投稿する' }));
    await waitFor(() => expect(bodies()).toEqual(['投稿9', '投稿5']));
    await user.click(reloadButton());
    await waitFor(() => expect(reloadButton()).toBeEnabled());
    expect(bodies()).toEqual(['投稿5']);
  });

  it('TL-19 更新を待つ間に2件投稿したら、新しい順に先頭へ残す', async () => {
    const slow = deferred();
    const { user } = await open(page([post(5)]), {
      [ALL]: [after(page([post(5)]), slow.wait)],
      'POST /api/posts': [ok(post(8, ME)), ok(post(9, ME))],
    });
    await user.click(reloadButton());
    for (const id of [8, 9]) {
      await user.type(screen.getByLabelText('投稿の本文'), 'x');
      await user.click(screen.getByRole('button', { name: '投稿する' }));
      await screen.findByText(`投稿${id}`);
    }
    await release(slow);
    expect(reloadButton()).toBeEnabled();
    expect(bodies()).toEqual(['投稿9', '投稿8', '投稿5']);
  });
});

describe('SCR-03 続きの読み方', () => {
  const MORE9 = 'GET /api/posts?before=9';

  it('TL-9 重なる投稿を除いて足し、残りがあれば次も読む。読む間は読み込み中と出し、監視しない', async () => {
    const slow = deferred();
    const { asked } = await open(page([post(9), post(8)], true), {
      'GET /api/posts?before=8': [after(page([post(8), post(7)], true), slow.wait)],
      'GET /api/posts?before=7': [page([post(6)])],
    });
    expect(tail().childElementCount).toBe(1);
    expect(tail().textContent).toBe('');
    await FakeObserver.reveal();
    expect(tail().textContent).toBe('読み込み中…');
    expect(FakeObserver.watching()).toBe(false);
    await release(slow);
    expect(bodies()).toEqual(['投稿9', '投稿8', '投稿7']);
    expect(tail().textContent).toBe('');
    await FakeObserver.reveal();
    await settle();
    expect(bodies()).toHaveLength(4);
    expect(tail()).toBeEmptyDOMElement();
    expect(FakeObserver.watching()).toBe(false);
    expect(asked('before=')).toHaveLength(2);
  });

  it('TL-10 続きに新しい投稿が1件も無ければ、続きありの応答でも読み続けない', async () => {
    await open(page([post(9)], true), { [MORE9]: [page([post(9)], true)] });
    await FakeObserver.reveal();
    await settle();
    expect(bodies()).toEqual(['投稿9']);
    expect(tail()).toBeEmptyDOMElement();
    expect(FakeObserver.watching()).toBe(false);
  });

  it('TL-11 見えていない通知では読まず、見えた通知が混ざればその場で監視をやめて1回だけ読む', async () => {
    const { asked } = await open(page([post(9)], true), { [MORE9]: [after(page([post(8)]), never)] });
    await waitFor(() => expect(FakeObserver.watching()).toBe(true));
    const mark = FakeObserver.last!;
    mark.notify(false);
    expect(asked('before=')).toEqual([]);
    act(() => {
      mark.deliver([false, true]);
      // 描画が進むと後片付けでも監視が止まるため、その前に確かめる
      expect(mark.active).toBe(false);
    });
    expect(asked('before=')).toHaveLength(1);
  });

  it('TL-12 一覧が変わったら前の監視をやめて付け直し、続きを読む間は一覧が変わっても監視しない', async () => {
    const { user } = await open(page([post(9), post(8)], true), {
      'PUT /api/posts/9/like': [ok({ liked: true, likeCount: 3 })],
      'PUT /api/posts/8/like': [ok({ liked: true, likeCount: 3 })],
      'GET /api/posts?before=8': [after(page([]), never)],
    });
    await waitFor(() => expect(FakeObserver.watching()).toBe(true));
    const first = FakeObserver.last!;
    await user.click(likeButton(9));
    await settle();
    expect(FakeObserver.last).not.toBe(first);
    expect(first.active).toBe(false);
    await FakeObserver.reveal();
    await user.click(likeButton(8));
    await settle();
    expect(likeButton(8)).toHaveAccessibleName('いいねを外す 3');
    expect(FakeObserver.watching()).toBe(false);
  });

  it('TL-12 更新の間は一覧が変わっても監視しない', async () => {
    const { user } = await open(page([post(9)], true), {
      [ALL]: [after(page([]), never)],
      'PUT /api/posts/9/like': [ok({ liked: true, likeCount: 3 })],
    });
    await waitFor(() => expect(FakeObserver.watching()).toBe(true));
    await user.click(reloadButton());
    await user.click(likeButton(9));
    await settle();
    expect(likeButton(9)).toHaveAccessibleName('いいねを外す 3');
    expect(FakeObserver.watching()).toBe(false);
  });

  it('TL-13 続きの失敗では、失敗の表示だけを出して目印を残さない', async () => {
    await open(page([post(9)], true), { [MORE9]: [FAIL] });
    await FakeObserver.reveal();
    expect(await within(tail()).findByText(LOAD_FAILED)).toBeInTheDocument();
    expect(tail().childElementCount).toBe(1);
  });

  it('TL-14 続きを待つ間に更新したら、後から届いた続きの失敗を出さない', async () => {
    const slow = deferred();
    const { user } = await open(page([post(9)], true), { [ALL]: [page([post(10)], true)], [MORE9]: [after(FAIL, slow.wait)] });
    await FakeObserver.reveal();
    await user.click(reloadButton());
    await waitFor(() => expect(bodies()).toEqual(['投稿10']));
    await release(slow);
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
  });

  it('TL-15 続きが残ったまま出ている投稿を全部消しても、続きの失敗を出さない', async () => {
    // 今の動き。この後に続きを読めないことは、不具合の候補として別に扱う（#89）
    const { user } = await open(page([post(7, ME)], true), { 'DELETE /api/posts/7': [ok()] });
    await confirmDelete(user, 7);
    await waitFor(() => expect(bodies()).toEqual([]));
    await FakeObserver.reveal();
    await settle();
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
  });
});

describe('SCR-03 いいねと削除の後の表示', () => {
  it('TL-20 いいねは押した投稿だけを変える', async () => {
    const { user } = await open(page([post(9), post(8)]), { 'PUT /api/posts/9/like': [ok({ liked: true, likeCount: 7 })] });
    await user.click(likeButton(9));
    await waitFor(() => expect(likeButton(9)).toHaveAccessibleName('いいねを外す 7'));
    expect(likeButton(8)).toHaveAccessibleName('いいねする 2');
    expect(bodies()).toEqual(['投稿9', '投稿8']);
  });

  it('TL-21 削除に失敗した後も送り直せて、応答を待つ間は前のトーストを出さない', async () => {
    const { user } = await open(page([post(7, ME)]), { 'DELETE /api/posts/7': [FAIL, after(ok(), never)] });
    await confirmDelete(user, 7);
    await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
    await confirmDelete(user, 7);
    expect(toast()).toBeEmptyDOMElement();
  });

  it('TL-21 いいねを押し直すと、応答を待つ間は前のトーストを出さない', async () => {
    const { user } = await open(page([post(9)]), { 'PUT /api/posts/9/like': [FAIL, after(ok({}), never)] });
    await user.click(likeButton(9));
    await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
    await user.click(likeButton(9));
    expect(toast()).toBeEmptyDOMElement();
  });
});

describe('SCR-03 時間がたったときの表示', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const flush = async (d: { release: () => void }) => {
    d.release();
    await pass(1);
  };

  it('TL-6 新着の案内を選ぶと、待つ間は一覧を残して案内を消し、失敗したら案内を戻す', async () => {
    const slow = deferred();
    await open(page([post(5)]), { [ALL]: [page([post(6), post(5)]), after(FAIL, slow.wait)] });
    await pass(CHECK_INTERVAL_MS);
    await setup().click(banner()!);
    expect(banner()).not.toBeInTheDocument();
    expect(bodies()).toEqual(['投稿5']);
    expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
    await flush(slow);
    expect(screen.getByText(LOAD_FAILED)).toBeInTheDocument();
    expect(banner()).toBeInTheDocument();
  });

  it('TL-7 更新を待つ間に案内から読み直したら、先に届いた1回目では更新を押せるようにしない', async () => {
    const slow = deferred();
    await open(page([post(5)]), { [ALL]: [after(page([post(6)]), slow.wait), page([post(7), post(5)]), after(page([]), never)] });
    const user = setup();
    await user.click(reloadButton());
    await pass(CHECK_INTERVAL_MS);
    await user.click(banner()!);
    await flush(slow);
    expect(bodies()).toEqual(['投稿5']);
    expect(reloadButton()).toBeDisabled();
  });

  it('TL-16 一覧を読み終えるまでは、新着を確かめない', async () => {
    const { asked } = start({ [ALL]: [after(page([]), never), page([])] });
    await screen.findByRole('tablist');
    await pass(CHECK_INTERVAL_MS);
    expect(asked()).toHaveLength(1);
  });

  it('TL-16 前の確かめの応答を待つ間は、次を確かめない', async () => {
    const { asked } = await open(page([post(5)]), { [ALL]: [after(page([]), never), page([])] });
    await pass(CHECK_INTERVAL_MS);
    expect(asked()).toHaveLength(2);
    await pass(CHECK_INTERVAL_MS);
    expect(asked()).toHaveLength(2);
  });

  it('TL-16 ほかの画面へ移った後は、新着を確かめない', async () => {
    const { asked, router } = await open(page([post(5)]), { [ALL]: [page([])] });
    await act(() => router.navigate('/search'));
    await screen.findByRole('searchbox');
    await pass(CHECK_INTERVAL_MS);
    expect(asked()).toHaveLength(1);
  });

  it('TL-17 確かめを待つ間にタブを切り替えたら、前のタブの結果で案内を出さない', async () => {
    const slow = deferred();
    const { asked } = await open(page([post(5)]), { [ALL]: [after(page([post(9)]), slow.wait)], [FOLLOWING]: [page([post(3)])] });
    await pass(CHECK_INTERVAL_MS);
    expect(asked()).toHaveLength(2);
    await setup().click(tab('フォロー中'));
    await waitFor(() => expect(bodies()).toEqual(['投稿3']));
    await flush(slow);
    expect(banner()).not.toBeInTheDocument();
  });

  it('TL-18 自分の投稿が先頭になった後は、それより前の他人の投稿を新着と数えない', async () => {
    // 仕様の「表示中の先頭より新しい投稿」のとおり。間の投稿に気付けないことは、不具合の候補として別に扱う（#89）
    const { asked } = await open(page([post(5)]), {
      [ALL]: [page([post(9, ME), post(8), post(5)])],
      'POST /api/posts': [ok(post(9, ME))],
    });
    const user = setup();
    await user.type(screen.getByLabelText('投稿の本文'), 'x');
    await user.click(screen.getByRole('button', { name: '投稿する' }));
    await waitFor(() => expect(bodies()).toEqual(['投稿9', '投稿5']));
    await pass(CHECK_INTERVAL_MS);
    expect(asked().filter((k) => k === ALL)).toHaveLength(2);
    expect(banner()).not.toBeInTheDocument();
  });

  it('TL-22 トーストは5秒で消え、押し直した後の失敗からも5秒出る', async () => {
    await open(page([post(9)]), { 'PUT /api/posts/9/like': [FAIL, FAIL] });
    const user = setup();
    await user.click(likeButton(9));
    await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
    await pass(TOAST_MS - 1_000);
    expect(toast()).toHaveTextContent(ACTION_FAILED);
    await user.click(likeButton(9));
    await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
    // 1回目の時計が残っていれば、ここで消える
    await pass(TOAST_MS - 1_000);
    expect(toast()).toHaveTextContent(ACTION_FAILED);
    await pass(1_000);
    expect(toast()).toBeEmptyDOMElement();
  });
});
