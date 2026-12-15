#!/usr/bin/env node
// rk45-build: compile a C/C++ model that defines rk45_model_rhs.
//
//   rk45-build model.c [more.c ...] -o model.mjs            linked: core + model in one module
//   rk45-build --plugin model.c [...] -o model.wasm         plug-in side module for the prebuilt core
//   ... -- <extra emcc flags>                               passed through verbatim
//
// Requires emcc on PATH (or EMCC=/path/to/emcc).
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const dd = argv.indexOf('--');
const extra = dd >= 0 ? argv.splice(dd).slice(1) : [];

let plugin = false, out = null, debug = false;
const inputs = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--plugin') plugin = true;
  else if (a === '--debug') debug = true;
  else if (a === '-o') out = argv[++i];
  else if (a === '-h' || a === '--help') usage(0);
  else inputs.push(a);
}
if (!inputs.length || !out) usage(1);

function usage(code) {
  console.log('usage: rk45-build [--plugin] [--debug] model.c [...] -o out(.mjs|.wasm) [-- emcc flags]');
  process.exit(code);
}

const API = ['create', 'destroy', 'dim', 'set_tol', 'set_atol_vec', 'set_step', 'set_safety',
  'set_max_steps', 'begin', 'advance', 'solve', 't_current', 'y_current', 'h_current', 'n_out',
  'nfev', 'naccept', 'nreject', 'advance_linked', 'model_ptr'].map((n) => '_rk45_' + n);

const opt = debug ? ['-O1', '-g'] : ['-O3', '-flto'];
const common = [...opt, '-msimd128', '-fno-exceptions', `-I${pkg}/include`, `-I${pkg}/core`];
let args;
if (plugin) {
  args = [...common.filter((f) => f !== '-flto'), ...inputs, '-o', out,
    '-sSIDE_MODULE=2', '-sEXPORTED_FUNCTIONS=_rk45_model_rhs'];
} else {
  args = [...common, ...inputs, `${pkg}/core/rk45.c`, `${pkg}/core/rk45_linked.c`, '-o', out,
    '-sMODULARIZE=1', '-sEXPORT_ES6=1', '-sENVIRONMENT=web,worker,node', '-sEXPORT_NAME=createRK45Linked',
    '-sALLOW_MEMORY_GROWTH=1', '-sFILESYSTEM=0', `-sASSERTIONS=${debug ? 1 : 0}`, '-sINCOMING_MODULE_JS_API=[locateFile,wasmBinary,instantiateWasm,print,printErr]',
    `-sEXPORTED_FUNCTIONS=${[...API, '_malloc', '_free'].join(',')}`,
    '-sEXPORTED_RUNTIME_METHODS=HEAPF64'];
}
args.push(...extra);

mkdirSync(dirname(resolve(out)), { recursive: true });
const emcc = process.env.EMCC || 'emcc';
console.log([emcc, ...args].join(' '));
const r = spawnSync(emcc, args, { stdio: 'inherit' });
if (r.error) { console.error(`rk45-build: could not run ${emcc}: ${r.error.message}`); process.exit(1); }
process.exit(r.status ?? 1);
