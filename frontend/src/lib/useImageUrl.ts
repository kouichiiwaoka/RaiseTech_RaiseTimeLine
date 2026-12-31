import { useEffect, useState } from 'react';
import { fetchImage } from '../api/posts';
import { useAuth } from '../auth/AuthContext';

export type ImageState = { status: 'loading' } | { status: 'ready'; url: string } | { status: 'failed' };

/**
 * 投稿の画像を/api/images/{id}からアクセストークンを付けて取り、表示用のURLにする
 * （docs/design/technical-architecture.md「ログインの方式」の<img>の扱い）。投稿カードと拡大表示で同じURLを使い、
 * 二重に取らない。外れたら、または画像が変わったらURLを解放する。外れた後に届いた画像はURLにしない。
 * enabledがfalseの間は取らない（一覧で画面に入るまで遅らせるため）。
 */
export function useImageUrls(ids: number[], enabled = true): ImageState[] {
  const { authedRequest } = useAuth();
  const key = ids.join(',');
  const [states, setStates] = useState<ImageState[]>(() => ids.map(() => ({ status: 'loading' })));

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const urls: string[] = [];
    const list = key ? key.split(',').map(Number) : [];
    setStates(list.map(() => ({ status: 'loading' })));
    list.forEach((id, i) => {
      fetchImage(authedRequest, id)
        .then((blob) => {
          if (!active) return;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          setStates((now) => now.map((s, j) => (j === i ? { status: 'ready', url } : s)));
        })
        .catch(() => {
          if (active) setStates((now) => now.map((s, j) => (j === i ? { status: 'failed' } : s)));
        });
    });
    return () => {
      active = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [authedRequest, key, enabled]);

  return states;
}
