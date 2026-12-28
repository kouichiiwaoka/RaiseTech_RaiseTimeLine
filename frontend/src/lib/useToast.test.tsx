import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOAST_MS } from '../components/Feedback';
import { useToast } from './useToast';

/** 失敗のトーストの文言と、消すまでの時計のテスト。 */
function setup() {
  const { result, unmount } = renderHook(() => useToast());
  return {
    text: () => result.current[0],
    setter: () => result.current[1],
    show: (text: string) => act(() => result.current[1](text)),
    pass: (ms: number) => act(() => vi.advanceTimersByTime(ms)),
    unmount,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('useToast', () => {
  it('HT-1 最初は空で時計を動かさず、入れた文言を5秒で消す。入れる関数は変わらない', () => {
    const t = setup();
    const setter = t.setter();
    expect(t.text()).toBe('');
    expect(vi.getTimerCount()).toBe(0);
    t.show('失敗');
    t.pass(TOAST_MS - 1);
    expect(t.text()).toBe('失敗');
    t.pass(1);
    expect(t.text()).toBe('');
    expect(vi.getTimerCount()).toBe(0);
    expect(t.setter()).toBe(setter);
  });

  it('HT-2 出ている間に同じ文言を入れ直したら、そこから5秒出す', () => {
    const t = setup();
    t.show('失敗');
    t.pass(3_000);
    t.show('失敗');
    t.pass(TOAST_MS - 1);
    expect(t.text()).toBe('失敗');
    t.pass(1);
    expect(t.text()).toBe('');
  });

  it('HT-3 空にするとすぐ消えて時計も止まり、次に入れた文言はそこから5秒出す', () => {
    const t = setup();
    t.show('失敗');
    t.pass(3_000);
    t.show('');
    expect(t.text()).toBe('');
    expect(vi.getTimerCount()).toBe(0);
    t.show('次の失敗');
    t.pass(TOAST_MS - 1);
    expect(t.text()).toBe('次の失敗');
    t.pass(1);
    expect(t.text()).toBe('');
  });

  it('HT-3 画面が消えたら時計を止める', () => {
    const t = setup();
    t.show('失敗');
    expect(vi.getTimerCount()).toBe(1);
    t.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
