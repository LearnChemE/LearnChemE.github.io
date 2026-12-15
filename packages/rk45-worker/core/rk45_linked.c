/* rk45_linked.c - step loop calling the user's rk45_model_rhs directly.
 * Compiled together with the user's model (tier 1, "linked"), so with -flto
 * the RHS can be inlined into the stage loop. */
#include "rk45_internal.h"
#include "rk45_model.h"

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define RK45_API EMSCRIPTEN_KEEPALIVE
#else
#define RK45_API
#endif

#define RK45_ADVANCE_FN rk45__advance_linked
#define RK45_CALL(s, t, y, dy) rk45_model_rhs((t), (y), (dy), (s)->p, (s)->ctx)
#include "rk45_impl.h"
#undef RK45_ADVANCE_FN
#undef RK45_CALL

RK45_API int rk45_advance_linked(rk45_t* s, int maxSliceSteps) {
    return rk45__advance_linked(s, maxSliceSteps);
}

/* Function pointer to the model, so linked builds can also use rk45_advance. */
RK45_API rk45_rhs rk45_model_ptr(void) { return rk45_model_rhs; }
