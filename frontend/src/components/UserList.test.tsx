import { createRef, type ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { UserSummary } from '../api/users';
import { UserRow, UserRows } from './UserList';

const person = (handle: string, patch: Partial<UserSummary> = {}): UserSummary => ({
  handle,
  displayName: `名前${handle}`,
  bio: '',
  following: false,
  ...patch,
});

function showRows(props: Partial<ComponentProps<typeof UserRows>> = {}) {
  const sentinel = createRef<HTMLDivElement>();
  const onToggle = vi.fn();
  const onRetryMore = vi.fn();
  render(
    <MemoryRouter>
      <UserRows
        items={[person('hanako'), person('taro')]}
        me="hanako"
        hasMore={false}
        more="idle"
        sentinel={sentinel}
        followBusy={new Set()}
        onToggle={onToggle}
        onRetryMore={onRetryMore}
        {...props}
      />
    </MemoryRouter>,
  );
  return { sentinel, onToggle, onRetryMore };
}
const followNames = () => screen.queryAllByRole('button', { name: /フォロー/ }).map((b) => b.getAttribute('aria-label'));

describe('UserRow', () => {
  const showRow = (user: UserSummary) =>
    render(
      <MemoryRouter>
        <UserRow user={user} mine={false} busy={false} onToggle={() => {}} />
      </MemoryRouter>,
    );

  it('UL-1 表示名・ユーザーID・自己紹介を、エスケープしたプロフィールへのリンクにする', () => {
    showRow(person('a/b', { bio: 'Javaを勉強中です。' }));
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/users/a%2Fb');
    expect(link).toHaveTextContent('名前a/b @a/bJavaを勉強中です。');
  });

  it('UL-1 自己紹介が空なら、その行を出さない', () => {
    showRow(person('taro'));
    expect(document.querySelector('.user-bio')).not.toBeInTheDocument();
  });
});

describe('UserRows', () => {
  it.each([
    { me: 'hanako', expected: ['名前taroをフォローする'] },
    { me: 'HANAKO', expected: ['名前taroをフォローする'] },
    { me: undefined, expected: ['名前hanakoをフォローする', '名前taroをフォローする'] },
  ])('UL-2 ログイン中の人が「$me」なら、フォローのボタンは$expected', ({ me, expected }) => {
    showRows({ me });
    expect(followNames()).toEqual(expected);
  });

  it('UL-3 応答待ちはその人だけにし、押した人を渡す', async () => {
    const jiro = person('jiro', { following: true });
    const { onToggle } = showRows({ items: [person('taro'), jiro], followBusy: new Set(['taro']) });
    const [taroButton, jiroButton] = screen.getAllByRole('button');
    expect(taroButton).toHaveAttribute('aria-disabled', 'true');
    expect(jiroButton).not.toHaveAttribute('aria-disabled');
    await userEvent.click(taroButton);
    expect(onToggle).not.toHaveBeenCalled();
    await userEvent.click(jiroButton);
    expect(onToggle.mock.calls).toEqual([[jiro]]);
  });

  it.each([
    { hasMore: false, more: 'idle' as const, sentinelText: null },
    { hasMore: true, more: 'idle' as const, sentinelText: '' },
    { hasMore: true, more: 'loading' as const, sentinelText: '読み込み中…' },
    { hasMore: true, more: 'failed' as const, sentinelText: null },
  ])('UL-4 続きの有無が「$hasMore」で状態が「$more」なら、目印の文字は「$sentinelText」', async ({ hasMore, more, sentinelText }) => {
    const { sentinel, onRetryMore } = showRows({ hasMore, more });
    expect(sentinel.current?.textContent ?? null).toBe(sentinelText);
    const retry = screen.queryByRole('button', { name: 'もう一度読み込む' });
    if (more !== 'failed') {
      expect(retry).not.toBeInTheDocument();
      return;
    }
    await userEvent.click(retry!);
    expect(onRetryMore).toHaveBeenCalledTimes(1);
  });
});
