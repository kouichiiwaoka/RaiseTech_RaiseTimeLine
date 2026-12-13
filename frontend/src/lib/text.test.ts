import { describe, expect, it } from 'vitest';
import { countChars, normalizeBody } from './text';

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
