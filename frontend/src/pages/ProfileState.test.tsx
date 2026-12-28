import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { Post } from '../api/posts';
import type { Profile } from '../api/users';
import { App } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { TOAST_MS } from '../components/Feedback';
import { ACTION_FAILED, deferred, FAIL, FakeObserver, keys, ME, mockFetch, NOT_FOUND, ok, renderAt, SIGNED_IN, useFakeObserver, type Reply } from '../test/harness';

/** プロフィール（SCR-05）の、読み込みの途中、続き、応答を待つ間の表示のテスト。主な操作はProfilePage.test.tsxで確かめる。 */
const OTHER = { handle: 'taro', displayName: '佐藤太郎' };
const LOADING = '読み込み中です';
const NONE = 'まだ投稿がありません';
const MISSING = 'このユーザーは見つかりません';
const LOAD_FAILED = '読み込めませんでした';

const profile = (over: Partial<Profile> = {}): Profile => ({
  ...OTHER,
  bio: '',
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
  createdAt: new Date().toISOString(),
  author,
  likeCount: 2,
  liked: false,
  commentCount: 0,
  images: [],
});
const ppage = (items: Post[], hasMore = false): Reply => ok({ items, hasMore });
const after = (reply: Reply, wait: Promise<void>): Reply => ({ ...(reply as Exclude<Reply, 'network'>), wait });
const never = new Promise<void>(() => {});

const bodies = () => screen.queryAllByRole('article').map((a) => a.querySelector('.body')?.textContent);
const card = (id: number) => within(screen.getByText(`投稿${id}`).closest('article')!);
const likeButton = (id: number) => card(id).getByRole('button', { name: /いいね/ });
const deleteButton = (id: number) => card(id).getByRole('button', { name: '削除' });
const followButton = () => screen.getByRole('button', { name: /佐藤太郎を/ });
const toast = () => screen.getByRole('status');
/** 投稿の下の、目印か失敗の表示が入る場所。 */
const tail = () => document.querySelector<HTMLElement>('[aria-live="polite"]')!;
/** 届いた応答の後の処理と描画を、最後まで進める。 */
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const release = async (d: { release: () => void }) => {
  d.release();
  await settle();
};
const confirmDelete = async (user: ReturnType<typeof userEvent.setup>, id: number) => {
  await user.click(deleteButton(id));
  await user.click(screen.getByRole('button', { name: '削除する' }));
};

function start(routes: Record<string, Reply[]>, path = '/users/taro') {
  const calls = mockFetch({ 'POST /api/auth/refresh': [SIGNED_IN], 'GET /api/users/taro': [ok(profile())], ...routes });
  renderAt(path);
  return { asked: (part: string) => keys(calls).filter((k) => k.includes(part)) };
}

/** 佐藤太郎のプロフィールと投稿を読み終えるまで待つ。 */
async function openOther(items: Post[], hasMore: boolean, routes: Record<string, Reply[]> = {}) {
  const page = start({ 'GET /api/users/taro/posts': [ppage(items, hasMore)], ...routes });
  await screen.findByRole('heading', { level: 1, name: OTHER.displayName });
  return page;
}

/** 自分のプロフィールを、自分の投稿だけで開く。 */
async function openMine(ids: number[], hasMore: boolean, routes: Record<string, Reply[]> = {}) {
  const page = start(
    {
      'GET /api/users/hanako': [ok(profile({ ...ME, postCount: ids.length }))],
      'GET /api/users/hanako/posts': [ppage(ids.map((id) => post(id, ME)), hasMore)],
      ...routes,
    },
    '/users/hanako',
  );
  await screen.findByRole('heading', { level: 1, name: ME.displayName });
  return page;
}

useFakeObserver();

describe('SCR-05 読み込みの途中の表示', () => {
  it('PS-1 読む間だけ読み込み中と出し、読み終えたら余分な表示を残さない', async () => {
    const slow = deferred();
    const { asked } = start({ 'GET /api/users/taro/posts': [after(ppage([post(3)]), slow.wait)] });
    await waitFor(() => expect(asked('/posts')).toHaveLength(1));
    expect(screen.getByText(LOADING)).toBeInTheDocument();
    expect(screen.queryByText(MISSING)).not.toBeInTheDocument();
    expect(toast()).toBeEmptyDOMElement();
    await release(slow);
    expect(bodies()).toEqual(['投稿3']);
    for (const text of [LOADING, MISSING, NONE, LOAD_FAILED]) expect(screen.queryByText(text)).not.toBeInTheDocument();
    expect(tail()).toBeEmptyDOMElement();
    expect(toast()).toBeEmptyDOMElement();
    expect(card(3).queryByRole('button', { name: '削除' })).not.toBeInTheDocument();
  });

  it('PS-2 読み直す間は失敗の表示を消して読み込み中と出す', async () => {
    start({ 'GET /api/users/taro': [ok(profile()), ok(profile())], 'GET /api/users/taro/posts': [FAIL, after(ppage([]), never)] });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'もう一度読み込む' }));
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
    expect(screen.getByText(LOADING)).toBeInTheDocument();
  });

  it.each([
    ['見つかった', ok(profile()), OTHER.displayName],
    ['見つからない', NOT_FOUND, MISSING],
  ])('PS-3 「%s」ときの見出しは、フォーカスを移せるが、Tabキーでは止まらない', async (_, reply, name) => {
    start({ 'GET /api/users/taro': [reply], 'GET /api/users/taro/posts': [ppage([])] });
    expect(await screen.findByRole('heading', { level: 1, name })).toHaveAttribute('tabindex', '-1');
  });

  it.each([
    ['成功', ok(profile({ displayName: '古い名前' }))],
    ['失敗', FAIL],
  ])('PS-15 StrictModeで2回読んだとき、後から届いた1回目の「%s」は捨てる', async (_, late) => {
    const slow = deferred();
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN, SIGNED_IN],
      'GET /api/users/taro': [after(late, slow.wait), ok(profile())],
      'GET /api/users/taro/posts': [ppage([]), ppage([])],
    });
    render(
      <StrictMode>
        <AuthProvider>
          <MemoryRouter initialEntries={['/users/taro']}>
            <App />
          </MemoryRouter>
        </AuthProvider>
      </StrictMode>,
    );
    await screen.findByRole('heading', { level: 1, name: OTHER.displayName });
    await release(slow);
    expect(screen.getByRole('heading', { level: 1, name: OTHER.displayName })).toBeInTheDocument();
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
  });
});

describe('SCR-05 投稿の続きの読み方', () => {
  it('PS-4 重なる投稿を除いて足し、残りがあれば次も読む。読む間は読み込み中と出し、監視しない', async () => {
    const slow = deferred();
    const { asked } = await openOther([post(9), post(8)], true, {
      'GET /api/users/taro/posts?before=8': [after(ppage([post(8), post(7)], true), slow.wait)],
      'GET /api/users/taro/posts?before=7': [ppage([post(6)])],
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

  it('PS-5 続きに新しい投稿が1件も無ければ、続きありの応答でも読み続けない', async () => {
    await openOther([post(9)], true, { 'GET /api/users/taro/posts?before=9': [ppage([post(9)], true)] });
    await FakeObserver.reveal();
    await settle();
    expect(bodies()).toEqual(['投稿9']);
    expect(tail()).toBeEmptyDOMElement();
    expect(FakeObserver.watching()).toBe(false);
  });

  it('PS-6 見えていない通知では読まず、見えた通知が混ざればその場で監視をやめて1回だけ読む', async () => {
    const { asked } = await openOther([post(9)], true, { 'GET /api/users/taro/posts?before=9': [after(ppage([post(8)]), never)] });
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

  it('PS-7 一覧が変わったら前の監視をやめて付け直し、続きを読む間は一覧が変わっても監視しない', async () => {
    await openOther([post(9), post(8)], true, {
      'PUT /api/posts/9/like': [ok({ liked: true, likeCount: 3 })],
      'PUT /api/posts/8/like': [ok({ liked: true, likeCount: 3 })],
      'GET /api/users/taro/posts?before=8': [after(ppage([]), never)],
    });
    await waitFor(() => expect(FakeObserver.watching()).toBe(true));
    const first = FakeObserver.last!;
    const user = userEvent.setup();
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

  it('PS-8 続きの失敗では、失敗の表示だけを出して目印を残さない', async () => {
    await openOther([post(9)], true, { 'GET /api/users/taro/posts?before=9': [FAIL] });
    await FakeObserver.reveal();
    expect(await within(tail()).findByText(LOAD_FAILED)).toBeInTheDocument();
    expect(tail().childElementCount).toBe(1);
  });

  /** 続きを残したまま、出ている投稿7を消して0件にする。続きの応答はrepliesの順に返す。 */
  const openAndEmpty = async (replies: Reply[], before: () => Promise<unknown> = async () => {}) => {
    const { asked } = await openMine([7], true, { 'DELETE /api/posts/7': [ok()], 'GET /api/users/hanako/posts?before=7': replies });
    await before();
    const user = userEvent.setup();
    await confirmDelete(user, 7);
    await waitFor(() => expect(bodies()).toEqual([]));
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
    return { asked, user };
  };

  it.each([
    ['1件', [post(6, ME)], ['投稿6']],
    ['0件', [], []],
  ])('PS-9 出ている投稿を全部消しても、目印が見えたら最後に読んだ位置から続きを読む。続きは「%s」', async (_, items, shown) => {
    const { asked } = await openAndEmpty([ppage(items)]);
    await FakeObserver.reveal();
    await settle();
    expect(asked('before=')).toHaveLength(1);
    expect(bodies()).toEqual(shown);
    expect(screen.queryAllByText(NONE)).toHaveLength(shown.length === 0 ? 1 : 0);
    expect(tail()).toBeEmptyDOMElement();
  });

  it('PS-16 続きの失敗の後に全部消したら、自動では読まず、もう一度読み込むで同じ位置から読む', async () => {
    const { asked, user } = await openAndEmpty([FAIL, ppage([post(6, ME)])], async () => {
      await FakeObserver.reveal();
      await screen.findByText(LOAD_FAILED);
    });
    expect(FakeObserver.watching()).toBe(false);
    expect(asked('before=')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    await waitFor(() => expect(bodies()).toEqual(['投稿6']));
    expect(tail()).toBeEmptyDOMElement();
  });

  it('PS-16 0件になってから読んだ続きが失敗したら、空の文言を出さず、もう一度読み込める', async () => {
    const { user } = await openAndEmpty([FAIL, ppage([post(6, ME)])]);
    await FakeObserver.reveal();
    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    await waitFor(() => expect(bodies()).toEqual(['投稿6']));
  });

  it('PS-16 続きを待つ間に全部消しても、空の文言を出さず、届いた続きを出す', async () => {
    const slow = deferred();
    await openAndEmpty([after(ppage([post(6, ME)]), slow.wait)], () => FakeObserver.reveal());
    expect(tail()).toHaveTextContent('読み込み中…');
    await release(slow);
    expect(bodies()).toEqual(['投稿6']);
  });
});

describe('SCR-05 いいねと削除の後の表示', () => {
  it('PS-10 いいねは押した投稿だけをすぐ変え、応答の数に合わせる', async () => {
    const slow = deferred();
    await openOther([post(9), post(8)], false, { 'PUT /api/posts/9/like': [after(ok({ liked: true, likeCount: 7 }), slow.wait)] });
    await userEvent.setup().click(likeButton(9));
    expect(likeButton(9)).toHaveAccessibleName('いいねを外す 3');
    await release(slow);
    expect(likeButton(9)).toHaveAccessibleName('いいねを外す 7');
    expect(likeButton(8)).toHaveAccessibleName('いいねする 2');
    expect(bodies()).toEqual(['投稿9', '投稿8']);
  });

  it('PS-11 削除を待つ間はボタンを押せず、消したら確認を閉じて見出しへフォーカスを移す', async () => {
    const slow = deferred();
    await openMine([7, 6], false, { 'DELETE /api/posts/7': [after(ok(), slow.wait)] });
    await confirmDelete(userEvent.setup(), 7);
    expect(screen.getByRole('button', { name: '送信中' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'キャンセル' })).toBeDisabled();
    await release(slow);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bodies()).toEqual(['投稿6']);
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('PS-11 削除をやめたら確認を閉じ、押したボタンへフォーカスを戻す', async () => {
    const { asked } = await openMine([7, 6], false);
    const user = userEvent.setup();
    await user.click(deleteButton(6));
    await user.click(screen.getByRole('button', { name: 'キャンセル' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(deleteButton(6)).toHaveFocus();
    expect(asked('DELETE')).toEqual([]);
  });

  it('PS-12 削除が404なら、もう消えているため一覧から消して数を減らし、失敗と出さない', async () => {
    await openMine([7, 6], false, { 'DELETE /api/posts/7': [NOT_FOUND] });
    await confirmDelete(userEvent.setup(), 7);
    await waitFor(() => expect(bodies()).toEqual(['投稿6']));
    expect(screen.getByText('投稿 1')).toBeInTheDocument();
    expect(toast()).toBeEmptyDOMElement();
  });
});

describe('SCR-05 失敗のトースト', () => {
  it('PS-13 削除を送り直すと、応答を待つ間は前のトーストを出さない', async () => {
    await openMine([7], false, { 'DELETE /api/posts/7': [FAIL, after(ok(), never)] });
    const user = userEvent.setup();
    await confirmDelete(user, 7);
    await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
    await confirmDelete(user, 7);
    expect(toast()).toBeEmptyDOMElement();
  });

  it.each([
    ['いいね', 'PUT /api/posts/9/like', () => likeButton(9)],
    ['フォロー', 'PUT /api/users/taro/follow', followButton],
  ])('PS-13 「%s」を押し直すと、応答を待つ間は前のトーストを出さない', async (_, key, button) => {
    await openOther([post(9)], false, { [key]: [FAIL, after(ok({}), never)] });
    const user = userEvent.setup();
    await user.click(button());
    await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
    await user.click(button());
    expect(toast()).toBeEmptyDOMElement();
  });

  it('PS-17 トーストが出ている間に別の操作も失敗したら、その失敗から5秒出す', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const [first, second] = [deferred(), deferred()];
      await openOther([post(9), post(8)], false, {
        'PUT /api/posts/9/like': [after(FAIL, first.wait)],
        'PUT /api/posts/8/like': [after(FAIL, second.wait)],
      });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
      await user.click(likeButton(9));
      await user.click(likeButton(8));
      first.release();
      await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
      await pass(3_000);
      second.release();
      await waitFor(() => expect(likeButton(8)).toHaveAccessibleName('いいねする 2'));
      // 1件目の時計のままなら、ここで消える
      await pass(TOAST_MS - 1_000);
      expect(toast()).toHaveTextContent(ACTION_FAILED);
      await pass(1_000);
      expect(toast()).toBeEmptyDOMElement();
    } finally {
      vi.useRealTimers();
    }
  });

  it('PS-14 トーストは5秒で消え、押し直した後の失敗からも5秒出る', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await openOther([], false, { 'PUT /api/users/taro/follow': [FAIL, FAIL] });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
      await user.click(followButton());
      await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
      await pass(TOAST_MS - 1_000);
      expect(toast()).toHaveTextContent(ACTION_FAILED);
      await user.click(followButton());
      await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
      // 1回目の時計が残っていれば、ここで消える
      await pass(TOAST_MS - 1_000);
      expect(toast()).toHaveTextContent(ACTION_FAILED);
      await pass(1_000);
      expect(toast()).toBeEmptyDOMElement();
    } finally {
      vi.useRealTimers();
    }
  });
});
