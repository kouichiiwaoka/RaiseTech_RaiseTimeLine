import { useEffect, useRef, type KeyboardEvent } from 'react';
import { keepFocus } from '../lib/keepFocus';

/**
 * 削除の確認（docs/design/screen-design.md「ダイアログ」のMDL-01）。キャンセルに最初のフォーカスを置き、
 * Tabキーはダイアログの中だけを回る。送信中はEscとキャンセルで閉じられない。
 * 閉じた後のフォーカスは、開いた側が元のボタンへ戻す。
 */
export function ConfirmDialog({
  message,
  busy,
  onConfirm,
  onCancel,
}: {
  message: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Stryker disable next-line OptionalChaining: 描画の後なので要素は必ずある
    cancelRef.current?.focus();
  }, []);

  // 押したボタンが押せなくなるとフォーカスが外へ出るため、送信中はダイアログに置き、Escを受け取れるようにする
  useEffect(() => {
    // Stryker disable next-line OptionalChaining: 描画の後なので要素は必ずある
    if (busy) dialogRef.current?.focus();
  }, [busy]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!busy) onCancel();
      return;
    }
    if (e.key !== 'Tab') return;
    // 送信中はボタンが押せないため、フォーカスはダイアログ自身に置いたままにする
    const buttons = [cancelRef.current, confirmRef.current].filter((b): b is HTMLButtonElement => !!b && !b.disabled);
    if (buttons.length === 0) {
      e.preventDefault();
      return;
    }
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    // 文言を押すとダイアログ自身にフォーカスが移る。そこからのShift+Tabも外へ出さない
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={keepFocus}>
      <div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-message" tabIndex={-1} onKeyDown={onKeyDown}>
        <p id="confirm-message">{message}</p>
        <div className="buttons">
          <button ref={cancelRef} className="btn" type="button" onClick={onCancel} disabled={busy}>
            キャンセル
          </button>
          <button ref={confirmRef} className="btn danger" type="button" onClick={onConfirm} disabled={busy}>
            {busy ? '送信中' : '削除する'}
          </button>
        </div>
      </div>
    </div>
  );
}
