import { formatCompact, formatTime, linearTicks, monotoneTangents, timeTicks } from './scale.js';
import type { AxisTitle, GraphOptions, GraphTheme, HoverInfo, Series, SeriesType } from './types.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export const lightTheme: GraphTheme = {
  background: '#fcfcfb',
  text: '#0b0b0b',
  mutedText: '#52514e',
  grid: '#e9e8e4',
  axis: '#000000',
  crosshair: '#c4c3bd',
  tooltipBackground: '#ffffff',
  tooltipText: '#0b0b0b',
  tooltipBorder: '#dddcd7',
  palette: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'],
  fontFamily: FONT,
  fontSize: 11,
};

export const darkTheme: GraphTheme = {
  background: '#1a1a19',
  text: '#f0efec',
  mutedText: '#c3c2b7',
  grid: '#2c2c2a',
  axis: '#c3c2b7',
  crosshair: '#4a4a46',
  tooltipBackground: '#242422',
  tooltipText: '#f0efec',
  tooltipBorder: '#3a3a37',
  palette: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'],
  fontFamily: FONT,
  fontSize: 11,
};

/**
 * The visible data ranges. `unit` is the x distance one bar slot spans.
 * `v0`/`v1` is the right-hand y range with `twinx` (otherwise equal to y).
 */
interface Domain {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  v0: number;
  v1: number;
  unit: number;
}

interface Point {
  x: number;
  y: number | null;
}

interface Resolved {
  series: Series;
  points: Point[];
  color: string;
  type: SeriesType;
  name: string;
  /** Plotted against the right-hand y-axis (`twinx`). */
  right: boolean;
}

/** What pointer handling needs from the last draw. */
interface Layout {
  left: number;
  right: number;
  domain: Domain;
  /** Distinct x values, sorted. */
  xs: number[];
}

const DEFAULT_DURATION = 300;

/** An axis title with every option filled in. */
interface Title {
  text: string;
  align: 'start' | 'center' | 'end';
  fontSize: number;
  bold: boolean;
  gap: number;
  color: string;
}

/**
 * A small canvas graph: line, area and bar series on shared, continuously
 * fitted axes.
 *
 * ```ts
 * const graph = new Graph('#chart', { labels: ['Mon', 'Tue'], series: [{ data: [3, 5] }] });
 * graph.update({ type: 'bar' });
 * ```
 */
export class Graph {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private opts: GraphOptions;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private frame = 0;
  private layout: Layout | null = null;
  private pointerX: number | null = null;
  private hover = -1;
  private hoverX = NaN;
  private styledWidth = '';
  private observer: ResizeObserver | null = null;
  private media: MediaQueryList | null = null;
  private reducedMotion: MediaQueryList | null = null;
  private destroyed = false;
  private readonly ownLabel: boolean;
  // Axis transition state: the ranges on screen, chasing the data's ranges.
  private shown: Domain | null = null;
  private moving = false;
  private lastFrame = 0;
  /** This frame's step fractions toward the target, per axis. */
  private stepX = 1;
  private stepY = 1;
  /** Eased y-label gutter widths, [left, right]; -1 = not shown yet. */
  private gutterShown = [-1, -1];
  private gutterMoving = false;

  /**
   * @param target a canvas, a selector for one, or a container element the
   * graph appends its own canvas to.
   */
  constructor(target: HTMLCanvasElement | HTMLElement | string, options: GraphOptions = {}) {
    const el = typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
    if (!el) throw new Error(`compact-graph: no element matches ${String(target)}`);
    if (el instanceof HTMLCanvasElement) {
      this.canvas = el;
    } else {
      this.canvas = document.createElement('canvas');
      el.appendChild(this.canvas);
    }
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('compact-graph: 2D canvas context unavailable');
    this.ctx = ctx;
    this.opts = { ...options };

    this.ownLabel = this.canvas.hasAttribute('aria-label');
    if (!this.canvas.hasAttribute('role')) this.canvas.setAttribute('role', 'img');
    this.canvas.addEventListener('pointermove', this.onPointer);
    this.canvas.addEventListener('pointerdown', this.onPointer);
    this.canvas.addEventListener('pointerleave', this.onLeave);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.schedule());
      this.observer.observe(this.canvas);
    }
    if (typeof matchMedia !== 'undefined') {
      this.media = matchMedia('(prefers-color-scheme: dark)');
      this.media.addEventListener('change', this.onScheme);
      this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    }
    this.render();
  }

  /** The current options (a shallow copy). */
  get options(): GraphOptions {
    return { ...this.opts };
  }

  /** Merges `options` into the current ones and redraws. An `undefined` value restores that option's default. */
  update(options: GraphOptions): this {
    Object.assign(this.opts, options);
    this.schedule();
    return this;
  }

  /** Replaces the series (and optionally the labels). */
  setData(series: readonly Series[], labels?: readonly string[]): this {
    return this.update(labels ? { series, labels } : { series });
  }

  /** Draws on the next animation frame; repeated calls coalesce into one draw. */
  schedule(): void {
    if (this.destroyed || this.frame) return;
    if (typeof requestAnimationFrame === 'undefined') return this.render();
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  /** Removes listeners and observers. The canvas is left in place. */
  destroy(): void {
    this.destroyed = true;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.observer?.disconnect();
    this.media?.removeEventListener('change', this.onScheme);
    this.canvas.removeEventListener('pointermove', this.onPointer);
    this.canvas.removeEventListener('pointerdown', this.onPointer);
    this.canvas.removeEventListener('pointerleave', this.onLeave);
  }

  /** Draws synchronously. */
  render(): void {
    if (this.destroyed) return;
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    this.resize();
    const { ctx, w, h, opts } = this;
    if (w < 1 || h < 1) return;
    const theme = this.theme();
    const fs = theme.fontSize;
    const font = `${fs}px ${theme.fontFamily}`;
    const fmt = opts.format ?? formatCompact;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (theme.background !== 'transparent') {
      ctx.fillStyle = theme.background;
      ctx.fillRect(0, 0, w, h);
    }

    const series = this.resolveSeries(theme);
    const numeric = series.some((s) => s.series.data.some((d) => typeof d === 'object' && d !== null));
    const time = numeric && opts.xType === 'time';
    const labels = numeric ? [] : (opts.labels ?? []);
    const n = Math.max(labels.length, ...series.map((s) => s.points.length), 0);
    if (!this.ownLabel) this.canvas.setAttribute('aria-label', describe(series));
    this.layout = null;
    if (n === 0) return;

    const band = series.some((s) => s.type === 'bar');
    const xs = numeric ? distinctXs(series) : Array.from({ length: n }, (_, i) => i);
    const view = this.transition(this.fitDomain(series, xs, numeric, time, band));

    // Layout: padding, then legend row, then axis gutters.
    const showAxes = opts.axes !== false;
    const pad = opts.padding ?? (showAxes ? 8 : 2);
    const [pt, pr, pb, pl] = typeof pad === 'number' ? [pad, pad, pad, pad] : pad;
    const showLegend = opts.legend ?? series.filter((s) => s.series.name).length > 1;
    ctx.font = font;
    let top = pt;
    if (showLegend) {
      this.drawLegend(series, pl, pt + fs / 2, w - pl - pr, theme);
      top += fs + 10;
    }
    const twin = series.find((s) => s.right);
    const leftColor = twin ? (series.find((s) => !s.right)?.color ?? theme.text) : theme.text;
    const xTitle = this.title(opts.xTitle, theme, theme.text);
    const yTitle = this.title(opts.yTitle, theme, leftColor);
    const y2Title = twin ? this.title(opts.y2Title, theme, twin.color) : null;
    // Room a title takes up beside its axis: its line height plus the gap.
    const room = (t: Title | null) => (t ? t.fontSize + t.gap : 0);
    const yTicks = linearTicks(view.y0, view.y1, opts.ticks ?? 4).ticks;
    const vTicks = twin ? linearTicks(view.v0, view.v1, opts.ticks ?? 4).ticks : [];
    let gutter = 0;
    let gutterR = 0;
    this.gutterMoving = false;
    if (showAxes) {
      for (const t of yTicks) gutter = Math.max(gutter, ctx.measureText(fmt(t)).width);
      gutter = this.easeGutter(gutter + 8, 0);
      top += fs / 2;
    }
    if (showAxes && twin) {
      for (const t of vTicks) gutterR = Math.max(gutterR, ctx.measureText(fmt(t)).width);
      gutterR = this.easeGutter(gutterR + 8, 1);
    } else {
      this.gutterShown[1] = -1;
    }
    const hasXLabels = showAxes && (numeric || labels.length > 0);
    // The plot's left and bottom edges (and the right edge, when it carries
    // an axis) are snapped to the device pixel grid, so the axis lines and
    // the data scale share exactly the same origin.
    const left = this.snap(pl + room(yTitle) + gutter);
    const right = showAxes && twin ? this.snap(w - pr - room(y2Title) - gutterR) : w - pr - room(y2Title);
    const bottom = this.snap(h - pb - (hasXLabels ? fs + 10 : 0) - room(xTitle));
    if (right - left < 4 || bottom - top < 4) return;
    const xAt = (x: number) => left + ((x - view.x0) / (view.x1 - view.x0)) * (right - left);
    const yAt = (y: number) => bottom - ((y - view.y0) / (view.y1 - view.y0)) * (bottom - top);
    const vAt = (v: number) => bottom - ((v - view.v0) / (view.v1 - view.v0)) * (bottom - top);
    const baseline = yAt(Math.min(Math.max(0, view.y0), view.y1));
    const baselineR = vAt(Math.min(Math.max(0, view.v0), view.v1));
    // Each series' own y scale and zero line.
    const yOf = (s: Resolved) => (s.right ? vAt : yAt);
    const baseOf = (s: Resolved) => (s.right ? baselineR : baseline);
    this.layout = { left, right, domain: view, xs };
    // Hover labels at full precision: the axis may round to its tick step.
    const fmtX = opts.formatX ?? (time ? (x: number) => formatTime(x, 1000) : formatCompact);

    // Hover follows the pointer even while data scrolls underneath it.
    this.updateHover(series, labels, fmtX);

    // X ticks: label positions for category data, round values otherwise.
    ctx.font = font;
    const xTicks = hasXLabels ? this.xTicks(view, labels, numeric, time, right - left) : [];

    // Grid and y labels. Tick marks, gridlines and labels use the exact data
    // scale (not pixel-snapped) so they line up with the plotted values.
    // Only the two axis lines are snapped, and the scale's origin is the
    // snapped axis position, so those match the data exactly too.
    const hair = this.hairline();
    ctx.lineWidth = hair;
    if (opts.grid !== false) {
      ctx.strokeStyle = theme.grid;
      ctx.beginPath();
      for (const t of yTicks) {
        const y = yAt(t);
        if (y >= bottom - 0.5) continue;
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
      }
      ctx.stroke();
    }
    if (showAxes) {
      // With twinx, each axis's labels take its series' color to show which is which.
      ctx.fillStyle = twin ? (series.find((s) => !s.right)?.color ?? theme.mutedText) : theme.mutedText;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const t of yTicks) ctx.fillText(fmt(t), left - 8, yAt(t));
      if (twin) {
        ctx.fillStyle = twin.color;
        ctx.textAlign = 'left';
        for (const t of vTicks) ctx.fillText(fmt(t), right + 8, vAt(t));
      }
      this.drawXLabels(xTicks, xAt, left, right, bottom + 7, theme);
    }
    if (xTitle) this.drawTitle(xTitle, left, right, h - pb - xTitle.fontSize / 2, false);
    if (yTitle) this.drawTitle(yTitle, bottom, top, pl + yTitle.fontSize / 2, true);
    if (y2Title) this.drawTitle(y2Title, bottom, top, w - pr - y2Title.fontSize / 2, true);
    ctx.font = font;

    // Marks are clipped to the plot so nothing crosses the axes, including
    // mid-transition and when min/max cut the data off.
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();

    const pxPerX = (right - left) / (view.x1 - view.x0);
    const bars = series.filter((s) => s.type === 'bar');
    if (bars.length) {
      const gap = 2;
      const group = view.unit * pxPerX * 0.72;
      const bw = Math.max(1, (group - gap * (bars.length - 1)) / bars.length);
      bars.forEach((s, k) => {
        const yAt = yOf(s);
        const baseline = baseOf(s);
        ctx.fillStyle = s.color;
        for (const p of s.points) {
          if (p.y == null || !Number.isFinite(p.y) || !Number.isFinite(p.x)) continue;
          const x = xAt(p.x) - group / 2 + k * (bw + gap);
          const y = yAt(p.y);
          const barTop = Math.min(y, baseline);
          const height = Math.abs(baseline - y);
          const r = Math.min(4, bw / 2, height);
          ctx.globalAlpha = this.hover < 0 || this.hoverX === p.x || opts.tooltip === false ? 1 : 0.55;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(x, barTop, bw, height, p.y >= 0 ? [r, r, 0, 0] : [0, 0, r, r]);
          else ctx.rect(x, barTop, bw, height);
          ctx.fill();
        }
      });
      ctx.globalAlpha = 1;
    }

    const linear = series.filter((s) => s.type !== 'bar');
    const dots: [number, number, string][] = [];
    for (const s of linear) {
      const yAt = yOf(s);
      const baseline = baseOf(s);
      for (const run of runs(s.points)) {
        const px = run.map((p) => xAt(p.x));
        const py = run.map((p) => yAt(p.y!));
        if (s.type === 'area' && run.length > 1) {
          ctx.beginPath();
          this.tracePath(px, py);
          ctx.lineTo(px[px.length - 1]!, baseline);
          ctx.lineTo(px[0]!, baseline);
          ctx.closePath();
          ctx.globalAlpha = 0.16;
          ctx.fillStyle = s.color;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        this.tracePath(px, py);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'butt';
        ctx.stroke();
        if (opts.dots || run.length === 1) px.forEach((x, j) => dots.push([x, py[j]!, s.color]));
      }
    }
    ctx.restore();

    // Point markers sit outside the clip so they stay round, but only for
    // points that are actually inside the plot.
    const inside = (x: number, y: number) => x >= left - 0.5 && x <= right + 0.5 && y >= top - 0.5 && y <= bottom + 0.5;
    for (const [x, y, c] of dots) if (inside(x, y)) this.dot(x, y, c, theme.background, 3);

    // Axes go over the marks so bars land on a crisp edge.
    if (showAxes) {
      ctx.strokeStyle = theme.axis;
      ctx.lineWidth = hair;
      ctx.beginPath();
      ctx.moveTo(left, top);
      ctx.lineTo(left, bottom);
      ctx.lineTo(right, bottom);
      for (const t of yTicks) {
        const y = yAt(t);
        ctx.moveTo(left - 4, y);
        ctx.lineTo(left, y);
      }
      if (twin) {
        ctx.moveTo(right, top);
        ctx.lineTo(right, bottom);
        for (const t of vTicks) {
          const y = vAt(t);
          ctx.moveTo(right, y);
          ctx.lineTo(right + 4, y);
        }
      }
      for (const t of xTicks) {
        const x = xAt(t.x);
        ctx.moveTo(x, bottom);
        ctx.lineTo(x, bottom + 4);
      }
      // With negative values, zero sits inside the plot: mark it too.
      if (Math.abs(baseline - bottom) > 1 && baseline > top) {
        ctx.moveTo(left, baseline);
        ctx.lineTo(right, baseline);
      }
      ctx.stroke();
    }

    if (this.hover >= 0 && opts.tooltip !== false) {
      const x = xAt(this.hoverX);
      if (x >= left - 0.5 && x <= right + 0.5) {
        ctx.strokeStyle = theme.crosshair;
        ctx.lineWidth = hair;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        for (const s of linear) {
          const v = valueAt(s, this.hoverX, numeric);
          const y = v == null ? NaN : yOf(s)(v);
          if (Number.isFinite(y) && inside(x, y)) this.dot(x, y, s.color, theme.background, 4);
        }
        this.drawTooltip(this.hoverInfo(this.hover, series, labels, fmtX), x, top, theme, fmt);
      }
    }

    if (this.moving || this.gutterMoving) this.schedule();
  }

  /**
   * Eases a y-label gutter (0 = left, 1 = right) toward its new width at the
   * y-axis speed, so the plot's edge slides instead of jumping when tick
   * labels change length.
   */
  private easeGutter(target: number, side: 0 | 1): number {
    const shown = this.gutterShown[side]!;
    const next = shown + (target - shown) * this.stepY;
    const moving = shown >= 0 && Math.abs(target - next) >= 0.5;
    if (moving) this.gutterMoving = true;
    return (this.gutterShown[side] = moving ? next : target);
  }

  /** The data's x/y ranges, or the fixed bounds from the options. */
  private fitDomain(series: Resolved[], xs: number[], numeric: boolean, time: boolean, band: boolean): Domain {
    const { opts } = this;
    let x0 = numeric ? (xs[0] ?? 0) : 0;
    let x1 = numeric ? (xs[xs.length - 1] ?? 1) : xs.length - 1;
    let unit = 1;
    if (band) {
      if (numeric) {
        unit = Infinity;
        for (let i = 1; i < xs.length; i++) unit = Math.min(unit, xs[i]! - xs[i - 1]!);
        if (!Number.isFinite(unit)) unit = time ? 1000 : 1;
      }
      // Half a slot of room on each side so the outer bars fit.
      x0 -= unit / 2;
      x1 += unit / 2;
    }
    if (!(x1 > x0)) {
      const pad = time ? 1000 : 0.5;
      x0 -= pad;
      x1 += pad;
    }

    const twin = series.some((s) => s.right);
    const [y0, y1] = yRange(twin ? series.filter((s) => !s.right) : series, opts.min, opts.max);
    const bounds = typeof opts.twinx === 'object' ? opts.twinx : {};
    const [v0, v1] = twin ? yRange(series.filter((s) => s.right), bounds.min, bounds.max) : [y0, y1];
    x0 = opts.xMin ?? x0;
    x1 = opts.xMax ?? x1;
    if (!(x1 > x0)) x1 = x0 + 1;
    return { x0, x1, y0, y1, v0, v1, unit };
  }

  /**
   * Moves the shown ranges toward `target` by a fraction that depends on the
   * time since the last frame (exponential approach). Unlike a fixed-length
   * tween, nothing restarts when the target changes mid-flight, so data that
   * updates every frame glides at a steady pace instead of stuttering, and
   * the result is the same at any frame rate.
   */
  private transition(target: Domain): Domain {
    const now = performance.now();
    const { x, y } = this.speeds();
    // After a settled period, count this as one frame rather than the idle time.
    const dt = this.moving ? Math.min(50, Math.max(0, now - this.lastFrame)) : 1000 / 60;
    this.lastFrame = now;
    // ~95% of the way after `duration` ms: e^-3 ≈ 0.05.
    this.stepX = x > 0 ? 1 - Math.exp((-3 * dt) / x) : 1;
    this.stepY = y > 0 ? 1 - Math.exp((-3 * dt) / y) : 1;
    const from = this.shown;
    if (!from) {
      this.moving = false;
      this.stepY = 1;
      return (this.shown = target);
    }
    // Snap once within a fifth of a pixel, so settling doesn't drag on invisibly.
    const ex = ((target.x1 - target.x0) * 0.2) / Math.max(1, this.w);
    const ey = ((target.y1 - target.y0) * 0.2) / Math.max(1, this.h);
    const ev = ((target.v1 - target.v0) * 0.2) / Math.max(1, this.h);
    const step = (a: number, b: number, k: number, eps: number) => {
      const v = a + (b - a) * k;
      return Math.abs(b - v) <= eps ? b : v;
    };
    this.shown = {
      x0: step(from.x0, target.x0, this.stepX, ex),
      x1: step(from.x1, target.x1, this.stepX, ex),
      y0: step(from.y0, target.y0, this.stepY, ey),
      y1: step(from.y1, target.y1, this.stepY, ey),
      v0: step(from.v0, target.v0, this.stepY, ev),
      v1: step(from.v1, target.v1, this.stepY, ev),
      unit: step(from.unit, target.unit, this.stepX, ex),
    };
    this.moving = !sameDomain(this.shown, target);
    return this.shown;
  }

  /** Settle times in ms for the x and y ranges (0 = jump). */
  private speeds(): { x: number; y: number } {
    const a = this.opts.animate;
    if (a === false || this.reducedMotion?.matches) return { x: 0, y: 0 };
    if (typeof a === 'number') return { x: a, y: a };
    if (a && typeof a === 'object') return { x: a.x ?? DEFAULT_DURATION, y: a.y ?? DEFAULT_DURATION };
    return { x: DEFAULT_DURATION, y: DEFAULT_DURATION };
  }

  private xTicks(
    view: Domain,
    labels: readonly string[],
    numeric: boolean,
    time: boolean,
    width: number,
  ): { x: number; text: string }[] {
    const { ctx, opts } = this;
    if (!numeric) {
      let widest = 0;
      for (const l of labels) widest = Math.max(widest, ctx.measureText(l).width);
      const visible = view.x1 - view.x0;
      const fit = Math.max(1, Math.floor(width / (widest + 12)));
      const stride = Math.max(1, Math.ceil(visible / fit));
      const out: { x: number; text: string }[] = [];
      for (let i = 0; i < labels.length; i += stride) {
        if (i >= view.x0 - 1e-6 && i <= view.x1 + 1e-6) out.push({ x: i, text: labels[i]! });
      }
      return out;
    }
    // Estimate label width from the range ends, then pick a count that fits.
    const guess = (x: number) => (opts.formatX ? opts.formatX(x) : time ? formatTime(x, 1000) : formatCompact(x));
    const est = Math.max(ctx.measureText(guess(view.x0)).width, ctx.measureText(guess(view.x1)).width);
    const count = Math.max(1, Math.floor(width / (est + 24)));
    const { step, ticks } = time ? timeTicks(view.x0, view.x1, count) : linearTicks(view.x0, view.x1, count);
    const format = opts.formatX ?? (time ? (x: number) => formatTime(x, step) : formatCompact);
    return ticks.map((x) => ({ x, text: format(x) }));
  }

  /** Recomputes the hovered x from the last pointer position. */
  private updateHover(series: Resolved[], labels: readonly string[], fmtX: (x: number) => string): void {
    const l = this.layout;
    let index = -1;
    if (l && this.pointerX != null && l.xs.length) {
      const { domain, left, right } = l;
      const x = domain.x0 + ((this.pointerX - left) / (right - left)) * (domain.x1 - domain.x0);
      index = nearest(l.xs, x);
    }
    const hx = index < 0 ? NaN : l!.xs[index]!;
    if (index === this.hover && (Object.is(hx, this.hoverX) || index < 0)) return;
    this.hover = index;
    this.hoverX = hx;
    this.opts.onHover?.(index < 0 ? null : this.hoverInfo(index, series, labels, fmtX));
  }

  private resize(): void {
    const { canvas, opts } = this;
    const style = canvas.style;
    if (!style.display) style.display = 'block';
    if (opts.width != null) {
      style.width = this.styledWidth = `${opts.width}px`;
    } else if (!style.width || style.width === this.styledWidth) {
      // Fill the parent; with no height set, the canvas keeps its aspect ratio.
      style.width = this.styledWidth = '100%';
    }
    if (opts.height != null) style.height = `${opts.height}px`;

    const rect = canvas.getBoundingClientRect();
    const w = opts.width ?? rect.width;
    const h = opts.height ?? rect.height;
    const dpr = opts.pixelRatio ?? (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
    const bw = Math.max(1, Math.round(w * dpr));
    const bh = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
  }

  /** Width in CSS px of the thinnest crisp line: one whole device pixel (two on 2x screens). */
  private hairline(): number {
    return Math.max(1, Math.round(this.dpr)) / this.dpr;
  }

  /** Moves a line's center onto the device pixel grid so a hairline renders crisp. */
  private snap(v: number): number {
    const width = Math.max(1, Math.round(this.dpr));
    const d = v * this.dpr;
    return (width % 2 ? Math.floor(d) + 0.5 : Math.round(d)) / this.dpr;
  }

  private theme(): GraphTheme {
    const t = this.opts.theme ?? 'light';
    if (t === 'dark') return darkTheme;
    if (t === 'auto') return this.media?.matches ? darkTheme : lightTheme;
    if (t === 'light') return lightTheme;
    return { ...lightTheme, ...t };
  }

  private resolveSeries(theme: GraphTheme): Resolved[] {
    const fallback = this.opts.type ?? 'line';
    const list = this.opts.series ?? [];
    const twin = !!this.opts.twinx && list.length > 1;
    return list.map((series, i) => ({
      series,
      points: series.data.map((d, j) =>
        typeof d === 'object' && d !== null ? { x: d[0], y: d[1] } : { x: j, y: d },
      ),
      color: series.color ?? theme.palette[i % theme.palette.length] ?? '#888',
      type: series.type ?? fallback,
      name: series.name ?? `Series ${i + 1}`,
      right: twin && i === 1,
    }));
  }

  private tracePath(xs: number[], ys: number[]): void {
    const { ctx } = this;
    ctx.moveTo(xs[0]!, ys[0]!);
    if (!this.opts.smooth || xs.length < 3) {
      for (let j = 1; j < xs.length; j++) ctx.lineTo(xs[j]!, ys[j]!);
      return;
    }
    const m = monotoneTangents(xs, ys);
    for (let j = 1; j < xs.length; j++) {
      const dx = (xs[j]! - xs[j - 1]!) / 3;
      ctx.bezierCurveTo(
        xs[j - 1]! + dx,
        ys[j - 1]! + m[j - 1]! * dx,
        xs[j]! - dx,
        ys[j]! - m[j]! * dx,
        xs[j]!,
        ys[j]!,
      );
    }
  }

  private dot(x: number, y: number, color: string, ring: string, r: number): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    if (ring !== 'transparent') {
      ctx.lineWidth = 2;
      ctx.strokeStyle = ring;
      ctx.stroke();
    }
  }

  private drawLegend(series: Resolved[], x: number, y: number, maxWidth: number, theme: GraphTheme): void {
    const { ctx } = this;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const end = x + maxWidth;
    for (const s of series) {
      const width = 14 + ctx.measureText(s.name).width;
      if (x + width > end) break;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      if (s.type === 'bar' && ctx.roundRect) ctx.roundRect(x, y - 4, 8, 8, 2);
      else if (s.type === 'bar') ctx.rect(x, y - 4, 8, 8);
      else ctx.rect(x, y - 1, 10, 2);
      ctx.fill();
      ctx.fillStyle = theme.text;
      ctx.fillText(s.name, x + 14, y);
      x += width + 14;
    }
  }

  /** Fills in an axis title's defaults; null when there is no text. */
  private title(t: string | AxisTitle | undefined, theme: GraphTheme, color: string): Title | null {
    const o = typeof t === 'string' ? { text: t } : t;
    if (!o?.text) return null;
    return {
      text: o.text,
      align: o.align ?? 'center',
      fontSize: o.fontSize ?? theme.fontSize + 1,
      bold: o.bold ?? false,
      gap: o.gap ?? 4,
      color: o.color ?? color,
    };
  }

  /**
   * Draws a title centered on `across`, placed between `start` and `end`
   * along its axis (left→right for x, bottom→top for a rotated y title).
   */
  private drawTitle(t: Title, start: number, end: number, across: number, vertical: boolean): void {
    const { ctx } = this;
    const theme = this.theme();
    ctx.save();
    ctx.font = `${t.bold ? '600 ' : ''}${t.fontSize}px ${theme.fontFamily}`;
    ctx.fillStyle = t.color;
    ctx.textBaseline = 'middle';
    ctx.textAlign = t.align === 'start' ? 'left' : t.align === 'end' ? 'right' : 'center';
    const along = t.align === 'start' ? start : t.align === 'end' ? end : (start + end) / 2;
    if (vertical) {
      // Rotated a quarter turn counterclockwise, so text reads bottom to top
      // and 'left' alignment starts it at the bottom of the axis.
      ctx.translate(across, along);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(t.text, 0, 0);
    } else {
      ctx.fillText(t.text, along, across);
    }
    ctx.restore();
  }

  private drawXLabels(
    ticks: { x: number; text: string }[],
    xAt: (x: number) => number,
    left: number,
    right: number,
    y: number,
    theme: GraphTheme,
  ): void {
    const { ctx } = this;
    ctx.fillStyle = theme.mutedText;
    ctx.textBaseline = 'top';
    let lastEnd = -Infinity;
    for (const t of ticks) {
      const x = xAt(t.x);
      if (x < left - 0.5 || x > right + 0.5) continue;
      const width = ctx.measureText(t.text).width;
      // Keep labels on the canvas, and skip one that would overlap its neighbor.
      const start = Math.min(Math.max(0, x - width / 2), this.w - width);
      if (start < lastEnd + 4) continue;
      ctx.textAlign = 'left';
      ctx.fillText(t.text, start, y);
      lastEnd = start + width;
    }
  }

  private hoverInfo(
    index: number,
    series: Resolved[],
    labels: readonly string[],
    fmtX: (x: number) => string,
  ): HoverInfo {
    const x = this.layout?.xs[index] ?? index;
    const numeric = labels.length === 0 && series.some((s) => s.series.data.some((d) => typeof d === 'object' && d !== null));
    const label = numeric ? fmtX(x) : (labels[x] ?? String(x));
    return {
      index,
      x,
      label: this.opts.formatXHover ? this.opts.formatXHover(x, label) : label,
      values: series.map((s) => ({ name: s.name, color: s.color, value: valueAt(s, x, numeric) })),
    };
  }

  private drawTooltip(
    info: HoverInfo,
    x: number,
    top: number,
    theme: GraphTheme,
    fmt: (v: number) => string,
  ): void {
    const { ctx } = this;
    const fs = theme.fontSize;
    const line = fs + 6;
    const padX = 8;
    const rows = info.values.map((v) => ({ ...v, text: v.value == null ? '–' : fmt(v.value) }));
    ctx.font = `600 ${fs}px ${theme.fontFamily}`;
    let width = ctx.measureText(info.label).width;
    ctx.font = `${fs}px ${theme.fontFamily}`;
    let nameW = 0;
    let valueW = 0;
    for (const r of rows) {
      nameW = Math.max(nameW, ctx.measureText(r.name).width);
      valueW = Math.max(valueW, ctx.measureText(r.text).width);
    }
    width = Math.max(width, 14 + nameW + 16 + valueW) + padX * 2;
    const height = line * (rows.length + 1) + 6;
    let bx = x + 12;
    if (bx + width > this.w - 2) bx = x - 12 - width;
    bx = Math.max(2, bx);
    const by = Math.max(2, Math.min(top, this.h - height - 2));

    ctx.fillStyle = theme.tooltipBackground;
    ctx.strokeStyle = theme.tooltipBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx + 0.5, by + 0.5, width, height, 6);
    else ctx.rect(bx + 0.5, by + 0.5, width, height);
    ctx.fill();
    ctx.stroke();

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = theme.tooltipText;
    ctx.font = `600 ${fs}px ${theme.fontFamily}`;
    let cy = by + 3 + line / 2;
    ctx.fillText(info.label, bx + padX, cy);
    ctx.font = `${fs}px ${theme.fontFamily}`;
    for (const r of rows) {
      cy += line;
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(bx + padX + 4, cy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = theme.tooltipText;
      ctx.textAlign = 'left';
      ctx.fillText(r.name, bx + padX + 14, cy);
      ctx.textAlign = 'right';
      ctx.fillText(r.text, bx + width - padX, cy);
    }
  }

  private readonly onPointer = (e: PointerEvent): void => {
    this.pointerX = e.clientX - this.canvas.getBoundingClientRect().left;
    this.schedule();
  };

  private readonly onLeave = (): void => {
    this.pointerX = null;
    this.schedule();
  };

  private readonly onScheme = (): void => {
    if (this.opts.theme === 'auto') this.schedule();
  };
}

function sameDomain(a: Domain, b: Domain): boolean {
  const ex = (b.x1 - b.x0) * 1e-9;
  const ey = (b.y1 - b.y0) * 1e-9;
  const ev = (b.v1 - b.v0) * 1e-9;
  return (
    Math.abs(a.x0 - b.x0) <= ex &&
    Math.abs(a.x1 - b.x1) <= ex &&
    Math.abs(a.y0 - b.y0) <= ey &&
    Math.abs(a.y1 - b.y1) <= ey &&
    Math.abs(a.v0 - b.v0) <= ev &&
    Math.abs(a.v1 - b.v1) <= ev &&
    Math.abs(a.unit - b.unit) <= ex
  );
}

/**
 * The y range of `series` with a little headroom, or the fixed bounds. Bars
 * and areas are measured from zero, so zero stays in view for them.
 */
function yRange(series: Resolved[], min: number | undefined, max: number | undefined): [number, number] {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const s of series) {
    for (const p of s.points) {
      if (p.y == null || !Number.isFinite(p.y)) continue;
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
    if (s.type !== 'line' && s.points.length) {
      y0 = Math.min(y0, 0);
      y1 = Math.max(y1, 0);
    }
  }
  if (!Number.isFinite(y0)) {
    y0 = 0;
    y1 = 1;
  }
  if (y0 === y1) {
    const p = Math.abs(y0) * 0.1 || 1;
    if (y0 !== 0) y0 -= p;
    y1 += p;
  }
  // A little headroom so peaks don't touch the edge, except at a zero baseline.
  const headroom = (y1 - y0) * 0.06;
  if (y0 !== 0) y0 -= headroom;
  if (y1 !== 0) y1 += headroom;
  y0 = min ?? y0;
  y1 = max ?? y1;
  if (!(y1 > y0)) y1 = y0 + 1;
  return [y0, y1];
}

/** Sorted distinct finite x values across all series. */
function distinctXs(series: Resolved[]): number[] {
  const set = new Set<number>();
  for (const s of series) for (const p of s.points) if (Number.isFinite(p.x)) set.add(p.x);
  return [...set].sort((a, b) => a - b);
}

/** Index of the value in sorted `xs` closest to `x`. */
function nearest(xs: number[], x: number): number {
  let lo = 0;
  let hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid]! < x) lo = mid;
    else hi = mid;
  }
  return Math.abs(xs[hi]! - x) < Math.abs(xs[lo]! - x) ? hi : lo;
}

function valueAt(s: Resolved, x: number, numeric: boolean): number | null {
  if (!numeric) return s.points[x]?.y ?? null;
  return s.points.find((p) => p.x === x)?.y ?? null;
}

function describe(series: Resolved[]): string {
  return series.length ? `Graph of ${series.map((s) => s.name).join(', ')}` : 'Empty graph';
}

/** Splits points into runs with finite values (gaps at nulls). */
function runs(points: readonly Point[]): Point[][] {
  const out: Point[][] = [];
  let cur: Point[] = [];
  for (const p of points) {
    if (p.y != null && Number.isFinite(p.y) && Number.isFinite(p.x)) cur.push(p);
    else if (cur.length) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Shorthand for `new Graph(target, options)`. */
export function createGraph(target: HTMLCanvasElement | HTMLElement | string, options?: GraphOptions): Graph {
  return new Graph(target, options);
}
