// Emscripten JS library: the import behind rk45_js_rhs_import.
addToLibrary({
  rk45_js_rhs_import: (t, y, dydt, p, ctx) => Module['rk45JsRhs'](t, y, dydt, p, ctx),
});
