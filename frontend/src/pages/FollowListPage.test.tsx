import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Profile, UserSummary } from '../api/users';
import {
  ACTION_FAILED,
  deferred,
  FAIL,
  FakeObserver,
  keys,
  mockFetch,
  NOT_FOUND,
  ok,
  renderAt,
  SIGNED_IN,
  useFakeObserver,
  type Reply,
} from '../test/harness';

useFakeObserver();

const owner: Profile = {
  handle: 'taro',
  displayName: '佐藤太郎',
  bio: '',
  createdAt: '2026-12-01T00:00:00Z',
  postCount: 1,
  followingCount: 2,
  followerCount: 3,
  following: false,
};
const entry = (followId: number, handle: string, over: Partial<UserSummary> = {}): UserSummary => ({
  followId,
  handle,
  displayName: `名前${handle}`,
  bio: '',
  following: false,
  ...over,
});
const upage = (items: UserSummary[], hasMore = false): Reply => ({ status: 200, body: { items, hasMore } });
const rows = () => screen.queryAllByRole('article').map((a) => a.querySelector('.name')?.textContent);
const FOLLOWING = 'GET /api/users/taro/following';
const FOLLOWERS = 'GET /api/users/taro/followers';

function open(path: string, routes: Record<string, Reply[]>) {
  const calls = mockFetch({ 'POST /api/auth/refresh': [SIGNED_IN], 'GET /api/users/taro': [ok(owner)], ...routes });
  const router = renderAt(path);
  return { calls, router };
}

describe('SCR-08 フォローの一覧', () => {
  it('F-1・F-2 見出しに持ち主を出し、戻るはプロフィールへ。タブでURLと一覧が変わり、持ち主は読み直さない', async () => {
    const { calls, router } = open('/users/taro/following', {
      [FOLLOWING]: [upage([entry(9, 'aki')])],
      [FOLLOWERS]: [upage([entry(5, 'beni')])],
    });
    expect(await screen.findByText('名前aki')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('佐藤太郎 @taro');
    expect(screen.getByRole('link', { name: '戻る' })).toHaveAttribute('href', '/users/taro');
    expect(screen.getByRole('link', { name: 'フォロー中' })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(screen.getByRole('link', { name: 'フォロワー' }));
    expect(await screen.findByText('名前beni')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/users/taro/followers');
    expect(screen.getByRole('link', { name: 'フォロワー' })).toHaveAttribute('aria-current', 'page');
    expect(rows()).toEqual(['名前beni']);
    expect(keys(calls)).toEqual(['GET /api/users/taro', FOLLOWING, FOLLOWERS]);
  });

  it('F-1 前のタブの遅い応答は、切り替えた後の一覧に混ぜない', async () => {
    const d = deferred();
    open('/users/taro/following', {
      [FOLLOWING]: [{ status: 200, body: { items: [entry(9, 'aki')], hasMore: false }, wait: d.wait }],
      [FOLLOWERS]: [upage([entry(5, 'beni')])],
    });
    await userEvent.click(await screen.findByRole('link', { name: 'フォロワー' }));
    expect(await screen.findByText('名前beni')).toBeInTheDocument();
    await act(async () => d.release());
    expect(rows()).toEqual(['名前beni']);
  });

  it('F-3 下まで見ると最後のfollowIdをbeforeに続きを足す。失敗したら再読み込みで同じbeforeを送る', async () => {
    const first = Array.from({ length: 20 }, (_, i) => entry(40 - i, `u${i}`));
    const { calls } = open('/users/taro/followers', {
      [FOLLOWERS]: [upage(first, true)],
      [`${FOLLOWERS}?before=21`]: [FAIL, upage([entry(20, 'last')])],
    });
    await screen.findByText('名前u0');
    await waitFor(() => expect(FakeObserver.watching()).toBe(true));
    await FakeObserver.reveal();
    await userEvent.click(await screen.findByRole('button', { name: 'もう一度読み込む' }));
    expect(await screen.findByText('名前last')).toBeInTheDocument();
    expect(rows()).toHaveLength(21);
    expect(keys(calls).slice(-2)).toEqual([`${FOLLOWERS}?before=21`, `${FOLLOWERS}?before=21`]);
  });

  it.each([
    ['/users/taro/following', FOLLOWING, 'まだ誰もフォローしていません'],
    ['/users/taro/followers', FOLLOWERS, 'まだフォロワーがいません'],
  ])('F-4 %sで誰もいなければ文言を出す', async (path, key, text) => {
    open(path, { [key]: [upage([])] });
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('F-4 持ち主がいなければ「このユーザーは見つかりません」とタイムラインへのリンクを出し、一覧は読まない', async () => {
    const calls = mockFetch({ 'POST /api/auth/refresh': [SIGNED_IN], 'GET /api/users/nobody': [NOT_FOUND] });
    renderAt('/users/nobody/following');
    expect(await screen.findByRole('heading', { name: 'このユーザーは見つかりません' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'タイムラインへ' })).toHaveAttribute('href', '/');
    expect(keys(calls)).toEqual(['GET /api/users/nobody']);
  });

  it('F-6 持ち主の読み込みが失敗したら全体に再読み込みを出し、押すと開く', async () => {
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN],
      'GET /api/users/taro': [FAIL, ok(owner)],
      [FOLLOWING]: [upage([entry(9, 'aki')])],
    });
    renderAt('/users/taro/following');
    await userEvent.click(await screen.findByRole('button', { name: 'もう一度読み込む' }));
    expect(await screen.findByText('名前aki')).toBeInTheDocument();
  });

  it('F-6 一覧だけが失敗したら、見出しと戻るを残して一覧の所に再読み込みを出す', async () => {
    open('/users/taro/following', { [FOLLOWING]: ['network', upage([entry(9, 'aki')])] });
    await userEvent.click(await screen.findByRole('button', { name: 'もう一度読み込む' }));
    expect(screen.getByRole('link', { name: '戻る' })).toBeInTheDocument();
    expect(await screen.findByText('名前aki')).toBeInTheDocument();
  });

  it('F-5 自分のフォロー中の一覧で解除しても行は残し、「フォローする」に変える。失敗はトースト', async () => {
    mockFetch({
      'POST /api/auth/refresh': [SIGNED_IN],
      'GET /api/users/hanako': [ok({ ...owner, handle: 'hanako', displayName: '山田花子' })],
      'GET /api/users/hanako/following': [upage([entry(9, 'aki', { following: true }), entry(8, 'beni', { following: true })])],
      'DELETE /api/users/aki/follow': [ok({ following: false, followerCount: 0 })],
      'DELETE /api/users/beni/follow': [FAIL],
    });
    renderAt('/users/hanako/following');
    const aki = (await screen.findByText('名前aki')).closest('article')!;
    await userEvent.click(within(aki).getByRole('button', { name: /フォロー中/ }));
    await waitFor(() => expect(within(aki).getByRole('button', { name: '名前akiをフォローする' })).toBeInTheDocument());
    const beni = screen.getByText('名前beni').closest('article')!;
    await userEvent.click(within(beni).getByRole('button', { name: /フォロー中/ }));
    expect(await screen.findByText(ACTION_FAILED)).toBeInTheDocument();
    expect(within(beni).getByRole('button', { name: /名前beniをフォロー中/ })).toBeInTheDocument();
    expect(rows()).toEqual(['名前aki', '名前beni']);
  });
});
