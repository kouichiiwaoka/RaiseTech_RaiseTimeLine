import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { UserSummary } from '../api/users';
import { TOAST_MS } from '../components/Feedback';
import {
  ACTION_FAILED,
  deferred,
  FAIL,
  FakeObserver,
  keys,
  mockFetch,
  ok,
  renderAt,
  SIGNED_IN,
  useFakeObserver,
  type Reply,
} from '../test/harness';

useFakeObserver();

const RULE = 'ユーザーIDは半角の英数字と_で15文字までです';
const BEFORE = 'ユーザーIDの先頭の文字を入力してください';
const user = (handle: string, over: Partial<UserSummary> = {}): UserSummary => ({
  handle,
  displayName: `名前${handle}`,
  bio: `${handle}の自己紹介`,
  following: false,
  ...over,
});
const upage = (items: UserSummary[], hasMore = false): Reply => ({ status: 200, body: { items, hasMore } });
const q = (prefix: string, after?: string) => `GET /api/users?handlePrefix=${prefix}${after ? `&after=${after}` : ''}`;
const rows = () => screen.queryAllByRole('article').map((a) => a.querySelector('.name')?.textContent);
const input = () => screen.getByRole('searchbox', { name: 'ユーザーID' });
const toast = () => document.querySelector<HTMLElement>('.toast')!;

function open(path: string, routes: Record<string, Reply[]> = {}) {
  const calls = mockFetch({ 'POST /api/auth/refresh': [SIGNED_IN], ...routes });
  const router = renderAt(path);
  return { calls, router };
}

describe('SCR-07 入力', () => {
  it('S-1 開くと入力欄にフォーカスし、検索前の文言を出す。空の間は検索を押せず、APIを呼ばない', async () => {
    const { calls } = open('/search');
    expect(await screen.findByText(BEFORE)).toBeInTheDocument();
    // フォーカスは描画の後のuseEffectで移るため、文言が出た直後はまだ移っていないことがある
    await waitFor(() => expect(input()).toHaveFocus());
    expect(screen.getByRole('button', { name: '検索' })).toBeDisabled();
    await userEvent.type(input(), '   ');
    expect(screen.getByRole('button', { name: '検索' })).toBeDisabled();
    expect(keys(calls)).toEqual([]);
  });

  it('S-1 検索の文字が無ければ、開いたときも、空や空白だけで送ったときも、理由を出さない', async () => {
    open('/search');
    await screen.findByText(BEFORE);
    const form = document.querySelector('form')!;
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
    fireEvent.submit(form);
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
    await userEvent.type(input(), '   ');
    fireEvent.submit(form);
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
  });

  it('S-11 送信では、ブラウザの既定の送信を止める', async () => {
    open('/search');
    await screen.findByText(BEFORE);
    // fireEventは、既定の動きが止められるとfalseを返す
    expect(fireEvent.submit(document.querySelector('form')!)).toBe(false);
  });

  it('S-2 Enterで検索し、整えた文字をURLの?q=に入れる。同じ文字でもう一度検索すると読み直す', async () => {
    const { calls, router } = open('/search', { [q('hana')]: [upage([user('hana1')]), upage([user('hana2')])] });
    await screen.findByText(BEFORE);
    await userEvent.type(input(), ' @Hana{Enter}');
    expect(await screen.findByText('名前hana1')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?q=hana');
    await userEvent.click(screen.getByRole('button', { name: '検索' }));
    expect(await screen.findByText('名前hana2')).toBeInTheDocument();
    expect(keys(calls)).toEqual([q('hana'), q('hana')]);
  });

  it('S-3 ?q=で開くと入力欄と結果を出す。戻る・進むで別の文字に移ると、入力欄と結果をその文字に合わせる', async () => {
    const { router } = open('/search?q=hana', {
      [q('hana')]: [upage([user('hana1')]), upage([user('hana1')])],
      [q('ta')]: [upage([user('taro')])],
    });
    expect(await screen.findByText('名前hana1')).toBeInTheDocument();
    expect(input()).toHaveValue('hana');
    await userEvent.clear(input());
    await userEvent.type(input(), 'ta{Enter}');
    expect(await screen.findByText('名前taro')).toBeInTheDocument();
    await act(() => router.navigate(-1));
    expect(await screen.findByText('名前hana1')).toBeInTheDocument();
    expect(input()).toHaveValue('hana');
    expect(rows()).toEqual(['名前hana1']);
  });

  it.each(['ha-na', 'a'.repeat(16), '@'])('S-4 入力「%s」はエラー文言を出し、APIを呼ばない', async (text) => {
    const { calls } = open('/search');
    await screen.findByText(BEFORE);
    await userEvent.type(input(), `${text}{Enter}`);
    expect(screen.getByRole('alert')).toHaveTextContent(RULE);
    expect(input()).toHaveAttribute('aria-invalid', 'true');
    await userEvent.type(input(), 'x');
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
    expect(keys(calls)).toEqual([]);
  });

  it.each([
    ['/search?q=a-b', RULE],
    [`/search?q=${'a'.repeat(17)}`, RULE],
    ['/search?q=%40', RULE],
    ['/search?q=', BEFORE],
    ['/search?q=%20%20', BEFORE],
  ])('S-4 %sで開くと文言を出し、APIを呼ばない', async (path, text) => {
    const { calls } = open(path);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(keys(calls)).toEqual([]);
  });

  it('S-4 ?q=@Hanaで開くと、先頭の@を除き小文字にして探す', async () => {
    const { calls } = open('/search?q=%40Hana', { [q('hana')]: [upage([user('hana1')])] });
    expect(await screen.findByText('名前hana1')).toBeInTheDocument();
    expect(keys(calls)).toEqual([q('hana')]);
  });

  it('S-4 APIが400を返したら、APIの文言ではなく画面の文言を出す', async () => {
    open('/search?q=hana', { [q('hana')]: [{ status: 400, body: { message: 'APIの文言', errors: [] } }] });
    expect(await screen.findByText(RULE)).toBeInTheDocument();
    expect(screen.queryByText('APIの文言')).not.toBeInTheDocument();
    expect(screen.queryByText('読み込めませんでした')).not.toBeInTheDocument();
  });
});

describe('SCR-07 結果', () => {
  it('S-5 該当する人がいなければその旨を出す。読み込み中は出さない', async () => {
    const d = deferred();
    open('/search?q=zz', { [q('zz')]: [{ status: 200, body: { items: [], hasMore: false }, wait: d.wait }] });
    await screen.findByRole('searchbox');
    expect(screen.getByText('読み込み中です')).toBeInTheDocument();
    expect(screen.queryByText('該当するユーザーはいません')).not.toBeInTheDocument();
    d.release();
    expect(await screen.findByText('該当するユーザーはいません')).toBeInTheDocument();
  });

  it('S-6 下まで見ると最後のユーザーIDをafterに続きを足す。失敗したら再読み込みで同じafterを送る', async () => {
    const first = Array.from({ length: 20 }, (_, i) => user(`h${String(i).padStart(2, '0')}`));
    const { calls } = open('/search?q=h', {
      [q('h')]: [upage(first, true)],
      [q('h', 'h19')]: [FAIL, upage([user('h20')])],
    });
    await screen.findByText('名前h00');
    await waitFor(() => expect(FakeObserver.watching()).toBe(true));
    await FakeObserver.reveal();
    expect(await screen.findByText('読み込めませんでした')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    expect(await screen.findByText('名前h20')).toBeInTheDocument();
    expect(rows()).toHaveLength(21);
    expect(keys(calls)).toEqual([q('h'), q('h', 'h19'), q('h', 'h19')]);
    expect(FakeObserver.watching()).toBe(false);
  });

  it('S-6 続きの応答がすべて既に出ている人なら、続きを読み続けない', async () => {
    const { calls } = open('/search?q=h', {
      [q('h')]: [upage([user('ha'), user('hb')], true)],
      [q('h', 'hb')]: [upage([user('hb')], true)],
    });
    await screen.findByText('名前hb');
    await waitFor(() => expect(FakeObserver.watching()).toBe(true));
    await FakeObserver.reveal();
    await waitFor(() => expect(keys(calls)).toHaveLength(2));
    // 応答を受けて描画し終えるまで待ってから、目印をもう監視していないことを確かめる
    await act(async () => {});
    expect(FakeObserver.watching()).toBe(false);
    expect(rows()).toEqual(['名前ha', '名前hb']);
  });

  it('S-7 行はプロフィールへのリンクで、自分の行（大文字が混ざっても）にはフォローのボタンを出さない', async () => {
    open('/search?q=ha', { [q('ha')]: [upage([user('HANAKO', { displayName: '自分' }), user('haru')])] });
    const mine = (await screen.findByText('自分')).closest('article')!;
    expect(within(mine).queryByRole('button')).not.toBeInTheDocument();
    const other = screen.getByText('名前haru').closest('article')!;
    expect(within(other).getByRole('link')).toHaveAttribute('href', '/users/haru');
    expect(within(other).getByText('haruの自己紹介')).toBeInTheDocument();
    expect(within(other).getByRole('button', { name: '名前haruをフォローする' })).toBeInTheDocument();
  });

  it('S-8 フォローするとすぐ「フォロー中」にし、失敗したらその行だけ元に戻してトーストを出す', async () => {
    const d = deferred();
    const { calls } = open('/search?q=ta', {
      [q('ta')]: [upage([user('taro'), user('taka', { following: true })])],
      'PUT /api/users/taro/follow': [ok({ following: true, followerCount: 3 }), { status: 500, body: { message: 'x', errors: [] }, wait: d.wait }],
      'DELETE /api/users/taro/follow': [ok({ following: false, followerCount: 2 })],
    });
    await screen.findByText('名前taro');
    await userEvent.click(screen.getByRole('button', { name: '名前taroをフォローする' }));
    expect(await screen.findByRole('button', { name: /名前taroをフォロー中/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /名前taroをフォロー中/ }));
    expect(await screen.findByRole('button', { name: '名前taroをフォローする' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '名前taroをフォローする' }));
    expect(screen.getByRole('button', { name: /名前taroをフォロー中/ })).toBeInTheDocument();
    d.release();
    expect(await screen.findByText(ACTION_FAILED)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '名前taroをフォローする' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /名前takaをフォロー中/ })).toBeInTheDocument();
    expect(keys(calls).filter((k) => k.includes('follow'))).toEqual([
      'PUT /api/users/taro/follow',
      'DELETE /api/users/taro/follow',
      'PUT /api/users/taro/follow',
    ]);
  });

  it('S-9 最初の読み込みが失敗したら再読み込みのボタンを出し、押すと結果を出す', async () => {
    open('/search?q=ta', { [q('ta')]: ['network', upage([user('taro')])] });
    expect(await screen.findByText('読み込めませんでした')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    expect(await screen.findByText('名前taro')).toBeInTheDocument();
  });

  it('S-10 読む間だけ読み込み中と出し、読み終えたら余分な表示を残さない', async () => {
    const d = deferred();
    open('/search?q=ta', { [q('ta')]: [{ ...(upage([user('taro')]) as object), wait: d.wait } as Reply] });
    // ログインの確かめの間も同じ文言が出るため、画面が開くまで待つ
    await screen.findByRole('searchbox');
    expect(screen.getByText('読み込み中です')).toBeInTheDocument();
    expect(screen.queryByText(RULE)).not.toBeInTheDocument();
    expect(toast()).toBeEmptyDOMElement();
    d.release();
    await screen.findByText('名前taro');
    for (const text of ['読み込み中です', '該当するユーザーはいません', RULE, '読み込めませんでした']) {
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    }
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
    expect(toast()).toBeEmptyDOMElement();
  });

  it('S-12 トーストは5秒で消え、押し直すとすぐ消え、2回目の失敗からも5秒出る', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const d = deferred();
      open('/search?q=ta', { [q('ta')]: [upage([user('taro')])], 'PUT /api/users/taro/follow': [FAIL, { ...(FAIL as object), wait: d.wait } as Reply] });
      await screen.findByText('名前taro');
      const actor = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
      const follow = () => actor.click(screen.getByRole('button', { name: /名前taroを/ }));
      await follow();
      await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
      await pass(TOAST_MS - 1_000);
      expect(toast()).toHaveTextContent(ACTION_FAILED);
      await follow();
      expect(toast()).toBeEmptyDOMElement();
      d.release();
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

  it('H-1 ヘッダーの「ユーザーを探す」は検索の画面でも出て、/searchを指す', async () => {
    open('/search');
    await screen.findByText(BEFORE);
    expect(screen.getByRole('link', { name: 'ユーザーを探す' })).toHaveAttribute('href', '/search');
  });
});
