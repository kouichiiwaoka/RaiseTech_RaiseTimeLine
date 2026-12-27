import { describe, expect, it, vi } from 'vitest';
import { listComments } from './comments';
import { createPost, findPost, listPosts, type Send } from './posts';
import { getProfile, listFollows, listUserPosts, searchUsers } from './users';

/** APIごとのパスと送り方のテスト。画面のテストの偽のAPIは、方法の省略をGETとみなすため、ここで確かめる。 */
function setup() {
  const send = vi.fn(async (_path: string, _init: { method: string; body?: unknown }) => ({}));
  return { calls: send.mock.calls, send: send as unknown as Send };
}

describe('読み取りのAPI', () => {
  it.each<[string, (send: Send) => Promise<unknown>]>([
    ['/api/posts?scope=following&before=9', (send) => listPosts(send, 'following', 9)],
    ['/api/users?handlePrefix=ta&after=taro', (send) => searchUsers(send, 'ta', 'taro')],
    ['/api/posts/5', (send) => findPost(send, 5)],
    ['/api/posts/5/comments', (send) => listComments(send, 5)],
    ['/api/posts/5/comments?after=9', (send) => listComments(send, 5, 9)],
    ['/api/users/taro', (send) => getProfile(send, 'taro')],
    ['/api/users/taro/posts?before=9', (send) => listUserPosts(send, 'taro', 9)],
    ['/api/users/taro/followers', (send) => listFollows(send, 'taro', 'followers')],
  ])('AP-3 %sをGETで送る', async (path, call) => {
    const { calls, send } = setup();
    await call(send);
    expect(calls).toEqual([[path, { method: 'GET' }]]);
  });
});

describe('createPost', () => {
  it('AP-4 画像を渡さなければ、本文の部品だけを送る', async () => {
    const { calls, send } = setup();
    await createPost(send, '本文');
    const form = calls[0][1].body as FormData;
    expect([...form.entries()]).toEqual([['body', '本文']]);
  });
});
