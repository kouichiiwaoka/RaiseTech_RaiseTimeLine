import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Post } from '../api/posts';
import { App } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { TOAST_MS } from '../components/Feedback';
import { ACTION_FAILED, deferred, FAIL, FakeObserver, keys, ME, mockFetch, NOT_FOUND, ok, renderAt, SIGNED_IN, useFakeObserver, type Reply } from '../test/harness';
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

  const MORE7 = 'GET /api/posts?before=7';

  it.each([
    ['1件', page([post(6)]), ['投稿6']],
    ['0件', page([]), []],
  ])('TL-15 続きが残ったまま出ている投稿を全部消したら、最後に読んだ位置から続きを読む（続きが%s）', async (_, more, expected) => {
    const { user, asked } = await open(page([post(7, ME)], true), { 'DELETE /api/posts/7': [ok()], [MORE7]: [more] });
    await confirmDelete(user, 7);
    await waitFor(() => expect(bodies()).toEqual([]));
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
    await FakeObserver.reveal();
    await settle();
    expect(asked('before=')).toEqual([MORE7]);
    expect(bodies()).toEqual(expected);
    expect(screen.queryAllByText(NONE)).toHaveLength(expected.length === 0 ? 1 : 0);
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
  });

  it('TL-15 「フォロー中」でも、全部消したら空の文言を出さずに続きを読む', async () => {
    const more = 'GET /api/posts?scope=following&before=7';
    const { asked } = start(
      { [FOLLOWING]: [page([post(7, ME)], true)], [more]: [page([post(6)])], 'DELETE /api/posts/7': [ok()] },
      '/?tab=following',
    );
    await screen.findByText('投稿7');
    await confirmDelete(userEvent.setup(), 7);
    await waitFor(() => expect(bodies()).toEqual([]));
    expect(screen.queryByText(/フォロー中の人の投稿がここに出ます/)).not.toBeInTheDocument();
    await FakeObserver.reveal();
    await settle();
    expect(asked('before=')).toEqual([more]);
    expect(bodies()).toEqual(['投稿6']);
  });

  it('TL-15 続きの失敗の後に全部消したら、自動では読まず、もう一度読み込むで同じ位置から読む', async () => {
    const { user, asked } = await open(page([post(7, ME)], true), { 'DELETE /api/posts/7': [ok()], [MORE7]: [FAIL, page([post(6)])] });
    await FakeObserver.reveal();
    await screen.findByText(LOAD_FAILED);
    await confirmDelete(user, 7);
    await waitFor(() => expect(bodies()).toEqual([]));
    expect(FakeObserver.watching()).toBe(false);
    expect(asked('before=')).toHaveLength(1);
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
    await user.click(retryButton());
    await waitFor(() => expect(bodies()).toEqual(['投稿6']));
    expect(asked('before=')).toEqual([MORE7, MORE7]);
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
  });

  it('TL-15 続きを待つ間に全部消しても、空の文言を出さず、届いた続きを出す', async () => {
    const slow = deferred();
    const { user } = await open(page([post(7, ME)], true), { 'DELETE /api/posts/7': [ok()], [MORE7]: [after(page([post(6)]), slow.wait)] });
    await FakeObserver.reveal();
    await confirmDelete(user, 7);
    await waitFor(() => expect(bodies()).toEqual([]));
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
    await release(slow);
    expect(bodies()).toEqual(['投稿6']);
  });

  it('TL-15 更新の後に全部消したら、更新で届いた最後の投稿の後ろから読む', async () => {
    const MORE10 = 'GET /api/posts?before=10';
    const { user, asked } = await open(page([post(7)], true), {
      [ALL]: [page([post(10, ME)], true)],
      'DELETE /api/posts/10': [ok()],
      [MORE10]: [page([post(7)])],
    });
    await user.click(reloadButton());
    await waitFor(() => expect(bodies()).toEqual(['投稿10']));
    await confirmDelete(user, 10);
    await waitFor(() => expect(bodies()).toEqual([]));
    await FakeObserver.reveal();
    await settle();
    expect(asked('before=')).toEqual([MORE10]);
    expect(bodies()).toEqual(['投稿7']);
  });

  it('TL-15 全部消した後に投稿しても、続きは最後に読んだ位置から読む', async () => {
    const { user, asked } = await open(page([post(7, ME)], true), {
      'DELETE /api/posts/7': [ok()],
      'POST /api/posts': [ok(post(9, ME))],
      [MORE7]: [page([post(6)])],
    });
    await confirmDelete(user, 7);
    await waitFor(() => expect(bodies()).toEqual([]));
    await user.type(screen.getByLabelText('投稿の本文'), 'x');
    await user.click(screen.getByRole('button', { name: '投稿する' }));
    await waitFor(() => expect(bodies()).toEqual(['投稿9']));
    await FakeObserver.reveal();
    await settle();
    expect(asked('before=')).toEqual([MORE7]);
    expect(bodies()).toEqual(['投稿9', '投稿6']);
  });
});

describe('SCR-03 更新を待つ間の削除', () => {
  it.each([
    ['成功', ok()],
    ['404', NOT_FOUND],
  ])('TL-23 更新を待つ間に消した投稿は、届いた一覧に含まれていても戻さない（削除が%s）', async (_, reply) => {
    const slow = deferred();
    const { user } = await open(page([post(7, ME), post(5)]), {
      [ALL]: [after(page([post(8), post(7, ME), post(5)]), slow.wait)],
      'DELETE /api/posts/7': [reply],
    });
    await user.click(reloadButton());
    await confirmDelete(user, 7);
    await waitFor(() => expect(bodies()).toEqual(['投稿5']));
    await release(slow);
    expect(bodies()).toEqual(['投稿8', '投稿5']);
  });

  it('TL-23 更新を待つ間に投稿して消した投稿も戻さない', async () => {
    const slow = deferred();
    const { user } = await open(page([post(5)]), {
      [ALL]: [after(page([post(5)]), slow.wait)],
      'POST /api/posts': [ok(post(9, ME))],
      'DELETE /api/posts/9': [ok()],
    });
    await user.click(reloadButton());
    await user.type(screen.getByLabelText('投稿の本文'), 'x');
    await user.click(screen.getByRole('button', { name: '投稿する' }));
    await screen.findByText('投稿9');
    await confirmDelete(user, 9);
    await waitFor(() => expect(bodies()).toEqual(['投稿5']));
    await release(slow);
    expect(reloadButton()).toBeEnabled();
    expect(bodies()).toEqual(['投稿5']);
  });

  it('TL-23 届いた一覧が消した投稿だけでも、空の文言を出さずに続きを読む', async () => {
    const slow = deferred();
    const { user } = await open(page([post(7, ME)], true), {
      [ALL]: [after(page([post(7, ME)], true), slow.wait)],
      'DELETE /api/posts/7': [ok()],
      'GET /api/posts?before=7': [page([post(6)])],
    });
    await user.click(reloadButton());
    await confirmDelete(user, 7);
    await release(slow);
    expect(bodies()).toEqual([]);
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
    await FakeObserver.reveal();
    await settle();
    expect(bodies()).toEqual(['投稿6']);
  });
});

describe('SCR-03 更新を待つ間のいいね', () => {
  const PUT5 = 'PUT /api/posts/5/like';
  const likedPost = (id: number, likeCount: number): Post => ({ ...post(id), liked: true, likeCount });
  const LIKED: Reply = ok({ liked: true, likeCount: 7 });

  it.each([
    ['付けた', post(5), PUT5, LIKED, 'いいねを外す 7'],
    ['外した', likedPost(5, 3), 'DELETE /api/posts/5/like', ok({ liked: false, likeCount: 1 }), 'いいねする 1'],
  ])('TL-25 更新を待つ間に%sいいねは、押す前の一覧が届いても戻さず、ほかの値は届いた一覧に合わせる', async (_, before, key, reply, expected) => {
    const slow = deferred();
    const { user } = await open(page([before, post(4)]), {
      [ALL]: [after(page([{ ...before, body: '投稿5の届いた本文' }, likedPost(4, 9)]), slow.wait)],
      [key]: [reply],
    });
    await user.click(reloadButton());
    await user.click(likeButton(5));
    await waitFor(() => expect(likeButton(5)).toHaveAccessibleName(expected));
    await release(slow);
    expect(bodies()).toEqual(['投稿5の届いた本文', '投稿4']);
    expect(within(screen.getAllByRole('article')[0]).getByRole('button', { name: /いいね/ })).toHaveAccessibleName(expected);
    expect(likeButton(4)).toHaveAccessibleName('いいねを外す 9');
  });

  it('TL-25 更新の前に押したいいねの応答が、更新を待つ間に届いたときも戻さない', async () => {
    const slowLike = deferred();
    const slow = deferred();
    const { user } = await open(page([post(5)]), { [ALL]: [after(page([post(5)]), slow.wait)], [PUT5]: [after(LIKED, slowLike.wait)] });
    await user.click(likeButton(5));
    await user.click(reloadButton());
    await release(slowLike);
    await release(slow);
    expect(reloadButton()).toBeEnabled();
    expect(likeButton(5)).toHaveAccessibleName('いいねを外す 7');
  });

  it.each([
    ['更新の後', '成功', LIKED, 'いいねを外す 7'],
    ['更新の後', '失敗', FAIL, 'いいねする 2'],
    ['更新の前', '成功', LIKED, 'いいねを外す 7'],
    ['更新の前', '失敗', FAIL, 'いいねする 2'],
  ])('TL-25 %sに押したいいねの応答より先に一覧が届いても、付いた表示のまま待ち、%sの応答に合わせる', async (order, _, reply, expected) => {
    const slowLike = deferred();
    const slow = deferred();
    const { user } = await open(page([post(5)]), { [ALL]: [after(page([post(5)]), slow.wait)], [PUT5]: [after(reply, slowLike.wait)] });
    if (order === '更新の前') await user.click(likeButton(5));
    await user.click(reloadButton());
    if (order === '更新の後') await user.click(likeButton(5));
    await release(slow);
    expect(reloadButton()).toBeEnabled();
    expect(likeButton(5)).toHaveAccessibleName('いいねを外す 3');
    await release(slowLike);
    expect(likeButton(5)).toHaveAccessibleName(expected);
  });

  it('TL-25 更新を待つ間に投稿していいねを付けたら、投稿を含まない一覧が届いても付いたままにする', async () => {
    const slow = deferred();
    const { user } = await open(page([post(5)]), {
      [ALL]: [after(page([post(5)]), slow.wait)],
      'POST /api/posts': [ok({ ...post(9, ME), likeCount: 0 })],
      'PUT /api/posts/9/like': [ok({ liked: true, likeCount: 1 })],
    });
    await user.click(reloadButton());
    await user.type(screen.getByLabelText('投稿の本文'), 'x');
    await user.click(screen.getByRole('button', { name: '投稿する' }));
    await screen.findByText('投稿9');
    await user.click(likeButton(9));
    await release(slow);
    expect(reloadButton()).toBeEnabled();
    expect(bodies()).toEqual(['投稿9', '投稿5']);
    expect(likeButton(9)).toHaveAccessibleName('いいねを外す 1');
  });

  it('TL-25 更新を終えた後にもう一度更新したら、前の更新を待つ間のいいねを重ねない', async () => {
    const slow = deferred();
    const { user } = await open(page([post(5)]), {
      [ALL]: [after(page([post(5)]), slow.wait), page([{ ...post(5), likeCount: 4 }])],
      [PUT5]: [LIKED],
    });
    await user.click(reloadButton());
    await user.click(likeButton(5));
    await release(slow);
    // ほかの端末でいいねを外した後の一覧が届く
    await user.click(reloadButton());
    await waitFor(() => expect(likeButton(5)).toHaveAccessibleName('いいねする 4'));
  });

  it('TL-25 更新を待つ間に付けたいいねは、続けて外す操作が失敗した後に、付ける前の一覧が届いても戻さない', async () => {
    const slow = deferred();
    const { user } = await open(page([post(5)]), {
      [ALL]: [after(page([post(5)]), slow.wait)],
      [PUT5]: [LIKED],
      'DELETE /api/posts/5/like': [FAIL],
    });
    await user.click(reloadButton());
    await user.click(likeButton(5));
    await waitFor(() => expect(likeButton(5)).toHaveAccessibleName('いいねを外す 7'));
    await user.click(likeButton(5));
    await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
    await release(slow);
    expect(reloadButton()).toBeEnabled();
    expect(likeButton(5)).toHaveAccessibleName('いいねを外す 7');
  });

  it('TL-25 前に付けたいいねを外す途中で更新し、外す操作の応答が失敗したら、届いた一覧の値に合わせる', async () => {
    const slowLike = deferred();
    const slow = deferred();
    const { user } = await open(page([post(5)]), {
      [ALL]: [after(page([{ ...post(5), likeCount: 6 }]), slow.wait)],
      [PUT5]: [LIKED],
      'DELETE /api/posts/5/like': [after(FAIL, slowLike.wait)],
    });
    await user.click(likeButton(5));
    await waitFor(() => expect(likeButton(5)).toHaveAccessibleName('いいねを外す 7'));
    await user.click(likeButton(5));
    await user.click(reloadButton());
    await release(slowLike);
    await release(slow);
    expect(reloadButton()).toBeEnabled();
    expect(likeButton(5)).toHaveAccessibleName('いいねする 6');
  });

  it.each([
    ['成功', LIKED],
    // サーバーでは付いたが、応答だけが失敗した場合
    ['失敗', FAIL],
  ])('TL-25 いいねの%sの後に、いいねの入った一覧が届いたら、一覧の値に合わせる', async (_, reply) => {
    const slow = deferred();
    const { user } = await open(page([post(5)]), { [ALL]: [after(page([likedPost(5, 8)]), slow.wait)], [PUT5]: [reply] });
    await user.click(reloadButton());
    await user.click(likeButton(5));
    await settle();
    await release(slow);
    expect(reloadButton()).toBeEnabled();
    expect(likeButton(5)).toHaveAccessibleName('いいねを外す 8');
  });
});

describe('SCR-03 更新で一覧から外れた投稿が続きで届くとき', () => {
  const MORE9 = 'GET /api/posts?before=9';
  const PUT5 = 'PUT /api/posts/5/like';
  const likedPost = (id: number, likeCount: number): Post => ({ ...post(id), liked: true, likeCount });
  const LIKED: Reply = ok({ liked: true, likeCount: 7 });

  it.each([
    ['付けた', post(5), PUT5, LIKED, 'いいねを外す 7'],
    ['外した', likedPost(5, 3), 'DELETE /api/posts/5/like', ok({ liked: false, likeCount: 1 }), 'いいねする 1'],
  ])('TL-26 続きを待つ間に%sいいねの応答が届いたら、押す前の投稿が届いても戻さず、ほかの投稿は届いた値にする', async (_, before, key, reply, expected) => {
    const slowLike = deferred();
    const slowMore = deferred();
    const { user } = await open(page([post(9), before]), {
      [ALL]: [page([post(9)], true)],
      [key]: [after(reply, slowLike.wait)],
      [MORE9]: [after(page([before, likedPost(4, 9)]), slowMore.wait)],
    });
    await user.click(likeButton(5));
    await user.click(reloadButton());
    await waitFor(() => expect(bodies()).toEqual(['投稿9']));
    await FakeObserver.reveal();
    await release(slowLike);
    await release(slowMore);
    expect(bodies()).toEqual(['投稿9', '投稿5', '投稿4']);
    expect(likeButton(5)).toHaveAccessibleName(expected);
    expect(likeButton(4)).toHaveAccessibleName('いいねを外す 9');
  });

  it.each([
    ['成功', LIKED, 'いいねを外す 7'],
    ['失敗', FAIL, 'いいねする 2'],
  ])('TL-26 いいねの応答より先に続きが届いても、付いた表示のまま待ち、%sの応答に合わせる', async (_, reply, expected) => {
    const slowLike = deferred();
    const { user } = await open(page([post(9), post(5)]), {
      [ALL]: [page([post(9)], true)],
      [PUT5]: [after(reply, slowLike.wait)],
      [MORE9]: [page([post(5)])],
    });
    await user.click(likeButton(5));
    await user.click(reloadButton());
    await waitFor(() => expect(bodies()).toEqual(['投稿9']));
    await FakeObserver.reveal();
    await settle();
    expect(bodies()).toEqual(['投稿9', '投稿5']);
    expect(likeButton(5)).toHaveAccessibleName('いいねを外す 3');
    await release(slowLike);
    expect(likeButton(5)).toHaveAccessibleName(expected);
  });

  it('TL-26 いいねの応答が届いた後に読み始めた続きには、前のいいねを重ねない', async () => {
    const slow = deferred();
    const { user } = await open(page([post(9), post(5)]), {
      [ALL]: [after(page([post(9)], true), slow.wait)],
      [PUT5]: [LIKED],
      // ほかの端末でいいねを外した後の投稿が届く
      [MORE9]: [page([{ ...post(5), likeCount: 4 }])],
    });
    await user.click(reloadButton());
    await user.click(likeButton(5));
    await waitFor(() => expect(likeButton(5)).toHaveAccessibleName('いいねを外す 7'));
    await release(slow);
    expect(bodies()).toEqual(['投稿9']);
    await FakeObserver.reveal();
    await settle();
    expect(likeButton(5)).toHaveAccessibleName('いいねする 4');
  });

  it.each([
    ['成功', ok()],
    ['404', NOT_FOUND],
  ])('TL-26 続きを待つ間に消した投稿は、届いた続きに含まれていても戻さず、その後ろから次を読む（削除が%s）', async (_, reply) => {
    const slow = deferred();
    const slowDelete = deferred();
    const slowMore = deferred();
    const { user, asked } = await open(page([post(9), post(5, ME)]), {
      [ALL]: [after(page([post(9)], true), slow.wait)],
      'DELETE /api/posts/5': [after(reply, slowDelete.wait)],
      [MORE9]: [after(page([post(5, ME)], true), slowMore.wait)],
      'GET /api/posts?before=5': [page([post(4)])],
    });
    await user.click(reloadButton());
    await confirmDelete(user, 5);
    await release(slow);
    expect(bodies()).toEqual(['投稿9']);
    await FakeObserver.reveal();
    await release(slowDelete);
    await release(slowMore);
    expect(bodies()).toEqual(['投稿9']);
    await FakeObserver.reveal();
    await settle();
    expect(asked('before=')).toEqual([MORE9, 'GET /api/posts?before=5']);
    expect(bodies()).toEqual(['投稿9', '投稿4']);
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

  it('TL-18 自分の投稿が先頭になった後も、それより前のまだ出ていない他人の投稿を新着として知らせる', async () => {
    const latest = page([post(9, ME), post(8), post(5)]);
    await open(page([post(5)]), { [ALL]: [latest, latest], 'POST /api/posts': [ok(post(9, ME))] });
    const user = setup();
    await user.type(screen.getByLabelText('投稿の本文'), 'x');
    await user.click(screen.getByRole('button', { name: '投稿する' }));
    await waitFor(() => expect(bodies()).toEqual(['投稿9', '投稿5']));
    await pass(CHECK_INTERVAL_MS);
    await user.click(banner()!);
    await waitFor(() => expect(bodies()).toEqual(['投稿9', '投稿8', '投稿5']));
    expect(banner()).not.toBeInTheDocument();
  });

  it('TL-18 更新を待つ間に投稿したときも、それより前の他人の投稿を新着として知らせる', async () => {
    const slow = deferred();
    await open(page([post(5)]), {
      [ALL]: [after(page([post(5)]), slow.wait), page([post(9, ME), post(8), post(5)])],
      'POST /api/posts': [ok(post(9, ME))],
    });
    const user = setup();
    await user.click(reloadButton());
    await user.type(screen.getByLabelText('投稿の本文'), 'x');
    await user.click(screen.getByRole('button', { name: '投稿する' }));
    await screen.findByText('投稿9');
    await flush(slow);
    expect(bodies()).toEqual(['投稿9', '投稿5']);
    expect(banner()).not.toBeInTheDocument();
    await pass(CHECK_INTERVAL_MS);
    expect(banner()).toBeInTheDocument();
  });

  it.each([
    ['その投稿を含む一覧が届いたら、案内を消す', page([post(6), post(5)]), ['投稿6', '投稿5'], false],
    ['その投稿を含まない一覧が届いたら、案内を残す', page([post(5)]), ['投稿5'], true],
    ['更新が失敗したら、案内を残す', FAIL, ['投稿5'], true],
  ])('TL-24 更新を待つ間に確かめで新着が見つかり、%s', async (_, reply, expected, shown) => {
    const slow = deferred();
    await open(page([post(5)]), { [ALL]: [after(reply, slow.wait), page([post(6), post(5)])] });
    await setup().click(reloadButton());
    await pass(CHECK_INTERVAL_MS);
    expect(banner()).toBeInTheDocument();
    await flush(slow);
    expect(reloadButton()).toBeEnabled();
    expect(bodies()).toEqual(expected);
    expect(!!banner()).toBe(shown);
  });

  it('TL-24 更新を待つ間の確かめが自分の投稿だけを見つけても、案内を出さない', async () => {
    const slow = deferred();
    await open(page([post(5)]), { [ALL]: [after(page([post(5)]), slow.wait), page([post(9, ME), post(5)])] });
    await setup().click(reloadButton());
    await pass(CHECK_INTERVAL_MS);
    await flush(slow);
    expect(reloadButton()).toBeEnabled();
    expect(banner()).not.toBeInTheDocument();
  });

  it('TL-24 更新を待つ間に新着を見つけた後でタブを切り替えたら、案内を持ち越さない', async () => {
    await open(page([post(5)]), {
      [ALL]: [after(page([]), never), page([post(6), post(5)])],
      [FOLLOWING]: [page([post(3)])],
    });
    const user = setup();
    await user.click(reloadButton());
    await pass(CHECK_INTERVAL_MS);
    expect(banner()).toBeInTheDocument();
    await user.click(tab('フォロー中'));
    await waitFor(() => expect(bodies()).toEqual(['投稿3']));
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
