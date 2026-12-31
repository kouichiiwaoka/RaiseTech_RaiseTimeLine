import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ACTION_FAILED, DELETE_COMMENT_MESSAGE, DELETE_POST_MESSAGE, LoadFailed } from './Feedback';

describe('Feedback', () => {
  it('FE-1 読み込みの失敗を知らせ、「もう一度読み込む」で呼ぶ', async () => {
    const onRetry = vi.fn();
    render(<LoadFailed onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('読み込めませんでした');
    expect(onRetry).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'もう一度読み込む' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('FE-1 文言がdocs/design/screen-design.mdと同じ', () => {
    expect(ACTION_FAILED).toBe('操作できませんでした。もう一度お試しください');
    expect(DELETE_POST_MESSAGE).toBe('この投稿を削除しますか？画像・いいね・コメントも削除され、元に戻せません');
    expect(DELETE_COMMENT_MESSAGE).toBe('このコメントを削除しますか？元に戻せません');
  });
});
