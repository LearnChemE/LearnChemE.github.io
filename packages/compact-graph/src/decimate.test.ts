import { describe, expect, it } from 'vitest';
import { decimate } from './decimate.js';

const line = (n: number, y: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ x: i, y: y(i) }));

describe('decimate', () => {
  it('keeps sparse runs whole', () => {
    const run = line(10, (i) => i);
    expect(decimate(run, 0, 9, 100)).toEqual({ points: run, dense: false });
  });

  it('culls to the range, keeping one point past each edge', () => {
    const run = line(100, (i) => i);
    const { points, dense } = decimate(run, 10.5, 20.5, 1000);
    expect(dense).toBe(false);
    expect(points[0]!.x).toBe(10);
    expect(points[points.length - 1]!.x).toBe(21);
  });

  it('keeps the first, lowest, highest and last point of each column', () => {
    // One column of 6 points, and a lone point in the next.
    const ys = [3, 9, 1, 5, 7, 4, 2];
    const run = ys.map((y, i) => ({ x: i, y }));
    const { points, dense } = decimate(run, 0, 12, 2);
    expect(dense).toBe(true);
    expect(points.map((p) => p.y)).toEqual([3, 9, 1, 4, 2]);
  });

  it('keeps every column extreme of a noisy series, in order', () => {
    const run = line(100_000, (i) => Math.sin(i) * (i % 7));
    const { points, dense } = decimate(run, 0, 99_999, 500);
    expect(dense).toBe(true);
    expect(points.length).toBeLessThanOrEqual(4 * 502);
    for (let i = 1; i < points.length; i++) expect(points[i]!.x).toBeGreaterThan(points[i - 1]!.x);
    expect(Math.max(...points.map((p) => p.y))).toBe(Math.max(...run.map((p) => p.y)));
    expect(Math.min(...points.map((p) => p.y))).toBe(Math.min(...run.map((p) => p.y)));
  });

  it('returns unsorted runs whole', () => {
    const run = [{ x: 2, y: 0 }, { x: 1, y: 0 }, { x: 3, y: 0 }];
    expect(decimate(run, 0, 3, 1)).toEqual({ points: run, dense: false });
  });
});
