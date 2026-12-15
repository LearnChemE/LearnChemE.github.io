# compact-graph

A tiny canvas graph (line, area, bar, sparkline) with **no runtime dependencies**.
Use it from vanilla JS/TS, from a `<script>` tag, or through a thin Solid wrapper.

~11 kB gzipped as a standalone script.

## Install

```sh
npm install compact-graph          # or a local path: npm install ../compact-graph
```

### Vanilla (ESM)

```ts
import { Graph } from 'compact-graph';

const graph = new Graph('#chart', {        // a canvas, a selector, or a container element
  labels: ['Mon', 'Tue', 'Wed'],
  series: [{ name: 'Visits', data: [120, 180, 150] }],
});

// Numeric or time x: pass [x, y] pairs.
new Graph('#live', { xType: 'time', series: [{ data: [[Date.now() - 1000, 4], [Date.now(), 7]] }] });

graph.update({ type: 'bar', theme: 'dark' }); // merge options and redraw
graph.setData([{ name: 'Visits', data: [90, 200, 170] }]);
graph.destroy();                              // remove listeners/observers
```

### Script tag

```html
<div id="chart"></div>
<script src="compact-graph.min.js"></script>
<script>
  CompactGraph.createGraph('#chart', {
    height: 200,
    series: [{ data: [3, 5, 4, 8] }],
  });
</script>
```

The file is `dist/compact-graph.min.js` (also exported as `compact-graph/min` and
set as the `unpkg`/`jsdelivr` entry). It exposes `window.CompactGraph` with
everything the ESM entry exports.

### Solid (2.x)

```tsx
import { CompactGraph } from 'compact-graph/solid';

<CompactGraph height={220} labels={months} series={series()} type={type()} ref={(g) => …} />
```

The wrapper only creates the canvas, forwards props to `graph.update()`, and
calls `destroy()` on cleanup. `solid-js` is an optional peer dependency and is
never bundled into the core. Pass new arrays to redraw; mutating nested store
values in place is not tracked.

## Options

| Option | Default | |
|---|---|---|
| `series` | `[]` | `{ data, name?, color?, type? }[]`. `data` is y values (x = index) or `[x, y]` pairs sorted by x. A `null` y leaves a gap. |
| `labels` | – | X-axis labels, one per index. Ignored when series use `[x, y]` pairs. |
| `type` | `'line'` | `'line' \| 'area' \| 'bar'`; series can override. Mixed types share the axis. |
| `min` / `max` | follow the data | Fixed y bounds. Bars and areas always include 0. |
| `twinx` | `false` | Plot `series[1]` against its own y-axis on the right (other series stay on the left). `{ min, max }` fixes the right axis's bounds. Each axis's labels take its series' color; gridlines follow the left axis. |
| `xMin` / `xMax` | follow the data | Fixed x bounds (for `[x, y]` data; index units otherwise). |
| `xType` | `'number'` | `'time'` reads `[x, y]` x values as ms timestamps, with ticks on whole seconds/minutes/hours/days. |
| `formatX` | `1.2k` / `hh:mm:ss` | `(x) => string` for x tick labels (numeric/time x), and the hover label unless `formatXHover` is set. |
| `formatXHover` | `formatX` | `(x, label) => string` for the hovered x in the tooltip header and `onHover`'s `label`, independent of the axis. `x` is the index for category data; `label` is what would show otherwise. |
| `animate` | `300` | How fast the axes follow range changes: settle time in ms (~95% of the way). A number sets both axes; `{ x, y }` sets each (0 = follow instantly). `false` jumps. Off when the user prefers reduced motion. |
| `xTitle` / `yTitle` / `y2Title` | – | Axis titles: below the x-axis, beside the left y-axis, and beside the right y-axis (`y2Title` shows only with `twinx`). Y titles read bottom to top. A string, or `{ text, align?, fontSize?, bold?, gap?, color? }`: `align` is `'center'` (default), `'start'` (left / bottom) or `'end'` (right / top); `fontSize` defaults to the theme size + 1; `gap` is the px space to the tick labels (default 4); `color` defaults to the theme text color, or each axis's series color with `twinx`. |
| `ticks` | `4` | Approximate number of y intervals. |
| `smooth` | `false` | Monotone spline (never overshoots the data). |
| `dots` | `false` | Markers on every point (they always show on hover). |
| `grid` | `true` | Horizontal gridlines at the y ticks. |
| `axes` | `true` | 1px x and y axis lines with tick marks and labels (black in the light theme). Turn off with `grid` for a sparkline. |
| `legend` | 2+ named series | |
| `tooltip` | `true` | Crosshair and tooltip on hover/touch. |
| `padding` | `8` (`2` without axes) | Number or `[top, right, bottom, left]`. |
| `width` / `height` | – | Fixed CSS px size. |
| `pixelRatio` | `devicePixelRatio` | |
| `theme` | `'light'` | `'light' \| 'dark' \| 'auto'` or a partial `GraphTheme` override. |
| `format` | `1.2k` style | `(value) => string` for axis and tooltip values. |
| `onHover` | – | `(info: { index, label, values } \| null) => void` |
| `zoomControls` | `'top-right'` (off without `axes`) | Zoom in / out / box zoom / reset buttons in a plot corner: `true`, `false` or `'top-left' \| 'top-right' \| 'bottom-left' \| 'bottom-right'`. They show while the pointer is on the graph (always on touch-only screens). |
| `mode` | `'hover'` | What dragging does: `'hover'` (pans once zoomed), `'zoom'` (box zoom) or `'select'` (pick x ranges). Applied when the value changes. |
| `selections` | `[]` | Selected regions `{ x0, x1 }[]`. Applied when a new array is passed, so it works as initial state or as a controlled value with `onSelect`. Overlapping regions merge. |
| `multiSelect` | `false` | Each drag adds a region instead of replacing (Shift-drag always adds). |
| `selectionStyle` | `'band'` | `'band'` shades the plot height; `'area'` fills under each line/area series. |
| `onSelect` | – | `(regions: Region[]) => void`, after a drag/click changes the selection or a selection method is called. |
| `onZoom` | – | `(zoom: { x0, x1, y0?, y1? } \| null) => void`; `null` when the view fits the data again. |
| `onModeChange` | – | `(mode) => void` when the box-zoom button, Escape or `setMode` changes the mode. |

## Zoom and selection

Every graph with axes gets zoom buttons in a corner: **+** / **−** zoom about
the center, the dashed box toggles box-zoom mode, and the house resets. Once
zoomed, drag to pan and double-click to reset. A focused graph also takes the
keys `+`, `-`, `0` and `Escape`. While zoomed in on x, the y-axis fits the
visible data unless the zoom sets y too.

```ts
graph.zoomIn();                     // or zoomIn(factor = 1.5, aroundX?)
graph.zoomOut();                    // stops at the full data range
graph.zoomTo({ x0: 2, x1: 4 });     // y fits the visible data; add y0/y1 to fix it
graph.resetZoom();
graph.zoom;                         // { x0, x1, y0?, y1? } | null
```

Selection mode lets the user drag across x ranges, which the app then
analyses. A click on a region removes it.

```ts
import { Graph, integrate, sliceData } from 'compact-graph';

const graph = new Graph('#chart', {
  series: [{ name: 'Signal', data }],
  selectionStyle: 'area',
  onSelect: (regions) => {
    for (const { x0, x1 } of regions) console.log(x0, x1, integrate(data, x0, x1));
  },
});
graph.setMode('select');            // 'hover' | 'zoom' | 'select'
graph.selections;                   // [{ x0, x1 }, …], sorted
graph.setSelections([{ x0: 1, x1: 2 }]);
graph.clearSelections();
```

`integrate(data, x0, x1)` is the trapezoidal area under the straight-line
polyline the graph draws, with the region's edges interpolated; gaps count as
zero and values below zero subtract. `sliceData(data, x0, x1)` returns the
`[x, y]` runs inside a range (edges interpolated, split at gaps) for any other
calculation. Both accept the same `data` as a series, and both are also
exported from `compact-graph/solid`.

In Solid, pass `mode`/`selections` as props with `onModeChange`/`onSelect`
to keep them in signals, and use `ref` for the zoom methods:

```tsx
let graph!: Graph;
const [regions, setRegions] = createSignal<Region[]>([]);

<CompactGraph ref={(g) => (graph = g)} series={series()} mode="select"
  selections={regions()} onSelect={setRegions} />
<button onClick={() => graph.zoomIn()}>Zoom in</button>
```

**Axes:** unless `min`/`max`/`xMin`/`xMax` are set, the axes follow the data's
actual range (with a little y headroom), rather than snapping outward to round
numbers. Tick marks sit at round values inside that range, at exactly the same
positions the data uses, and everything plotted is clipped to the area inside
the axes. When the ranges change (new data, a different magnitude, a scrolling
time window), the axes ease to the new ranges.

The easing chases its target rather than replaying a fixed tween, so it stays
smooth however often data arrives and at any frame rate. For streaming data,
let x follow instantly and ease only y:

```ts
// One point per animation frame, last 10 s visible.
const graph = new Graph('#live', { xType: 'time', animate: { x: 0, y: 500 }, series: [{ data }] });
function frame() {
  data.push([Date.now(), read()]);
  while (data[0][0] < Date.now() - 10_000) data.shift();
  graph.setData([{ data }]);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
```

**Sizing:** without `width`, the canvas fills its parent's width. Without
`height`, it keeps the aspect ratio of its `width`/`height` attributes (default
300×150), so `<canvas height="28">` gives a sparkline strip, or you can set a
CSS height. It redraws on resize through `ResizeObserver`.

## Development

```sh
npm run dev         # demo at http://localhost:5173/demo/ (vanilla + Solid, HMR from src/)
npm test            # vitest
npm run typecheck
npm run build       # dist/: ESM + .d.ts (tsc) and compact-graph.min.js (vite)
npm run build:demo  # static demo in dist-demo/
```

`demo/cdn.html` loads the built `dist/compact-graph.min.js` through a plain
script tag; run `npm run build:min` before opening it.

### Layout

```
src/
  graph.ts   Graph class: layout, rendering, hover, resize, themes
  scale.ts   nice ticks, number formatting, monotone spline tangents
  types.ts   public option types
  index.ts   core entry (also the minified build's entry)
  analysis.ts  sliceData / integrate for selected regions
  solid.ts   Solid wrapper (no JSX, compiled by plain tsc)
demo/        Vite dev demo
```
