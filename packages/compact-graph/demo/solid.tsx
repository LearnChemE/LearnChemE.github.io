import { createSignal, For, Show } from 'solid-js';
import { render } from '@solidjs/web';
import {
  CompactGraph,
  integrate,
  sliceData,
  type Graph,
  type InteractionMode,
  type Region,
  type SeriesType,
  type ZoomRange,
} from 'compact-graph/solid';
import { currentTheme, onTheme } from './theme';

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Each randomize picks a new magnitude too, so the y range changes sharply
// and the axis transition is visible.
const randomSet = () => {
  const scale = [1, 5, 20, 200][Math.floor(Math.random() * 4)]!;
  const one = () => months.map(() => Math.round((20 + Math.random() * 80) * scale));
  return [one(), one(), one()];
};
const types: readonly SeriesType[] = ['line', 'area', 'bar'];

function App() {
  const [type, setType] = createSignal<SeriesType>('line');
  const [smooth, setSmooth] = createSignal(false);
  const [legend, setLegend] = createSignal(true);
  const [twinx, setTwinx] = createSignal(false);
  const [titles, setTitles] = createSignal(false);
  const [count, setCount] = createSignal(2);
  const [data, setData] = createSignal(randomSet());
  const [theme, setTheme] = createSignal(currentTheme());
  const [hover, setHover] = createSignal('');
  onTheme(setTheme);

  const series = () =>
    data()
      .slice(0, count())
      .map((d, i) => ({ name: `Product ${String.fromCharCode(65 + i)}`, data: d }));

  return (
    <section class="card">
      <div class="controls">
        <For each={types}>
          {(t) => (
            <label>
              <input type="radio" name="type" checked={type() === t} onChange={() => setType(t)} /> {t}
            </label>
          )}
        </For>
        <label>
          <input type="checkbox" checked={smooth()} onChange={(e) => setSmooth(e.currentTarget.checked)} /> smooth
        </label>
        <label>
          <input type="checkbox" checked={legend()} onChange={(e) => setLegend(e.currentTarget.checked)} /> legend
        </label>
        <label>
          <input type="checkbox" checked={twinx()} onChange={(e) => setTwinx(e.currentTarget.checked)} /> twinx
        </label>
        <label>
          <input type="checkbox" checked={titles()} onChange={(e) => setTitles(e.currentTarget.checked)} /> titles
        </label>
        <label>
          series{' '}
          <input type="range" min="1" max="3" value={count()} onInput={(e) => setCount(+e.currentTarget.value)} />
        </label>
        <button type="button" onClick={() => setData(randomSet())}>
          Randomize
        </button>
      </div>
      <CompactGraph
        height={220}
        labels={months}
        series={series()}
        type={type()}
        smooth={smooth()}
        legend={legend()}
        twinx={twinx()}
        xTitle={titles() ? 'Month' : undefined}
        yTitle={titles() ? 'Units sold' : undefined}
        y2Title={titles() ? 'Product B units' : undefined}
        theme={theme()}
        onHover={(info) => setHover(info ? `${info.label} · ${info.values.map((v) => v.value).join(' / ')}` : '')}
      />
      <p class="hint">{hover() || 'Hover the graph'}</p>
    </section>
  );
}

// ---- Zoom & selection: a gas chromatogram whose peaks you integrate ----

// Gaussian peaks on a slightly drifting, noisy baseline: retention time
// (min) against detector signal (mV). Ethanol and 1-propanol are close but
// resolved, so their ±3σ windows don't overlap.
const PEAKS = [
  { t: 1.8, h: 42, w: 0.07, name: 'Methanol' },
  { t: 3.1, h: 88, w: 0.09, name: 'Ethanol' },
  { t: 3.7, h: 30, w: 0.08, name: '1-Propanol' },
  { t: 6.2, h: 64, w: 0.14, name: '1-Butanol' },
  { t: 9.4, h: 21, w: 0.22, name: '1-Pentanol' },
];
const chromatogram = (scale: readonly number[], seed: number): [number, number][] => {
  let s = seed;
  const noise = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 0.6;
  return Array.from({ length: 601 }, (_, i) => {
    const t = i * 0.02;
    let y = 1.5 + 0.08 * t + noise();
    PEAKS.forEach((p, k) => (y += p.h * scale[k]! * Math.exp(-((t - p.t) ** 2) / (2 * p.w ** 2))));
    return [t, Math.round(y * 100) / 100] as [number, number];
  });
};
const SAMPLE = chromatogram([1, 1, 1, 1, 1], 7);
const STANDARD = chromatogram([0.8, 1.1, 0.6, 0.9, 1.3], 11);
const modes: readonly { value: InteractionMode; label: string }[] = [
  { value: 'hover', label: 'Hover / pan' },
  { value: 'zoom', label: 'Box zoom' },
  { value: 'select', label: 'Select' },
];

function ZoomSelectDemo() {
  let graph: Graph | undefined;
  const [mode, setMode] = createSignal<InteractionMode>('select');
  const [regions, setRegions] = createSignal<Region[]>([]);
  const [multi, setMulti] = createSignal(true);
  const [style, setStyle] = createSignal<'band' | 'area'>('area');
  const [zoom, setZoom] = createSignal<ZoomRange | null>(null);
  const [standard, setStandard] = createSignal(false);
  const [theme, setTheme] = createSignal(currentTheme());
  onTheme(setTheme);

  const series = () => [
    { name: 'Sample', data: SAMPLE },
    ...(standard() ? [{ name: 'Standard', data: STANDARD }] : []),
  ];
  // Area above the baseline: subtract the straight line between the
  // region's edge values, as a GC integrator drops a baseline under a peak.
  const peakArea = (data: [number, number][], r: Region) => {
    const runs = sliceData(data, r.x0, r.x1);
    const first = runs[0]?.[0];
    const last = runs[runs.length - 1]?.at(-1);
    if (!first || !last) return 0;
    const base = ((first[1] + last[1]) / 2) * (last[0] - first[0]);
    return integrate(data, r.x0, r.x1) - base;
  };
  const rows = () =>
    regions().map((r) => ({
      r,
      areas: series().map((s) => ({ name: s.name, raw: integrate(s.data, r.x0, r.x1), peak: peakArea(s.data, r) })),
    }));
  const total = () => rows().reduce((sum, row) => sum + row.areas[0]!.peak, 0);
  // Select every known peak through the API, ±3σ around each.
  const selectPeaks = () =>
    setRegions(PEAKS.map((p) => ({ x0: p.t - 3 * p.w, x1: p.t + 3 * p.w })));
  const fmt = (v: number, d = 2) => v.toFixed(d);

  return (
    <section class="card">
      <h3>Zoom &amp; selection · GC peak integration</h3>
      <div class="controls">
        <div class="segmented" role="radiogroup" aria-label="Drag mode">
          <For each={modes}>
            {(m) => (
              <button
                type="button"
                role="radio"
                aria-checked={mode() === m.value ? "true" : "false"}
                class={{ on: mode() === m.value }}
                onClick={() => setMode(m.value)}
              >
                {m.label}
              </button>
            )}
          </For>
        </div>
        <label>
          <input type="checkbox" checked={multi()} onChange={(e) => setMulti(e.currentTarget.checked)} /> multi-select
        </label>
        <label>
          <input
            type="checkbox"
            checked={style() === 'area'}
            onChange={(e) => setStyle(e.currentTarget.checked ? 'area' : 'band')}
          />{' '}
          fill under curve
        </label>
        <label>
          <input type="checkbox" checked={standard()} onChange={(e) => setStandard(e.currentTarget.checked)} /> standard
        </label>
      </div>
      <div class="controls">
        <button type="button" onClick={() => graph?.zoomIn()}>Zoom in</button>
        <button type="button" onClick={() => graph?.zoomOut()}>Zoom out</button>
        <button type="button" onClick={() => graph?.resetZoom()} disabled={!zoom()}>
          Reset zoom
        </button>
        <button
          type="button"
          disabled={!regions().length}
          onClick={() => {
            const r = regions();
            const pad = (r[r.length - 1]!.x1 - r[0]!.x0) * 0.1;
            graph?.zoomTo({ x0: r[0]!.x0 - pad, x1: r[r.length - 1]!.x1 + pad });
          }}
        >
          Zoom to selection
        </button>
        <button type="button" onClick={selectPeaks}>Select all peaks</button>
        <button type="button" onClick={() => setRegions([])} disabled={!regions().length}>
          Clear selection
        </button>
      </div>
      <CompactGraph
        ref={(g) => (graph = g)}
        height={260}
        series={series()}
        theme={theme()}
        mode={mode()}
        onModeChange={setMode}
        selections={regions()}
        onSelect={setRegions}
        multiSelect={multi()}
        selectionStyle={style()}
        onZoom={setZoom}
        animate={200}
        xTitle="Retention time (min)"
        yTitle="Signal (mV)"
        formatXHover={(x) => `t = ${x.toFixed(2)} min`}
        format={(v) => v.toFixed(Math.abs(v) < 10 ? 1 : 0)}
      />
      <p class="hint">
        {mode() === 'select'
          ? 'Drag across a peak to integrate it. Click a region to remove it; Shift-drag adds one.'
          : mode() === 'zoom'
            ? 'Drag a box to zoom in (a flat drag zooms time only).'
            : 'Drag to pan once zoomed; double-click resets. Keys: + − 0 when focused.'}{' '}
        View:{' '}
        {zoom() ? `${fmt(zoom()!.x0)}–${fmt(zoom()!.x1)} min` : 'full range'}
      </p>
      <Show when={rows().length} fallback={<p class="hint">No regions selected.</p>}>
        <table class="regions">
          <thead>
            <tr>
              <th>Region (min)</th>
              <For each={series()}>{(s) => <th>{s.name} area</th>}</For>
              <For each={series()}>{(s) => <th>{s.name} peak</th>}</For>
              <Show when={standard()}>
                <th>Ratio</th>
              </Show>
            </tr>
          </thead>
          <tbody>
            <For each={rows()}>
              {(row) => (
                <tr>
                  <td>
                    {fmt(row.r.x0)} – {fmt(row.r.x1)}
                  </td>
                  <For each={row.areas}>{(a) => <td>{fmt(a.raw)}</td>}</For>
                  <For each={row.areas}>{(a) => <td>{fmt(a.peak)}</td>}</For>
                  <Show when={standard()}>
                    <td>{fmt(row.areas[0]!.peak / row.areas[1]!.peak, 3)}</td>
                  </Show>
                </tr>
              )}
            </For>
          </tbody>
        </table>
        <p class="hint">
          Areas in mV·min. “Area” integrates the whole signal; “peak” subtracts the straight baseline between the
          region’s edges. Sample peak total: {fmt(total())}
        </p>
      </Show>
    </section>
  );
}

render(
  () => (
    <>
      <App />
      <ZoomSelectDemo />
    </>
  ),
  document.getElementById('solid-root')!,
);
