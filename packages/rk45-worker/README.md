# rk45-worker

An adaptive Dormand–Prince RK4(5) ODE solver. The solver is C compiled to WebAssembly and runs in a Web Worker in browsers or a `worker_threads` worker in Node. You supply the right-hand side `dy/dt = f(t, y; p)` in one of two ways:
- **JavaScript**: no toolchain needed.
- **WebAssembly**: C or C++, either linked into the solver or loaded as a plug-in at runtime.

```js
import { createSolver } from 'rk45-worker';

const solver = await createSolver({
  n: 3,
  rhs: { kind: 'js', module: new URL('./lorenz.js', import.meta.url) },
});
const r = await solver.solve({
  y0: [1, 1, 1], t1: 20, tEval: [0, 5, 10, 15, 20],
  params: [10, 28, 8 / 3], rtol: 1e-6, atol: 1e-9,
});
// r.status === 'ok'; r.y[i*3 + j] = y_j(r.t[i]); r.stats = { nfev, naccept, nreject, ms }
```

## Installing in another project

1. Build and pack the package once. emcc is only needed here, not in projects that use the package:
   ```sh
   cd rk45-worker
   make wasm && make test
   npm pack                    # -> rk45-worker-0.1.0.tgz (includes the prebuilt core .wasm)
   ```
2. Install it in your project:
   ```sh
   npm install /path/to/rk45-worker-0.1.0.tgz
   ```
   To update later: bump `version` in `package.json`, run `npm pack`, and install the new `.tgz`.
3. Put your model files somewhere the web server serves as-is (`public/` in Vite). That means `model.js`, or `model.mjs` + `model.wasm` from `rk45-build`, or `model.wasm` from `rk45-build --plugin`. Refer to them by URL:
   - **Relative URLs resolve against the page**, not against the package.
   - In Node they resolve against `process.cwd()`.
   - `{ kind: 'js', fn }` needs no file at all.

### Vite

No configuration is needed; this was tested with Vite 8.4, in both `vite` dev and `vite build`. Vite detects the package's worker and its `.wasm` and bundles them.

```js
import { createSolver } from 'rk45-worker';
const solver = await createSolver({ n: 3, rhs: { kind: 'plugin', url: '/models/pfr-plugin.wasm' } }); // public/models/
```

The build prints two warnings, both harmless:
- "direct eval" comes from emscripten's dynamic-linking code, used by plug-ins.
- `Module "module" has been externalized` comes from the glue's Node-only branch.

If an older Vite version 404s on the worker or the `.wasm` in dev mode, add `optimizeDeps: { exclude: ['rk45-worker'] }` to `vite.config.js`.

### No bundler

Serve the project folder over HTTP (module workers don't run from `file://`) and map the package name with an import map:

```html
<script type="importmap">{ "imports": { "rk45-worker": "./node_modules/rk45-worker/src/index.js" } }</script>
<script type="module">
  import { createSolver } from 'rk45-worker';
  const solver = await createSolver({ n: 3, rhs: { kind: 'js', module: './models/pfr.js' } });
</script>
```

If you'd rather not serve `node_modules`, copy `node_modules/rk45-worker/src` and `.../dist` into your site, keeping them side by side, and point the import map at the copied `src/index.js`. Serve `.wasm` as `application/wasm`; most servers already do.

### Node

`import { createSolver } from 'rk45-worker'` works directly, using `worker_threads`. An idle solver doesn't keep the process alive.

## Choosing how to supply the RHS

All three backends run the same step loop. They give bit-identical results for the same model, except that `Math.exp` in JS and musl's `exp` in wasm can differ in the last bit.

| `rhs` | How f reaches the solver | When to use |
|---|---|---|
| `{ kind: 'js', module }` / `{ fn }` / `{ source }` | The wasm core calls an imported JS function. `y`, `dydt` and `p` are `Float64Array` views into wasm memory that are created once per solve, so nothing is allocated per call. | Prototyping, or when the RHS is cheap |
| `{ kind: 'linked', module }` | Your C is compiled into the same module as the solver, so the RHS is a direct call that can be inlined. | Fastest; good for production |
| `{ kind: 'plugin', url }` | A tiny side module, often a few hundred bytes, is loaded into the prebuilt core. The solver calls it through a function pointer (`call_indirect`), with no JS in between. | Swapping models at runtime without rebuilding the solver |

Benchmarks: `make bench`, Node 24 on this machine, RHS evaluations per second inside a worker.

| case | js | linked | plugin |
|---|---|---|---|
| Lorenz, n = 3 | 38 M/s | 55 M/s | 50 M/s |
| diffusion chain, n = 300 | 1.25 M/s | 1.77 M/s | 1.73 M/s |

V8's wasm↔JS calls are cheap, so the JS backend is only about 1.4× slower on simple models. WebAssembly pays off as the math inside the RHS gets heavier.

### JavaScript RHS

```js
// lorenz.js
export function rhs(t, y, dydt, p) {
  dydt[0] = p[0] * (y[1] - y[0]);
  dydt[1] = y[0] * (p[1] - y[2]) - y[1];
  dydt[2] = y[0] * y[1] - p[2] * y[2];
}
```

Functions can't be posted to a worker, so there are three ways to supply one:
- `module`: a URL the worker `import()`s. This is the recommended option: it is CSP-safe, debuggable, and your module can import other code.
- `fn`: the function is sent as `fn.toString()`, so it **must not use closures**.
- `source`: a string that is evaluated with `new Function`, which needs `'unsafe-eval'` in your CSP.

Write into `dydt`, and don't keep references to the arrays between calls.

### WebAssembly RHS

```c
// model.c
#include "rk45_model.h"
RK45_MODEL void rk45_model_rhs(double t, const double* y, double* dydt,
                               const double* p, void* ctx) { ... }
```

```sh
npx rk45-build model.c -o public/model.mjs                 # linked   -> { kind: 'linked', module: '/model.mjs' }
npx rk45-build --plugin model.c -o public/model.wasm       # plug-in  -> { kind: 'plugin', url: '/model.wasm' }
npx rk45-build model.c -o out.mjs -- -DMY_FLAG -ffast-math # extra emcc flags after --
```

`rk45-build` needs [emsdk](https://emscripten.org) (`emcc` on PATH, or `EMCC=...`). Plug-ins can use `<math.h>` because the core exports libm to them.

## Solve options

```ts
solver.solve({
  y0, t0 = 0, t1,               // t1 < t0 integrates backwards
  tEval,                        // output times; uses dense output, so no extra steps
  params,                       // passed to the RHS as p; change freely between solves
  rtol = 1e-3, atol = 1e-6,     // atol may be a per-component array
  h0, hmin, hmax, safety = 0.9, maxSteps = 100000,
  sliceSteps = 2000,            // step attempts between yields (cancellation latency)
}, { supersede, signal })
```

- **Failures resolve; they don't throw.** `status` is one of `ok | max_steps | step_underflow | nonfinite | bad_input`. Points reached before the failure are still in `t` / `y`.
- **`supersede: true`** drops queued requests and cancels the one that is running. Those promises reject with `SupersededError`. **`solver.latest(req)`** does the same, but resolves superseded calls to `null`, which suits slider-driven UIs:
  ```js
  slider.oninput = async () => { const r = await solver.latest(req()); if (r) draw(r); };
  ```
- **`signal`**: an `AbortSignal`. Aborting rejects with `CancelledError` at the next slice boundary.
- **`worker: false`** runs the same code in the calling thread. Use it for tests, Node scripts, or when you already have a worker.
- **`coreUrl` / `wasmUrl` / `workerUrl`**: override where the core glue, the core `.wasm` and the worker are loaded from (CDN or custom hosting). Bundlers don't need these.

### Lower-level access

- `Engine.create({ n, rhs })` gives an in-thread solver. `engine.raw` exposes the emscripten module, the `rk45_t*` handle, and the RHS function pointer.
- `loadCore()` instantiates the prebuilt core so you can call `_rk45_*` directly.
- The C API in `include/rk45.h` is complete on its own: you can compile `core/rk45.c` natively or into your own wasm build.

## The solver

- Dormand–Prince 5(4) with FSAL. The local error is controlled in an RMS norm scaled by `atol + rtol·max(|y|, |y_new|)`.
- Automatic initial step (Hairer–Nørsett–Wanner).
- The step can't grow right after a rejection.
- Output at `tEval` uses the 4th-order continuous extension (DOPRI5 `CONTD5`).
- All workspace is allocated once, in `rk45_create`.
- If NaN or Inf appears, the step is shrunk; if that doesn't help, the solve stops with `nonfinite`. It never loops.
- This is an explicit method. For stiff systems (step size set by stability rather than accuracy, as in the diffusion benchmark) an implicit solver would be much faster.

## Development

```sh
make wasm          # dist/rk45-core.{mjs,wasm}
make test          # native C tests + node:test suite (all backends, worker and in-thread)
make test-browser  # headless Chrome smoke test through a real module Worker
make bench
```
