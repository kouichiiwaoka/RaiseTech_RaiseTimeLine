import type { Send } from './posts';

/** コメントのAPI（docs/design/technical-architecture.md「いいね・コメントのAPI」）。作成・削除の応答に数は含まれない。 */
export interface Comment {
  id: number;
  body: string;
  createdAt: string;
  author: { handle: string; displayName: string };
}

export interface CommentPage {
  items: Comment[];
  hasMore: boolean;
}

/** 古い順に20件。afterを付けるとそのidより後の続き。 */
export function listComments(send: Send, postId: number, after?: number): Promise<CommentPage> {
  const query = after === undefined ? '' : `?after=${after}`;
  return send<CommentPage>(`/api/posts/${postId}/comments${query}`, { method: 'GET' });
}

export function createComment(send: Send, postId: number, body: string): Promise<Comment> {
  return send<Comment>(`/api/posts/${postId}/comments`, { method: 'POST', body: { body } });
}

export function deleteComment(send: Send, id: number): Promise<void> {
  return send<void>(`/api/comments/${id}`, { method: 'DELETE' });
}
