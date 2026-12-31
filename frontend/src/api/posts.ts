/** 投稿のAPI（docs/design/technical-architecture.md「投稿のAPI」「いいね・コメントのAPI」）。 */

/** 投稿の画像。width・heightは向きを直した後の寸法。本体は/api/images/{id}で取る。 */
export interface PostImage {
  id: number;
  width: number;
  height: number;
}

export interface Post {
  id: number;
  body: string;
  createdAt: string;
  author: { handle: string; displayName: string };
  likeCount: number;
  liked: boolean;
  commentCount: number;
  images: PostImage[];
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

export type Send = <T>(path: string, init: { method: string; body?: unknown; responseType?: 'json' | 'blob' }) => Promise<T>;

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

/** 本文を「body」、画像を「images」の部品として選んだ順に送る。 */
export function createPost(send: Send, body: string, images: File[] = []): Promise<Post> {
  const form = new FormData();
  form.append('body', body);
  for (const image of images) form.append('images', image);
  return send<Post>('/api/posts', { method: 'POST', body: form });
}

/** 画像の本体を取る。<img>はAuthorizationヘッダーを付けられないため、JavaScriptで取ってBlobで返す。 */
export function fetchImage(send: Send, id: number): Promise<Blob> {
  return send<Blob>(`/api/images/${id}`, { method: 'GET', responseType: 'blob' });
}

export function deletePost(send: Send, id: number): Promise<void> {
  return send<void>(`/api/posts/${id}`, { method: 'DELETE' });
}

/** likedがtrueなら付け、falseなら外す。どちらも今の状態と数が返る。 */
export function setLike(send: Send, id: number, liked: boolean): Promise<LikeState> {
  return send<LikeState>(`/api/posts/${id}/like`, { method: liked ? 'PUT' : 'DELETE' });
}
