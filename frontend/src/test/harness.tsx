import { act, render, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, vi } from 'vitest';
import { App } from '../App';
import { AuthProvider } from '../auth/AuthContext';

/** 画面のテストで使うAPIの偽物と、IntersectionObserverの代わり。SCR-07・SCR-08のテストから使う。 */
export type Reply = { status: number; body?: unknown; wait?: Promise<void> } | 'network';

export const ME = { handle: 'hanako', displayName: '山田花子' };
export const SIGNED_IN: Reply = {
  status: 200,
  body: { accessToken: 'a1', tokenType: 'Bearer', expiresIn: 300, user: { id: 1, email: 'hanako@example.com', ...ME } },
};
export const FAIL: Reply = { status: 500, body: { message: 'x', errors: [] } };
export const NOT_FOUND: Reply = { status: 404, body: { message: 'ユーザーが見つかりません', errors: [] } };
export const ok = (body?: unknown): Reply => ({ status: body === undefined ? 204 : 200, body });
export const ACTION_FAILED = '操作できませんでした。もう一度お試しください';

export function mockFetch(routes: Record<string, Reply[]>) {
  const calls: { key: string; init: RequestInit }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init = {}) => {
    const key = `${init.method ?? 'GET'} ${String(input)}`;
    calls.push({ key, init });
    const reply = routes[key]?.shift();
    if (!reply) throw new Error(`想定外の呼び出し: ${key}`);
    if (reply === 'network') throw new TypeError('Failed to fetch');
    if (reply.wait) await reply.wait;
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  return calls;
}

export function deferred() {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  return { wait, release };
}

/**
 * jsdomに無いIntersectionObserverの代わり。reveal()で最後に監視を始めた一覧の目印が見えたことにする。
 * 投稿カードの画像の枠（data-lazy-images）の監視は目印と分けて持ち、revealImages()で見えたことにする。
 */
export class FakeObserver {
  static last: FakeObserver | null = null;
  static images: FakeObserver[] = [];
  active = false;
  target: Element | null = null;
  constructor(
    readonly callback: IntersectionObserverCallback,
    readonly options?: IntersectionObserverInit,
  ) {}
  observe(el: Element) {
    this.active = true;
    this.target = el;
    if (el.hasAttribute('data-lazy-images')) FakeObserver.images.push(this);
    else FakeObserver.last = this;
  }
  disconnect() {
    this.active = false;
  }
  notify(isIntersecting = true) {
    act(() => this.deliver([isIntersecting]));
  }
  /** 見えたかどうかの変化を、1回の通知でまとめて届ける。呼ぶ側でactに包む。 */
  deliver(changes: boolean[]) {
    this.callback(
      changes.map((isIntersecting) => ({ isIntersecting }) as IntersectionObserverEntry),
      this as unknown as IntersectionObserver,
    );
  }
  /** 一覧が出ても、読み込み中の印が消えて監視が付くのは次の描画のため、監視が付くまで待つ。 */
  static async reveal() {
    await waitFor(() => {
      if (!FakeObserver.last?.active) throw new Error('目印を監視していません');
    });
    FakeObserver.last!.notify();
  }
  static watching() {
    return FakeObserver.last?.active ?? false;
  }
  /** 監視中の画像の枠。 */
  static watchedImages() {
    return FakeObserver.images.filter((o) => o.active);
  }
  /** 監視中の画像の枠をすべて見えたことにする。 */
  static revealImages() {
    for (const o of FakeObserver.watchedImages()) o.notify();
  }
}

export function useFakeObserver() {
  beforeEach(() => {
    FakeObserver.last = null;
    FakeObserver.images = [];
    vi.stubGlobal('IntersectionObserver', FakeObserver);
  });
  afterEach(() => vi.unstubAllGlobals());
}

export function renderAt(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return router;
}

/** ログインの確かめを除いた呼び出し。 */
export const keys = (calls: { key: string }[]) => calls.map((c) => c.key).filter((k) => !k.includes('/auth/'));
