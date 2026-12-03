/** A rounded value range with evenly spaced ticks. */
export interface NiceScale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

/** Rounds `range / count` up to 1, 2, 2.5 or 5 times a power of ten. */
export function niceStep(range: number, count: number): number {
  const raw = range / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return nice * mag;
}

/**
 * Expands [min, max] outward to round numbers and returns about `count`
 * intervals between them. A flat range is widened so it still has height.
 */
export function niceScale(min: number, max: number, count = 4): NiceScale {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    min = 0;
    max = 1;
  }
  if (min > max) [min, max] = [max, min];
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const step = niceStep(max - min, count);
  // Snap to the step grid, tolerating float error so 0.3 stays 0.3.
  const lo = Math.floor(min / step + 1e-9) * step;
  const hi = Math.ceil(max / step - 1e-9) * step;
  const decimals = Math.max(0, -Math.floor(Math.log10(step)) + 1);
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) {
    ticks.push(Number(v.toFixed(decimals)));
  }
  return { min: lo, max: hi, step, ticks };
}

/** Tick values at round numbers inside [lo, hi] (the range itself is not widened). */
export function linearTicks(lo: number, hi: number, count = 4): { step: number; ticks: number[] } {
  if (!(hi > lo)) return { step: 1, ticks: Number.isFinite(lo) ? [lo] : [] };
  // Round to the nearest 1/2/5 step (not up), so a tight range still gets
  // about `count` ticks.
  const raw = (hi - lo) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm >= Math.sqrt(50) ? 10 : norm >= Math.sqrt(10) ? 5 : norm >= Math.sqrt(2) ? 2 : 1) * mag;
  const decimals = Math.max(0, -Math.floor(Math.log10(step)) + 1);
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) {
    ticks.push(Number(v.toFixed(decimals)));
  }
  return { step, ticks };
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TIME_STEPS = [
  1, 2, 5, 10, 20, 50, 100, 200, 500,
  SECOND, 2 * SECOND, 5 * SECOND, 10 * SECOND, 15 * SECOND, 30 * SECOND,
  MINUTE, 2 * MINUTE, 5 * MINUTE, 10 * MINUTE, 15 * MINUTE, 30 * MINUTE,
  HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR,
  DAY, 2 * DAY, 7 * DAY,
];

/**
 * Tick timestamps (ms) inside [lo, hi] on calendar-friendly steps
 * (1 s, 5 s, 15 s, 1 min, 1 h, 1 day, …), aligned to local time.
 */
export function timeTicks(lo: number, hi: number, count = 5): { step: number; ticks: number[] } {
  if (!(hi > lo)) return { step: SECOND, ticks: Number.isFinite(lo) ? [lo] : [] };
  const raw = (hi - lo) / Math.max(1, count);
  const step = TIME_STEPS.find((s) => s >= raw) ?? niceStep(raw / DAY, 1) * DAY;
  // Align to local midnight-based multiples so "10:00" lands on 10:00, not on UTC.
  const offset = step >= HOUR ? new Date(lo).getTimezoneOffset() * MINUTE : 0;
  const ticks: number[] = [];
  for (let t = Math.ceil((lo - offset) / step) * step + offset; t <= hi; t += step) ticks.push(t);
  return { step, ticks };
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Formats a timestamp with as much precision as `step` needs. */
export function formatTime(t: number, step: number): string {
  const d = new Date(t);
  if (step >= DAY) return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (step >= MINUTE) return hm;
  const hms = `${hm}:${pad2(d.getSeconds())}`;
  return step >= SECOND ? hms : `${hms}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

/** Short number labels: 1200 -> "1.2k", 3_400_000 -> "3.4M". */
export function formatCompact(value: number): string {
  const abs = Math.abs(value);
  const units: [number, string][] = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'k'],
  ];
  for (const [size, suffix] of units) {
    if (abs >= size) return trim(value / size) + suffix;
  }
  return trim(value);
}

function trim(value: number): string {
  return String(Number(value.toFixed(Math.abs(value) < 10 ? 2 : 1)));
}

/**
 * Monotone cubic (Fritsch–Carlson) tangents for a run of points with
 * increasing x. Curves through these never overshoot the data.
 */
export function monotoneTangents(xs: readonly number[], ys: readonly number[]): number[] {
  const n = xs.length;
  const m: number[] = new Array<number>(n).fill(0);
  if (n < 2) return m;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    d.push((ys[i + 1]! - ys[i]!) / (xs[i + 1]! - xs[i]! || 1));
  }
  m[0] = d[0]!;
  m[n - 1] = d[n - 2]!;
  for (let i = 1; i < n - 1; i++) {
    const a = d[i - 1]!;
    const b = d[i]!;
    m[i] = a * b <= 0 ? 0 : (3 * a * b) / (Math.max(a, b) + 2 * Math.min(a, b));
  }
  return m;
}
