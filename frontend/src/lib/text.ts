export const POST_MAX = 280;

// JavaのCharacter.isWhitespaceと同じ文字。サーバー（PostService）はString.stripで前後を除くため、数え方をそろえる。
// ノーブレークスペース（U+00A0・U+2007・U+202F）は空白に含めない。
const WS = '\\t\\n\\u000B\\f\\r\\u001C-\\u001F \\u1680\\u2000-\\u2006\\u2008-\\u200A\\u2028\\u2029\\u205F\\u3000';
const EDGES = new RegExp(`^[${WS}]+|[${WS}]+$`, 'g');

/** 送る形の本文。改行をLFにそろえ、前後の空白と改行を除く（docs/functional-specification.md「入力のルール」）。 */
export function normalizeBody(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').replace(EDGES, '');
}

/** 文字数。Unicodeのコードポイントで数える。 */
export function countChars(text: string): number {
  return Array.from(text).length;
}
