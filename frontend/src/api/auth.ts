import { request } from './client';

/** 認証のAPI（docs/technical-architecture.md「APIの一覧」）。リフレッシュトークンはCookieで届くため本文には無い。 */
export interface Me {
  id: number;
  email: string;
  handle: string;
  displayName: string;
}

export interface AuthResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: Me;
}

export interface SignupInput {
  email: string;
  password: string;
  handle: string;
  displayName: string;
  /** 要るかどうかはAPIの設定で変わる。空でも送り、確かめるのはAPIに任せる */
  inviteCode: string;
}

export const signup = (body: SignupInput) => request<AuthResponse>('/api/auth/signup', { method: 'POST', body });

export const login = (body: { email: string; password: string }) =>
  request<AuthResponse>('/api/auth/login', { method: 'POST', body });

export const refresh = () => request<AuthResponse>('/api/auth/refresh', { method: 'POST' });

export const logout = (token: string | null) => request<void>('/api/auth/logout', { method: 'POST', token });
