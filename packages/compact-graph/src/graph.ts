import { clipPoints, lowerBound } from './analysis.js';
import { decimate, type FinitePoint } from './decimate.js';
import { formatCompact, formatTime, linearTicks, monotoneTangents, timeTicks } from './scale.js';
import type {
  AxisTitle,
  Corner,
  GraphOptions,
  GraphTheme,
  HoverInfo,
  InteractionMode,
  Region,
  Series,
  SeriesType,
  ZoomRange,
} from './types.js';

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
  selection: 'rgba(42, 120, 214, 0.12)',
  selectionBorder: '#2a78d6',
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
  selection: 'rgba(57, 135, 229, 0.2)',
  selectionBorder: '#3987e5',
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
  top: number;
  bottom: number;
  domain: Domain;
  /** Distinct x values, sorted. */
  xs: number[];
  controls: Control[];
}

type ControlAction = 'in' | 'out' | 'box' | 'reset';

/** A zoom button's hit box in CSS px. */
interface Control {
  action: ControlAction;
  x: number;
  y: number;
  size: number;
}

/**
 * The zoom state. `y`/`v` are the left/right y ranges; unset ones fit the
 * data visible in `x0..x1`.
 */
interface Zoom {
  x0: number;
  x1: number;
  y?: [number, number] | undefined;
  v?: [number, number] | undefined;
}

/** A drag in progress, in canvas CSS px. */
interface Drag {
  kind: 'pan' | 'zoom' | 'select';
  id: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Shift was held: the selection adds to the others. */
  add: boolean;
  /** For panning: the zoom and plot size when the drag began. */
  from: Zoom | null;
  width: number;
  height: number;
}

const DEFAULT_DURATION = 300;
const CONTROL_SIZE = 22;
const CONTROL_ACTIONS: readonly ControlAction[] = ['in', 'out', 'box', 'reset'];
/** Drags shorter than this many px count as clicks. */
const CLICK_SLOP = 3;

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
  /** Touch-only screens can't hover, so they always show the zoom buttons. */
  private noHover: MediaQueryList | null = null;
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
  // Zoom and selection.
  private pointerY: number | null = null;
  /** The un-zoomed ranges from the last draw: what zooming out returns to. */
  private full: Domain | null = null;
  private zoomed: Zoom | null = null;
  /** The next frame jumps to its target instead of easing (panning). */
  private jump = false;
  private currentMode: InteractionMode;
  /** The mode to return to when box zoom is toggled off. */
  private prevMode: InteractionMode = 'hover';
  private regions: Region[] = [];
  private drag: Drag | null = null;
  /** The last `mode`/`selections` option values, so repeats don't reapply them. */
  private modeOption: InteractionMode | undefined;
  private selectionsOption: readonly Region[] | undefined;
  /** Inline cursor and touch-action values this graph set (and may clear). */
  private ownCursor = '';
  private ownTouchAction = '';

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
    this.currentMode = options.mode ?? 'hover';
    this.modeOption = options.mode;
    this.selectionsOption = options.selections;
    if (options.selections) this.regions = normalizeRegions(options.selections);

    this.ownLabel = this.canvas.hasAttribute('aria-label');
    if (!this.canvas.hasAttribute('role')) this.canvas.setAttribute('role', 'img');
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerCancel);
    this.canvas.addEventListener('pointerleave', this.onLeave);
    this.canvas.addEventListener('dblclick', this.onDoubleClick);
    this.canvas.addEventListener('keydown', this.onKey);
    // The zoom buttons brighten while the canvas has keyboard focus.
    this.canvas.addEventListener('focus', this.onFocus);
    this.canvas.addEventListener('blur', this.onFocus);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.schedule());
      this.observer.observe(this.canvas);
    }
    if (typeof matchMedia !== 'undefined') {
      this.media = matchMedia('(prefers-color-scheme: dark)');
      this.media.addEventListener('change', this.onScheme);
      this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
      this.noHover = matchMedia('(hover: none)');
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
    if ('mode' in options && options.mode !== this.modeOption) {
      this.modeOption = options.mode;
      this.applyMode(options.mode ?? 'hover', false);
    }
    if ('selections' in options && options.selections !== this.selectionsOption) {
      this.selectionsOption = options.selections;
      this.regions = normalizeRegions(options.selections ?? []);
    }
    this.schedule();
    return this;
  }

  // ---- Interaction mode ----

  /** What dragging on the plot currently does. */
  get mode(): InteractionMode {
    return this.currentMode;
  }

  /**
   * Sets what dragging does: `'select'` to let the user pick x ranges,
   * `'zoom'` for box zoom, or `'hover'` (pan once zoomed).
   */
  setMode(mode: InteractionMode): this {
    this.applyMode(mode, true);
    return this;
  }

  private applyMode(mode: InteractionMode, notify: boolean): void {
    if (mode === this.currentMode) return;
    if (mode === 'zoom') this.prevMode = this.currentMode;
    this.currentMode = mode;
    this.drag = null;
    if (notify) this.opts.onModeChange?.(mode);
    this.schedule();
  }

  // ---- Zoom ----

  /** The current zoom, or `null` when the view fits the data. */
  get zoom(): ZoomRange | null {
    const z = this.zoomed;
    if (!z) return null;
    return z.y ? { x0: z.x0, x1: z.x1, y0: z.y[0], y1: z.y[1] } : { x0: z.x0, x1: z.x1 };
  }

  /**
   * Zooms to `range` (data units). Unset y bounds fit the visible data.
   * `null` resets. With `twinx`, a y range zooms the right axis to match.
   */
  zoomTo(range: ZoomRange | null): this {
    if (!range) return this.resetZoom();
    const x0 = Math.min(range.x0, range.x1);
    const x1 = Math.max(range.x0, range.x1);
    if (!(x1 > x0)) return this;
    let y: [number, number] | undefined;
    let v: [number, number] | undefined;
    if (range.y0 != null && range.y1 != null && range.y0 !== range.y1) {
      y = [Math.min(range.y0, range.y1), Math.max(range.y0, range.y1)];
      // The right axis takes the same fraction of its own current range.
      const d = this.layout?.domain;
      if (d) {
        const at = (yv: number) => d.v0 + ((yv - d.y0) / (d.y1 - d.y0)) * (d.v1 - d.v0);
        v = [at(y[0]), at(y[1])];
      }
    }
    return this.setZoom({ x0, x1, y, v });
  }

  /** Zooms in about the center of the view (or `x`, in data units) by `factor`. */
  zoomIn(factor = 1.5, x?: number): this {
    return this.scaleZoom(1 / factor, x);
  }

  /** Zooms out about the center of the view (or `x`) by `factor`; stops at the full data range. */
  zoomOut(factor = 1.5, x?: number): this {
    return this.scaleZoom(factor, x);
  }

  /** Returns to the view that fits the data (or the fixed bounds). */
  resetZoom(): this {
    return this.setZoom(null);
  }

  private scaleZoom(k: number, cx?: number): this {
    const f = this.full;
    if (!f || !(k > 0)) return this;
    const z: Zoom = this.zoomed ?? { x0: f.x0, x1: f.x1 };
    const c = cx ?? (z.x0 + z.x1) / 2;
    const scale = (r: [number, number] | undefined): [number, number] | undefined => {
      if (!r) return undefined;
      const m = (r[0] + r[1]) / 2;
      return [m - (m - r[0]) * k, m + (r[1] - m) * k];
    };
    return this.setZoom({ x0: c - (c - z.x0) * k, x1: c + (z.x1 - c) * k, y: scale(z.y), v: scale(z.v) }, true);
  }

  /**
   * Sets the zoom. With `clamp`, the x range is kept inside the data, a y
   * range that covers the data's goes back to fitting it, and a zoom that
   * covers everything resets.
   */
  private setZoom(z: Zoom | null, clamp = false, notify = true): this {
    const f = this.full;
    if (z && f && clamp) {
      const width = z.x1 - z.x0;
      const fullWidth = f.x1 - f.x0;
      if (z.y && z.y[0] <= f.y0 && z.y[1] >= f.y1) z = { x0: z.x0, x1: z.x1 };
      if (width >= fullWidth * (1 - 1e-9)) {
        z = z.y ? { ...z, x0: f.x0, x1: f.x1 } : null;
      } else if (z.x0 < f.x0) {
        z = { ...z, x0: f.x0, x1: f.x0 + width };
      } else if (z.x1 > f.x1) {
        z = { ...z, x0: f.x1 - width, x1: f.x1 };
      }
    }
    // Don't zoom in past the point where floating point gets lumpy.
    if (z && f && z.x1 - z.x0 < (f.x1 - f.x0) * 1e-9) return this;
    if (sameZoom(z, this.zoomed)) return this;
    this.zoomed = z;
    if (notify) this.opts.onZoom?.(this.zoom);
    this.schedule();
    return this;
  }

  // ---- Selection ----

  /** The selected x ranges, sorted. */
  get selections(): Region[] {
    return this.regions.map((r) => ({ ...r }));
  }

  /** Replaces the selected regions (overlapping ones merge). Calls `onSelect`. */
  setSelections(regions: readonly Region[]): this {
    this.regions = normalizeRegions(regions);
    this.opts.onSelect?.(this.selections);
    this.schedule();
    return this;
  }

  /** Removes all selected regions. Calls `onSelect` if there were any. */
  clearSelections(): this {
    if (this.regions.length) this.setSelections([]);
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
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('pointerleave', this.onLeave);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    this.canvas.removeEventListener('keydown', this.onKey);
    this.canvas.removeEventListener('focus', this.onFocus);
    this.canvas.removeEventListener('blur', this.onFocus);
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
    const full = this.fitDomain(series, xs, numeric, time, band);
    this.full = full;
    const view = this.transition(this.applyZoom(full, series));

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
    const corner = this.controlsCorner();
    const controls = corner ? this.controlRects(corner, left, right, top, bottom) : [];
    if (controls.length && !this.canvas.hasAttribute('tabindex')) this.canvas.tabIndex = 0;
    this.layout = { left, right, top, bottom, domain: view, xs, controls };
    const overControl = this.controlAt(this.pointerX, this.pointerY);
    this.updatePointerStyle(overControl, left, right, top, bottom);
    // Hover labels at full precision: the axis may round to its tick step.
    const fmtX = opts.formatX ?? (time ? (x: number) => formatTime(x, 1000) : formatCompact);

    // Hover follows the pointer even while data scrolls underneath it.
    this.updateHover(series, labels, fmtX, !!overControl);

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
    const linear = series.filter((s) => s.type !== 'bar');

    // Selected regions sit under the marks.
    const underCurves = opts.selectionStyle === 'area' && linear.length > 0;
    for (const r of this.regions) {
      const x0 = xAt(r.x0);
      const x1 = xAt(r.x1);
      if (x1 < left || x0 > right) continue;
      if (!underCurves) {
        ctx.fillStyle = theme.selection;
        ctx.fillRect(x0, top, x1 - x0, bottom - top);
        continue;
      }
      for (const s of linear) {
        const yAt = yOf(s);
        const base = baseOf(s);
        ctx.fillStyle = s.color;
        ctx.globalAlpha = 0.32;
        for (const run of clipPoints(s.points, r.x0, r.x1)) {
          if (run.length < 2) continue;
          ctx.beginPath();
          // Straight segments, so the fill matches what integrate() measures.
          ctx.moveTo(xAt(run[0]!.x), base);
          for (const p of run) ctx.lineTo(xAt(p.x), yAt(p.y));
          ctx.lineTo(xAt(run[run.length - 1]!.x), base);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }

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

    const dots: [number, number, string][] = [];
    // One column per device pixel: past two points a column, the extra points
    // can't change what is drawn, so they are dropped (not with dots, which show every point).
    const columns = opts.dots ? Infinity : Math.max(1, Math.round((right - left) * this.dpr));
    for (const s of linear) {
      const yAt = yOf(s);
      const baseline = baseOf(s);
      for (const full of runs(s.points)) {
        const { points: run, dense } = decimate(full as FinitePoint[], view.x0, view.x1, columns);
        if (!run.length) continue;
        // Smoothing can't show between points closer than a pixel, so dense runs skip it.
        const smooth = !!opts.smooth && !dense;
        const px = run.map((p) => xAt(p.x));
        const py = run.map((p) => yAt(p.y));
        if (s.type === 'area' && run.length > 1) {
          ctx.beginPath();
          this.tracePath(px, py, smooth);
          ctx.lineTo(px[px.length - 1]!, baseline);
          ctx.lineTo(px[0]!, baseline);
          ctx.closePath();
          ctx.globalAlpha = 0.16;
          ctx.fillStyle = s.color;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        this.tracePath(px, py, smooth);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'butt';
        ctx.stroke();
        // A lone point gets a dot; culling to the view doesn't make a run lone.
        if (opts.dots || full.length === 1) px.forEach((x, j) => dots.push([x, py[j]!, s.color]));
      }
    }

    // Region edges over the marks, then the drag in progress.
    ctx.strokeStyle = theme.selectionBorder;
    ctx.lineWidth = hair;
    ctx.beginPath();
    for (const r of this.regions) {
      for (const x of [xAt(r.x0), xAt(r.x1)]) {
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
      }
    }
    ctx.stroke();
    this.drawDrag(left, right, top, bottom, theme);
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

    // No tooltip mid-drag: it would cover what's being dragged over.
    const dragging = this.drag && this.drag.kind !== 'pan';
    let tooltipX: number | null = null;
    if (this.hover >= 0 && opts.tooltip !== false && !dragging) {
      const x = xAt(this.hoverX);
      if (x >= left - 0.5 && x <= right + 0.5) {
        tooltipX = x;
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
      }
    }

    // The zoom buttons sit over the crosshair but under the tooltip, so
    // hover values stay readable in the corner.
    if (controls.length) this.drawControls(controls, overControl, theme);
    if (tooltipX != null) {
      this.drawTooltip(this.hoverInfo(this.hover, series, labels, fmtX), tooltipX, top, theme, fmt);
    }

    if (this.moving || this.gutterMoving) this.schedule();
  }

  /** The zoomed target ranges: the zoom's x (and y, if set), or y fitted to the visible data. */
  private applyZoom(full: Domain, series: Resolved[]): Domain {
    const z = this.zoomed;
    if (!z) return full;
    const { opts } = this;
    const twin = series.some((s) => s.right);
    const [y0, y1] = z.y ?? yRange(twin ? series.filter((s) => !s.right) : series, opts.min, opts.max, z.x0, z.x1);
    const bounds = typeof opts.twinx === 'object' ? opts.twinx : {};
    const [v0, v1] =
      z.v ?? (twin ? yRange(series.filter((s) => s.right), bounds.min, bounds.max, z.x0, z.x1) : [y0, y1]);
    return { ...full, x0: z.x0, x1: z.x1, y0, y1, v0, v1 };
  }

  /** Where the zoom buttons go, or null when they're hidden. */
  private controlsCorner(): Corner | null {
    const c = this.opts.zoomControls;
    if (c === false) return null;
    if (typeof c === 'string') return c;
    if (c === true) return 'top-right';
    return this.opts.axes === false ? null : 'top-right';
  }

  private controlRects(corner: Corner, left: number, right: number, top: number, bottom: number): Control[] {
    const size = CONTROL_SIZE;
    const inset = 6;
    const width = size * CONTROL_ACTIONS.length;
    // Leave them out of a plot too small to hold them with room to spare.
    if (right - left < width * 2 || bottom - top < size * 2.5) return [];
    const x = Math.round(corner.endsWith('left') ? left + inset : right - inset - width);
    const y = Math.round(corner.startsWith('top') ? top + inset : bottom - inset - size);
    return CONTROL_ACTIONS.map((action, i) => ({ action, x: x + i * size, y, size }));
  }

  /**
   * The zoom buttons show while the pointer is on the graph or it has
   * keyboard focus, so they don't cover the data otherwise.
   */
  private controlsShown(): boolean {
    return (
      this.pointerX != null ||
      this.drag != null ||
      !!this.noHover?.matches ||
      (typeof document !== 'undefined' && document.activeElement === this.canvas)
    );
  }

  private controlAt(px: number | null, py: number | null): Control | null {
    if (px == null || py == null || !this.layout || this.drag) return null;
    for (const c of this.layout.controls) {
      if (px >= c.x && px < c.x + c.size && py >= c.y && py < c.y + c.size) return c;
    }
    return null;
  }

  private drawControls(controls: Control[], over: Control | null, theme: GraphTheme): void {
    const { ctx } = this;
    const first = controls[0]!;
    const size = first.size;
    const width = size * controls.length;
    const hair = this.hairline();
    if (!this.controlsShown()) return;
    ctx.save();
    ctx.beginPath();
    const bx = first.x + hair / 2;
    const by = first.y + hair / 2;
    if (ctx.roundRect) ctx.roundRect(bx, by, width, size, 5);
    else ctx.rect(bx, by, width, size);
    ctx.fillStyle = theme.tooltipBackground;
    ctx.fill();
    ctx.save();
    ctx.clip();
    for (const c of controls) {
      const on = c.action === 'box' && this.currentMode === 'zoom';
      if (on || c === over) {
        ctx.fillStyle = on ? theme.selection : theme.grid;
        ctx.fillRect(c.x, c.y, c.size, c.size);
      }
    }
    ctx.restore();
    ctx.strokeStyle = theme.tooltipBorder;
    ctx.lineWidth = hair;
    ctx.stroke();

    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const c of controls) {
      const cx = c.x + c.size / 2;
      const cy = c.y + c.size / 2;
      const on = c.action === 'box' && this.currentMode === 'zoom';
      const disabled = c.action === 'reset' && !this.zoomed;
      ctx.globalAlpha = disabled ? 0.35 : 1;
      ctx.strokeStyle = on ? theme.selectionBorder : theme.tooltipText;
      ctx.beginPath();
      if (c.action === 'in' || c.action === 'out') {
        ctx.moveTo(cx - 5, cy);
        ctx.lineTo(cx + 5, cy);
        if (c.action === 'in') {
          ctx.moveTo(cx, cy - 5);
          ctx.lineTo(cx, cy + 5);
        }
        ctx.stroke();
      } else if (c.action === 'box') {
        ctx.setLineDash([2, 2]);
        ctx.strokeRect(cx - 5.5, cy - 4.5, 11, 9);
        ctx.setLineDash([]);
      } else {
        // A house: "home", the full view.
        ctx.moveTo(cx - 6, cy);
        ctx.lineTo(cx, cy - 5.5);
        ctx.lineTo(cx + 6, cy);
        ctx.moveTo(cx - 4, cy - 1.5);
        ctx.lineTo(cx - 4, cy + 5);
        ctx.lineTo(cx + 4, cy + 5);
        ctx.lineTo(cx + 4, cy - 1.5);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** The live selection band or zoom box while dragging. */
  private drawDrag(left: number, right: number, top: number, bottom: number, theme: GraphTheme): void {
    const d = this.drag;
    if (!d || d.kind === 'pan') return;
    const { ctx } = this;
    const x0 = clamp(Math.min(d.x0, d.x1), left, right);
    const x1 = clamp(Math.max(d.x0, d.x1), left, right);
    let y0 = top;
    let y1 = bottom;
    if (d.kind === 'zoom' && Math.abs(d.y1 - d.y0) >= CLICK_SLOP * 2) {
      y0 = clamp(Math.min(d.y0, d.y1), top, bottom);
      y1 = clamp(Math.max(d.y0, d.y1), top, bottom);
    }
    ctx.fillStyle = theme.selection;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = theme.selectionBorder;
    ctx.lineWidth = this.hairline();
    if (d.kind === 'zoom') ctx.setLineDash([4, 3]);
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    ctx.setLineDash([]);
  }

  /** Cursor and touch-action for the current mode and pointer position. */
  private updatePointerStyle(over: Control | null, left: number, right: number, top: number, bottom: number): void {
    const { pointerX: px, pointerY: py, canvas } = this;
    const inPlot = px != null && py != null && px >= left && px <= right && py >= top && py <= bottom;
    let cursor = '';
    if (over) cursor = 'pointer';
    else if (this.drag?.kind === 'pan') cursor = 'grabbing';
    else if (this.drag || (inPlot && this.currentMode !== 'hover')) cursor = 'crosshair';
    else if (inPlot && this.zoomed) cursor = 'grab';
    // Only touch styles this graph set itself, so a page's own CSS wins otherwise.
    if (canvas.style.cursor === this.ownCursor && cursor !== this.ownCursor) canvas.style.cursor = this.ownCursor = cursor;
    // Dragging needs the touch for itself instead of scrolling the page.
    const touch = this.currentMode !== 'hover' || this.zoomed ? 'none' : '';
    if (canvas.style.touchAction === this.ownTouchAction && touch !== this.ownTouchAction) {
      canvas.style.touchAction = this.ownTouchAction = touch;
    }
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
    // Panning tracks the pointer directly; easing would make it feel rubbery.
    if (this.jump) {
      this.stepX = 1;
      this.stepY = 1;
      this.jump = false;
    }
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
  private updateHover(
    series: Resolved[],
    labels: readonly string[],
    fmtX: (x: number) => string,
    blocked: boolean,
  ): void {
    const l = this.layout;
    let index = -1;
    if (l && this.pointerX != null && l.xs.length && !blocked) {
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

  private tracePath(xs: number[], ys: number[], smooth: boolean): void {
    const { ctx } = this;
    ctx.moveTo(xs[0]!, ys[0]!);
    if (!smooth || xs.length < 3) {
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

  /** Records the pointer position in canvas CSS px. */
  private track(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerX = e.clientX - rect.left;
    this.pointerY = e.clientY - rect.top;
  }

  private runControl(action: ControlAction): void {
    if (action === 'in') this.zoomIn();
    else if (action === 'out') this.zoomOut();
    else if (action === 'reset') this.resetZoom();
    else this.setMode(this.currentMode === 'zoom' ? (this.prevMode === 'zoom' ? 'hover' : this.prevMode) : 'zoom');
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.track(e);
    this.schedule();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const control = this.controlAt(this.pointerX, this.pointerY);
    if (control) {
      e.preventDefault();
      this.runControl(control.action);
      return;
    }
    const l = this.layout;
    const px = this.pointerX!;
    const py = this.pointerY!;
    if (!l || this.drag || px < l.left || px > l.right || py < l.top || py > l.bottom) return;
    const kind = this.currentMode === 'hover' ? (this.zoomed ? 'pan' : null) : this.currentMode;
    if (!kind) return;
    e.preventDefault();
    this.drag = {
      kind,
      id: e.pointerId,
      x0: px,
      y0: py,
      x1: px,
      y1: py,
      add: e.shiftKey,
      from: this.zoomed,
      width: l.right - l.left,
      height: l.bottom - l.top,
    };
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic events have no active pointer to capture.
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    this.track(e);
    const d = this.drag;
    if (d && e.pointerId === d.id) {
      d.x1 = this.pointerX!;
      d.y1 = this.pointerY!;
      if (d.kind === 'pan') this.pan(d);
    }
    this.schedule();
  };

  /** Shifts the zoom by the drag distance since it began. */
  private pan(d: Drag): void {
    const z = d.from;
    if (!z) return;
    const dx = ((d.x1 - d.x0) / d.width) * (z.x1 - z.x0);
    const shift = (r: [number, number] | undefined): [number, number] | undefined => {
      if (!r) return undefined;
      const dy = ((d.y1 - d.y0) / d.height) * (r[1] - r[0]);
      return [r[0] + dy, r[1] + dy];
    };
    const before = this.zoomed;
    this.setZoom({ x0: z.x0 - dx, x1: z.x1 - dx, y: shift(z.y), v: shift(z.v) }, true);
    if (this.zoomed !== before) this.jump = true;
  }

  private readonly onPointerUp = (e: PointerEvent): void => {
    this.track(e);
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    this.schedule();
    const l = this.layout;
    if (!l || d.kind === 'pan') return;
    const { domain: v, left, right, top, bottom } = l;
    const toX = (px: number) => v.x0 + ((clamp(px, left, right) - left) / (right - left)) * (v.x1 - v.x0);
    const wide = Math.abs(d.x1 - d.x0) >= CLICK_SLOP;
    const xa = toX(Math.min(d.x0, d.x1));
    const xb = toX(Math.max(d.x0, d.x1));

    if (d.kind === 'zoom') {
      if (!wide) return;
      // A tall box zooms y too; a flat drag zooms x only and lets y fit the data.
      if (Math.abs(d.y1 - d.y0) < CLICK_SLOP * 2) {
        this.setZoom({ x0: xa, x1: xb });
        return;
      }
      const frac = (py: number) => (bottom - clamp(py, top, bottom)) / (bottom - top);
      const f0 = frac(Math.max(d.y0, d.y1));
      const f1 = frac(Math.min(d.y0, d.y1));
      const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
      this.setZoom({
        x0: xa,
        x1: xb,
        y: [lerp(v.y0, v.y1, f0), lerp(v.y0, v.y1, f1)],
        v: [lerp(v.v0, v.v1, f0), lerp(v.v0, v.v1, f1)],
      });
      return;
    }

    // Select: a click removes the region under it (or, in single mode, clears).
    if (!wide) {
      const x = toX(d.x0);
      const hit = this.regions.findIndex((r) => x >= r.x0 && x <= r.x1);
      if (hit >= 0) this.setSelections(this.regions.filter((_, i) => i !== hit));
      else if (!this.opts.multiSelect && !d.add) this.clearSelections();
      return;
    }
    const region = { x0: xa, x1: xb };
    this.setSelections(this.opts.multiSelect || d.add ? [...this.regions, region] : [region]);
  };

  private readonly onPointerCancel = (e: PointerEvent): void => {
    if (this.drag?.id === e.pointerId) this.drag = null;
    this.onLeave();
  };

  private readonly onLeave = (): void => {
    // A captured drag keeps its pointer position until it ends.
    if (this.drag) return;
    this.pointerX = null;
    this.pointerY = null;
    this.schedule();
  };

  private readonly onDoubleClick = (e: MouseEvent): void => {
    if (this.currentMode !== 'hover' || !this.zoomed) return;
    const rect = this.canvas.getBoundingClientRect();
    if (this.controlAt(e.clientX - rect.left, e.clientY - rect.top)) return;
    this.resetZoom();
  };

  private readonly onFocus = (): void => this.schedule();

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '+' || e.key === '=') this.zoomIn();
    else if (e.key === '-' || e.key === '_') this.zoomOut();
    else if (e.key === '0') this.resetZoom();
    else if (e.key === 'Escape' && this.drag) this.drag = null;
    else if (e.key === 'Escape' && this.currentMode === 'zoom') this.runControl('box');
    else return;
    e.preventDefault();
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

function sameZoom(a: Zoom | null, b: Zoom | null): boolean {
  if (!a || !b) return a === b;
  const same = (p: [number, number] | undefined, q: [number, number] | undefined) =>
    p === q || (!!p && !!q && p[0] === q[0] && p[1] === q[1]);
  return a.x0 === b.x0 && a.x1 === b.x1 && same(a.y, b.y) && same(a.v, b.v);
}

/** Sorted, non-empty regions with overlapping ones merged. */
function normalizeRegions(regions: readonly Region[]): Region[] {
  const sorted = regions
    .map((r) => ({ x0: Math.min(r.x0, r.x1), x1: Math.max(r.x0, r.x1) }))
    .filter((r) => Number.isFinite(r.x0) && Number.isFinite(r.x1) && r.x1 > r.x0)
    .sort((a, b) => a.x0 - b.x0);
  const out: Region[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.x0 <= last.x1) last.x1 = Math.max(last.x1, r.x1);
    else out.push(r);
  }
  return out;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

/**
 * The y range of `series` with a little headroom, or the fixed bounds. Bars
 * and areas are measured from zero, so zero stays in view for them. With
 * `x0`/`x1`, only points in that x range count (falling back to all points
 * when none are).
 */
function yRange(
  series: Resolved[],
  min: number | undefined,
  max: number | undefined,
  x0 = -Infinity,
  x1 = Infinity,
): [number, number] {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const s of series) {
    let any = false;
    for (const p of s.points) {
      if (p.y == null || !Number.isFinite(p.y) || p.x < x0 || p.x > x1) continue;
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
      any = true;
    }
    if (s.type !== 'line' && any) {
      y0 = Math.min(y0, 0);
      y1 = Math.max(y1, 0);
    }
  }
  if (!Number.isFinite(y0) && (x0 > -Infinity || x1 < Infinity)) return yRange(series, min, max);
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
  // Usually every series is already sorted: merge them in one pass instead of sorting.
  let out: number[] = [];
  let merged = true;
  for (const s of series) {
    const xs = sortedFiniteXs(s.points);
    if (!xs) {
      merged = false;
      break;
    }
    out = out.length ? mergeSorted(out, xs) : xs;
  }
  if (merged) return out;

  const set = new Set<number>();
  for (const s of series) for (const p of s.points) if (Number.isFinite(p.x)) set.add(p.x);
  return [...set].sort((a, b) => a - b);
}

/** The distinct finite xs of `points`, if they are in ascending order; null if not. */
function sortedFiniteXs(points: readonly Point[]): number[] | null {
  const out: number[] = [];
  for (const p of points) {
    if (!Number.isFinite(p.x)) continue;
    const last = out[out.length - 1];
    if (last === undefined || p.x > last) out.push(p.x);
    else if (p.x < last) return null;
  }
  return out;
}

/** The union of two ascending lists of distinct numbers, ascending. */
function mergeSorted(a: readonly number[], b: readonly number[]): number[] {
  const out: number[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const x = a[i]!;
    const y = b[j]!;
    out.push(Math.min(x, y));
    if (x <= y) i++;
    if (y <= x) j++;
  }
  while (i < a.length) out.push(a[i++]!);
  while (j < b.length) out.push(b[j++]!);
  return out;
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
  // Points are usually sorted by x: binary search, falling back to a scan when that misses.
  const pts = s.points;
  const i = lowerBound(pts.length, (j) => pts[j]!.x, x);
  if (pts[i]?.x === x) return pts[i]!.y ?? null;
  return pts.find((p) => p.x === x)?.y ?? null;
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
