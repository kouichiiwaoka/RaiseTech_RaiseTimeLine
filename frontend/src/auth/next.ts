/**
 * ログイン後に戻る先（?next=）。同じオリジンのアプリ内のパスだけを使い、それ以外は/にする。
 * /login・/signupへ戻すとログイン済みの画面切り替えで行き来するため、これも/にする。
 */
export function safeNext(search: string): string {
  const next = new URLSearchParams(search).get('next');
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  let url: URL;
  try {
    url = new URL(next, window.location.origin);
  } catch {
    return '/';
  }
  if (url.origin !== window.location.origin) return '/';
  // /.//やa/..//は、URLとして読むと//で始まるパスになり、外部のURLとして扱われるおそれがある
  if (url.pathname.startsWith('//')) return '/';
  // ルートの照合は大文字小文字と末尾の/を区別しないため、そろえて比べる
  const path = url.pathname.toLowerCase().replace(/\/+$/, '');
  if (path === '/login' || path === '/signup') return '/';
  return url.pathname + url.search + url.hash;
}

/** ログインへ移るときのURL。/は戻る先として付けない。 */
export function loginPath(pathname: string, search: string): string {
  const here = pathname + search;
  return here === '/' ? '/login' : `/login?next=${encodeURIComponent(here)}`;
}
