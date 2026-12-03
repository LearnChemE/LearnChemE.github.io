import { Graph } from 'compact-graph';
import { currentTheme, onTheme } from './theme';

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const out = document.getElementById('hover-out')!;

const graphs: Graph[] = [
  new Graph('#line', {
    labels: days,
    series: [
      { name: 'This week', data: [1200, 1850, 1640, 2210, 2480, 1720, 1390] },
      { name: 'Last week', data: [980, 1420, 1510, 1880, 2050, 1600, 1210] },
    ],
    dots: true,
    theme: currentTheme(),
    onHover: (info) => {
      out.textContent = info
        ? `${info.label}: ${info.values.map((v) => `${v.name} ${v.value}`).join(', ')}`
        : 'Hover the graph';
    },
    grid: false
  }),
  new Graph('#bar', {
    type: 'bar',
    labels: ['Q1', 'Q2', 'Q3', 'Q4'],
    series: [
      { name: '2025', data: [42_000, 51_500, 48_200, 63_900] },
      { name: '2026', data: [47_800, 58_100, 61_000, 72_400] },
    ],
    format: (v) => `$${Math.round(v / 1000)}k`,
    yTitle: { text: 'Revenue', bold: true },
    theme: currentTheme(),
    grid: false
  }),
  // Two series with very different scales, each on its own y-axis.
  new Graph('#twin', {
    series: [
      { name: 'Temperature (K)', data: Array.from({ length: 21 }, (_, i) => [i * 3, 300 + 80 * (1 - Math.exp(-i / 5))] as [number, number]) },
      { name: 'Conversion', data: Array.from({ length: 21 }, (_, i) => [i * 3, 1 - Math.exp(-i / 7)] as [number, number]) },
    ],
    twinx: { min: 0, max: 1 },
    xTitle: 'Time (min)',
    formatXHover: (x) => `t = ${x.toFixed(1)} min`,
    yTitle: 'Temperature (K)',
    y2Title: { text: 'Conversion', align: 'end', fontSize: 11 },
    theme: currentTheme(),
    grid: false,
  }),
];

// Live data at 60 fps: one [timestamp, value] point per animation frame,
// keeping the last 10 s. The x-axis follows instantly (it already moves one
// frame per frame, so it scrolls smoothly), while the y-axis eases over
// 500 ms so rescaling stays calm. Every few seconds the signal drifts to a
// new level to show the y transition.
const WINDOW = 10_000;
const live: [number, number][] = [];
let level = 50;
let value = 50;
let nextShift = 0;
const liveGraph = new Graph('#live', {
  type: 'area',
  xType: 'time',
  animate: { x: 0, y: 500 },
  series: [{ name: 'Requests/s', data: live }],
  theme: currentTheme(),
  grid: false
});
graphs.push(liveGraph);
function frame(t: number) {
  const now = Date.now();
  if (t > nextShift) {
    level = 20 + Math.random() * 180;
    nextShift = t + 2500 + Math.random() * 2500;
  }
  // Add uniform per-frame noise in [-2, 2] to a 2% step toward the current
  // level, then clamp at zero so the simulated request rate stays nonnegative.
  value = Math.max(0, value + (level - value) * 0.02 + (Math.random() - 0.5) * 4);
  live.push([now, value]);
  while (live.length && live[0]![0] < now - WINDOW) live.shift();
  liveGraph.setData([{ name: 'Requests/s', data: live }]);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Sparklines: no axes or grid.
const walk = (n: number, start: number) => {
  const a = [start];
  for (let i = 1; i < n; i++) a.push(Math.max(0, a[i - 1]! + (Math.random() - 0.5) * 10));
  return a;
};
const spark = { axes: false, grid: false, smooth: true, theme: currentTheme() } as const;
graphs.push(
  new Graph('#spark1', { ...spark, series: [{ name: 'CPU', data: walk(40, 40) }] }),
  new Graph('#spark2', { ...spark, type: 'area', series: [{ name: 'Memory', data: walk(40, 60) }] }),
  new Graph('#spark3', {
    ...spark,
    series: [{ name: 'Gaps', data: [3, 5, 4, null, null, 6, 7, 5, null, 4, 6, 8, 7] }],
  }),
);

onTheme((mode) => graphs.forEach((g) => g.update({ theme: mode })));
