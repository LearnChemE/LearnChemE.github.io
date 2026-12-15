import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSolver, SupersededError, CancelledError } from '../src/index.js';

const ex = (p) => new URL(`../examples/${p}`, import.meta.url);
const lorenzReq = {
  y0: [1, 1, 1], t0: 0, t1: 2, tEval: Array.from({ length: 21 }, (_, i) => i * 0.1),
  params: [10, 28, 8 / 3], rtol: 1e-6, atol: 1e-9,
};
lorenzReq.tEval[20] = 2;
const lorenzBackends = {
  'js module': { kind: 'js', module: ex('lorenz/lorenz.js') },
  linked: { kind: 'linked', module: ex('lorenz/build/lorenz-linked.mjs') },
  plugin: { kind: 'plugin', url: ex('lorenz/build/lorenz-plugin.wasm') },
};

test('all backends, worker and in-thread, give bitwise-identical results', async () => {
  let ref = null;
  for (const worker of [true, false]) {
    for (const [name, rhs] of Object.entries(lorenzBackends)) {
      const s = await createSolver({ n: 3, rhs, worker });
      const r = await s.solve(lorenzReq);
      await s.dispose();
      assert.equal(r.status, 'ok', `${name} worker=${worker}`);
      assert.equal(r.y.length, 21 * 3);
      assert.ok(r.y instanceof Float64Array);
      if (!ref) ref = r.y;
      else assert.deepEqual(r.y, ref, `${name} worker=${worker} differs`);
    }
  }
});

test('js rhs given as a function is shipped to the worker as source', async () => {
  const arrow = (t, y, d, p) => { d[0] = -p[0] * y[0]; };
  const obj = { rhs(t, y, d, p) { d[0] = -p[0] * y[0]; } };
  for (const fn of [arrow, obj.rhs, function named(t, y, d, p) { d[0] = -p[0] * y[0]; }]) {
    const s = await createSolver({ n: 1, rhs: { kind: 'js', fn } });
    const r = await s.solve({ y0: [1], t1: 1, params: [2], rtol: 1e-9, atol: 1e-12 });
    await s.dispose();
    assert.ok(Math.abs(r.yEnd[0] - Math.exp(-2)) < 1e-8, String(r.yEnd[0]));
  }
});

test('params change between solves without re-instantiation', async () => {
  const s = await createSolver({ n: 1, rhs: { kind: 'js', fn: (t, y, d, p) => { d[0] = -p[0] * y[0]; } }, worker: false });
  const a = await s.solve({ y0: [1], t1: 1, params: [1], rtol: 1e-9, atol: 1e-12 });
  const b = await s.solve({ y0: [1], t1: 1, params: [3], rtol: 1e-9, atol: 1e-12 });
  await s.dispose();
  assert.ok(Math.abs(a.yEnd[0] - Math.exp(-1)) < 1e-8);
  assert.ok(Math.abs(b.yEnd[0] - Math.exp(-3)) < 1e-8);
});

test('per-component atol and backward integration', async () => {
  const s = await createSolver({ n: 2, rhs: { kind: 'js', fn: (t, y, d) => { d[0] = y[1]; d[1] = -y[0]; } }, worker: false });
  const r = await s.solve({ y0: [Math.cos(5), -Math.sin(5)], t0: 5, t1: 0, tEval: [5, 2.5, 0], rtol: 1e-10, atol: [1e-12, 1e-12] });
  await s.dispose();
  assert.equal(r.status, 'ok');
  assert.ok(Math.abs(r.y[4] - 1) < 1e-8 && Math.abs(r.y[5]) < 1e-8, String(r.y));
});

const slow = { y0: [1, 1, 1], t1: 500, params: [10, 28, 8 / 3], rtol: 1e-12, atol: 1e-12, sliceSteps: 50, maxSteps: 1e9 };

test('supersede rejects the running request and runs the newest', async () => {
  const s = await createSolver({ n: 3, rhs: lorenzBackends.linked });
  try {
    const first = assert.rejects(s.solve(slow), SupersededError);
    const second = assert.rejects(s.solve(slow, { supersede: true }), SupersededError);
    const third = s.solve(lorenzReq, { supersede: true });
    await first; await second;
    assert.equal((await third).status, 'ok');
    // latest(): superseded calls resolve to null
    const results = await Promise.all([s.latest(slow), s.latest(slow), s.latest(lorenzReq)]);
    assert.deepEqual(results.map((r) => r && r.status), [null, null, 'ok']);
  } finally { await s.dispose(); }
});

test('AbortSignal cancels a running solve', async () => {
  const s = await createSolver({ n: 3, rhs: lorenzBackends.plugin });
  const ac = new AbortController();
  const p = s.solve(slow, { signal: ac.signal });
  setTimeout(() => ac.abort(), 20);
  await assert.rejects(p, CancelledError);
  assert.equal((await s.solve(lorenzReq)).status, 'ok', 'solver usable after cancel');
  await s.dispose();
});

test('failure statuses are reported, not thrown', async () => {
  const s = await createSolver({ n: 1, rhs: { kind: 'js', fn: (t, y, d) => { d[0] = t > 1 ? NaN : -y[0]; } } });
  try {
    const r = await s.solve({ y0: [1], t1: 5, tEval: [0.5, 0.9, 2] });
    assert.equal(r.status, 'nonfinite');
    assert.ok(r.tEnd > 0.99 && r.tEnd <= 1, `stopped at ${r.tEnd}`);
    assert.deepEqual(Array.from(r.t), [0.5, 0.9], 'points before the failure are returned');
    const bad = await s.solve({ y0: [1], t1: 5, tEval: [2, 1] });
    assert.equal(bad.status, 'bad_input');
  } finally { await s.dispose(); }
});

test('errors thrown by a JS rhs reject the solve', async () => {
  const s = await createSolver({ n: 1, rhs: { kind: 'js', fn: () => { throw new RangeError('boom'); } } });
  await assert.rejects(s.solve({ y0: [1], t1: 1 }), /boom/);
  await s.dispose();
});

test('bad plugin bytes fail at createSolver', async () => {
  await assert.rejects(createSolver({ n: 1, rhs: { kind: 'plugin', bytes: new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]) } }));
});

test('PFR example: JS and plug-in backends agree to tolerance', async () => {
  const req = { y0: [290, 0, 305], t1: 5, tEval: Array.from({ length: 401 }, (_, i) => i * 5 / 400), params: [0.6, -10], rtol: 1e-8, atol: 1e-10 };
  req.tEval[400] = 5;
  const a = await createSolver({ n: 3, rhs: { kind: 'js', module: ex('pfr/pfr.js') } });
  const b = await createSolver({ n: 3, rhs: { kind: 'plugin', url: ex('pfr/build/pfr-plugin.wasm') } });
  const [ra, rb] = await Promise.all([a.solve(req), b.solve(req)]);
  await Promise.all([a.dispose(), b.dispose()]);
  assert.equal(ra.status, 'ok');
  // JS Math.exp and musl exp may differ in the last ulp, so compare to tolerance
  for (let i = 0; i < ra.y.length; i++) assert.ok(Math.abs(ra.y[i] - rb.y[i]) <= 1e-7 * Math.abs(ra.y[i]) + 1e-9, `i=${i}`);
});
