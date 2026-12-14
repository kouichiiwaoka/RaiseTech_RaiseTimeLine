import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Post } from '../api/posts';
import { deferred, FAIL, FakeObserver, keys, ME, mockFetch, renderAt, SIGNED_IN, useFakeObserver, type Reply } from '../test/harness';

/** F-06（画像の添付）、投稿カードの画像、F-12・MDL-03（画像の拡大）の画面のテスト。 */

const OTHER = { handle: 'taro', displayName: '佐藤太郎' };
const post = (id: number, images: number[] = [], author = OTHER, body = `投稿${id}`): Post => ({
  id,
  body,
  createdAt: new Date(Date.now() - 10 * 60_000).toISOString(),
  author,
  likeCount: 0,
  liked: false,
  commentCount: 0,
  images: images.map((imageId) => ({ id: imageId, width: 800, height: 600 })),
});
const page = (items: Post[]): Reply => ({ status: 200, body: { items, hasMore: false } });
const IMAGE: Reply = { status: 200, body: 'bytes' };
const file = (name: string, type = 'image/png', size = 10) => new File([new Uint8Array(size)], name, { type });

let created: string[];
let revoked: string[];
beforeEach(() => {
  created = [];
  revoked = [];
  let n = 0;
  // jsdomにはURL.createObjectURLが無いため、置いてから差し替える。setupのrestoreAllMocksで戻る
  URL.createObjectURL ??= () => '';
  URL.revokeObjectURL ??= () => {};
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    const url = `blob:${++n}`;
    created.push(url);
    return url;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
    revoked.push(url);
  });
});
afterEach(() => vi.unstubAllGlobals());
useFakeObserver();

const input = () => screen.getByTestId('post-images') as HTMLInputElement;
const add = () => screen.getByRole('button', { name: '画像を追加' });
const send = () => screen.getByRole('button', { name: /投稿する|送信中/ });
const area = () => screen.getByLabelText('投稿の本文');
const pickedAlts = () => within(screen.queryByRole('list', { name: '選んだ画像' }) ?? document.createElement('ul')).queryAllByRole('img').map((i) => i.getAttribute('alt'));
const alert = () => screen.getByRole('alert');

async function openTimeline(routes: Record<string, Reply[]> = {}, items: Post[] = [post(5)]) {
  const calls = mockFetch({ 'POST /api/auth/refresh': [SIGNED_IN], 'GET /api/posts': [page(items)], ...routes });
  const user = userEvent.setup({ applyAccept: false });
  renderAt('/');
  await screen.findByText(items[0].body);
  // 本文が出ても、画像の枠の監視は描画の後の効果で付くため、画像のある投稿の数だけ付くまで待つ
  const withImages = items.filter((p) => p.images.length > 0).length;
  // IntersectionObserverを外したテスト（T-19）では監視が付かず、すぐ取る
  if (typeof IntersectionObserver !== 'undefined') {
    await waitFor(() => expect(FakeObserver.watchedImages()).toHaveLength(withImages));
  }
  return { calls, user };
}

describe('F-06 画像の添付', () => {
  it('T-1 選んだ順に並べ、1枚ずつ取り消せる。取り消すと「画像を追加」へフォーカスを移しURLを解放する', async () => {
    const { user } = await openTimeline();
    await user.upload(input(), [file('a.png'), file('b.jpg', 'image/jpeg')]);
    expect(pickedAlts()).toEqual(['選んだ画像1', '選んだ画像2']);
    await user.click(screen.getByRole('button', { name: '画像1を取り消す' }));
    expect(pickedAlts()).toEqual(['選んだ画像1']);
    expect(revoked).toEqual(['blob:1']);
    await waitFor(() => expect(add()).toHaveFocus());
  });

  it('T-2 4枚で「画像を追加」を押せなくし、取り消すと戻る。5枚目は加えず文言を出す', async () => {
    const { user } = await openTimeline();
    await user.upload(input(), [file('1.png'), file('2.png'), file('3.png'), file('4.png'), file('5.png')]);
    expect(pickedAlts()).toHaveLength(4);
    expect(alert()).toHaveTextContent('画像は4枚まで選べます');
    expect(add()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '画像4を取り消す' }));
    expect(add()).toBeEnabled();
    expect(alert()).toBeEmptyDOMElement();
  });

  it.each([
    ['JPEGとPNG以外', file('a.gif', 'image/gif'), 'JPEGかPNGの画像を選んでください'],
    ['5MBを超える', file('a.png', 'image/png', 5_242_881), '画像は1枚5MBまでです'],
  ])('T-3 %sは加えず文言を出し、選択済みは残す', async (_, bad, message) => {
    const { user } = await openTimeline();
    await user.upload(input(), [file('ok.png')]);
    await user.upload(input(), [bad, file('ok2.png')]);
    expect(pickedAlts()).toEqual(['選んだ画像1', '選んだ画像2']);
    expect(alert()).toHaveTextContent(message);
  });

  it('T-4 ちょうど5MBは加える', async () => {
    const { user } = await openTimeline();
    await user.upload(input(), [file('a.png', 'image/png', 5_242_880)]);
    expect(pickedAlts()).toHaveLength(1);
  });

  it('T-5 縦横の積が4,000万を超える画像は加えず、ちょうど4,000万は加える', async () => {
    const sizes: Record<string, [number, number]> = { 'big.png': [8000, 5001], 'ok.png': [8000, 5000] };
    vi.stubGlobal('createImageBitmap', vi.fn(async (f: File) => ({ width: sizes[f.name][0], height: sizes[f.name][1], close: () => {} })));
    const { user } = await openTimeline();
    await user.upload(input(), [file('big.png'), file('ok.png')]);
    expect(pickedAlts()).toHaveLength(1);
    expect(alert()).toHaveTextContent('画像の縦横が大きすぎます');
  });

  it('T-6 画像だけで本文が空なら投稿できない', async () => {
    const { user } = await openTimeline();
    await user.upload(input(), [file('a.png')]);
    expect(send()).toBeDisabled();
  });

  it('T-7 本文の後に画像を選んだ順に送り、送信中は追加と取り消しができず、成功したら空にして先頭に足す', async () => {
    const wait = deferred();
    const { calls, user } = await openTimeline({
      'POST /api/posts': [{ status: 201, body: post(6, [], ME, '画像つき'), wait: wait.wait }],
    });
    const a = file('a.png');
    const b = file('b.jpg', 'image/jpeg');
    await user.upload(input(), [a, b]);
    await user.type(area(), '画像つき');
    await user.click(send());
    expect(add()).toBeDisabled();
    expect(screen.getByRole('button', { name: '画像1を取り消す' })).toBeDisabled();
    wait.release();
    await screen.findByText('画像つき');
    expect(pickedAlts()).toEqual([]);
    expect(revoked).toEqual(expect.arrayContaining(['blob:1', 'blob:2']));
    const form = calls.find((c) => c.key === 'POST /api/posts')!.init.body as FormData;
    expect([...form.keys()]).toEqual(['body', 'images', 'images']);
    expect(form.getAll('images').map((f) => (f as File).name)).toEqual(['a.png', 'b.jpg']);
  });

  it('T-8 画像が無ければimagesの部品を送らない', async () => {
    const { calls, user } = await openTimeline({ 'POST /api/posts': [{ status: 201, body: post(6, [], ME, 'のみ') }] });
    await user.type(area(), 'のみ');
    await user.click(send());
    await screen.findByText('のみ');
    const form = calls.find((c) => c.key === 'POST /api/posts')!.init.body as FormData;
    expect(form.getAll('images')).toEqual([]);
  });

  it.each([
    ['400の画像の理由', { status: 400, body: { message: 'x', errors: [{ field: 'images', message: '画像はJPEGかPNGにしてください' }] } } as Reply, '画像はJPEGかPNGにしてください'],
    ['413', { status: 413, body: { message: 'x', errors: [] } } as Reply, '画像は1枚5MBまでです'],
    ['500', FAIL, '保存できませんでした。もう一度お試しください'],
    ['通信の失敗', 'network' as Reply, '保存できませんでした。もう一度お試しください'],
  ])('T-9 %sなら文言を出し、本文と画像を残す', async (_, reply, message) => {
    const { user } = await openTimeline({ 'POST /api/posts': [reply] });
    await user.upload(input(), [file('a.png')]);
    await user.type(area(), 'テスト');
    await user.click(send());
    await waitFor(() => expect(alert()).toHaveTextContent(message));
    expect(area()).toHaveValue('テスト');
    expect(pickedAlts()).toEqual(['選んだ画像1']);
    expect(revoked).toEqual([]);
  });
});

describe('投稿カードの画像とMDL-03', () => {
  async function openWith(ids: number[], replies?: Record<string, Reply[]>) {
    const routes: Record<string, Reply[]> = {};
    for (const id of ids) routes[`GET /api/images/${id}`] = [IMAGE];
    const opened = await openTimeline({ ...routes, ...replies }, [post(5, ids)]);
    FakeObserver.revealImages();
    return opened;
  }
  const thumbs = () => screen.getAllByRole('button', { name: /佐藤太郎さんの投稿の画像/ });

  it('T-10 1枚は幅いっぱいの形（single）で並べ、代替テキストを付ける', async () => {
    await openWith([11]);
    await waitFor(() => expect(screen.getByRole('img', { name: '佐藤太郎さんの投稿の画像1' })).toHaveAttribute('src', 'blob:1'));
    expect(document.querySelector('.post-images')).toHaveClass('single');
  });

  it('T-11 2枚以上は2列で、選ぶと拡大し、前後へ移れ、端では押せない。閉じたら選んだ画像へフォーカスを戻す', async () => {
    const { user } = await openWith([11, 12, 13]);
    await waitFor(() => expect(screen.getAllByRole('img', { name: /佐藤太郎さんの投稿の画像/ })).toHaveLength(3));
    expect(document.querySelector('.post-images')).not.toHaveClass('single');
    await user.click(thumbs()[1]);
    const dialog = screen.getByRole('dialog', { name: '画像の拡大' });
    expect(within(dialog).getByRole('button', { name: '閉じる' })).toHaveFocus();
    expect(within(dialog).getByText('2/3')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '次へ' }));
    expect(within(dialog).getByText('3/3')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '次へ' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: '前へ' })).toHaveFocus();
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(within(dialog).getByText('1/3')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '前へ' })).toBeDisabled();
    await user.keyboard('{ArrowLeft}');
    expect(within(dialog).getByText('1/3')).toBeInTheDocument();
    expect(within(dialog).getByRole('img', { name: '佐藤太郎さんの投稿の画像1' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(thumbs()[1]).toHaveFocus();
    // 拡大で同じ画像を取り直さない
    expect(created).toHaveLength(3);
  });

  it('T-12 1枚では前へ・次へを出さず、Escと画像の外側で閉じ、画像を押しても閉じない。Tabは中を回る', async () => {
    const { user } = await openWith([11]);
    await waitFor(() => expect(screen.getByRole('img', { name: '佐藤太郎さんの投稿の画像1' })).toBeInTheDocument());
    await user.click(thumbs()[0]);
    let dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: '前へ' })).not.toBeInTheDocument();
    expect(within(dialog).getByText('1/1')).toBeInTheDocument();
    await user.tab();
    expect(within(dialog).getByRole('button', { name: '閉じる' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(thumbs()[0]).toHaveFocus();
    await user.click(thumbs()[0]);
    dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('img'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // 画像を押した後もEscとTabを受け取れる
    expect(dialog).toHaveFocus();
    await user.tab({ shift: true });
    expect(within(dialog).getByRole('button', { name: '閉じる' })).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole('button', { name: '閉じる' })).toHaveFocus();
    await user.click(within(dialog).getByRole('img'));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(thumbs()[0]);
    await user.click(document.querySelector('.viewer-backdrop')!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('T-13 画像を取れなければ枠に文言を出し、拡大でも同じ文言を出す', async () => {
    const { user } = await openTimeline({ 'GET /api/images/11': [FAIL] }, [post(5, [11])]);
    FakeObserver.revealImages();
    await waitFor(() => expect(thumbs()[0]).toHaveTextContent('画像を読み込めませんでした'));
    await user.click(thumbs()[0]);
    expect(within(screen.getByRole('dialog')).getByText('画像を読み込めませんでした')).toBeInTheDocument();
    expect(created).toEqual([]);
  });

  it('T-20 画像の本文を読み取れなければ枠に文言を出し、URLを作らない', async () => {
    vi.spyOn(Response.prototype, 'blob').mockRejectedValueOnce(new TypeError('読み取りの失敗'));
    await openWith([11]);
    await waitFor(() => expect(thumbs()[0]).toHaveTextContent('画像を読み込めませんでした'));
    expect(created).toEqual([]);
  });

  it('T-21 画像が401ならrefreshして新しいトークンで送り直し、表示する', async () => {
    const renewed = SIGNED_IN as { status: number; body: Record<string, unknown> };
    const { calls } = await openTimeline(
      {
        'POST /api/auth/refresh': [SIGNED_IN, { status: 200, body: { ...renewed.body, accessToken: 'a2' } }],
        'GET /api/images/11': [{ status: 401, body: { message: 'x', errors: [] } }, IMAGE],
      },
      [post(5, [11])],
    );
    FakeObserver.revealImages();
    await waitFor(() => expect(screen.getByRole('img', { name: '佐藤太郎さんの投稿の画像1' })).toHaveAttribute('src', 'blob:1'));
    const sent = calls.filter((c) => c.key === 'GET /api/images/11').map((c) => (c.init.headers as Record<string, string>).Authorization);
    expect(sent).toEqual(['Bearer a1', 'Bearer a2']);
  });

  it('T-14 外れた後に届いた画像はURLにせず、表示中のURLは外れたときに解放する', async () => {
    const wait = deferred();
    const { user } = await openTimeline(
      { 'GET /api/images/11': [IMAGE], 'GET /api/images/12': [{ ...IMAGE, wait: wait.wait } as Reply] },
      [post(5, [11, 12])],
    );
    FakeObserver.revealImages();
    await waitFor(() => expect(created).toEqual(['blob:1']));
    await user.click(screen.getByRole('link', { name: /佐藤太郎/ }));
    await waitFor(() => expect(revoked).toEqual(['blob:1']));
    wait.release();
    // 遅れた応答の処理が終わるまで待ってから、URLを作っていないことを確かめる
    await act(async () => {
      await wait.wait;
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(created).toEqual(['blob:1']);
    expect(revoked).toEqual(['blob:1']);
  });
});

describe('一覧の画像を画面に入るまで取らない（#48）', () => {
  const imageCalls = (calls: { key: string }[]) => keys(calls).filter((k) => k.startsWith('GET /api/images/'));
  // mockFetchが応答を取り出して減らすため、テストごとに作る
  let routes: Record<string, Reply[]>;
  beforeEach(() => {
    routes = { 'GET /api/images/11': [IMAGE], 'GET /api/images/12': [IMAGE], 'GET /api/images/21': [IMAGE] };
  });

  it('T-15 枠が見える前と、見えていない通知では取らず、投稿ごとに1つ監視する', async () => {
    const { calls } = await openTimeline(routes, [post(5, [11, 12]), post(6, [21]), post(7)]);
    expect(FakeObserver.watchedImages()).toHaveLength(2);
    expect(FakeObserver.watchedImages().map((o) => o.options?.rootMargin)).toEqual(['200px', '200px']);
    FakeObserver.watchedImages()[0].notify(false);
    await act(async () => {});
    expect(imageCalls(calls)).toEqual([]);
    expect(created).toEqual([]);
  });

  it('T-16 見えた投稿の画像だけを全部取り、見えていない投稿の画像は取らない', async () => {
    const { calls } = await openTimeline(routes, [post(5, [11, 12]), post(6, [21])]);
    const card = screen.getByText('投稿5', { exact: true }).closest('article');
    const first = FakeObserver.watchedImages().find((o) => card?.contains(o.target))!;
    first.notify();
    await waitFor(() => expect(screen.getAllByRole('img', { name: /佐藤太郎さんの投稿の画像/ })).toHaveLength(2));
    expect(imageCalls(calls).sort()).toEqual(['GET /api/images/11', 'GET /api/images/12']);
  });

  it('T-17 見えた後は監視をやめ、もう一度見えても取り直さない', async () => {
    const { calls } = await openTimeline(routes, [post(5, [11])]);
    const [o] = FakeObserver.watchedImages();
    o.notify();
    await waitFor(() => expect(created).toEqual(['blob:1']));
    expect(o.active).toBe(false);
    o.notify();
    await act(async () => {});
    expect(imageCalls(calls)).toEqual(['GET /api/images/11']);
  });

  it('T-18 見える前に外れたら監視をやめ、取らない', async () => {
    const { calls, user } = await openTimeline(routes, [post(5, [11])]);
    const [o] = FakeObserver.watchedImages();
    await user.click(screen.getByRole('link', { name: /佐藤太郎/ }));
    await waitFor(() => expect(o.active).toBe(false));
    expect(imageCalls(calls)).toEqual([]);
  });

  it('T-19 IntersectionObserverが無ければすぐ取る', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    await openTimeline(routes, [post(5, [11])]);
    await waitFor(() => expect(screen.getByRole('img', { name: '佐藤太郎さんの投稿の画像1' })).toHaveAttribute('src', 'blob:1'));
  });
});
