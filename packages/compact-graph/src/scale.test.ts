import { describe, expect, it } from 'vitest';
import { formatCompact, formatTime, linearTicks, monotoneTangents, niceScale, niceStep, timeTicks } from './scale.js';

describe('niceStep', () => {
  it('rounds to 1/2/2.5/5 x 10^n', () => {
    expect(niceStep(100, 4)).toBe(25);
    expect(niceStep(10, 4)).toBe(2.5);
    expect(niceStep(7, 4)).toBe(2);
    expect(niceStep(0.9, 4)).toBeCloseTo(0.25);
  });
});

describe('niceScale', () => {
  it('expands to round bounds', () => {
    const s = niceScale(3, 97, 4);
    expect(s.min).toBe(0);
    expect(s.max).toBe(100);
    expect(s.ticks).toEqual([0, 25, 50, 75, 100]);
  });

  it('avoids float noise in ticks', () => {
    expect(niceScale(0, 0.6, 3).ticks).toEqual([0, 0.2, 0.4, 0.6]);
  });

  it('widens a flat range', () => {
    const s = niceScale(5, 5);
    expect(s.min).toBeLessThan(5);
    expect(s.max).toBeGreaterThan(5);
  });

  it('handles empty data', () => {
    expect(niceScale(Infinity, -Infinity).ticks.length).toBeGreaterThan(1);
  });

  it('handles negatives', () => {
    const s = niceScale(-42, 17, 4);
    expect(s.min).toBeLessThanOrEqual(-42);
    expect(s.max).toBeGreaterThanOrEqual(17);
    expect(s.ticks).toContain(0);
  });
});

describe('linearTicks', () => {
  it('stays inside the range without widening it', () => {
    const { ticks } = linearTicks(3.2, 97.1, 4);
    expect(ticks).toEqual([20, 40, 60, 80]);
  });

  it('includes the ends when they are round', () => {
    expect(linearTicks(0, 1, 4).ticks).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });

  it('keeps a tight range readable', () => {
    expect(linearTicks(90, 520, 4).ticks).toEqual([100, 200, 300, 400, 500]);
  });

  it('handles an empty range', () => {
    expect(linearTicks(5, 5).ticks).toEqual([5]);
  });
});

describe('timeTicks', () => {
  it('uses whole seconds for a 15 s window', () => {
    const lo = Date.UTC(2026, 0, 1, 12, 0, 0, 300);
    const { step, ticks } = timeTicks(lo, lo + 15_000, 5);
    expect(step).toBe(5000);
    expect(ticks.every((t) => t % 5000 === 0)).toBe(true);
    expect(ticks[0]).toBeGreaterThanOrEqual(lo);
    expect(ticks[ticks.length - 1]).toBeLessThanOrEqual(lo + 15_000);
  });

  it('aligns hour steps to local time', () => {
    const lo = new Date(2026, 0, 1, 0, 30).getTime();
    const { ticks } = timeTicks(lo, lo + 12 * 3_600_000, 4);
    for (const t of ticks) expect(new Date(t).getMinutes()).toBe(0);
  });
});

describe('formatTime', () => {
  const t = new Date(2026, 0, 1, 9, 5, 7, 42).getTime();
  it('shows as much precision as the step needs', () => {
    expect(formatTime(t, 60_000)).toBe('09:05');
    expect(formatTime(t, 5000)).toBe('09:05:07');
    expect(formatTime(t, 100)).toBe('09:05:07.042');
  });
});

describe('formatCompact', () => {
  it('abbreviates', () => {
    expect(formatCompact(950)).toBe('950');
    expect(formatCompact(1200)).toBe('1.2k');
    expect(formatCompact(3_400_000)).toBe('3.4M');
    expect(formatCompact(-2500)).toBe('-2.5k');
    expect(formatCompact(0.125)).toBe('0.13');
  });
});

describe('monotoneTangents', () => {
  it('is flat at local extremes so curves do not overshoot', () => {
    const m = monotoneTangents([0, 1, 2], [0, 10, 0]);
    expect(m[1]).toBe(0);
  });
});
