/* rk45_js_bridge.c - lets the wasm core call a JavaScript RHS.
 * The import is provided by core/rk45_js_lib.js and forwards to
 * Module.rk45JsRhs(t, yPtr, dydtPtr, pPtr, ctx). */
#include <stdint.h>
#include <emscripten/emscripten.h>
#include "rk45.h"

extern void rk45_js_rhs_import(double t, const double* y, double* dydt, const double* p, int ctx);

static void rk45_js_bridge(double t, const double* y, double* dydt, const double* p, void* ctx) {
    rk45_js_rhs_import(t, y, dydt, p, (int)(intptr_t)ctx);
}

EMSCRIPTEN_KEEPALIVE rk45_rhs rk45_js_bridge_ptr(void) { return rk45_js_bridge; }
