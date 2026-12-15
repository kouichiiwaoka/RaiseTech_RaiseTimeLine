import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { deferred } from '../test/harness';
import { CommentForm } from './CommentForm';

const SAVE_FAILED = '保存できませんでした。もう一度お試しください';
const area = () => screen.getByLabelText('コメントの本文');
const type = (value: string) => fireEvent.change(area(), { target: { value } });
const button = () => screen.getByRole('button');
const alert = () => screen.getByRole('alert');

function open(send = vi.fn(async (_: string) => {})) {
  render(<CommentForm send={send} />);
  return send;
}

describe('CommentForm', () => {
  it.each([
    { name: '空', value: '', count: 0, sendable: false },
    { name: '空白と改行だけ', value: ' 　\n ', count: 0, sendable: false },
    { name: '1文字', value: ' a ', count: 1, sendable: true },
    { name: '280文字', value: 'あ'.repeat(280), count: 280, sendable: true },
    { name: '絵文字280文字', value: '😀'.repeat(280), count: 280, sendable: true },
    { name: '281文字', value: 'あ'.repeat(281), count: 281, sendable: false },
  ])('CF-1 「$name」なら「$count」文字と数え、送れるかは「$sendable」', async ({ value, count, sendable }) => {
    const send = open();
    type(value);
    const over = count > 280;
    expect(screen.getByText(`${count}/280`)).toHaveAttribute('class', over ? 'count over' : 'count');
    expect(alert().textContent).toBe(over ? '280文字以内で入力してください' : '');
    expect(area().hasAttribute('aria-invalid')).toBe(over);
    expect(button().hasAttribute('disabled')).toBe(!sendable);
    fireEvent.submit(document.querySelector('form')!);
    await act(async () => {});
    expect(send).toHaveBeenCalledTimes(sendable ? 1 : 0);
  });

  it('CF-2 整えた本文を1回だけ渡し、送信中は読み取り専用にし、成功したら空にする', async () => {
    const wait = deferred();
    const send = open(vi.fn((_: string) => wait.wait));
    type('  1行目\r\n2行目 ');
    await userEvent.click(button());
    expect(button()).toHaveTextContent('送信中');
    expect(area()).toHaveAttribute('readonly');
    fireEvent.submit(document.querySelector('form')!);
    expect(send.mock.calls).toEqual([['1行目\n2行目']]);
    wait.release();
    await waitFor(() => expect(area()).toHaveValue(''));
    expect(area()).not.toHaveAttribute('readonly');
    expect(button()).toHaveTextContent('コメントする');
  });

  it.each([
    { name: '400で本文', error: new ApiError(400, 'x', [{ field: 'body', message: '本文の理由' }]), message: '本文の理由' },
    { name: '400でほかの項目', error: new ApiError(400, 'x', [{ field: 'x', message: '知らない理由' }]), message: SAVE_FAILED },
    { name: '500', error: new ApiError(500, 'x', [{ field: 'body', message: '使わない理由' }]), message: SAVE_FAILED },
    { name: '想定外の例外', error: new Error('x'), message: SAVE_FAILED },
  ])('CF-3 「$name」なら「$message」を出して本文を残し、直すと理由が消える', async ({ error, message }) => {
    open(vi.fn((_: string) => Promise.reject(error)));
    type('本文');
    await userEvent.click(button());
    expect(alert()).toHaveTextContent(message);
    expect(area()).toBeInvalid();
    expect(area()).toHaveValue('本文');
    expect(button()).toBeEnabled();
    type('直した');
    expect(alert()).toBeEmptyDOMElement();
  });
});
