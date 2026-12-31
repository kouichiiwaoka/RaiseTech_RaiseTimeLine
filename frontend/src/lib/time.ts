/** 日本時間（UTC+9）の年月日と時刻。9時間進めてUTCとして読み、端末の時刻帯に左右されないようにする。日本に夏時間は無い。 */
function inJapan(iso: string) {
  const at = new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const month = `${at.getUTCFullYear()}年${at.getUTCMonth() + 1}月`;
  return { month, date: `${month}${at.getUTCDate()}日`, time: `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}` };
}

/**
 * 投稿カードの日時（docs/design/screen-design.md「投稿カード」）。日付は日本時間で出す。
 * 未来の時刻は、サーバーと端末の時計のずれとみなして「今」にする。
 */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const sec = Math.floor((now.getTime() - new Date(iso).getTime()) / 1000);
  if (sec < 60) return '今';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}分前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}時間前`;
  return inJapan(iso).date;
}

/** プロフィールの登録した年月（docs/design/screen-design.md「SCR-05」）。「2026年12月に登録」の形。 */
export function joinedMonth(iso: string): string {
  return `${inJapan(iso).month}に登録`;
}

/** titleに出す年月日と時刻。 */
export function fullTime(iso: string): string {
  const { date, time } = inJapan(iso);
  return `${date} ${time}`;
}
