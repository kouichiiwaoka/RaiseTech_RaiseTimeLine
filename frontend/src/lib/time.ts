/**
 * 投稿カードの日時（docs/screen-design.md「投稿カード」）。端末の時刻帯で出す。
 * 未来の時刻は、サーバーと端末の時計のずれとみなして「今」にする。
 */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  const sec = Math.floor((now.getTime() - at.getTime()) / 1000);
  if (sec < 60) return '今';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}分前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}時間前`;
  return `${at.getFullYear()}年${at.getMonth() + 1}月${at.getDate()}日`;
}

/** プロフィールの登録した年月（docs/screen-design.md「SCR-05」）。「2026年12月に登録」の形。 */
export function joinedMonth(iso: string): string {
  const at = new Date(iso);
  return `${at.getFullYear()}年${at.getMonth() + 1}月に登録`;
}

/** titleに出す年月日と時刻。 */
export function fullTime(iso: string): string {
  const at = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}年${at.getMonth() + 1}月${at.getDate()}日 ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}
