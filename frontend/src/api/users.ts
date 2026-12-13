import type { PostPage, Send } from './posts';

/** ユーザーのAPI（docs/technical-architecture.md「ユーザーのAPI」）。followingは見る人がその人をフォローしているか。 */
export interface Profile {
  handle: string;
  displayName: string;
  bio: string;
  createdAt: string;
  postCount: number;
  followingCount: number;
  followerCount: number;
  following: boolean;
}

export interface FollowState {
  following: boolean;
  followerCount: number;
}

export interface ProfileInput {
  displayName: string;
  bio: string;
}

const path = (handle: string) => `/api/users/${encodeURIComponent(handle)}`;

export function getProfile(send: Send, handle: string): Promise<Profile> {
  return send<Profile>(path(handle), { method: 'GET' });
}

export function listUserPosts(send: Send, handle: string, before?: number): Promise<PostPage> {
  const query = before === undefined ? '' : `?before=${before}`;
  return send<PostPage>(`${path(handle)}/posts${query}`, { method: 'GET' });
}

export function updateMe(send: Send, body: ProfileInput): Promise<Profile> {
  return send<Profile>('/api/users/me', { method: 'PUT', body });
}

/** followingがtrueならフォローし、falseなら解除する。どちらも今の状態と相手のフォロワーの数が返る。 */
export function setFollow(send: Send, handle: string, following: boolean): Promise<FollowState> {
  return send<FollowState>(`${path(handle)}/follow`, { method: following ? 'PUT' : 'DELETE' });
}
