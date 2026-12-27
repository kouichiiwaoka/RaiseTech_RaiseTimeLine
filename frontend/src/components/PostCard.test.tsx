import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Post } from '../api/posts';
import { fullTime } from '../lib/time';
import type { ImageState } from '../lib/useImageUrl';
import { FakeObserver, useFakeObserver } from '../test/harness';
import { PostCard } from './PostCard';

/** 投稿カードだけを描画するテスト。画像の取得はPostImages.test.tsxで確かめるため、状態を直接渡す。 */
const images = vi.hoisted(() => ({ states: [] as unknown[], enabled: false }));
vi.mock('../lib/useImageUrl', () => ({
  useImageUrls: (_ids: number[], enabled: boolean) => {
    images.enabled = enabled;
    return images.states;
  },
}));

const post = (patch: Partial<Post> = {}): Post => ({
  id: 5,
  body: '本文です',
  createdAt: new Date(Date.now() - 10 * 60_000).toISOString(),
  author: { handle: 'taro', displayName: '佐藤太郎' },
  likeCount: 0,
  liked: false,
  commentCount: 0,
  images: [],
  ...patch,
});
const withImages = (count: number) => post({ images: Array.from({ length: count }, (_, i) => ({ id: i + 11, width: 800, height: 600 })) });
const ready = (url: string): ImageState => ({ status: 'ready', url });

beforeEach(() => {
  images.states = [];
});

function show(value: Post, props: { mine?: boolean; linked?: boolean; likeBusy?: boolean } = {}) {
  const onLike = vi.fn();
  const onDelete = vi.fn();
  render(
    <MemoryRouter>
      <PostCard post={value} mine={false} linked={false} likeBusy={false} onLike={onLike} onDelete={onDelete} {...props} />
    </MemoryRouter>,
  );
  return { onLike, onDelete };
}
const hrefs = () => screen.getAllByRole('link').map((a) => a.getAttribute('href'));

describe('PostCard', () => {
  it('PC-1 表示名からプロフィールへつなぎ、日時とtitleを出し、本文は文字のまま出す', () => {
    const value = post({ body: '<b>太字</b>\n2行目' });
    show(value);
    expect(screen.getByRole('link', { name: '佐藤太郎 @taro' })).toHaveAttribute('href', '/users/taro');
    const time = screen.getByText('10分前');
    expect(time).toHaveAttribute('datetime', value.createdAt);
    expect(time).toHaveAttribute('title', fullTime(value.createdAt));
    expect(document.querySelector('.body')?.textContent).toBe('<b>太字</b>\n2行目');
  });

  it('PC-2 linkedなら本文とコメントの数を詳細へのリンクにする', () => {
    show(post({ commentCount: 3 }), { linked: true });
    expect(screen.getByRole('link', { name: '本文です' })).toHaveAttribute('href', '/posts/5');
    expect(screen.getByRole('link', { name: 'コメント3' })).toHaveAttribute('href', '/posts/5');
  });

  it('PC-2 linkedでなければ、リンクは表示名だけ', () => {
    show(post({ commentCount: 3 }));
    expect(hrefs()).toEqual(['/users/taro']);
    expect(screen.getByText('コメント').parentElement).toHaveTextContent('3');
  });

  it('PC-3 自分の投稿だけに削除を出し、押すとそのボタンを渡す', async () => {
    const { onDelete } = show(post(), { mine: true });
    const button = screen.getByRole('button', { name: '削除' });
    await userEvent.click(button);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete.mock.calls[0][0]).toBe(button);
  });

  it('PC-3 ほかの人の投稿には削除を出さない', () => {
    show(post());
    expect(screen.queryByRole('button', { name: '削除' })).not.toBeInTheDocument();
  });

  it.each([
    { liked: false, likeCount: 0, label: 'いいねする 0', mark: '♡' },
    { liked: true, likeCount: 12, label: 'いいねを外す 12', mark: '♥' },
  ])('PC-4 「$label」の名前・印・色を出し、押すと1回呼ぶ', async ({ liked, likeCount, label, mark }) => {
    const { onLike } = show(post({ liked, likeCount }));
    const button = screen.getByRole('button', { name: label });
    expect(button).toHaveTextContent(`${mark}${likeCount}`);
    expect(button.className).toBe(liked ? 'action like liked' : 'action like');
    await userEvent.click(button);
    expect(onLike).toHaveBeenCalledTimes(1);
  });

  it('PC-4 いいねの応答待ちは押しても呼ばず、フォーカスを外さない', async () => {
    const { onLike } = show(post(), { likeBusy: true });
    const button = screen.getByRole('button', { name: 'いいねする 0' });
    await userEvent.click(button);
    expect(onLike).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
  });

  it.each([
    { count: 0, frame: null },
    { count: 1, frame: 'post-images single' },
    { count: 2, frame: 'post-images' },
  ])('PC-5 画像が「$count」枚なら、枠のクラスは「$frame」', ({ count, frame }) => {
    show(withImages(count));
    expect(document.querySelector('.post-images')?.className ?? null).toBe(frame);
    expect(screen.queryAllByRole('button', { name: /の投稿の画像/ })).toHaveLength(count);
  });

  it('PC-6 取れた画像、失敗、読み込み中、状態がまだ無い画像を出し分け、どれも代替テキストを付ける', () => {
    images.states = [ready('blob:1'), { status: 'failed' }, { status: 'loading' }];
    show(withImages(4));
    const buttons = [1, 2, 3, 4].map((n) => screen.getByRole('button', { name: `佐藤太郎さんの投稿の画像${n}` }));
    expect(within(buttons[0]).getByRole('img')).toHaveAttribute('src', 'blob:1');
    // 取れた画像は、画像の代替テキストがボタンの名前になる
    expect(buttons.map((b) => b.hasAttribute('aria-label'))).toEqual([false, true, true, true]);
    expect(buttons[1]).toHaveTextContent('画像を読み込めませんでした');
    expect(buttons[2]).toHaveTextContent(/^$/);
    expect(buttons[3]).toHaveTextContent(/^$/);
    expect(screen.getAllByRole('img')).toHaveLength(1);
  });

  it('PC-7 選んだ画像から拡大し、閉じたら選んだ画像へフォーカスを戻す', async () => {
    images.states = [ready('blob:1'), ready('blob:2')];
    show(withImages(2));
    const second = screen.getByRole('button', { name: '佐藤太郎さんの投稿の画像2' });
    await userEvent.click(second);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('img')).toHaveAttribute('src', 'blob:2');
    await userEvent.click(within(dialog).getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(second).toHaveFocus();
  });
});

describe('PostCardの画像の枠の監視', () => {
  useFakeObserver();

  it('PC-8 見えていない通知と見えた通知が一度に届いたら、その場で監視をやめて画像を取り始める', () => {
    show(withImages(1));
    const [observer] = FakeObserver.watchedImages();
    expect(images.enabled).toBe(false);
    act(() => {
      observer.deliver([false, true]);
      // 描画が進むと後片付けでも監視が止まるため、その前に確かめる
      expect(observer.active).toBe(false);
    });
    expect(images.enabled).toBe(true);
  });
});
