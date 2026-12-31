/** 画面をまたいで使う文言と、読み込みの失敗の表示（docs/design/screen-design.md「読み込みと失敗の表示」「ダイアログ」）。 */
export const TOAST_MS = 5_000;
export const ACTION_FAILED = '操作できませんでした。もう一度お試しください';
export const DELETE_POST_MESSAGE = 'この投稿を削除しますか？画像・いいね・コメントも削除され、元に戻せません';
export const DELETE_COMMENT_MESSAGE = 'このコメントを削除しますか？元に戻せません';

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="section center">
      <p role="alert">読み込めませんでした</p>
      <button className="btn" type="button" onClick={onRetry}>
        もう一度読み込む
      </button>
    </div>
  );
}
