export type Vec = ArrayLike<number>;

/** dydt[i] = f_i(t, y; p). Write into dydt; do not keep references to the arrays. */
export type RhsFunction = (t: number, y: Float64Array, dydt: Float64Array, p: Float64Array) => void;

export type RhsDescriptor =
  /** ES module exporting `rhs` (or `export`-named function, or default). Imported inside the worker. */
  | { kind: 'js'; module: string | URL; export?: string }
  /** Function source text, evaluated with `new Function` in the worker (no closures; CSP needs 'unsafe-eval'). */
  | { kind: 'js'; source: string }
  /** A function. With worker: true it is sent as fn.toString(), so it must not use closures. */
  | { kind: 'js'; fn: RhsFunction }
  /** Module built with `rk45-build model.c -o model.mjs`: core + model linked together (fastest). */
  | { kind: 'linked'; module: string | URL }
  /** Side module built with `rk45-build --plugin model.c -o model.wasm`, loaded into the prebuilt core. */
  | { kind: 'plugin'; url: string | URL }
  | { kind: 'plugin'; bytes: ArrayBuffer | Uint8Array };

export interface SolverOptions {
  /** System dimension (fixed for the solver's lifetime). */
  n: number;
  rhs: RhsDescriptor;
  /** Run in a Web Worker / worker_threads worker (default true). false runs in the calling thread. */
  worker?: boolean;
  /** Override the location of rk45-core.mjs (CDNs, custom hosting). Bundlers don't need this. */
  coreUrl?: string | URL;
  /** Override the location of rk45-core.wasm. */
  wasmUrl?: string | URL;
  /** Override the location of the worker entry (browser: worker.js, Node: worker-node.js). */
  workerUrl?: string | URL;
}

export interface SolveRequest {
  y0: Vec;
  /** default 0 */
  t0?: number;
  /** may be < t0 to integrate backwards */
  t1: number;
  /** Output times, monotonic in the direction of integration, within [t0, t1]. Dense output: no extra steps. */
  tEval?: Vec;
  /** Parameter vector passed to the RHS as p. Change it per solve; nothing is re-instantiated. */
  params?: Vec;
  /** default 1e-3 */
  rtol?: number;
  /** scalar or per-component; default 1e-6 */
  atol?: number | Vec;
  /** initial step; 0/undefined = automatic */
  h0?: number;
  /** fail with 'step_underflow' below this step; default 0 */
  hmin?: number;
  /** default |t1 - t0| */
  hmax?: number;
  /** default 0.9 */
  safety?: number;
  /** total step attempts before 'max_steps'; default 100000 */
  maxSteps?: number;
  /** step attempts between yields to the event loop (cancellation latency); 0 = never yield. default 2000 */
  sliceSteps?: number;
}

export type SolveStatus = 'ok' | 'max_steps' | 'step_underflow' | 'nonfinite' | 'bad_input';

export interface SolveResult {
  status: SolveStatus;
  code: number;
  /** tEval points reached (all of them when status is 'ok') */
  t: Float64Array;
  /** row-major, t.length * n values: y[i*n + j] = y_j(t[i]) */
  y: Float64Array;
  tEnd: number;
  yEnd: Float64Array;
  stats: { nfev: number; naccept: number; nreject: number; ms: number };
}

export interface Solver {
  readonly n: number;
  /** Queue a solve. supersede: drop queued requests and cancel the running one (they reject with SupersededError). */
  solve(req: SolveRequest, opts?: { supersede?: boolean; signal?: AbortSignal }): Promise<SolveResult>;
  /** solve(req, { supersede: true }), but superseded calls resolve to null. Made for sliders. */
  latest(req: SolveRequest, opts?: { signal?: AbortSignal }): Promise<SolveResult | null>;
  dispose(): Promise<void>;
}

export function createSolver(options: SolverOptions): Promise<Solver>;

export class SupersededError extends Error {}
export class CancelledError extends Error {}

export const STATUS: Readonly<Record<number, string>>;

/** Low level: run in the current thread and reach the raw wasm exports. */
export class Engine {
  static create(opts: { n: number; rhs: RhsDescriptor; coreUrl?: string | URL; wasmUrl?: string | URL }): Promise<Engine>;
  readonly n: number;
  readonly raw: { module: any; handle: number; rhsPtr: number };
  solve(req: SolveRequest, shouldCancel?: () => boolean): Promise<SolveResult>;
  dispose(): void;
}

/** Instantiate the prebuilt core module (rk45_* exports, malloc/free, HEAPF64). */
export function loadCore(coreUrl?: string | URL, moduleArg?: object, wasmUrl?: string | URL): Promise<any>;
