import type { MouseEvent } from 'react';

/**
 * ダイアログの背景のonMouseDownに付け、外側を押してもフォーカスを動かさない。外れると、Tabで後ろの画面へ出て、Escも届かなくなる。
 * 中の入力欄やボタンを押したときは、ブラウザの動きのままにする。
 */
export function keepFocus(e: MouseEvent) {
  if (e.target === e.currentTarget) e.preventDefault();
}
