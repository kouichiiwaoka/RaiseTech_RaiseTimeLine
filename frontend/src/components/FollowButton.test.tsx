import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FollowButton } from './FollowButton';

describe('FollowButton', () => {
  it.each([
    { following: false, text: 'フォローする', label: '佐藤太郎をフォローする', on: 'primary', off: 'following' },
    { following: true, text: 'フォロー中', label: '佐藤太郎をフォロー中。押すと解除', on: 'following', off: 'primary' },
  ])('FB-1 「$text」の文言・色・読み上げの名前を出し、押すと1回呼ぶ', async ({ following, text, label, on, off }) => {
    const onToggle = vi.fn();
    render(<FollowButton following={following} busy={false} name="佐藤太郎" onToggle={onToggle} />);
    const button = screen.getByRole('button', { name: label });
    expect(button).toHaveTextContent(text);
    expect(button).toHaveClass(on);
    expect(button).not.toHaveClass(off);
    expect(button).not.toHaveAttribute('aria-disabled');
    await userEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('FB-2 応答待ちは押しても呼ばず、フォーカスを外さないようdisabledにはしない', async () => {
    const onToggle = vi.fn();
    render(<FollowButton following busy name="佐藤太郎" onToggle={onToggle} />);
    const button = screen.getByRole('button');
    await userEvent.click(button);
    expect(onToggle).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
  });
});
