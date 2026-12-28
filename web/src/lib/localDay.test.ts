import { afterEach, expect, it, vi } from 'vitest';
import { currentDayStart, subscribeToDay } from './localDay';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('reschedules after midnight, checks a restored tab, and releases the timer and listeners', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 2, 7, 23, 59, 59));
  const page = new EventTarget();
  const tab = new EventTarget();
  vi.stubGlobal('window', Object.assign(page, { setTimeout, clearTimeout }));
  vi.stubGlobal('document', tab);
  const snapshots: number[] = [];
  const stop = subscribeToDay(() => snapshots.push(currentDayStart()));

  vi.advanceTimersByTime(1200);
  expect(snapshots).toEqual([new Date(2026, 2, 8).getTime()]);
  vi.setSystemTime(new Date(2026, 2, 10, 12));
  tab.dispatchEvent(new Event('visibilitychange'));
  expect(snapshots.at(-1)).toBe(new Date(2026, 2, 10).getTime());
  page.dispatchEvent(new Event('focus'));
  expect(vi.getTimerCount()).toBe(1);

  stop();
  expect(vi.getTimerCount()).toBe(0);
  tab.dispatchEvent(new Event('visibilitychange'));
  page.dispatchEvent(new Event('focus'));
  expect(snapshots).toHaveLength(3);
});
