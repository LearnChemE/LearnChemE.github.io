// RHS evaluations per second, per backend, measured inside one worker (no transfer cost).
import { createSolver } from '../src/index.js';
const u = (p) => new URL(p, import.meta.url);
const cases = [
  { name: 'lorenz n=3', n: 3, req: { y0: [1, 1, 1], t1: 400, params: [10, 28, 8 / 3], rtol: 1e-9, atol: 1e-9, maxSteps: 1e8 },
    rhs: { js: { kind: 'js', module: u('../examples/lorenz/lorenz.js') }, linked: { kind: 'linked', module: u('../examples/lorenz/build/lorenz-linked.mjs') }, plugin: { kind: 'plugin', url: u('../examples/lorenz/build/lorenz-plugin.wasm') } } },
  { name: 'chain n=300', n: 300, req: { y0: Array.from({ length: 300 }, (_, i) => Math.sin(i / 10)), t1: 40, params: [100, 300], rtol: 1e-6, atol: 1e-9, maxSteps: 1e8 },
    rhs: { js: { kind: 'js', module: u('./chain.js') }, linked: { kind: 'linked', module: u('./build/chain-linked.mjs') }, plugin: { kind: 'plugin', url: u('./build/chain-plugin.wasm') } } },
];
const rows = [];
for (const c of cases) {
  for (const [kind, rhs] of Object.entries(c.rhs)) {
    const s = await createSolver({ n: c.n, rhs });
    await s.solve(c.req); // warm-up (JIT / tier-up)
    let best = Infinity, r;
    for (let i = 0; i < 3; i++) { r = await s.solve(c.req); best = Math.min(best, r.stats.ms); }
    await s.dispose();
    rows.push({ case: c.name, backend: kind, nfev: r.stats.nfev, ms: +best.toFixed(1), 'Mfev/s': +(r.stats.nfev / best / 1e3).toFixed(2) });
  }
}
console.table(rows);
