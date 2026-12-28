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
/** コメントを書いて送る。応答を待たせているときは、待ったままで戻る。 */
const write = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText('コメントの本文'), 'はい');
  await user.click(screen.getByRole('button', { name: 'コメントする' }));
  await settle();
};
const deleteButton = (kind: string) => (kind === '投稿' ? card() : region()).getByRole('button', { name: '削除' });
const DELETE_KEY: Record<string, string> = { 投稿: 'DELETE /api/posts/5', コメント: 'DELETE /api/comments/1' };
/** 自分の投稿5を返す応答。 */
const mine = (): Record<string, Reply[]> => ({ 'GET /api/posts/5': [ok(post(5, { author: ME }))] });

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

  it('D-31 前の投稿へ送ったコメントの成功は、今の投稿の表示を変えず、数を取り直さない', async () => {
    const slow = deferred();
    const { go, calls } = await open([], false, { ...six(), 'POST /api/posts/5/comments': [after(ok(comment(9, ME)), slow.wait)] });
    await write(userEvent.setup());
    await go('/posts/6');
    await screen.findByText('コメント61');
    const before = calls.length;
    await release(slow);
    expectSix();
    expect(calls).toHaveLength(before);
  });

  it.each([
    ['500', FAIL],
    ['404', NOT_FOUND],
  ])('D-31 前の投稿へ送ったコメントの失敗「%s」は知らせ、今の投稿の表示を変えない', async (_, reply) => {
    const slow = deferred();
    const { go } = await open([], false, { ...six(), 'POST /api/posts/5/comments': [after(reply, slow.wait)] });
    await write(userEvent.setup());
    await go('/posts/6');
    await screen.findByText('コメント61');
    await release(slow);
    expect(toast().textContent).toBe('前の投稿にコメントできませんでした');
    expect(screen.getByText('投稿6')).toBeInTheDocument();
    expect(commentTexts()).toEqual(['コメント61']);
    expect(commentCount()).toHaveTextContent('3');
    expect(likeButton()).toHaveAccessibleName('いいねする 2');
  });

  it('D-31 前の投稿のコメントの削除の成功は、今の投稿のコメントの数を変えない', async () => {
    const slow = deferred();
    const { go, calls } = await open([comment(1, ME)], false, { ...six(), 'DELETE /api/comments/1': [after(ok(), slow.wait)] });
    await confirmDelete(userEvent.setup(), region().getByRole('button', { name: '削除' }));
    await go('/posts/6');
    await screen.findByText('コメント61');
    const before = calls.length;
    await release(slow);
    expectSix();
    // 前の投稿の数を取り直さない。取り直すと、今の投稿の数に入ってしまう
    expect(calls).toHaveLength(before);
  });

  it.each(['投稿', 'コメント'])('D-33 「%s」の削除の確認を開いたまま移ると、確認を閉じて見出しへフォーカスを移し、削除を送らない', async (kind) => {
    const slow = deferred();
    const { go, asked } = await open([comment(1, ME)], false, {
      ...six(),
      'GET /api/posts/5': [ok(post(5, { author: ME }))],
      'GET /api/posts/6': [after(ok(post(6, { author: ME })), slow.wait)],
    });
    await userEvent.setup().click(deleteButton(kind));
    await go('/posts/6');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '投稿の詳細' })).toHaveFocus();
    await release(slow);
    expectSix();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(asked('DELETE')).toEqual([]);
  });

  it.each([
    ['投稿', '成功', ok(), ''],
    ['投稿', '404', NOT_FOUND, ''],
    ['投稿', '失敗', FAIL, '前の投稿を削除できませんでした'],
    ['コメント', '404', NOT_FOUND, ''],
    ['コメント', '失敗', FAIL, '前の投稿のコメントを削除できませんでした'],
  ])('D-37 前の投稿の「%s」の削除の「%s」では移らず、失敗だけを知らせる', async (kind, _, reply, message) => {
    const slow = deferred();
    const { go, router } = await open([comment(1, ME)], false, {
      ...six(),
      ...mine(),
      [DELETE_KEY[kind]]: [after(reply, slow.wait)],
      'GET /api/posts': [TIMELINE],
    });
    await confirmDelete(userEvent.setup(), deleteButton(kind));
    await go('/posts/6');
    await screen.findByText('コメント61');
    await release(slow);
    expect(router.state.location.pathname).toBe('/posts/6');
    expect(toast().textContent).toBe(message);
    expect(commentTexts()).toEqual(['コメント61']);
    expect(commentCount()).toHaveTextContent('3');
  });

  it.each([
    ['失敗', FAIL],
    ['404', NOT_FOUND],
  ])('D-37 前の投稿のいいねの「%s」は、知らせずに捨てる', async (_, reply) => {
    const slow = deferred();
    const { go } = await open([], false, { ...six(), 'PUT /api/posts/5/like': [after(reply, slow.wait)] });
    await userEvent.setup().click(likeButton());
    await go('/posts/6');
    await screen.findByText('コメント61');
    await release(slow);
    expectSix();
  });

  it.each([
    ['投稿', '成功', ok()],
    ['投稿', '失敗', FAIL],
    ['コメント', '成功', ok()],
    ['コメント', '失敗', FAIL],
  ])('D-38 前の投稿の「%s」の削除の「%s」は、移った先で送信中の確認を変えない', async (kind, _, reply) => {
    const slow = deferred();
    const { go } = await open([comment(1, ME)], false, {
      ...six(),
      ...mine(),
      'GET /api/posts/6': [ok(post(6, { author: ME }))],
      [DELETE_KEY[kind]]: [after(reply, slow.wait)],
      'DELETE /api/posts/6': [after(ok(), never)],
      'GET /api/posts': [TIMELINE],
    });
    const user = userEvent.setup();
    await confirmDelete(user, deleteButton(kind));
    await go('/posts/6');
    await screen.findByText('コメント61');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await confirmDelete(user, deleteButton('投稿'));
    await release(slow);
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: '送信中' })).toBeDisabled();
  });

  /** 投稿5で操作し、投稿6へ移ってから投稿5へ戻る。 */
  const leaveAndReturn = async (key: string, reply: Reply, act5: (user: ReturnType<typeof userEvent.setup>) => Promise<void>) => {
    const slow = deferred();
    const five = ok(post(5, { author: ME }));
    const { go, router } = await open([], false, {
      ...six(),
      'GET /api/posts/5': [five, five],
      'GET /api/posts/5/comments': [cpage([]), cpage([comment(1)])],
      [key]: [after(reply, slow.wait)],
      'GET /api/posts': [TIMELINE],
    });
    await act5(userEvent.setup());
    await go('/posts/6');
    await screen.findByText('コメント61');
    await go('/posts/5');
    await screen.findByText('コメント1');
    await release(slow);
    return router;
  };

  it('D-39 元の投稿へ戻った後に削除の成功が届いたら、タイムラインへ移る', async () => {
    const router = await leaveAndReturn(DELETE_KEY['投稿'], ok(), (user) => confirmDelete(user, deleteButton('投稿')));
    expect(router.state.location.pathname).toBe('/');
  });

  it('D-39 元の投稿へ戻った後に削除の失敗が届いたら、いつもの文言で知らせる', async () => {
    await leaveAndReturn(DELETE_KEY['投稿'], FAIL, (user) => confirmDelete(user, deleteButton('投稿')));
    expect(toast()).toHaveTextContent(ACTION_FAILED);
  });

  it('D-39 元の投稿へ戻った後にいいねの失敗が届いたら、いつもの文言で知らせる', async () => {
    await leaveAndReturn('PUT /api/posts/5/like', FAIL, (user) => user.click(likeButton()));
    expect(toast()).toHaveTextContent(ACTION_FAILED);
  });

  it('D-40 投稿の削除を待つ間に別の画面へ離れたら、成功してもその画面のままにする', async () => {
    const slow = deferred();
    const { go, router } = await open([], false, { ...mine(), 'DELETE /api/posts/5': [after(ok(), slow.wait)], 'GET /api/posts': [TIMELINE] });
    await confirmDelete(userEvent.setup(), deleteButton('投稿'));
    await go('/search');
    await release(slow);
    expect(router.state.location.pathname).toBe('/search');
  });

  it('D-41 出ていた失敗のトーストは、別の投稿へ移ると消える', async () => {
    const { go } = await open([], false, { ...six(), 'PUT /api/posts/5/like': [FAIL] });
    await userEvent.setup().click(likeButton());
    await waitFor(() => expect(toast()).toHaveTextContent(ACTION_FAILED));
    await go('/posts/6');
    await screen.findByText('コメント61');
    expectSix();
  });
});

describe('SCR-04 コメントの削除を待つ間に、別の投稿へ移って戻る', () => {
  const POST_5 = 'GET /api/posts/5';
  const count = (commentCount: number) => ok(post(5, { commentCount }));
  const both = () => cpage([comment(1, ME), comment(2)]);

  /**
   * 投稿5（コメント1と2を含む3件）でコメント1の削除を送り、投稿6へ移って戻る。
   * postsは戻った後の投稿5の応答（2つ目からは数の取り直し）、listは戻った後の一覧の応答。
   */
  const deleteAndReturn = async (posts: Reply[], list: Reply, reply: Reply = ok(), routes: Record<string, Reply[]> = {}) => {
    const del = deferred();
    const page = await open([comment(1, ME), comment(2)], false, {
      ...six(),
      [POST_5]: [count(3), ...posts],
      'GET /api/posts/5/comments': [both(), list],
      'DELETE /api/comments/1': [after(reply, del.wait)],
      ...routes,
    });
    const user = userEvent.setup();
    await confirmDelete(user, deleteButton('コメント'));
    await page.go('/posts/6');
    await screen.findByText('コメント61');
    await page.go('/posts/5');
    await settle();
    /** 最初に開いたときと戻ったときを除いた、数の取り直しの回数。 */
    const recounts = () => page.asked(POST_5).filter((k) => k === POST_5).length - 2;
    return { ...page, user, del, recounts };
  };

  it.each([
    ['成功', ok()],
    ['404', NOT_FOUND],
  ])('D-43 削除の「%s」の後に、削除より前の一覧が届いても、消したコメントを出さず、数を合わせる', async (_, reply) => {
    const list = deferred();
    const { del, recounts } = await deleteAndReturn([count(3), count(2)], after(both(), list.wait), reply);
    await release(del);
    await release(list);
    expect(commentTexts()).toEqual(['コメント2']);
    expect(commentCount()).toHaveTextContent('2');
    expect(recounts()).toBe(1);
  });

  it('D-43 届いた一覧が消したコメントだけでも、空の文言を出さず、その後ろから続きを読む', async () => {
    const list = deferred();
    const { del, asked } = await deleteAndReturn([count(3), count(2)], after(cpage([comment(1, ME)], true), list.wait), ok(), {
      'GET /api/posts/5/comments?after=1': [cpage([comment(2)])],
    });
    await release(del);
    await release(list);
    expect(commentTexts()).toEqual([]);
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
    await FakeObserver.reveal();
    await settle();
    expect(commentTexts()).toEqual(['コメント2']);
    expect(asked('after=')).toEqual(['GET /api/posts/5/comments?after=1']);
  });

  it('D-44 投稿だけが削除より前の状態で届いていたら、数を取り直す', async () => {
    const { del, recounts } = await deleteAndReturn([count(3), count(2)], cpage([comment(2)]));
    expect(commentCount()).toHaveTextContent('3');
    await release(del);
    expect(commentTexts()).toEqual(['コメント2']);
    expect(commentCount()).toHaveTextContent('2');
    expect(recounts()).toBe(1);
  });

  it('D-44 投稿を待つ間に削除の応答が届いたら、投稿が届いてから1回だけ数を取り直す', async () => {
    const slow = deferred();
    const { del, recounts } = await deleteAndReturn([after(count(3), slow.wait), count(2)], cpage([comment(2)]));
    await release(del);
    expect(recounts()).toBe(0);
    await release(slow);
    expect(commentCount()).toHaveTextContent('2');
    expect(recounts()).toBe(1);
  });

  it('D-44 戻った後の一覧に出ているコメントは、削除の応答で消して数を1減らし、取り直さない', async () => {
    const { del, recounts } = await deleteAndReturn([count(3)], both());
    expect(commentTexts()).toEqual(['コメント1', 'コメント2']);
    await release(del);
    expect(commentTexts()).toEqual(['コメント2']);
    expect(commentCount()).toHaveTextContent('2');
    expect(recounts()).toBe(0);
  });

  it('D-44 戻った後にもう一度同じコメントを消しても、数は1だけ減る', async () => {
    const again = deferred();
    const first = deferred();
    const { user, recounts } = await deleteAndReturn([count(3)], both(), ok(), {
      'DELETE /api/comments/1': [after(ok(), first.wait), after(NOT_FOUND, again.wait)],
    });
    await confirmDelete(user, deleteButton('コメント'));
    await release(first);
    await release(again);
    expect(commentTexts()).toEqual(['コメント2']);
    expect(commentCount()).toHaveTextContent('2');
    expect(recounts()).toBe(0);
  });

  it('D-44 削除が失敗したら、コメントと数を残し、取り直さない', async () => {
    const { del, recounts } = await deleteAndReturn([count(3)], both(), FAIL);
    await release(del);
    expect(commentTexts()).toEqual(['コメント1', 'コメント2']);
    expect(commentCount()).toHaveTextContent('3');
    expect(toast()).toHaveTextContent(ACTION_FAILED);
    expect(recounts()).toBe(0);
  });

  it('D-45 数の取り直しを待つ間に書いたら、もう一度取り直し、後から届いた1回目の数は使わない', async () => {
    const old = deferred();
    const { del, user, recounts } = await deleteAndReturn([count(3), after(count(2), old.wait), count(3)], cpage([comment(2)]), ok(), {
      'POST /api/posts/5/comments': [ok(comment(9, ME))],
    });
    await release(del);
    await write(user);
    await release(old);
    expect(commentTexts()).toEqual(['コメント2', 'コメント9']);
    expect(commentCount()).toHaveTextContent('3');
    expect(recounts()).toBe(2);
  });

  it('D-45 書いたコメントを含む数が、送信の応答より先に届いても、二重に足さない', async () => {
    const sent = deferred();
    const { del, user } = await deleteAndReturn([count(3), count(3), count(3)], cpage([comment(2)]), ok(), {
      'POST /api/posts/5/comments': [after(ok(comment(9, ME)), sent.wait)],
    });
    await write(user);
    await release(del);
    await release(sent);
    expect(commentTexts()).toEqual(['コメント2', 'コメント9']);
    expect(commentCount()).toHaveTextContent('3');
  });

  it('D-45 別のコメントの削除も含む数が、その削除の応答より先に届いても、二重に引かない', async () => {
    const second = deferred();
    const { del, user } = await deleteAndReturn([count(3), count(1), count(1)], cpage([comment(2, ME)]), ok(), {
      'DELETE /api/comments/2': [after(ok(), second.wait)],
    });
    await confirmDelete(user, deleteButton('コメント'));
    await release(del);
    await release(second);
    expect(commentTexts()).toEqual([]);
    expect(commentCount()).toHaveTextContent('1');
  });

  it('D-45 数の取り直しが失敗しても、投稿とコメントを残し、知らせない', async () => {
    const { del, recounts } = await deleteAndReturn([count(3), FAIL], cpage([comment(2)]));
    await release(del);
    expect(recounts()).toBe(1);
    expect(screen.getByText('投稿5')).toBeInTheDocument();
    expect(commentTexts()).toEqual(['コメント2']);
    expect(commentCount()).toHaveTextContent('3');
    expect(toast()).toBeEmptyDOMElement();
  });

  it('D-45 数の取り直しが404なら見つからないと出す', async () => {
    const { del } = await deleteAndReturn([count(3), NOT_FOUND], cpage([comment(2)]));
    await release(del);
    expect(screen.getByText(MISSING)).toBeInTheDocument();
  });

  it.each([
    ['移った先', '成功', count(9)],
    ['移った先', '404', NOT_FOUND],
    ['戻った後', '成功', count(9)],
    ['戻った後', '404', NOT_FOUND],
  ])('D-45 数の取り直しを待つ間に移ったら、「%s」に届いた「%s」は使わない', async (when, _, reply) => {
    const old = deferred();
    const { del, go } = await deleteAndReturn([count(3), after(reply, old.wait), count(2)], cpage([comment(2)]), ok(), {
      'GET /api/posts/6': [ok(post(6)), ok(post(6))],
      'GET /api/posts/6/comments': [cpage([comment(61)]), cpage([comment(61)])],
      'GET /api/posts/5/comments': [both(), cpage([comment(2)]), cpage([comment(2)])],
    });
    await release(del);
    await go('/posts/6');
    await screen.findByText('コメント61');
    if (when === '移った先') {
      await release(old);
      expectSix();
      return;
    }
    await go('/posts/5');
    await screen.findByText('コメント2');
    await release(old);
    expect(commentTexts()).toEqual(['コメント2']);
    expect(commentCount()).toHaveTextContent('2');
  });
});

describe('SCR-04 コメントの送信を待つ間に、別の投稿へ移って戻る', () => {
  const POST_5 = 'GET /api/posts/5';
  const LIST_5 = 'GET /api/posts/5/comments';
  const SEND_5 = 'POST /api/posts/5/comments';
  const count = (commentCount: number) => ok(post(5, { commentCount }));
  const old = () => cpage([comment(1)]);
  const saved = () => cpage([comment(1), comment(9, ME)]);

  /**
   * 投稿5（コメント1だけの1件）でコメント9を送り、投稿6へ移って戻る。
   * postsは戻った後の投稿5の応答（数の取り直しも含む）、listsは戻った後の一覧の応答。
   */
  const sendAndReturn = async (posts: Reply[], lists: Reply[], reply: Reply = ok(comment(9, ME)), routes: Record<string, Reply[]> = {}, nextSends: Reply[] = []) => {
    const sent = deferred();
    const page = await open([comment(1)], false, {
      ...six(),
      [POST_5]: [count(1), ...posts],
      [LIST_5]: [old(), ...lists],
      [SEND_5]: [after(reply, sent.wait), ...nextSends],
      ...routes,
    });
    const user = userEvent.setup();
    await write(user);
    await page.go('/posts/6');
    await screen.findByText('コメント61');
    await page.go('/posts/5');
    await settle();
    /** 最初に開いたときと戻ったときを除いた、投稿5の取得の回数。 */
    const recounts = () => page.asked(POST_5).filter((k) => k === POST_5).length - 2;
    return { ...page, user, sent, recounts };
  };
  const expectFive = (texts: string[], shownCount: string) => {
    expect(commentTexts()).toEqual(texts);
    expect(commentCount()?.textContent).toBe(`💬 コメント${shownCount}`);
  };

  it.each([
    ['保存より前', old],
    ['保存より後', saved],
  ])('D-46 戻った後の投稿が保存より前で、一覧が「%s」でも、書いたコメントを1回だけ出し、数を合わせる', async (_, list) => {
    const { sent, recounts } = await sendAndReturn([count(1), count(2)], [list()]);
    await release(sent);
    expectFive(['コメント1', 'コメント9'], '2');
    expect(recounts()).toBe(1);
  });

  it('D-46 投稿を待つ間に送信の応答が届いたら、投稿が届いてから1回だけ数を取り直す', async () => {
    const slow = deferred();
    const { sent, recounts } = await sendAndReturn([after(count(1), slow.wait), count(2)], [old()]);
    await release(sent);
    expect(recounts()).toBe(0);
    await release(slow);
    expectFive(['コメント1', 'コメント9'], '2');
    expect(recounts()).toBe(1);
  });

  it('D-46 一覧を待つ間に送信の応答が届いたら、一覧を読み終えてから足す', async () => {
    const slow = deferred();
    const { sent, recounts } = await sendAndReturn([count(1), count(2)], [after(old(), slow.wait)]);
    await release(sent);
    expect(commentTexts()).toEqual([]);
    await release(slow);
    expectFive(['コメント1', 'コメント9'], '2');
    expect(recounts()).toBe(1);
  });

  it.each([
    ['含まれない', [comment(2)]],
    ['含まれる', [comment(2), comment(9, ME)]],
  ])('D-46 続きが残っていれば読み終えてから足す。書いたコメントが続きに「%s」ときも1回だけ出す', async (_, rest) => {
    const { sent, recounts } = await sendAndReturn([count(2), count(3)], [cpage([comment(1)], true)], undefined, {
      'GET /api/posts/5/comments?after=1': [cpage(rest)],
    });
    await release(sent);
    await settle();
    expectFive(['コメント1', 'コメント2', 'コメント9'], '3');
    expect(recounts()).toBe(1);
  });

  it('D-46 一覧の取得が失敗しても、読み直せば書いたコメントを1回だけ出す', async () => {
    const slow = deferred();
    const { sent, user, recounts } = await sendAndReturn([count(1), count(2)], [after(FAIL, slow.wait), saved()]);
    await release(sent);
    await release(slow);
    await user.click(region().getByRole('button', { name: 'もう一度読み込む' }));
    await settle();
    expectFive(['コメント1', 'コメント9'], '2');
    expect(recounts()).toBe(1);
  });

  it('D-46 投稿の取得が失敗しても、読み直せば書いたコメントを1回だけ出し、数を取り直さない', async () => {
    const slow = deferred();
    const { sent, user, recounts } = await sendAndReturn([after(FAIL, slow.wait), count(2)], [saved()]);
    await release(sent);
    await release(slow);
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    await settle();
    expectFive(['コメント1', 'コメント9'], '2');
    // 1回は、もう一度読み込むを押した分
    expect(recounts()).toBe(1);
  });

  it('D-47 送信の応答より先に、一覧に出ていた書いたコメントを消したら、応答が届いても戻さない', async () => {
    const { sent, user, recounts } = await sendAndReturn([count(1), count(1)], [saved()], undefined, { 'DELETE /api/comments/9': [ok()] });
    await confirmDelete(user, deleteButton('コメント'));
    await settle();
    expect(commentTexts()).toEqual(['コメント1']);
    await release(sent);
    expectFive(['コメント1'], '1');
    expect(recounts()).toBe(1);
  });

  it('D-47 戻った後に書いたコメントの応答が先に届いても、古い順に並べる', async () => {
    const { sent, user, recounts } = await sendAndReturn([count(1), count(3)], [old()], undefined, {}, [ok(comment(10, ME))]);
    await write(user);
    expectFive(['コメント1', 'コメント10'], '2');
    await release(sent);
    expectFive(['コメント1', 'コメント9', 'コメント10'], '3');
    expect(recounts()).toBe(1);
  });

  it('D-47 移る前と戻った後のコメントの応答が順に届いたら、数をそのたびに取り直す', async () => {
    const second = deferred();
    const { sent, user, recounts } = await sendAndReturn([count(1), count(2), count(3)], [old()], undefined, {}, [
      after(ok(comment(10, ME)), second.wait),
    ]);
    await write(user);
    await release(sent);
    expectFive(['コメント1', 'コメント9'], '2');
    await release(second);
    expectFive(['コメント1', 'コメント9', 'コメント10'], '3');
    expect(recounts()).toBe(2);
  });

  it('D-47 数の取り直しが失敗しても、書いたコメントを出し、知らせない', async () => {
    const { sent, recounts } = await sendAndReturn([count(1), FAIL], [old()]);
    await release(sent);
    expectFive(['コメント1', 'コメント9'], '1');
    expect(toast()).toBeEmptyDOMElement();
    expect(recounts()).toBe(1);
  });

  it('D-47 送信の失敗は画面の下部で知らせ、一覧と数と入力欄を変えない', async () => {
    const { sent, recounts } = await sendAndReturn([count(1)], [old()], FAIL);
    await release(sent);
    expect(toast().textContent).toBe('コメントできませんでした');
    expectFive(['コメント1'], '1');
    expect(screen.getByLabelText('コメントの本文')).toHaveValue('');
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
    expect(recounts()).toBe(0);
  });

  it('D-47 送信の応答が404なら見つからないと出す', async () => {
    const { sent } = await sendAndReturn([count(1)], [old()], NOT_FOUND);
    await release(sent);
    expect(screen.getByText(MISSING)).toBeInTheDocument();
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

  /** 続きを残したまま、読んだコメントを全部消す。続きの応答はrepliesの順に返す。 */
  const openAndEmpty = async (replies: Reply[], before: () => Promise<unknown> = async () => {}) => {
    const { asked } = await open([comment(1, ME)], true, {
      'DELETE /api/comments/1': [ok()],
      'GET /api/posts/5/comments?after=1': replies,
      'POST /api/posts/5/comments': [ok(comment(9, ME))],
    });
    await before();
    const user = userEvent.setup();
    await confirmDelete(user, deleteButton('コメント'));
    await waitFor(() => expect(commentTexts()).toEqual([]));
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
    return { asked, user };
  };

  it('D-30 読んだ分を全部消しても、目印が見えたら続きを読む。続きが無かったら空の文言を出す', async () => {
    const { asked } = await openAndEmpty([cpage([])]);
    await FakeObserver.reveal();
    await settle();
    expect(asked('after=')).toHaveLength(1);
    expect(screen.queryByText(LOAD_FAILED)).not.toBeInTheDocument();
    expect(region().getByText(NONE)).toBeInTheDocument();
    expect(tail()).toBeEmptyDOMElement();
  });

  it('D-30 読んだ分を全部消した後に書いたコメントは、続きを読み終えてから最後に出す', async () => {
    const { user } = await openAndEmpty([cpage([comment(2)])]);
    await user.type(screen.getByLabelText('コメントの本文'), 'はい');
    await user.click(screen.getByRole('button', { name: 'コメントする' }));
    await waitFor(() => expect(commentTexts()).toEqual(['コメント2', 'コメント9']));
    expect(screen.queryByText(NONE)).not.toBeInTheDocument();
  });

  it('D-42 続きの失敗の後に全部消しても、もう一度読み込むで同じ位置から読む', async () => {
    const { asked, user } = await openAndEmpty([FAIL, cpage([comment(2)])], async () => {
      await FakeObserver.reveal();
      await screen.findByText(LOAD_FAILED);
    });
    expect(asked('after=')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    await waitFor(() => expect(commentTexts()).toEqual(['コメント2']));
    expect(tail()).toBeEmptyDOMElement();
  });

  it('D-42 続きを待つ間に全部消しても、空の文言を出さず、届いた続きを出す', async () => {
    const slow = deferred();
    await openAndEmpty([after(cpage([comment(2)]), slow.wait)], () => FakeObserver.reveal());
    expect(tail()).toHaveTextContent('読み込み中…');
    await release(slow);
    expect(commentTexts()).toEqual(['コメント2']);
  });
});

describe('SCR-04 削除といいねの後の表示', () => {
  it('D-32 投稿の削除を待つ間はボタンを押せず、失敗したらもう一度送れる。404でもタイムラインへ移る', async () => {
    const slow = deferred();
    const { router } = await open([], false, {
      ...mine(),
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
