/** 投稿のAPI（docs/technical-architecture.md「投稿のAPI」「いいね・コメントのAPI」）。画像は画像の表示を作るときに足す。 */
export interface Post {
  id: number;
  body: string;
  createdAt: string;
  author: { handle: string; displayName: string };
  likeCount: number;
  liked: boolean;
  commentCount: number;
}

export interface PostPage {
  items: Post[];
  hasMore: boolean;
}

export interface LikeState {
  liked: boolean;
  likeCount: number;
}

export type Scope = 'all' | 'following';

export type Send = <T>(path: string, init: { method: string; body?: unknown }) => Promise<T>;

export function listPosts(send: Send, scope: Scope, before?: number): Promise<PostPage> {
  const params = new URLSearchParams();
  if (scope === 'following') params.set('scope', 'following');
  if (before !== undefined) params.set('before', String(before));
  const query = params.toString();
  return send<PostPage>(`/api/posts${query ? `?${query}` : ''}`, { method: 'GET' });
}

export function findPost(send: Send, id: number): Promise<Post> {
  return send<Post>(`/api/posts/${id}`, { method: 'GET' });
}

export function createPost(send: Send, body: string): Promise<Post> {
  const form = new FormData();
  form.append('body', body);
  return send<Post>('/api/posts', { method: 'POST', body: form });
}

export function deletePost(send: Send, id: number): Promise<void> {
  return send<void>(`/api/posts/${id}`, { method: 'DELETE' });
}

/** likedがtrueなら付け、falseなら外す。どちらも今の状態と数が返る。 */
export function setLike(send: Send, id: number, liked: boolean): Promise<LikeState> {
  return send<LikeState>(`/api/posts/${id}/like`, { method: liked ? 'PUT' : 'DELETE' });
}
