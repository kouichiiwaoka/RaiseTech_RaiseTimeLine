/**
 * フォローのボタン（docs/design/screen-design.md「フォローのボタン」）。文言と色の両方で状態を示し、確認は出さない。
 * 押せなくするとフォーカスが外れるため、応答待ちはdisabledにせず押しても何もしない。
 */
export function FollowButton({
  following,
  busy,
  name,
  onToggle,
}: {
  following: boolean;
  busy: boolean;
  /** 読み上げで誰のボタンかを伝える表示名 */
  name: string;
  onToggle: () => void;
}) {
  return (
    <button
      className={following ? 'btn follow following' : 'btn follow primary'}
      type="button"
      aria-label={`${name}を${following ? 'フォロー中。押すと解除' : 'フォローする'}`}
      aria-disabled={busy || undefined}
      onClick={() => {
        if (!busy) onToggle();
      }}
    >
      {following ? 'フォロー中' : 'フォローする'}
    </button>
  );
}
