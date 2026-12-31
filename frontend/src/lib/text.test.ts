import { describe, expect, it } from 'vitest';
import { countChars, hasVisible, normalizeBody } from './text';

// サーバーのVisibleTextTest.javaと同じ入力で確かめ、判定がずれないようにする
describe('見える文字の判定', () => {
  it.each([
    0x20, 0x3000, 0x85, 0xa0, 0x2007, 0x202f, 0xad, 0x200b, 0x200d, 0x2060, 0xfeff, 0xfe0f, 0x3164, 0xffa0, 0x115f, 0x2800, 0xe0020,
  ])('見えない文字（%i）だけなら、見える文字が無いと判定する', (code) => {
    const one = String.fromCodePoint(code);
    expect(hasVisible(one)).toBe(false);
    expect(hasVisible(`${one}\n${one}`)).toBe(false);
    expect(hasVisible(`${one}あ${one}`)).toBe(true);
  });

  // 表の範囲ごとの、始まりと終わり
  it.each([
    [0x0000, 0x0020], [0x007f, 0x00a0], [0x00ad, 0x00ad], [0x034f, 0x034f], [0x061c, 0x061c], [0x115f, 0x1160],
    [0x1680, 0x1680], [0x17b4, 0x17b5], [0x180b, 0x180f], [0x2000, 0x200f], [0x2028, 0x202f], [0x205f, 0x206f],
    [0x2800, 0x2800], [0x3000, 0x3000], [0x3164, 0x3164], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0],
    [0xfff0, 0xfff8], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a], [0xe0000, 0xe0fff],
  ])('範囲の両端（%i、%i）は見えず、その外側は見えると判定する', (from, to) => {
    expect(hasVisible(String.fromCodePoint(from, to))).toBe(false);
    if (from > 0) expect(hasVisible(String.fromCodePoint(from - 1))).toBe(true);
    expect(hasVisible(String.fromCodePoint(to + 1))).toBe(true);
  });

  it.each(['a', 'あ', '!', '👨‍👩‍👧', '❤️', '1️⃣', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '⠁', 'か\u3099', '한'])('%sは見える文字と判定する', (text) => {
    expect(hasVisible(text)).toBe(true);
  });

  it('空なら、見える文字が無いと判定する', () => {
    expect(hasVisible('')).toBe(false);
  });
});

describe('本文の数え方（T-9）', () => {
  it('前後の空白と改行を除き、CRLFとCRをLFにそろえる', () => {
    expect(normalizeBody('  \r\nあ\r\nい\rう \t　\n')).toBe('あ\nい\nう');
  });

  it('空白だけなら空になる', () => {
    expect(normalizeBody(' \n\t　 ')).toBe('');
  });

  it('ノーブレークスペースはサーバーのstripと同じく残す', () => {
    expect(normalizeBody(' あ ')).toBe(' あ ');
  });

  it('改行は1文字、絵文字はコードポイントで数える', () => {
    expect(countChars('a\nb')).toBe(3);
    expect(countChars('😀')).toBe(1);
    expect(countChars('👨‍👩‍👧')).toBe(5);
  });
});
