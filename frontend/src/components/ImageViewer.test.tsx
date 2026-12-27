import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ImageState } from '../lib/useImageUrl';
import { ImageViewer } from './ImageViewer';

/** MDL-03（画像の拡大）だけを描画するテスト。 */
const ready = (n: number): ImageState => ({ status: 'ready', url: `blob:${n}` });
const alts = ['画像1', '画像2', '画像3', '画像4'];

function open(images: ImageState[], start = 0) {
  const onClose = vi.fn();
  const view = (shown: ImageState[]) => <ImageViewer images={shown} alts={alts} start={start} onClose={onClose} />;
  const { rerender } = render(view(images));
  return { onClose, user: userEvent.setup(), change: (shown: ImageState[]) => rerender(view(shown)) };
}
const three = [ready(1), ready(2), ready(3)];
const button = (name: string) => screen.getByRole('button', { name });

describe('ImageViewer', () => {
  it('IV-1 選んだ画像と枚数を出し、「閉じる」に最初のフォーカスを置く', () => {
    open(three, 1);
    expect(screen.getByRole('img', { name: '画像2' })).toHaveAttribute('src', 'blob:2');
    expect(screen.getByText('2/3')).toBeInTheDocument();
    expect(button('閉じる')).toHaveFocus();
  });

  it.each([
    { status: 'failed' as const, text: '画像を読み込めませんでした' },
    { status: 'loading' as const, text: '読み込み中…' },
  ])('IV-2 「$status」なら「$text」を出し、代替テキストを付ける', ({ status, text }) => {
    open([{ status }]);
    expect(screen.getByRole('img', { name: '画像1' })).toHaveTextContent(text);
  });

  it('IV-3 最初と最後では先の無いボタンを押せなくし、矢印キーでも動かない', async () => {
    const { user } = open(three);
    expect(button('前へ')).toBeDisabled();
    expect(button('次へ')).toBeEnabled();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByText('1/3')).toBeInTheDocument();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByText('2/3')).toBeInTheDocument();
    expect(button('前へ')).toBeEnabled();
    expect(button('次へ')).toBeEnabled();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(screen.getByText('3/3')).toBeInTheDocument();
    expect(button('次へ')).toBeDisabled();
    expect(button('前へ')).toBeEnabled();
  });

  it('IV-4 ボタンで端へ移ると、押せなくなったボタンの反対側へフォーカスを移す', async () => {
    const { user } = open(three, 1);
    await user.click(button('次へ'));
    expect(button('前へ')).toHaveFocus();
    await user.click(button('前へ'));
    expect(button('前へ')).toHaveFocus();
    await user.click(button('前へ'));
    expect(screen.getByText('1/3')).toBeInTheDocument();
    expect(button('次へ')).toHaveFocus();
  });

  it('IV-5 TabとShift+Tabはボタンの中を回り、ダイアログ自身からもボタンへ移る', async () => {
    const { user } = open(three, 1);
    await user.tab();
    expect(button('前へ')).toHaveFocus();
    await user.tab({ shift: true });
    expect(button('閉じる')).toHaveFocus();
    await user.tab({ shift: true });
    expect(button('次へ')).toHaveFocus();
    await user.tab();
    expect(button('閉じる')).toHaveFocus();
    const dialog = screen.getByRole('dialog', { name: '画像の拡大' });
    // フォーカスは受け取れるが、Tabキーで移る先には入れない
    expect(dialog).toHaveAttribute('tabindex', '-1');
    dialog.focus();
    await user.tab();
    expect(button('前へ')).toHaveFocus();
    dialog.focus();
    await user.tab({ shift: true });
    expect(button('閉じる')).toHaveFocus();
  });

  it('IV-6 Esc、「閉じる」、画像の外側で閉じ、画像とボタンの列では閉じない', async () => {
    const { onClose, user } = open(three, 1);
    await user.click(screen.getByRole('img', { name: '画像2' }));
    await user.click(screen.getByText('2/3'));
    await user.click(button('次へ'));
    expect(onClose).not.toHaveBeenCalled();
    let closed = 0;
    for (const outside of ['.viewer-backdrop', '.viewer', '.viewer-frame']) {
      await user.click(document.querySelector(outside)!);
      expect(onClose, outside).toHaveBeenCalledTimes(++closed);
    }
    await user.click(button('閉じる'));
    expect(onClose).toHaveBeenCalledTimes(++closed);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(++closed);
  });

  it('IV-7 1枚だけなら「前へ」「次へ」を出さない', () => {
    open([ready(1)]);
    expect(screen.getByText('1/1')).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['閉じる']);
  });

  it('IV-7 開いている間に枚数が減ったら、残った最後の画像を出す', () => {
    const { change } = open(three, 2);
    change(three.slice(0, 2));
    expect(screen.getByText('2/2')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '画像2' })).toHaveAttribute('src', 'blob:2');
  });

  it('IV-8 矢印キーで端へ移っても、「閉じる」のフォーカスを動かさない', async () => {
    const { user } = open(three, 1);
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByText('1/3')).toBeInTheDocument();
    expect(button('閉じる')).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(screen.getByText('3/3')).toBeInTheDocument();
    expect(button('閉じる')).toHaveFocus();
  });

  it('IV-8 端でない画像へ移るときは、押したボタンのフォーカスを動かさない', async () => {
    const { user } = open([...three, ready(4)], 2);
    await user.click(button('前へ'));
    expect(screen.getByText('2/4')).toBeInTheDocument();
    expect(button('前へ')).toHaveFocus();
    await user.click(button('次へ'));
    expect(button('次へ')).toHaveFocus();
  });

  it('IV-9 最後で右の矢印キーを押した後に枚数が増えても、次の画像へ飛ばない', async () => {
    const { user, change } = open(three, 2);
    await user.keyboard('{ArrowRight}');
    change([...three, ready(4)]);
    expect(screen.getByText('3/4')).toBeInTheDocument();
  });

  it.each(['Escape', 'ArrowLeft', 'ArrowRight'])('IV-10 %sではブラウザの既定の動きを止める', (key) => {
    open(three, 1);
    // fireEventは、既定の動きが止められたらfalseを返す
    expect(fireEvent.keyDown(button('閉じる'), { key })).toBe(false);
  });
});
