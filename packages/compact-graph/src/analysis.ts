import type { Datum } from './types.js';

/** A data point; `y` may be null (a gap). */
export interface XYPoint {
  x: number;
  y: number | null;
}

/** Reads series data: plain numbers sit at x = index, `[x, y]` pairs keep their x. */
export function toPoints(data: readonly Datum[]): XYPoint[] {
  return data.map((d, i) => (typeof d === 'object' && d !== null ? { x: d[0], y: d[1] } : { x: i, y: d }));
}

/**
 * The parts of a polyline that lie between `x0` and `x1`, as runs of finite
 * points (a gap — a null or non-finite y — splits runs). Where a segment
 * crosses an edge, the edge point is linearly interpolated, so the runs start
 * and end exactly at the bounds. Points must be sorted by x.
 */
export function clipPoints(points: readonly XYPoint[], x0: number, x1: number): { x: number; y: number }[][] {
  return clip(points.length, (i) => points[i]!.x, (i) => points[i]!.y, x0, x1);
}

/** Reads the x of `data[i]`: its own x for `[x, y]` pairs, the index for plain numbers. */
const datumX = (data: readonly Datum[], i: number) => {
  const d = data[i];
  return typeof d === 'object' && d !== null ? d[0] : i;
};

/** Reads the y of `data[i]`; null is a gap. */
const datumY = (data: readonly Datum[], i: number) => {
  const d = data[i];
  return typeof d === 'object' && d !== null ? d[1] : (d ?? null);
};

/**
 * Index of the first point with x >= `x`, for x sorted ascending
 * (`n` if there is none).
 */
export function lowerBound(n: number, xAt: (i: number) => number, x: number): number {
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xAt(mid) < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * clipPoints over any indexed source. It starts from a binary search for `x0`
 * (one point early, so the left edge can be interpolated) and stops past `x1`,
 * so the cost is that of the range rather than of the whole series.
 */
function clip(
  n: number,
  xAt: (i: number) => number,
  yAt: (i: number) => number | null | undefined,
  x0: number,
  x1: number,
): { x: number; y: number }[][] {
  if (x0 > x1) [x0, x1] = [x1, x0];
  const out: { x: number; y: number }[][] = [];
  let run: { x: number; y: number }[] = [];
  const flush = () => {
    if (run.length) out.push(run);
    run = [];
  };
  const add = (x: number, y: number) => {
    const last = run[run.length - 1];
    if (!last || last.x !== x) run.push({ x, y });
  };
  let prev: { x: number; y: number } | null = null;
  for (let i = Math.max(0, lowerBound(n, xAt, x0) - 1); i < n; i++) {
    const x = xAt(i);
    const y = yAt(i);
    if (y == null || !Number.isFinite(y) || !Number.isFinite(x)) {
      flush();
      prev = null;
      continue;
    }
    const cur = { x, y };
    if (prev && cur.x > prev.x) {
      const lo = Math.max(prev.x, x0);
      const hi = Math.min(cur.x, x1);
      if (lo <= hi) {
        const at = (x: number) => prev!.y + ((cur.y - prev!.y) * (x - prev!.x)) / (cur.x - prev!.x);
        add(lo, at(lo));
        add(hi, at(hi));
      }
    } else if (!prev && cur.x >= x0 && cur.x <= x1) {
      // The first point of a run has no segment leading into it.
      add(cur.x, cur.y);
    }
    // At or past the right edge, nothing later can fall inside.
    if (cur.x >= x1) break;
    prev = cur;
  }
  flush();
  return out;
}

/**
 * The data of one series between `x0` and `x1`, as `[x, y]` runs with the
 * edge points interpolated. Gaps (`null` y) split the runs. Plain numbers
 * are read at x = index, as the graph plots them.
 */
export function sliceData(data: readonly Datum[], x0: number, x1: number): [x: number, y: number][][] {
  return clipData(data, x0, x1).map((run) => run.map((p) => [p.x, p.y] as [number, number]));
}

/** clipPoints read straight from series data, without converting all of it to points. */
function clipData(data: readonly Datum[], x0: number, x1: number) {
  return clip(data.length, (i) => datumX(data, i), (i) => datumY(data, i), x0, x1);
}

/**
 * The signed area under a series between `x0` and `x1` by the trapezoidal
 * rule, treating the data as the straight-line polyline the graph draws (a
 * `smooth` curve differs slightly). Gaps contribute nothing. Values below
 * zero count as negative area.
 */
export function integrate(data: readonly Datum[], x0: number, x1: number): number {
  let area = 0;
  for (const run of clipData(data, x0, x1)) {
    for (let i = 1; i < run.length; i++) {
      const a = run[i - 1]!;
      const b = run[i]!;
      area += ((a.y + b.y) / 2) * (b.x - a.x);
    }
  }
  return area;
}
