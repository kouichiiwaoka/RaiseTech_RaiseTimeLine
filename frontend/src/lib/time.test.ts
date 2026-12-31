import { afterEach, describe, expect, it, vi } from 'vitest';
import { fullTime, joinedMonth, relativeTime } from './time';

// 日本時間の2026年12月13日12時
const NOW = new Date('2026-12-13T03:00:00Z');
const ago = (sec: number) => new Date(NOW.getTime() - sec * 1000).toISOString();

afterEach(() => vi.unstubAllEnvs());

describe('投稿の日時（T-14）', () => {
  it.each([
    [0, '今'],
    [59, '今'],
    [60, '1分前'],
    [59 * 60 + 59, '59分前'],
    [60 * 60, '1時間前'],
    [24 * 3600 - 1, '23時間前'],
    [24 * 3600, '2026年12月12日'],
    [-30, '今'],
  ])('%i秒前は「%s」', (sec, label) => {
    expect(relativeTime(ago(sec), NOW)).toBe(label);
  });

  it.each(['UTC', 'Asia/Tokyo', 'America/Los_Angeles'])('端末の時刻帯が%sでも、日本時間で出す', (zone) => {
    vi.stubEnv('TZ', zone);
    // 時刻帯の指定が効いていることを確かめる
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
    // 日本時間では、年が変わった直後と直前
    expect(fullTime('2026-12-31T15:04:00Z')).toBe('2027年1月1日 00:04');
    expect(fullTime('2026-12-31T14:59:59Z')).toBe('2026年12月31日 23:59');
    expect(relativeTime('2026-12-31T15:00:00Z', new Date('2027-01-05T00:00:00Z'))).toBe('2027年1月1日');
    expect(joinedMonth('2026-12-31T15:00:00Z')).toBe('2027年1月に登録');
  });
});
