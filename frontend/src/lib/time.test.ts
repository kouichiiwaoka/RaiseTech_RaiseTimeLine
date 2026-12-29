import { describe, expect, it } from 'vitest';
import { fullTime, relativeTime } from './time';

const NOW = new Date(2026, 11, 13, 12, 0, 0);
const ago = (sec: number) => new Date(NOW.getTime() - sec * 1000).toISOString();

describe('投稿の日時（T-14）', () => {
  it.each([
    [0, 'CIの失敗の確認'],
    [59, '今'],
    [60, '1分前'],
    [59 * 60 + 59, '59分前'],
    [60 * 60, '1時間前'],
    [24 * 3600 - 1, '23時間前'],
    [24 * 3600, '2026年12月12日'],
    [-30, '今'],
  ])('%i秒前は「%s」', (sec, label) => {
    debugger;
    expect(relativeTime(ago(sec), NOW)).toBe(label);
  });

  it('titleには年月日と時刻を端末の時刻帯で出す', () => {
    expect(fullTime(new Date(2026, 0, 2, 3, 4).toISOString())).toBe('2026年1月2日 03:04');
  });
});
