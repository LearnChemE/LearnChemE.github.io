// index.js - main-thread API.
import { createHandler } from './protocol.js';

export { Engine, STATUS } from './engine.js';
export { loadCore } from './backends.js';

export class SupersededError extends Error {
  constructor(m = 'superseded by a newer request') { super(m); this.name = 'SupersededError'; }
}
export class CancelledError extends Error {
  constructor(m = 'cancelled') { super(m); this.name = 'CancelledError'; }
}

const isNode = typeof process !== 'undefined' && !!process.versions?.node && typeof window === 'undefined';
const href = (u) => (u instanceof URL ? u.href : u);

/**
 * Resolve a user URL on the calling thread. Inside the worker a relative URL
 * would resolve against the worker script (in node_modules), not the page.
 * Absolute URLs also keep Vite's dev server from rewriting runtime imports
 * of files in public/ (it only touches URLs starting with '/' or '.').
 */
async function absolute(u) {
  if (u == null) return undefined;
  const s = href(u);
  if (/^[a-z][a-z0-9+.-]+:/i.test(s)) return s; // http:, file:, blob:, data:, ...
  if (typeof document !== 'undefined') return new URL(s, document.baseURI).href;
  if (typeof location !== 'undefined') return new URL(s, location.href).href;
  if (isNode) {
    const { pathToFileURL } = await import(/* @vite-ignore */ 'node:url');
    return pathToFileURL(s).href; // relative paths resolve against process.cwd()
  }
  return s;
}

async function resolveRhs(rhs) {
  if (!rhs || typeof rhs !== 'object') return rhs;
  const out = { ...rhs };
  if (rhs.module != null) out.module = await absolute(rhs.module);
  if (rhs.url != null) out.url = await absolute(rhs.url);
  return out;
}

/** Functions cannot be posted to a worker; send their source instead. */
function serializableRhs(rhs) {
  if (rhs?.kind !== 'js' || typeof rhs.fn !== 'function') return rhs;
  let src = rhs.fn.toString();
  // method shorthand `rhs(t, y, d, p) { ... }` is not an expression; wrap it
  if (!/^(async\s+)?(function\b|\(|[\w$]+\s*=>)/.test(src)) src = `({ ${src} })[${JSON.stringify(rhs.fn.name)}]`;
  return { kind: 'js', source: src };
}

async function spawnTransport(workerUrl) {
  if (isNode) {
    const { Worker } = await import(/* @vite-ignore */ 'node:worker_threads');
    const w = new Worker(workerUrl ?? new URL('./worker-node.js', import.meta.url));
    w.unref(); // an idle solver never keeps the process alive
    return {
      post: (m, t) => w.postMessage(m, t),
      busy: (b) => (b ? w.ref() : w.unref()),
      listen: (fn) => { w.on('message', fn); w.on('error', (e) => fn({ type: 'fatal', message: e.message })); },
      terminate: () => w.terminate(),
    };
  }
  // Keep the literal form: bundlers only detect and bundle workers written exactly like this.
  const w = workerUrl
    ? new Worker(workerUrl, { type: 'module' })
    : new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  return {
    post: (m, t) => w.postMessage(m, t),
    listen: (fn) => {
      w.onmessage = (e) => fn(e.data);
      w.onerror = (e) => fn({ type: 'fatal', message: e.message || 'worker failed to load' });
    },
    terminate: () => w.terminate(),
  };
}

function localTransport() {
  let listener = null;
  const handle = createHandler((m) => queueMicrotask(() => listener?.(m)));
  return { post: (m) => handle(m), listen: (fn) => { listener = fn; }, terminate: () => { listener = null; } };
}

/**
 * Create a solver for an n-dimensional system. See index.d.ts for options.
 */
export async function createSolver(options) {
  const { n, rhs, worker = true, coreUrl, wasmUrl, workerUrl } = options;
  const transport = worker ? await spawnTransport(workerUrl) : localTransport();
  const pending = new Map();
  let nextId = 1, disposed = false;
  const settle = (id) => { pending.delete(id); if (!pending.size) transport.busy?.(false); };

  const ready = new Promise((resolve, reject) => {
    transport.listen((msg) => {
      switch (msg.type) {
        case 'ready': resolve(); break;
        case 'init-error': reject(Object.assign(new Error(msg.message), { name: msg.name })); break;
        case 'fatal':
          reject(new Error(msg.message));
          for (const p of pending.values()) p.reject(new Error(msg.message));
          pending.clear();
          break;
        case 'result': pending.get(msg.id)?.resolve(msg.result); settle(msg.id); break;
        case 'error': {
          const p = pending.get(msg.id); settle(msg.id);
          if (!p) break;
          const E = msg.name === 'SupersededError' ? SupersededError : msg.name === 'CancelledError' ? CancelledError : null;
          p.reject(E ? new E(msg.message) : Object.assign(new Error(msg.message), { name: msg.name }));
          break;
        }
      }
    });
  });

  transport.busy?.(true); // keep alive until ready
  ready.finally(() => { if (!pending.size) transport.busy?.(false); }).catch(() => {});
  transport.post({
    type: 'init',
    options: {
      n, rhs: worker ? serializableRhs(await resolveRhs(rhs)) : await resolveRhs(rhs),
      coreUrl: await absolute(coreUrl), wasmUrl: await absolute(wasmUrl),
    },
  });
  try { await ready; } catch (e) { transport.terminate(); throw e; }

  return {
    n,
    /**
     * @param {object} req SolveRequest
     * @param {{ supersede?: boolean, signal?: AbortSignal }} [opts]
     */
    solve(req, { supersede = false, signal } = {}) {
      if (disposed) return Promise.reject(new Error('solver disposed'));
      if (signal?.aborted) return Promise.reject(new CancelledError());
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        transport.busy?.(true);
        signal?.addEventListener('abort', () => transport.post({ type: 'cancel', id }), { once: true });
        transport.post({ type: 'solve', id, req: plainReq(req), supersede });
      });
    },
    /** Like solve(req, { supersede: true }), but a superseded call resolves to null instead of rejecting. */
    latest(req, opts = {}) {
      return this.solve(req, { ...opts, supersede: true })
        .catch((e) => { if (e instanceof SupersededError) return null; throw e; });
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      transport.post({ type: 'dispose' });
      for (const p of pending.values()) p.reject(new CancelledError('disposed'));
      pending.clear();
      await transport.terminate();
    },
  };
}

// Typed arrays and plain arrays both clone fine; drop anything else (e.g. functions).
function plainReq(req) {
  const out = {};
  for (const [k, v] of Object.entries(req)) if (typeof v !== 'function') out[k] = v;
  return out;
}
