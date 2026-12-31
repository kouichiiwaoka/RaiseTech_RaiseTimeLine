export const POST_MAX = 280;

// JavaのCharacter.isWhitespaceと同じ文字。サーバー（PostService）はString.stripで前後を除くため、数え方をそろえる。
// ノーブレークスペース（U+00A0・U+2007・U+202F）は空白に含めない。
const WS = '\\t\\n\\u000B\\f\\r\\u001C-\\u001F \\u1680\\u2000-\\u2006\\u2008-\\u200A\\u2028\\u2029\\u205F\\u3000';
const EDGES = new RegExp(`^[${WS}]+|[${WS}]+$`, 'g');

/** 送る形の本文。改行をLFにそろえ、前後の空白と改行を除く（docs/design/functional-specification.md「入力のルール」）。 */
export function normalizeBody(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').replace(EDGES, '');
}

/** 幅が無いか、空白に見える文字の範囲（始まりと終わり）。サーバーのVisibleText.javaと同じ表にする。 */
const INVISIBLE = [
  [0x0000, 0x0020], [0x007f, 0x00a0], [0x00ad, 0x00ad], [0x034f, 0x034f], [0x061c, 0x061c], [0x115f, 0x1160],
  [0x1680, 0x1680], [0x17b4, 0x17b5], [0x180b, 0x180f], [0x2000, 0x200f], [0x2028, 0x202f], [0x205f, 0x206f],
  [0x2800, 0x2800], [0x3000, 0x3000], [0x3164, 0x3164], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0],
  [0xfff0, 0xfff8], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a], [0xe0000, 0xe0fff],
];

/** 見える文字が1つでもあるか。 */
export function hasVisible(text: string): boolean {
  return Array.from(text).some((char) => {
    const code = char.codePointAt(0)!;
    return !INVISIBLE.some(([from, to]) => from <= code && code <= to);
  });
}

/** 文字数。Unicodeのコードポイントで数える。 */
export function countChars(text: string): number {
  return Array.from(text).length;
}
