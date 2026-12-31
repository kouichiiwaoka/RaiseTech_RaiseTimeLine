import { useCallback, useEffect, useState } from 'react';
import { TOAST_MS } from '../components/Feedback';

/**
 * 画面の下部の失敗のトースト（docs/design/screen-design.md「読み込みと失敗の表示」）。入れた文言を5秒で消し、空の文字を入れるとすぐ消す。
 * 同じ文言を入れ直したときもその時から5秒出すよう、文言は毎回新しいオブジェクトに入れて、時計を始め直す。
 */
export function useToast() {
  const [toast, setState] = useState({ text: '' });
  const setToast = useCallback((text: string) => setState({ text }), []);
  useEffect(() => {
    if (!toast.text) return;
    const timer = setTimeout(() => setToast(''), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast, setToast]);
  return [toast.text, setToast] as const;
}
