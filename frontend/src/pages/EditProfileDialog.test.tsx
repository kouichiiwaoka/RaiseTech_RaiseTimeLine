import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import type { Profile, ProfileInput } from '../api/users';
import { EditProfileDialog } from './EditProfileDialog';

/** MDL-04（プロフィールの編集）だけを描画するテスト。 */
const PROFILE: Profile = {
  handle: 'hanako',
  displayName: '山田花子',
  bio: '勉強中',
  createdAt: '2026-12-01T00:00:00Z',
  postCount: 0,
  followingCount: 0,
  followerCount: 0,
  following: false,
};
const SAVE_FAILED = '保存できませんでした。もう一度お試しください';
const name = () => screen.getByLabelText('表示名');
const bio = () => screen.getByLabelText('自己紹介');
const set = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const saveButton = () => screen.getByRole('button', { name: '保存する' });
const alert = () => screen.getByRole('alert');

function open(save = vi.fn(async (input: ProfileInput): Promise<Profile> => ({ ...PROFILE, ...input }))) {
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  render(<EditProfileDialog profile={PROFILE} save={save} onSaved={onSaved} onCancel={onCancel} />);
  return { save, onSaved, onCancel, user: userEvent.setup() };
}
const failWith = (error: Error) => vi.fn((_: ProfileInput) => Promise.reject<Profile>(error));

describe('EditProfileDialog 入力の検証', () => {
  it('EP-1 今の値と文字数を出し、表示名に最初のフォーカスを置く', () => {
    open();
    expect(screen.getByRole('dialog', { name: 'プロフィールの編集' })).toBeInTheDocument();
    expect(name()).toHaveValue('山田花子');
    expect(name()).toHaveFocus();
    expect(bio()).toHaveValue('勉強中');
    expect(screen.getByText('3/160')).toHaveAttribute('class', 'count');
  });

  it.each([
    ['表示名1文字', 'a', ''],
    ['表示名30文字', 'あ'.repeat(30), ''],
    ['絵文字30文字', '😀'.repeat(30), ''],
    ['自己紹介160文字', '花子', 'い'.repeat(160)],
  ])('EP-2 %sは送る', async (_, nameValue, bioValue) => {
    const { save, user } = open();
    set(name(), nameValue);
    set(bio(), bioValue);
    await user.click(saveButton());
    expect(save.mock.calls).toEqual([[{ displayName: nameValue, bio: bioValue }]]);
  });

  it.each([
    ['表示名が空', '', '', '表示名を入力してください', name],
    ['表示名が空白だけ', ' 　 ', '', '表示名を入力してください', name],
    ['表示名31文字', 'あ'.repeat(31), '', '表示名は30文字までです', name],
    ['表示名にNUL', 'a\0b', '', '表示名に改行や使えない文字は使えません', name],
    ['自己紹介161文字', '花子', 'い'.repeat(161), '自己紹介は160文字までです', bio],
    ['自己紹介にNUL', '花子', 'a\0b', '自己紹介に使えない文字が含まれています', bio],
  ])('EP-2・EP-3 %sなら理由を出してその入力欄へフォーカスし、送らない。直すと理由が消える', async (_, nameValue, bioValue, message, target) => {
    const { save, user } = open();
    set(name(), nameValue);
    set(bio(), bioValue);
    await user.click(saveButton());
    expect(target()).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(target()).toBeInvalid();
    expect(target()).toHaveFocus();
    expect(save).not.toHaveBeenCalled();
    set(target(), '直した');
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it('EP-3 両方が誤りなら両方の理由を出し、表示名へフォーカスする', async () => {
    const { user } = open();
    set(name(), '');
    set(bio(), 'い'.repeat(161));
    expect(screen.getByText('161/160')).toHaveClass('over');
    await user.click(saveButton());
    expect(name()).toBeInvalid();
    expect(bio()).toBeInvalid();
    expect(name()).toHaveFocus();
  });
});

describe('EditProfileDialog 保存と閉じる操作', () => {
  it('EP-4 前後の空白を除き改行をそろえて渡し、応答をonSavedへ渡す', async () => {
    const saved = { ...PROFILE, displayName: '応答の名前' };
    const { save, onSaved, user } = open(vi.fn(async (_: ProfileInput) => saved));
    set(name(), '  花子 ');
    set(bio(), ' 1行目\r\n2行目\n');
    await user.click(saveButton());
    expect(save.mock.calls).toEqual([[{ displayName: '花子', bio: '1行目\n2行目' }]]);
    expect(onSaved.mock.calls).toEqual([[saved]]);
  });

  const nameError = { field: 'displayName', message: '名前の理由' };
  const bioError = { field: 'bio', message: '自己紹介の理由' };
  it.each([
    { label: '表示名', errors: [nameError], focus: name },
    { label: '自己紹介', errors: [bioError], focus: bio },
    { label: '両方', errors: [bioError, nameError], focus: name },
  ])('EP-5 400で「$label」の理由が返れば項目の下に出し、フォーカスを移す', async ({ errors, focus }) => {
    const { onSaved, user } = open(failWith(new ApiError(400, 'x', errors)));
    await user.click(saveButton());
    for (const e of errors) expect(screen.getByText(e.message)).toBeInTheDocument();
    await waitFor(() => expect(focus()).toHaveFocus());
    expect(alert()).toBeEmptyDOMElement();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it.each([
    ['400で知らない項目', new ApiError(400, 'x', [{ field: 'x', message: '知らない理由' }])],
    ['400で項目が無い', new ApiError(400, 'x')],
    ['500', new ApiError(500, 'x', [nameError])],
    ['想定外の例外', new Error('x')],
  ])('EP-5 %sなら保存できなかったと出し、入力を残して送り直せる', async (_, error) => {
    const { save, user } = open(failWith(error));
    set(bio(), '書きかけ');
    await user.click(saveButton());
    expect(alert()).toHaveTextContent(SAVE_FAILED);
    expect(bio()).toHaveValue('書きかけ');
    await user.click(saveButton());
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('EP-6 送信中は閉じられず、再度送れず、入力は読み取り専用で、Tabは中を回る', async () => {
    const { save, onCancel, user } = open(vi.fn((_: ProfileInput) => new Promise<Profile>(() => {})));
    await user.click(saveButton());
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    for (const el of [name(), bio()]) expect(el).toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: '送信中' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'キャンセル' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.submit(dialog);
    await act(async () => {});
    expect(save).toHaveBeenCalledTimes(1);
    act(() => bio().focus());
    await user.tab();
    expect(name()).toHaveFocus();
    await user.tab({ shift: true });
    expect(bio()).toHaveFocus();
  });

  it('EP-7 Escと「キャンセル」で閉じる関数を呼び、保存しない。Tabは中を回る', async () => {
    const { save, onCancel, user } = open();
    await user.tab({ shift: true });
    expect(saveButton()).toHaveFocus();
    await user.tab();
    expect(name()).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'キャンセル' }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(save).not.toHaveBeenCalled();
  });
});
