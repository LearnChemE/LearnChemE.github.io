// backends.js - load the wasm module and resolve the RHS for each kind.
//
//   { kind: 'js', module: url }      ES module exporting rhs(t, y, dydt, p) (or default)
//   { kind: 'js', source: string }   function source, evaluated with new Function (no closures; needs unsafe-eval CSP)
//   { kind: 'js', fn }               a function object (sent to a worker as fn.toString(): no closures)
//   { kind: 'linked', module: url }  .mjs built with `rk45-build model.c -o model.mjs`
//   { kind: 'plugin', url | bytes }  side module built with `rk45-build --plugin model.c -o model.wasm`

const isNode = typeof process !== 'undefined' && !!process.versions?.node;

const href = (u) => (u instanceof URL ? u.href : String(u));

async function fetchBytes(url) {
  const u = href(url);
  if (isNode && (u.startsWith('file:') || !/^[a-z]+:/i.test(u))) {
    const { readFile } = await import('node:fs/promises');
    return new Uint8Array(await readFile(u.startsWith('file:') ? new URL(u) : u));
  }
  const res = await fetch(u);
  if (!res.ok) throw new Error(`fetch ${u}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function importFactory(url) {
  const mod = await import(/* @vite-ignore */ /* webpackIgnore: true */ href(url));
  const factory = mod.default;
  if (typeof factory !== 'function') throw new Error(`${href(url)} has no default export factory`);
  return factory;
}

/**
 * Instantiate the prebuilt core (JS bridge + plug-in loader).
 * With no coreUrl the import below is a literal, so bundlers (Vite, webpack)
 * bundle the glue and emit rk45-core.wasm via the glue's own new URL(...).
 * wasmUrl overrides where the .wasm is fetched from.
 */
export async function loadCore(coreUrl, moduleArg = {}, wasmUrl) {
  const arg = wasmUrl ? { ...moduleArg, locateFile: () => href(wasmUrl) } : moduleArg;
  const factory = coreUrl ? await importFactory(coreUrl) : (await import('../dist/rk45-core.mjs')).default;
  return factory(arg);
}

let pluginSeq = 0;

export async function loadBackend(rhs, { coreUrl, wasmUrl } = {}) {
  if (!rhs || typeof rhs !== 'object') throw new TypeError('rhs descriptor required');
  switch (rhs.kind) {
    case 'js': {
      let fn = rhs.fn;
      if (!fn && rhs.module) {
        const mod = await import(/* @vite-ignore */ /* webpackIgnore: true */ href(rhs.module));
        fn = mod[rhs.export ?? 'rhs'] ?? mod.default;
      } else if (!fn && rhs.source) {
        fn = new Function(`"use strict"; return (${rhs.source});`)();
      }
      if (typeof fn !== 'function') throw new TypeError('js rhs: provide fn, module (exporting rhs) or source');
      const module = await loadCore(coreUrl, {}, wasmUrl);
      return { kind: 'js', module, fn, rhsPtr: module._rk45_js_bridge_ptr(), linked: false };
    }
    case 'linked': {
      const module = await (await importFactory(rhs.module))({});
      if (!module._rk45_advance_linked) throw new Error('linked module lacks rk45_advance_linked; build it with rk45-build');
      return { kind: 'linked', module, fn: null, rhsPtr: 0, linked: true };
    }
    case 'plugin': {
      const bytes = rhs.bytes ? new Uint8Array(rhs.bytes) : await fetchBytes(rhs.url);
      const module = await loadCore(coreUrl, {}, wasmUrl);
      const path = `/rk45-plugin-${++pluginSeq}.so`;
      module.FS.writeFile(path, bytes);
      // Compile asynchronously (sync compile of large modules is refused on the browser main thread).
      await module.loadDynamicLibrary(path, { loadAsync: true, global: false, nodelete: true }, {});
      const cpath = module.stringToNewUTF8(path);
      const rhsPtr = module._rk45_plugin_resolve(cpath);
      module._free(cpath);
      if (!rhsPtr) {
        throw new Error(`plugin: rk45_model_rhs not found (${module.UTF8ToString(module._rk45_plugin_error())})`);
      }
      return { kind: 'plugin', module, fn: null, rhsPtr, linked: false };
    }
    default:
      throw new TypeError(`unknown rhs kind: ${rhs.kind}`);
  }
}
