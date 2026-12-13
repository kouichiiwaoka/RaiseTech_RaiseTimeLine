/** 投稿のAPI（docs/technical-architecture.md「投稿のAPI」）。画像・いいね・コメントの数は、それぞれのAPIを作るときに足す。 */
export interface Post {
  id: number;
  body: string;
  createdAt: string;
  author: { handle: string; displayName: string };
}

export interface PostPage {
  items: Post[];
  hasMore: boolean;
}

export type Scope = 'all' | 'following';

type Send = <T>(path: string, init: { method: string; body?: unknown }) => Promise<T>;

export function listPosts(send: Send, scope: Scope, before?: number): Promise<PostPage> {
  const params = new URLSearchParams();
  if (scope === 'following') params.set('scope', 'following');
  if (before !== undefined) params.set('before', String(before));
  const query = params.toString();
  return send<PostPage>(`/api/posts${query ? `?${query}` : ''}`, { method: 'GET' });
}

export function createPost(send: Send, body: string): Promise<Post> {
  const form = new FormData();
  form.append('body', body);
  return send<Post>('/api/posts', { method: 'POST', body: form });
}

export function deletePost(send: Send, id: number): Promise<void> {
  return send<void>(`/api/posts/${id}`, { method: 'DELETE' });
}
