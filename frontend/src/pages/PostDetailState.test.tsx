import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Comment } from '../api/comments';
import type { Post } from '../api/posts';
import { TOAST_MS } from '../components/Feedback';
import { ACTION_FAILED, deferred, FAIL, FakeObserver, keys, ME, mockFetch, NOT_FOUND, ok, renderAt, SIGNED_IN, useFakeObserver, type Reply } from '../test/harness';

/** 投稿の詳細（SCR-04）の、読み込みの途中、続き、応答が届く順番のテスト。主な操作はPostDetailPage.test.tsxで確かめる。 */
const OTHER = { handle: 'taro', displayName: '佐藤太郎' };
const LOADING = '読み込み中です';
const NONE = 'まだコメントがありません';
const MISSING = 'この投稿は見つかりません';
const LOAD_FAILED = '読み込めませんでした';
const TIMELINE: Reply = ok({ items: [], hasMore: false });

const post = (id: number, over: Partial<Post> = {}): Post => ({
  id,
  body: `投稿${id}`,
  createdAt: new Date().toISOString(),
  author: OTHER,
  likeCount: 2,
  liked: false,
  commentCount: 3,
  images: [],
  ...over,
});
const comment = (id: number, author = OTHER): Comment => ({ id, body: `コメント${id}`, createdAt: new Date().toISOString(), author });
const cpage = (items: Comment[], hasMore = false): Reply => ok({ items, hasMore });
const after = (reply: Reply, wait: Promise<void>): Reply => ({ ...(reply as Exclude<Reply, 'network'>), wait });
const never = new Promise<void>(() => {});

const region = () => within(screen.getByRole('region', { name: 'コメント' }));
const commentTexts = () => region().queryAllByRole('article').map((a) => a.querySelector('.body')?.textContent);
const card = () => within(screen.getAllByRole('article')[0]);
const commentCount = () => card().getByText('コメント').parentElement;
const likeButton = () => card().getByRole('button', { name: /いいね/ });
const toast = () => screen.getByRole('status');
/** コメントの下の、目印か失敗の表示が入る場所。 */
const tail = () => document.querySelector<HTMLElement>('[aria-live="polite"]')!;
/** 届いた応答の後の処理と描画を、最後まで進める。 */
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const release = async (d: { release: () => void }) => {
  d.release();
  await settle();
};
const confirmDelete = async (user: ReturnType<typeof userEvent.setup>, button: HTMLElement) => {
  await user.click(button);
  await user.click(screen.getByRole('button', { name: '削除する' }));
};

/** ログインして投稿5を開く。応答はroutesで決め、投稿5の本文だけは既定を持つ。 */
function start(routes: Record<string, Reply[]>, path = '/posts/5') {
  const calls = mockFetch({ 'POST /api/auth/refresh': [SIGNED_IN], 'GET /api/posts/5': [ok(post(5))], ...routes });
  const router = renderAt(path);
  /** 画面を作り直さずに移る。ブラウザの履歴で、続けて2つ以上戻ると起きる。 */
  const go = (to: string) => act(() => router.navigate(to));
  return { calls, router, go, asked: (part: string) => keys(calls).filter((k) => k.includes(part)) };
}

/** 投稿5とコメントを読み終えるまで待つ。 */
async function open(items: Comment[], hasMore: boolean, routes: Record<string, Reply[]> = {}) {
  const page = start({ 'GET /api/posts/5/comments': [cpage(items, hasMore)], ...routes });
  await screen.findByText('投稿5');
  await waitFor(() => expect(region().queryByText(LOADING)).not.toBeInTheDocument());
  expect(commentTexts()).toHaveLength(items.length);
  return page;
}

/** 投稿6と、コメント61を返す応答。 */
const six = (hasMore = false): Record<string, Reply[]> => ({
  'GET /api/posts/6': [ok(post(6))],
  'GET /api/posts/6/comments': [cpage([comment(61)], hasMore)],
});
const expectSix = () => {
  expect(screen.getByText('投稿6')).toBeInTheDocument();
  expect(commentTexts()).toEqual(['コメント61']);
  expect(commentCount()).toHaveTextContent('3');
  expect(likeButton()).toHaveAccessibleName('いいねする 2');
  expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
  expect(toast()).toBeEmptyDOMElement();
};

useFakeObserver();

describe('SCR-04 読み込みの途中の表示', () => {
  it('D-21 投稿とコメントを読む間だけ読み込み中と出し、読み終えたら余分な表示を残さない', async () => {
    const first = deferred();
    const second = deferred();
    start({ 'GET /api/posts/5': [after(ok(post(5)), first.wait)], 'GET /api/posts/5/comments': [after(cpage([comment(1)]), second.wait)] });
    await screen.findByRole('heading', { name: '投稿の詳細' });
    expect(screen.getByText(LOADING)).toBeInTheDocument();
    expect(toast()).toBeEmptyDOMElement();
    await release(first);
    expect(screen.getByText('投稿5')).toBeInTheDocument();
    expect(screen.getAllByText(LOADING)).toHaveLength(1);
    expect(region().getByText(LOADING)).toBeInTheDocument();
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
    await release(second);
    expect(commentTexts()).toEqual(['コメント1']);
    for (const text of [LOADING, NONE, MISSING]) expect(screen.queryByText(text)).not.toBeInTheDocument();
    expect(tail()).toBeEmptyDOMElement();
    expect(card().queryByRole('button', { name: '削除' })).not.toBeInTheDocument();
    expect(region().getByRole('link')).toHaveAttribute('href', '/users/taro');
  });

  it.each(['a5', '5a', '0', '05'])('D-22 idが「%s」なら問い合わせずに見つからないと出す', async (id) => {
    const { calls } = start({}, `/posts/${id}`);
    expect(await screen.findByText(MISSING)).toBeInTheDocument();
    expect(keys(calls)).toEqual([]);
  });

  it('D-22 2桁のidの投稿を開く', async () => {
    start({ 'GET /api/posts/12': [ok(post(12))], 'GET /api/posts/12/comments': [cpage([])] }, '/posts/12');
    expect(await screen.findByText('投稿12')).toBeInTheDocument();
  });

  it('D-23 投稿もコメントも、読み直す間は失敗の表示を消して読み込み中と出す', async () => {
    const first = deferred();
    start({ 'GET /api/posts/5': [FAIL, after(ok(post(5)), first.wait)], 'GET /api/posts/5/comments': [FAIL, after(cpage([]), never)] });
    const user = userEvent.setup();
    const retry = async () => user.click(await screen.findByRole('button', { name: 'もう一度読み込む' }));
    await retry();
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
    expect(screen.getByText(LOADING)).toBeInTheDocument();
    await release(first);
    await retry();
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
    expect(region().getByText(LOADING)).toBeInTheDocument();
  });

  it('D-24 コメントの取得が404なら見つからないと出す', async () => {
    start({ 'GET /api/posts/5/comments': [NOT_FOUND] });
    expect(await screen.findByText(MISSING)).toBeInTheDocument();
  });

  it('D-24 続きの取得が404なら見つからないと出す', async () => {
    await open([comment(1)], true, { 'GET /api/posts/5/comments?after=1': [NOT_FOUND] });
    await FakeObserver.reveal();
    expect(await screen.findByText(MISSING)).toBeInTheDocument();
  });
});

describe('SCR-04 別の投稿へ移った後に届いた応答', () => {
  it.each([
    ['投稿の成功', { 'GET /api/posts/5': ok(post(5)) }],
    ['投稿の失敗', { 'GET /api/posts/5': FAIL }],
    ['コメントの成功', { 'GET /api/posts/5/comments': cpage([comment(1)], true) }],
    ['コメントの失敗', { 'GET /api/posts/5/comments': FAIL }],
  ])('D-25 前の投稿の「%s」は捨てる', async (_, late) => {
    const slow = deferred();
    const [[key, reply]] = Object.entries(late);
    const { go, asked } = start({ ...six(), [key]: [after(reply, slow.wait)] });
    await waitFor(() => expect(asked(key)).toHaveLength(1));
    await go('/posts/6');
    await screen.findByText('コメント61');
    await release(slow);
    expectSix();
    expect(tail()).toBeEmptyDOMElement();
  });

  it.each([
    ['成功', cpage([comment(2)])],
    ['失敗', FAIL],
  ])('D-25 前の投稿の続きの「%s」は捨て、今の投稿の続きは1回だけ取る', async (_, reply) => {
    const slow = deferred();
    const { go, asked } = await open([comment(1)], true, {
      ...six(true),
      'GET /api/posts/5/comments?after=1': [after(reply, slow.wait)],
      'GET /api/posts/6/comments?after=61': [after(cpage([comment(62)]), never)],
    });
    await FakeObserver.reveal();
    await go('/posts/6');
    await screen.findByText('コメント61');
    await FakeObserver.reveal();
    await release(slow);
    expectSix();
    // 前の投稿の後始末で、今の投稿の「読み込み中」の印を消さない
    FakeObserver.last!.notify();
    expect(asked('after=')).toEqual(['GET /api/posts/5/comments?after=1', 'GET /api/posts/6/comments?after=61']);
  });

  it.each([
    ['すぐタイムラインへ', []],
    ['投稿6へ移ってからタイムラインへ', ['/posts/6']],
  ])('D-26 投稿を待つ間に「%s」移ったら、後から届いてもコメントを取りに行かない', async (_, via) => {
    const slow = deferred();
    const { go, asked } = start({ ...six(), 'GET /api/posts/5': [after(ok(post(5)), slow.wait)], 'GET /api/posts': [TIMELINE] });
    await waitFor(() => expect(asked('GET /api/posts/5')).toHaveLength(1));
    for (const path of via) {
      await go(path);
      await screen.findByText('コメント61');
    }
    await go('/');
    await settle();
    await release(slow);
    expect(asked('/posts/5/comments')).toEqual([]);
  });

  it('D-31 前の投稿のいいねの成功は、今の投稿の表示を変えない', async () => {
    const slow = deferred();
    const { go } = await open([], false, { ...six(), 'PUT /api/posts/5/like': [after(ok({ liked: true, likeCount: 9 }), slow.wait)] });
    await userEvent.setup().click(likeButton());
    await go('/posts/6');
    await screen.findByText('コメント61');
    await release(slow);
    expectSix();
  });

  it.each([
    ['成功', ok(comment(9, ME))],
    ['404', NOT_FOUND],
  ])('D-31 前の投稿へ送ったコメントの「%s」は、今の投稿の表示を変えない', async (_, reply) => {
    const slow = deferred();
    const { go } = await open([], false, { ...six(), 'POST /api/posts/5/comments': [after(reply, slow.wait)] });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('コメントの本文'), 'はい');
    await user.click(screen.getByRole('button', { name: 'コメントする' }));
    await go('/posts/6');
    await screen.findByText('コメント61');
    await release(slow);
    expectSix();
  });

  it('D-31 前の投稿のコメントの削除の成功は、今の投稿のコメントの数を変えない', async () => {
    const slow = deferred();
    const { go } = await open([comment(1, ME)], false, { ...six(), 'DELETE /api/comments/1': [after(ok(), slow.wait)] });
    await confirmDelete(userEvent.setup(), region().getByRole('button', { name: '削除' }));
    await go('/posts/6');
    await screen.findByText('コメント61');
    await release(slow);
    expectSix();
  });

  it.each(['投稿', 'コメント'])('D-33 「%s」の削除の確認を開いたまま移っても、読み込み中は削除を送らない', async (kind) => {
    const { go, asked } = await open([comment(1, ME)], false, {
      'GET /api/posts/5': [ok(post(5, { author: ME }))],
      'GET /api/posts/6': [after(ok(post(6)), never)],
    });
    const user = userEvent.setup();
    await user.click((kind === '投稿' ? card() : region()).getByRole('button', { name: '削除' }));
    await go('/posts/6');
    await user.click(screen.getByRole('button', { name: '削除する' }));
    await settle();
    expect(asked('DELETE')).toEqual([]);
    expect(toast()).toBeEmptyDOMElement();
  });
});

describe('SCR-04 コメントの続きの読み方', () => {
  it('D-27 重なるコメントを除いて足し、残りがあれば次も読む。読む間は読み込み中と出し、監視しない', async () => {
    const slow = deferred();
    const { asked } = await open([comment(1), comment(2)], true, {
      'GET /api/posts/5/comments?after=2': [after(cpage([comment(2), comment(3)], true), slow.wait)],
      'GET /api/posts/5/comments?after=3': [cpage([comment(4)])],
    });
    expect(tail()).toHaveTextContent('');
    await FakeObserver.reveal();
    expect(tail()).toHaveTextContent('読み込み中…');
    expect(FakeObserver.watching()).toBe(false);
    await release(slow);
    expect(commentTexts()).toEqual(['コメント1', 'コメント2', 'コメント3']);
    expect(tail().textContent).toBe('');
    await FakeObserver.reveal();
    await settle();
    expect(commentTexts()).toHaveLength(4);
    expect(tail()).toBeEmptyDOMElement();
    expect(FakeObserver.watching()).toBe(false);
    expect(asked('after=')).toHaveLength(2);
  });

  it('D-27 続きに新しいコメントが1件も無ければ、続きありの応答でも読み続けない', async () => {
    await open([comment(1)], true, { 'GET /api/posts/5/comments?after=1': [cpage([comment(1)], true)] });
    await FakeObserver.reveal();
    await settle();
    expect(commentTexts()).toEqual(['コメント1']);
    expect(tail()).toBeEmptyDOMElement();
    expect(FakeObserver.watching()).toBe(false);
  });

  it('D-28 見えていない通知では読まず、見えた通知が混ざればその場で監視をやめ、重なっても1回だけ読む', async () => {
    const { asked } = await open([comment(1)], true, { 'GET /api/posts/5/comments?after=1': [after(cpage([comment(2)]), never)] });
    await waitFor(() => expect(FakeObserver.watching()).toBe(true));
    const mark = FakeObserver.last!;
    mark.notify(false);
    expect(asked('after=')).toEqual([]);
    act(() => {
      mark.deliver([false, true]);
      // 描画が進むと後片付けでも監視が止まるため、その前に確かめる
      expect(mark.active).toBe(false);
      mark.deliver([true]);
    });
    expect(asked('after=')).toHaveLength(1);
  });

  it('D-29 書いたコメントのために続きを読む間は監視せず、失敗したら自動で取り直さない', async () => {
    const slow = deferred();
    const { asked } = await open([comment(1)], true, {
      'POST /api/posts/5/comments': [ok(comment(9, ME))],
      'GET /api/posts/5/comments?after=1': [after(FAIL, slow.wait), after(cpage([]), never)],
    });
    await waitFor(() => expect(FakeObserver.watching()).toBe(true));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('コメントの本文'), 'はい');
    await user.click(screen.getByRole('button', { name: 'コメントする' }));
    await waitFor(() => expect(asked('after=')).toHaveLength(1));
    await settle();
    expect(FakeObserver.watching()).toBe(false);
    await release(slow);
    await settle();
    expect(within(tail()).getByText(LOAD_FAILED)).toBeInTheDocument();
    // 失敗の表示だけで、目印は残さない
    expect(tail().childElementCount).toBe(1);
    expect(asked('after=')).toHaveLength(1);
  });

  it('D-36 続きが無ければ、書いたコメントをすぐ最後に足し、後の描画が進んでも変えない', async () => {
    await open([comment(1)], false, { 'POST /api/posts/5/comments': [ok(comment(9, ME))] });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('コメントの本文'), 'はい');
    await user.click(screen.getByRole('button', { name: 'コメントする' }));
    await settle();
    await settle();
    expect(commentTexts()).toEqual(['コメント1', 'コメント9']);
    expect(commentCount()).toHaveTextContent('4');
  });

  it('D-30 読んだ分を全部消した後は、目印が見えても失敗と出さず、書いたコメントを待つ間は空の文言を出さない', async () => {
    await open([comment(1, ME)], true, { 'DELETE /api/comments/1': [ok()], 'POST /api/posts/5/comments': [ok(comment(9, ME))] });
    const user = userEvent.setup();
    await confirmDelete(user, region().getByRole('button', { name: '削除' }));
    await waitFor(() => expect(commentTexts()).toEqual([]));
    await FakeObserver.reveal();
    await settle();
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('コメントの本文'), 'はい');
    await user.click(screen.getByRole('button', { name: 'コメントする' }));
    await settle();
    expect(screen.getByLabelText('コメントの本文')).toHaveValue('');
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
  });
});

describe('SCR-04 削除といいねの後の表示', () => {
  const mine = { 'GET /api/posts/5': [ok(post(5, { author: ME }))] };

  it('D-32 投稿の削除を待つ間はボタンを押せず、失敗したらもう一度送れる。404でもタイムラインへ移る', async () => {
    const slow = deferred();
    const { router } = await open([], false, {
      ...mine,
      'DELETE /api/posts/5': [after(FAIL, slow.wait), after(NOT_FOUND, slow.wait)],
      'GET /api/posts': [TIMELINE],
    });
    const user = userEvent.setup();
    await confirmDelete(user, card().getByRole('button', { name: '削除' }));
    expect(screen.getByRole('button', { name: '送信中' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'キャンセル' })).toBeDisabled();
    await release(slow);
    expect(toast()).toHaveTextContent(ACTION_FAILED);
    await user.click(card().getByRole('button', { name: '削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    // 404でも、履歴に詳細を残さない
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('D-32 コメントの削除を送り直すと、応答を待つ間は前のトーストを出さない', async () => {
    await open([comment(1, ME)], false, { 'DELETE /api/comments/1': [FAIL, after(ok(), never)] });
    const user = userEvent.setup();
    await confirmDelete(user, region().getByRole('button', { name: '削除' }));
    await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
    await confirmDelete(user, region().getByRole('button', { name: '削除' }));
    expect(toast()).toBeEmptyDOMElement();
  });

  it('D-34 トーストは5秒で消え、いいねを押し直すとすぐ消えて、次の失敗から5秒出る', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const slow = deferred();
      await open([], false, { 'PUT /api/posts/5/like': [FAIL, after(FAIL, slow.wait)] });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
      await user.click(likeButton());
      await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
      await pass(TOAST_MS - 1_000);
      expect(toast()).toHaveTextContent(ACTION_FAILED);
      await user.click(likeButton());
      expect(toast()).toBeEmptyDOMElement();
      slow.release();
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

  it('D-35 いいねが404なら投稿とコメントの欄を消し、目印の監視をやめる', async () => {
    await open([comment(1)], true, { 'PUT /api/posts/5/like': [NOT_FOUND] });
    await waitFor(() => expect(FakeObserver.watching()).toBe(true));
    await userEvent.setup().click(likeButton());
    expect(await screen.findByText(MISSING)).toBeInTheDocument();
    expect(screen.queryAllByRole('article')).toEqual([]);
    expect(screen.queryByLabelText('コメントの本文')).not.toBeInTheDocument();
    expect(FakeObserver.watching()).toBe(false);
  });

  it('D-35 見出しは、削除の後にフォーカスを移せるが、Tabキーでは止まらない', async () => {
    await open([], false);
    expect(screen.getByRole('heading', { name: '投稿の詳細' })).toHaveAttribute('tabindex', '-1');
  });
});
