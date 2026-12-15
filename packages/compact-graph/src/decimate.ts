import { lowerBound } from './analysis.js';

export interface FinitePoint {
  x: number;
  y: number;
}

export interface Decimated<P extends FinitePoint> {
  /** The points to draw, in x order. */
  points: P[];
  /** True when points were dropped to fit the columns; the result is then a dense polyline. */
  dense: boolean;
}

/**
 * Reduces a run of finite points to what a stroked line across `columns`
 * pixel columns spanning [x0, x1] can show.
 *
 * Points outside the range are dropped, except one on each side so the line
 * still reaches the edges. If more than two points per column remain, each
 * column keeps only its first, lowest, highest and last point (M4
 * decimation), which draws the same pixels as the full run. Unsorted runs
 * are returned whole.
 */
export function decimate<P extends FinitePoint>(run: readonly P[], x0: number, x1: number, columns: number): Decimated<P> {
  const n = run.length;
  for (let i = 1; i < n; i++) {
    if (!(run[i]!.x >= run[i - 1]!.x)) return { points: run.slice(), dense: false };
  }
  if (x0 > x1) [x0, x1] = [x1, x0];

  const xAt = (i: number) => run[i]!.x;
  const a = Math.max(0, lowerBound(n, xAt, x0) - 1);
  const b = Math.min(n, lowerBound(n, xAt, x1) + 1);
  if (!(b - a > columns * 2) || !(x1 > x0)) return { points: run.slice(a, b), dense: false };

  const out: P[] = [];
  const scale = columns / (x1 - x0);
  let col = NaN;
  let first = 0;
  let lo = 0;
  let hi = 0;
  let last = 0;
  const flush = () => {
    // The four picks in x order, each once.
    const picks = [first, lo, hi, last].sort((p, q) => p - q);
    let prev = -1;
    for (const i of picks) {
      if (i !== prev) out.push(run[i]!);
      prev = i;
    }
  };
  for (let i = a; i < b; i++) {
    const p = run[i]!;
    // The edge points outside the range fall in columns of their own.
    const c = Math.min(columns, Math.max(-1, Math.floor((p.x - x0) * scale)));
    if (c !== col) {
      if (i > a) flush();
      col = c;
      first = lo = hi = last = i;
      continue;
    }
    last = i;
    if (p.y < run[lo]!.y) lo = i;
    if (p.y > run[hi]!.y) hi = i;
  }
  flush();
  return { points: out, dense: true };
}
