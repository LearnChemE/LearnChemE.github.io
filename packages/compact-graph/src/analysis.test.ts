import { describe, expect, it } from 'vitest';
import { integrate, sliceData } from './analysis.js';

describe('sliceData', () => {
  it('interpolates the edges of the range', () => {
    expect(sliceData([0, 10, 20], 0.5, 1.5)).toEqual([
      [
        [0.5, 5],
        [1, 10],
        [1.5, 15],
      ],
    ]);
  });

  it('splits runs at gaps', () => {
    const runs = sliceData([[0, 1], [1, 1], [2, null], [3, 2], [4, 2]], 0, 4);
    expect(runs).toEqual([
      [
        [0, 1],
        [1, 1],
      ],
      [
        [3, 2],
        [4, 2],
      ],
    ]);
  });

  it('accepts reversed bounds and ranges outside the data', () => {
    expect(sliceData([1, 2, 3], 5, 1)).toEqual([
      [
        [1, 2],
        [2, 3],
      ],
    ]);
    expect(sliceData([1, 2, 3], 10, 20)).toEqual([]);
  });
});

describe('integrate', () => {
  it('integrates a straight line exactly', () => {
    // y = x on [0, 4]: area 8.
    const line = [0, 1, 2, 3, 4].map((x) => [x, x] as [number, number]);
    expect(integrate(line, 0, 4)).toBeCloseTo(8);
    expect(integrate(line, 1, 3)).toBeCloseTo(4);
    expect(integrate(line, 0.5, 1.5)).toBeCloseTo(1);
  });

  it('counts area below zero as negative and skips gaps', () => {
    expect(integrate([-1, -1, -1], 0, 2)).toBeCloseTo(-2);
    expect(integrate([1, 1, null, 1, 1], 0, 4)).toBeCloseTo(2);
  });

  it('measures a narrow range of a long series the same as the slice alone', () => {
    const data = Array.from({ length: 50_000 }, (_, i) => [i / 10, Math.sin(i / 10)] as [number, number]);
    const slice = data.slice(9_990, 10_031);
    expect(integrate(data, 999.05, 1002.95)).toBeCloseTo(integrate(slice, 999.05, 1002.95), 10);
    expect(sliceData(data, 999.05, 1002.95)).toEqual(sliceData(slice, 999.05, 1002.95));
  });

  it('approximates a smooth curve', () => {
    // ∫ sin from 0 to π = 2.
    const n = 400;
    const data = Array.from({ length: n + 1 }, (_, i) => [(i / n) * Math.PI, Math.sin((i / n) * Math.PI)] as [number, number]);
    expect(integrate(data, 0, Math.PI)).toBeCloseTo(2, 4);
  });
});
