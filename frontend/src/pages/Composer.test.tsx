import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { deferred } from '../test/harness';
import { Composer } from './Composer';

/** 投稿の入力欄だけを描画するテスト。画像の枚数・種類・大きさの境界はPostImages.test.tsxで確かめる。 */
const mocks = vi.hoisted(() => ({ createPost: vi.fn(), authedRequest: () => {} }));
vi.mock('../api/posts', async (original) => ({ ...(await original<object>()), createPost: mocks.createPost }));
vi.mock('../auth/AuthContext', async (original) => ({
  ...(await original<object>()),
  useAuth: () => ({ authedRequest: mocks.authedRequest }),
}));

const TOO_LONG = '280文字以内で入力してください';
const SAVE_FAILED = '保存できませんでした。もう一度お試しください';
let created: number;
let revoked: string[];
beforeEach(() => {
  mocks.createPost.mockReset();
  created = 0;
  revoked = [];
  URL.createObjectURL ??= () => '';
  URL.revokeObjectURL ??= () => {};
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++created}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url));
});
afterEach(() => vi.unstubAllGlobals());

const area = () => screen.getByLabelText('投稿の本文');
const type = (value: string) => fireEvent.change(area(), { target: { value } });
const button = () => screen.getByRole('button', { name: /投稿する|送信中/ });
const add = () => screen.getByRole('button', { name: '画像を追加' });
const alert = () => screen.getByRole('alert');
const file = (name: string, mime = 'image/png', size = 1) => new File([new Uint8Array(size)], name, { type: mime });

function open() {
  const onPosted = vi.fn();
  const user = userEvent.setup({ applyAccept: false });
  const { unmount, rerender } = render(<Composer onPosted={onPosted} />);
  const pick = (...files: File[]) => user.upload(screen.getByTestId('post-images'), files);
  /** 親が描画し直したことにする。 */
  const redraw = () => rerender(<Composer onPosted={vi.fn()} />);
  return { onPosted, user, unmount, redraw, pick };
}

describe('Composer', () => {
  it.each([
    { name: '空', value: '', count: 0, sendable: false },
    { name: '空白と改行だけ', value: ' 　\n ', count: 0, sendable: false },
    { name: '見えない文字だけ', value: '\u200B\u3164', count: 2, sendable: false },
    { name: '1文字', value: ' a ', count: 1, sendable: true },
    { name: '280文字', value: 'あ'.repeat(280), count: 280, sendable: true },
    { name: '絵文字280文字', value: '😀'.repeat(280), count: 280, sendable: true },
    { name: '281文字', value: 'あ'.repeat(281), count: 281, sendable: false },
  ])('CP-1 「$name」なら「$count」文字と数え、送れるかは「$sendable」', async ({ value, count, sendable }) => {
    open();
    type(value);
    const over = count > 280;
    expect(screen.getByText(`${count}/280`)).toHaveAttribute('class', over ? 'count over' : 'count');
    expect(alert().textContent).toBe(over ? TOO_LONG : '');
    expect(button().hasAttribute('disabled')).toBe(!sendable);
    fireEvent.submit(document.querySelector('form')!);
    await act(async () => {});
    expect(mocks.createPost).toHaveBeenCalledTimes(sendable ? 1 : 0);
  });

  it('CP-2・CP-3 整えた本文と画像を選んだ順に1回だけ送り、成功したら空にして応答を渡す', async () => {
    const wait = deferred();
    const saved = { id: 9 };
    mocks.createPost.mockImplementation(() => wait.wait.then(() => saved));
    const { onPosted, user, pick } = open();
    await pick(file('b.png'), file('a.jpg', 'image/jpeg'));
    type('  1行目\r\n2行目  ');
    await user.click(button());
    expect(button()).toHaveTextContent('送信中');
    expect(area()).toHaveAttribute('readonly');
    fireEvent.submit(document.querySelector('form')!);
    expect(mocks.createPost).toHaveBeenCalledTimes(1);
    const [request, body, sent] = mocks.createPost.mock.calls[0];
    expect(request).toBe(mocks.authedRequest);
    expect(body).toBe('1行目\n2行目');
    // Fileの中身はtoEqualでは比べられないため、名前で順番を確かめる
    expect(sent.map((f: File) => f.name)).toEqual(['b.png', 'a.jpg']);
    expect(onPosted).not.toHaveBeenCalled();
    wait.release();
    await waitFor(() => expect(onPosted.mock.calls).toEqual([[saved]]));
    expect(area()).toHaveValue('');
    expect(area()).not.toHaveAttribute('readonly');
    expect(screen.queryByRole('list', { name: '選んだ画像' })).not.toBeInTheDocument();
    expect(revoked).toEqual(['blob:1', 'blob:2']);
  });

  const body = { field: 'body', message: '本文の理由' };
  const images = { field: 'images', message: '画像の理由' };
  it.each([
    { name: '400で両方', error: new ApiError(400, 'x', [images, body]), message: '本文の理由', invalid: true },
    { name: '400で画像だけ', error: new ApiError(400, 'x', [images]), message: '画像の理由', invalid: false },
    { name: '400で知らない項目', error: new ApiError(400, 'x', [{ field: 'x', message: '知らない理由' }]), message: SAVE_FAILED, invalid: true },
    { name: '413', error: new ApiError(413, 'x'), message: '画像は1枚5MBまでです', invalid: false },
    { name: '500', error: new ApiError(500, 'x', [body]), message: SAVE_FAILED, invalid: true },
    { name: '通信の失敗', error: new ApiError(0, 'x'), message: SAVE_FAILED, invalid: true },
    { name: '想定外の例外', error: new Error('x'), message: SAVE_FAILED, invalid: true },
  ])('CP-4 「$name」なら「$message」を出し、本文と画像を残す', async ({ error, message, invalid }) => {
    mocks.createPost.mockRejectedValue(error);
    const { onPosted, user, pick } = open();
    await pick(file('a.png'));
    type('本文');
    await user.click(button());
    expect(alert()).toHaveTextContent(message);
    expect(area().getAttribute('aria-invalid')).toBe(invalid ? 'true' : null);
    expect(area()).toHaveValue('本文');
    expect(screen.getByRole('img', { name: '選んだ画像1' })).toBeInTheDocument();
    expect(button()).toBeEnabled();
    expect(onPosted).not.toHaveBeenCalled();
    expect(revoked).toEqual([]);
  });

  it('CP-5 失敗の理由は本文を直すと消え、画像の理由より文字数の超過を優先し、取り消すと画像の理由も消える', async () => {
    mocks.createPost.mockRejectedValueOnce(new Error('x')).mockRejectedValueOnce(new ApiError(413, 'x'));
    const { user, pick } = open();
    await pick(file('a.png'));
    type('本文');
    await user.click(button());
    expect(alert()).toHaveTextContent(SAVE_FAILED);
    type('直した');
    expect(alert()).toBeEmptyDOMElement();
    await user.click(button());
    expect(alert()).toHaveTextContent('画像は1枚5MBまでです');
    type('あ'.repeat(281));
    expect(alert()).toHaveTextContent(TOO_LONG);
    type('直した');
    expect(alert()).toHaveTextContent('画像は1枚5MBまでです');
    await user.click(screen.getByRole('button', { name: '画像1を取り消す' }));
    expect(alert()).toBeEmptyDOMElement();
  });

  it('CP-6 画像を確かめている間は投稿も追加も取り消しもできず、終わると戻る', async () => {
    const { pick } = open();
    await pick(file('a.png'));
    type('本文');
    const wait = deferred();
    vi.stubGlobal('createImageBitmap', () => wait.wait.then(() => ({ width: 1, height: 1, close: () => {} })));
    await pick(file('b.png'));
    const cancel = screen.getByRole('button', { name: '画像1を取り消す' });
    for (const b of [button(), add(), cancel]) expect(b).toBeDisabled();
    fireEvent.submit(document.querySelector('form')!);
    expect(mocks.createPost).not.toHaveBeenCalled();
    wait.release();
    expect(await screen.findByRole('img', { name: '選んだ画像2' })).toBeInTheDocument();
    for (const b of [button(), add(), cancel]) expect(b).toBeEnabled();
  });

  it('CP-7 外れたら残っている画像のURLを解放し、確かめている途中の画像はURLにしない', async () => {
    const { pick, redraw, unmount } = open();
    await pick(file('a.png'));
    const wait = deferred();
    vi.stubGlobal('createImageBitmap', () => wait.wait.then(() => ({ width: 1, height: 1, close: () => {} })));
    await pick(file('b.png'));
    // 描画し直しで待っている更新が無くなると、Reactは外れた後でも更新の関数をその場で呼び、URLが作られ得る
    redraw();
    unmount();
    expect(revoked).toEqual(['blob:1']);
    wait.release();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(created).toBe(1);
  });

  it('CP-8 誤りが混ざれば最初の文言を出し、縦横を読めない画像は加える', async () => {
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('読めない')));
    const { pick } = open();
    await pick(file('a.gif', 'image/gif'), file('big.png', 'image/png', 5_242_881), file('ok.png'));
    expect(alert()).toHaveTextContent('JPEGかPNGの画像を選んでください');
    expect(screen.getAllByRole('img')).toHaveLength(1);
  });

  it('CP-9 入力欄の高さを、入力、削ったとき、送って空にしたときの中身に合わせる', async () => {
    // jsdomは大きさを計算しないため、1行20pxとし、ブラウザと同じく今の高さより小さくは返さない
    vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLTextAreaElement) {
      return Math.max(this.value.split('\n').length * 20, Number.parseInt(this.style.height, 10) || 0);
    });
    mocks.createPost.mockResolvedValue({ id: 9 });
    const { user } = open();
    type('1\n2\n3');
    expect(area()).toHaveStyle({ height: '60px' });
    type('1\n2');
    expect(area()).toHaveStyle({ height: '40px' });
    await user.click(button());
    await waitFor(() => expect(area()).toHaveStyle({ height: '20px' }));
  });

  it('CP-10 「画像を追加」でファイルの選択を開き、隠した入力欄にはTabキーで止まらない', async () => {
    const { user } = open();
    const input = screen.getByTestId('post-images');
    const clicked = vi.spyOn(input, 'click').mockImplementation(() => {});
    await user.click(add());
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(input).toHaveAttribute('tabindex', '-1');
  });

  it('CP-11 何も選ばずに選択を閉じたら、出ている理由を残す', async () => {
    const { pick } = open();
    await pick(file('a.gif', 'image/gif'));
    expect(alert()).toHaveTextContent('JPEGかPNGの画像を選んでください');
    fireEvent.change(screen.getByTestId('post-images'), { target: { files: [] } });
    await act(async () => {});
    expect(alert()).toHaveTextContent('JPEGかPNGの画像を選んでください');
  });

  it('CP-12 取り消した画像だけを消し、残りの画像はそのまま残す', async () => {
    const { user, pick } = open();
    await pick(file('a.png'), file('b.png'));
    await user.click(screen.getByRole('button', { name: '画像1を取り消す' }));
    expect(screen.getAllByRole('img').map((i) => i.getAttribute('src'))).toEqual(['blob:2']);
    expect(revoked).toEqual(['blob:1']);
  });

  it('CP-13 送信では、ブラウザの既定の送信を止める', () => {
    open();
    // fireEventは、既定の動きが止められるとfalseを返す
    expect(fireEvent.submit(document.querySelector('form')!)).toBe(false);
  });

  it('CP-14 送った後の描画が次のフレームより遅れても、入力欄の高さが元に戻る', async () => {
    vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLTextAreaElement) {
      return Math.max(this.value.split('\n').length * 20, Number.parseInt(this.style.height, 10) || 0);
    });
    // フレームの処理をその場で動かし、必ず描画より先にする
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((run) => {
      run(0);
      return 0;
    });
    mocks.createPost.mockResolvedValue({ id: 9 });
    const { user } = open();
    type('1\n2\n3');
    expect(area()).toHaveStyle({ height: '60px' });
    await user.click(button());
    await waitFor(() => expect(area()).toHaveValue(''));
    expect(area()).toHaveStyle({ height: '20px' });
  });
});
