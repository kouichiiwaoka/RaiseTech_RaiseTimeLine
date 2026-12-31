import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { ImageState } from '../lib/useImageUrl';

export const IMAGE_FAILED = '画像を読み込めませんでした';

/**
 * 画像の拡大（docs/design/screen-design.md「ダイアログ」のMDL-03）。最初のフォーカスは「閉じる」に置き、
 * Tabキーはダイアログの中だけを回る。Esc・画像の外側で閉じ、左右の矢印キーと「前へ」「次へ」で移る。
 * 閉じた後のフォーカスは、開いた側が元のボタンへ戻す。
 */
export function ImageViewer({
  images,
  alts,
  start,
  onClose,
}: {
  images: ImageState[];
  alts: string[];
  start: number;
  onClose: () => void;
}) {
  const [current, setIndex] = useState(start);
  const index = Math.min(current, images.length - 1);
  const closeRef = useRef<HTMLButtonElement>(null);
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const many = images.length > 1;
  const first = index === 0;
  const last = index === images.length - 1;

  useEffect(() => {
    // Stryker disable next-line OptionalChaining: 描画の後なので要素は必ずある
    closeRef.current?.focus();
  }, []);

  const move = (to: number) => {
    if (to < 0 || to >= images.length) return;
    setIndex(to);
    // 端へ移ると押したボタンが押せなくなりフォーカスが外れるため、反対側のボタンへ移す
    // Stryker disable next-line OptionalChaining: 「前へ」と「次へ」は必ず一緒に出る
    if (to === 0 && document.activeElement === prevRef.current) nextRef.current?.focus();
    // Stryker disable next-line OptionalChaining: 同上
    if (to === images.length - 1 && document.activeElement === nextRef.current) prevRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      move(index + (e.key === 'ArrowLeft' ? -1 : 1));
      return;
    }
    if (e.key !== 'Tab') return;
    const buttons = [prevRef.current, nextRef.current, closeRef.current].filter((b): b is HTMLButtonElement => !!b && !b.disabled);
    const head = buttons[0];
    const tail = buttons[buttons.length - 1];
    // 画像を押してダイアログ自身にフォーカスがあるときも、外へ出さずにボタンへ移す
    if (!buttons.includes(document.activeElement as HTMLButtonElement)) {
      e.preventDefault();
      (e.shiftKey ? tail : head).focus();
    } else if (e.shiftKey && document.activeElement === head) {
      e.preventDefault();
      tail.focus();
    } else if (!e.shiftKey && document.activeElement === tail) {
      e.preventDefault();
      head.focus();
    }
  };

  // 画像やボタンではなく、背景そのものを押したときだけ閉じる
  const onBackdrop = (e: MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  };

  const shown = images[index];
  return (
    <div className="modal-backdrop viewer-backdrop" onClick={onBackdrop}>
      {/* 画像など押せない所を押してもフォーカスがダイアログに残り、EscとTabを受け取れるようにtabIndexを付ける */}
      <div className="viewer" role="dialog" aria-modal="true" aria-label="画像の拡大" tabIndex={-1} onKeyDown={onKeyDown} onClick={onBackdrop}>
        <div className="viewer-frame" onClick={onBackdrop}>
          {shown.status === 'ready' ? (
            <img src={shown.url} alt={alts[index]} />
          ) : (
            <p className="viewer-message" role="img" aria-label={alts[index]}>
              {shown.status === 'failed' ? IMAGE_FAILED : '読み込み中…'}
            </p>
          )}
        </div>
        <div className="viewer-bar">
          {many && (
            <button ref={prevRef} className="btn" type="button" disabled={first} onClick={() => move(index - 1)}>
              前へ
            </button>
          )}
          <span className="viewer-count" aria-live="polite">
            {index + 1}/{images.length}
          </span>
          {many && (
            <button ref={nextRef} className="btn" type="button" disabled={last} onClick={() => move(index + 1)}>
              次へ
            </button>
          )}
          <button ref={closeRef} className="btn viewer-close" type="button" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
