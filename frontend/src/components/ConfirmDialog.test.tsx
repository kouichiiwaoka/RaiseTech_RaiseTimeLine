import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

/** MDL-01・MDL-02で共用する確認のダイアログだけを描画するテスト。 */
function open(busy = false) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  // 前と後ろにもボタンを置き、フォーカスがダイアログの外へ出たら分かるようにする
  render(
    <>
      <button type="button">前の画面</button>
      <ConfirmDialog message="削除しますか？" busy={busy} onConfirm={onConfirm} onCancel={onCancel} />
      <button type="button">後の画面</button>
    </>,
  );
  return { onConfirm, onCancel, user: userEvent.setup() };
}
const backdrop = () => document.querySelector('.modal-backdrop')!;
const cancel = () => screen.getByRole('button', { name: 'キャンセル' });
const confirm = () => screen.getByRole('button', { name: '削除する' });

describe('ConfirmDialog', () => {
  it('CD-1 文言がダイアログの名前になり、キャンセルに最初のフォーカスを置く', () => {
    open();
    expect(screen.getByRole('dialog', { name: '削除しますか？' })).toHaveAttribute('aria-modal', 'true');
    expect(cancel()).toHaveFocus();
  });

  it('CD-2 「削除する」は確定だけ、「キャンセル」とEscは取り消しだけを呼ぶ', async () => {
    const { onConfirm, onCancel, user } = open();
    await user.click(confirm());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    await user.click(cancel());
    expect(onCancel).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('CD-3 TabとShift+Tabは2つのボタンの中を回る', async () => {
    const { user } = open();
    await user.tab();
    expect(confirm()).toHaveFocus();
    await user.tab();
    expect(cancel()).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirm()).toHaveFocus();
    await user.tab({ shift: true });
    expect(cancel()).toHaveFocus();
  });

  it('CD-4 送信中はボタンもEscも効かず、Tabでもフォーカスがダイアログに残る', async () => {
    const { onConfirm, onCancel, user } = open(true);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    expect(cancel()).toBeDisabled();
    expect(screen.getByRole('button', { name: '送信中' })).toBeDisabled();
    await user.keyboard('{Escape}');
    await user.tab();
    expect(dialog).toHaveFocus();
    await user.tab({ shift: true });
    expect(dialog).toHaveFocus();
    await user.click(screen.getByRole('button', { name: '送信中' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('CD-5 開いた後で送信中になったら、押せなくなったボタンからダイアログへフォーカスを移す', () => {
    const view = (busy: boolean) => <ConfirmDialog message="削除しますか？" busy={busy} onConfirm={() => {}} onCancel={() => {}} />;
    const { rerender } = render(view(false));
    expect(cancel()).toHaveFocus();
    rerender(view(true));
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('CD-6 Escではブラウザの既定の動きを止め、ダイアログ自身はTabキーで移る先に入れない', () => {
    open();
    // fireEventは、既定の動きが止められたらfalseを返す
    expect(fireEvent.keyDown(cancel(), { key: 'Escape' })).toBe(false);
    expect(screen.getByRole('dialog')).toHaveAttribute('tabindex', '-1');
  });

  it('CD-7 外側を押しても閉じず、フォーカスが動かず、Escで閉じられる', async () => {
    const { onCancel, user } = open();
    await user.tab();
    await user.click(backdrop());
    expect(confirm()).toHaveFocus();
    expect(onCancel).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('CD-7 送信中に外側を押しても、フォーカスがダイアログに残り、EscでもTabでも外へ出ない', async () => {
    const { onCancel, user } = open(true);
    const dialog = screen.getByRole('dialog');
    await user.click(backdrop());
    expect(dialog).toHaveFocus();
    await user.tab();
    expect(dialog).toHaveFocus();
    await user.tab({ shift: true });
    expect(dialog).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('CD-8 文言を押してダイアログ自身にフォーカスがあるときも、TabとShift+Tabはボタンへ移る', async () => {
    const { user } = open();
    await user.click(screen.getByText('削除しますか？'));
    expect(screen.getByRole('dialog')).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirm()).toHaveFocus();
    await user.click(screen.getByText('削除しますか？'));
    await user.tab();
    expect(cancel()).toHaveFocus();
  });
});
