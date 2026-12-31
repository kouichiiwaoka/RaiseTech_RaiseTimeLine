import type { PostPage, Send } from './posts';

/** ユーザーのAPI（docs/design/technical-architecture.md「ユーザーのAPI」）。followingは見る人がその人をフォローしているか。 */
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

/** 検索の結果とフォローの一覧の1人。followIdはフォローの一覧だけにあり、続きを取るときのbeforeに渡す。 */
export interface UserSummary {
  handle: string;
  displayName: string;
  bio: string;
  following: boolean;
  followId?: number;
}

export interface UserPage {
  items: UserSummary[];
  hasMore: boolean;
}

export type FollowTab = 'following' | 'followers';

/** ユーザーIDの先頭で探す。afterには前の結果の最後のユーザーIDを渡す。 */
export function searchUsers(send: Send, handlePrefix: string, after?: string): Promise<UserPage> {
  const params = new URLSearchParams({ handlePrefix });
  if (after !== undefined) params.set('after', after);
  return send<UserPage>(`/api/users?${params}`, { method: 'GET' });
}

export function listFollows(send: Send, handle: string, tab: FollowTab, before?: number): Promise<UserPage> {
  const query = before === undefined ? '' : `?before=${before}`;
  return send<UserPage>(`${path(handle)}/${tab}${query}`, { method: 'GET' });
}

/** followingがtrueならフォローし、falseなら解除する。どちらも今の状態と相手のフォロワーの数が返る。 */
export function setFollow(send: Send, handle: string, following: boolean): Promise<FollowState> {
  return send<FollowState>(`${path(handle)}/follow`, { method: following ? 'PUT' : 'DELETE' });
}
