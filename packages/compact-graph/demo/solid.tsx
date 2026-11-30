import { createSignal, For } from 'solid-js';
import { render } from '@solidjs/web';
import { CompactGraph, type SeriesType } from 'compact-graph/solid';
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

render(() => <App />, document.getElementById('solid-root')!);
