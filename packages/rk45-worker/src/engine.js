// engine.js - runs the solver in the current thread. Used by the worker, and
// directly when createSolver({ worker: false }).
import { loadBackend } from './backends.js';

export const STATUS = Object.freeze({
  1: 'running', 0: 'ok', [-1]: 'max_steps', [-2]: 'step_underflow', [-3]: 'nonfinite', [-4]: 'bad_input',
});

export class CancelledError extends Error {
  constructor(msg = 'cancelled') { super(msg); this.name = 'CancelledError'; }
}

const yieldNow = typeof setImmediate === 'function'
  ? () => new Promise((r) => setImmediate(r))
  : (() => {
    const ch = new MessageChannel(); const q = [];
    ch.port1.onmessage = () => q.shift()?.();
    return () => new Promise((r) => { q.push(r); ch.port2.postMessage(0); });
  })();

export class Engine {
  /** @param {{ n: number, rhs: object, coreUrl?: string|URL, wasmUrl?: string|URL }} opts */
  static async create(opts) {
    if (!(Number.isInteger(opts.n) && opts.n > 0)) throw new TypeError('n must be a positive integer');
    const backend = await loadBackend(opts.rhs, { coreUrl: opts.coreUrl, wasmUrl: opts.wasmUrl });
    return new Engine(opts.n, backend);
  }

  constructor(n, backend) {
    this.n = n;
    this.backend = backend;
    this.m = backend.module;
    this.s = this.m._rk45_create(n);
    if (!this.s) throw new Error('rk45_create failed');
    this.buf = 0; this.bufCap = 0;
    this.busy = false;
    if (backend.kind === 'js') this._installJsDispatch();
  }

  /** Raw access for advanced users: the emscripten module and the rk45_t* handle. */
  get raw() { return { module: this.m, handle: this.s, rhsPtr: this.backend.rhsPtr }; }

  _installJsDispatch() {
    const n = this.n, m = this.m, fn = this.backend.fn;
    // Every y/dydt pointer the core passes lies in its 10*n workspace block
    // (y, ynew, ys, K[0..6]), so views are found by index, not created per call.
    let views = null, base = 0, buffer = null, pView = null;
    const empty = new Float64Array(0);
    this._resetViews = (pPtr, np) => {
      buffer = m.HEAPF64.buffer;
      base = m._rk45_y_current(this.s);
      views = Array.from({ length: 10 }, (_, i) => new Float64Array(buffer, base + i * n * 8, n));
      pView = np > 0 ? new Float64Array(buffer, pPtr, np) : empty;
    };
    const stride = n * 8;
    m.rk45JsRhs = (t, yPtr, dPtr) => {
      fn(t, views[(yPtr - base) / stride], views[(dPtr - base) / stride], pView);
    };
  }

  _alloc(doubles) {
    if (doubles > this.bufCap) {
      if (this.buf) this.m._free(this.buf);
      this.bufCap = Math.max(doubles, this.bufCap * 2, 64);
      this.buf = this.m._malloc(this.bufCap * 8);
      if (!this.buf) throw new Error('out of wasm memory');
    }
    return this.buf;
  }

  /**
   * @param {object} req  see SolveRequest in index.d.ts
   * @param {() => boolean} [shouldCancel] checked between slices
   */
  async solve(req, shouldCancel) {
    if (this.busy) throw new Error('engine busy');
    this.busy = true;
    try { return await this._solve(req, shouldCancel); } finally { this.busy = false; }
  }

  async _solve(req, shouldCancel) {
    const { n, m, s } = this;
    const y0 = req.y0;
    if (!y0 || y0.length !== n) throw new TypeError(`y0 must have length ${n}`);
    const t0 = req.t0 ?? 0, t1 = req.t1;
    if (typeof t1 !== 'number') throw new TypeError('t1 is required');
    const tEval = req.tEval ?? null;
    const params = req.params ?? null;
    const ne = tEval ? tEval.length : 0, np = params ? params.length : 0;
    const atolVec = (req.atol != null && typeof req.atol !== 'number') ? req.atol : null;
    if (atolVec && atolVec.length !== n) throw new TypeError(`atol array must have length ${n}`);

    // layout: [y0 n][p np][tEval ne][out ne*n][atol n]
    const base = this._alloc(n + np + ne + ne * n + (atolVec ? n : 0));
    const H = m.HEAPF64; // read after malloc: memory may have grown
    let o = base >> 3;
    const y0Ptr = o * 8; H.set(y0, o); o += n;
    const pPtr = o * 8; if (np) H.set(params, o); o += np;
    const tPtr = o * 8; if (ne) H.set(tEval, o); o += ne;
    const outPtr = o * 8; o += ne * n;
    const atolPtr = o * 8; if (atolVec) H.set(atolVec, o);

    m._rk45_set_tol(s, req.rtol ?? 1e-3, typeof req.atol === 'number' ? req.atol : 1e-6);
    m._rk45_set_atol_vec(s, atolVec ? atolPtr : 0);
    m._rk45_set_step(s, req.h0 ?? 0, req.hmin ?? 0, req.hmax ?? 0);
    m._rk45_set_safety(s, req.safety ?? 0.9);
    m._rk45_set_max_steps(s, req.maxSteps ?? 100000);
    if (this._resetViews) this._resetViews(pPtr, np);

    const t0ms = performance.now();
    let st = m._rk45_begin(s, this.backend.rhsPtr, 0, pPtr, y0Ptr, t0, t1, ne ? tPtr : 0, ne, ne ? outPtr : 0);
    if (st === 0) {
      const advance = this.backend.linked ? m._rk45_advance_linked : m._rk45_advance;
      const slice = req.sliceSteps ?? 2000;
      for (;;) {
        st = advance(s, slice);
        if (st !== 1) break;
        await yieldNow();
        if (shouldCancel?.()) throw new CancelledError();
      }
    }
    const ms = performance.now() - t0ms;

    const H2 = m.HEAPF64;
    const nOut = m._rk45_n_out(s);
    const yEndPtr = m._rk45_y_current(s) >> 3;
    return {
      status: STATUS[st] ?? String(st),
      code: st,
      t: tEval ? Float64Array.from(tEval.slice(0, nOut)) : new Float64Array(0),
      y: H2.slice(outPtr >> 3, (outPtr >> 3) + nOut * n),
      tEnd: m._rk45_t_current(s),
      yEnd: H2.slice(yEndPtr, yEndPtr + n),
      stats: { nfev: m._rk45_nfev(s), naccept: m._rk45_naccept(s), nreject: m._rk45_nreject(s), ms },
    };
  }

  dispose() {
    if (this.buf) this.m._free(this.buf);
    if (this.s) this.m._rk45_destroy(this.s);
    this.buf = 0; this.s = 0;
  }
}
