/*
 * rk45_model.h - the function a WebAssembly model must provide.
 *
 * Implement exactly this symbol (C linkage) in your model source:
 *
 *   #include "rk45_model.h"
 *   RK45_MODEL void rk45_model_rhs(double t, const double* y, double* dydt,
 *                                  const double* p, void* ctx) { ... }
 *
 * Then build it either way:
 *   linked : npx rk45-build model.c -o model.js     (core + model in one module, fastest)
 *   plugin : npx rk45-build --plugin model.c -o model.wasm
 *            (side module loaded at runtime by the prebuilt core)
 *
 * y, dydt and p point into the shared linear memory; n is fixed per solver.
 * Do not keep these pointers between calls. Math functions from <math.h>
 * are available in both modes (the core exports libm to plug-ins).
 */
#ifndef RK45_MODEL_H
#define RK45_MODEL_H

#include <math.h>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define RK45_MODEL_EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define RK45_MODEL_EXPORT
#endif

#ifdef __cplusplus
#define RK45_MODEL extern "C" RK45_MODEL_EXPORT
#else
#define RK45_MODEL RK45_MODEL_EXPORT
#endif

#ifdef __cplusplus
extern "C" {
#endif
void rk45_model_rhs(double t, const double* y, double* dydt,
                    const double* p, void* ctx);
#ifdef __cplusplus
}
#endif

#endif
