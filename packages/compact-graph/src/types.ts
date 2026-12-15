export type SeriesType = 'line' | 'area' | 'bar';

/** A y value plotted at x = its index, or an explicit `[x, y]` pair. `null` y leaves a gap. */
export type Datum = number | null | readonly [x: number, y: number | null];

/**
 * One data series. Plain numbers are plotted at x = index; `[x, y]` pairs
 * (sorted by x) put the graph on a numeric or time x-axis instead.
 */
export interface Series {
  data: readonly Datum[];
  name?: string | undefined;
  /** Any canvas color. Defaults to the theme palette slot for this series. */
  color?: string | undefined;
  /** Overrides the graph-level `type` for this series. */
  type?: SeriesType | undefined;
}

export interface GraphTheme {
  /** Canvas fill. Use 'transparent' to show the page behind the graph. */
  background: string;
  text: string;
  mutedText: string;
  grid: string;
  /** Axis lines and tick marks. */
  axis: string;
  /** Vertical hover line. */
  crosshair: string;
  tooltipBackground: string;
  tooltipText: string;
  tooltipBorder: string;
  /** Fill of selected regions and the box-zoom rectangle (use a translucent color). */
  selection: string;
  /** Edges of selected regions and the box-zoom rectangle. */
  selectionBorder: string;
  /** Categorical colors, assigned to series in order. */
  palette: readonly string[];
  fontFamily: string;
  fontSize: number;
}

export interface HoverInfo {
  /** Position among the graph's distinct x values. */
  index: number;
  /** The hovered x: an index, number or timestamp. */
  x: number;
  label: string;
  values: { name: string; color: string; value: number | null }[];
}

/** Per-axis settle times in ms; 0 makes that axis jump. Unset axes use the default (300). */
export interface AnimateSpeeds {
  x?: number | undefined;
  y?: number | undefined;
}

/** An axis title with layout options. A plain string uses the defaults. */
export interface AxisTitle {
  text: string;
  /**
   * Position along the axis: 'center' (default), 'start' (the left end of
   * the x-axis, the bottom of a y-axis) or 'end' (right / top).
   */
  align?: 'start' | 'center' | 'end' | undefined;
  /** Font size in CSS px. Default: the theme's font size + 1. */
  fontSize?: number | undefined;
  /** Bold title. Default false. */
  bold?: boolean | undefined;
  /** Space in CSS px between the title and the tick labels. Default 4. */
  gap?: number | undefined;
  /** Any canvas color. Default: the theme's text color, or the series color with `twinx`. */
  color?: string | undefined;
}

/**
 * What dragging on the plot does:
 * - `'hover'` (default): hover only; once zoomed in, dragging pans.
 * - `'zoom'`: drag a box to zoom into it (a flat, wide drag zooms x only).
 * - `'select'`: drag across x to select a region (see `onSelect`).
 */
export type InteractionMode = 'hover' | 'zoom' | 'select';

/** An x range, in data units (an index for category data). `x0 <= x1`. */
export interface Region {
  x0: number;
  x1: number;
}

/**
 * A zoomed view, in data units. Unset y bounds fit the data visible in
 * `x0..x1`. With `twinx`, `y0`/`y1` are left-axis values.
 */
export interface ZoomRange {
  x0: number;
  x1: number;
  y0?: number | undefined;
  y1?: number | undefined;
}

export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** Fixed bounds for the right-hand y-axis. Unset bounds follow the data range. */
export interface TwinAxis {
  min?: number | undefined;
  max?: number | undefined;
}

export interface GraphOptions {
  series?: readonly Series[] | undefined;
  /** X-axis labels, one per index. Ignored when series use `[x, y]` pairs. */
  labels?: readonly string[] | undefined;
  /** Default type for series that don't set one. Default 'line'. */
  type?: SeriesType | undefined;
  /** Fixed y-axis bounds. Unset bounds follow the data range. */
  min?: number | undefined;
  max?: number | undefined;
  /**
   * Plot the second series (`series[1]`) against its own y-axis on the right,
   * like matplotlib's `twinx()`. All other series stay on the left axis. Pass
   * `{ min, max }` to fix the right axis's bounds (unset bounds follow its
   * data). Each axis's labels take its series' color. Default false.
   */
  twinx?: boolean | TwinAxis | undefined;
  /** Title below the x-axis. */
  xTitle?: string | AxisTitle | undefined;
  /** Title beside the left y-axis, reading bottom to top. */
  yTitle?: string | AxisTitle | undefined;
  /** Title beside the right y-axis. Shown only with `twinx`. */
  y2Title?: string | AxisTitle | undefined;
  /** Fixed x-axis bounds. Unset bounds follow the data range. */
  xMin?: number | undefined;
  xMax?: number | undefined;
  /** How `[x, y]` x values are read: plain numbers, or ms timestamps. Default 'number'. */
  xType?: 'number' | 'time' | undefined;
  /**
   * Formats x tick labels on the axis (numeric/time x only). Also used for
   * the hover label unless `formatXHover` is set.
   */
  formatX?: ((x: number) => string) | undefined;
  /**
   * Formats the hovered x in the tooltip header and `onHover`'s `label`,
   * separately from the axis. Receives the x value (the index for category
   * data) and the label it would otherwise show. Default: `formatX`.
   */
  formatXHover?: ((x: number, label: string) => string) | undefined;
  /**
   * How quickly the axes follow changes in the data's range: the time in ms
   * to settle (about 95% of the way). A number sets both axes; `{ x, y }`
   * sets them separately, e.g. `{ x: 0, y: 400 }` for a 60 fps stream that
   * scrolls without lag while its y-axis rescales calmly. `false` jumps.
   * Default 300. Disabled when the user prefers reduced motion.
   */
  animate?: boolean | number | AnimateSpeeds | undefined;
  /** Approximate number of y-axis intervals. Default 4. */
  ticks?: number | undefined;
  /** Curve lines with a monotone spline. Default false. */
  smooth?: boolean | undefined;
  /** Draw a marker on every point. Default false (markers show on hover). */
  dots?: boolean | undefined;
  /** Default true. */
  grid?: boolean | undefined;
  /** Axis labels. Default true; set false for sparklines. */
  axes?: boolean | undefined;
  /** Default: shown when there are 2+ named series. */
  legend?: boolean | undefined;
  /** Crosshair and tooltip on hover. Default true. */
  tooltip?: boolean | undefined;
  /** Padding around the plot in CSS px, as one number or [top, right, bottom, left]. */
  padding?: number | readonly [number, number, number, number] | undefined;
  /** Fixed CSS size. Without them the canvas fills its parent's width and keeps its aspect ratio. */
  width?: number | undefined;
  height?: number | undefined;
  /** Defaults to window.devicePixelRatio. */
  pixelRatio?: number | undefined;
  /** 'light', 'dark', 'auto' (follows prefers-color-scheme), or custom overrides on the light theme. */
  theme?: 'light' | 'dark' | 'auto' | Partial<GraphTheme> | undefined;
  /** Formats y values for the axis and tooltip. */
  format?: ((value: number) => string) | undefined;
  onHover?: ((info: HoverInfo | null) => void) | undefined;
  /**
   * Zoom buttons (in, out, box zoom, reset) drawn in a corner of the plot.
   * `true` or a corner shows them; default `'top-right'` when `axes` is on,
   * hidden otherwise. Hidden controls don't disable the zoom methods.
   */
  zoomControls?: boolean | Corner | undefined;
  /**
   * What dragging does: `'hover'`, `'zoom'` or `'select'`. Applied when the
   * value changes, so the graph's own mode changes (the box-zoom button,
   * `setMode`) aren't undone by later updates that repeat it. Default 'hover'.
   */
  mode?: InteractionMode | undefined;
  /**
   * Selected regions. Applied when a new array is passed (by reference), so
   * it works as initial state or, with `onSelect`, as a controlled value.
   */
  selections?: readonly Region[] | undefined;
  /** Each drag adds a region instead of replacing them (Shift-drag always adds). Default false. */
  multiSelect?: boolean | undefined;
  /**
   * How selected regions are shown: `'band'` shades the full plot height;
   * `'area'` fills under each line/area series instead. Default 'band'.
   */
  selectionStyle?: 'band' | 'area' | undefined;
  /** Called when the user (or a method call) changes the selected regions. */
  onSelect?: ((regions: Region[]) => void) | undefined;
  /** Called when the zoom changes; `null` when it resets to fit the data. */
  onZoom?: ((zoom: ZoomRange | null) => void) | undefined;
  /** Called when the mode changes through the box-zoom button, a key or `setMode`. */
  onModeChange?: ((mode: InteractionMode) => void) | undefined;
}
