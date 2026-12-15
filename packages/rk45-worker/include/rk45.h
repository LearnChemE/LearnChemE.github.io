/*
 * rk45.h - Dormand-Prince RK4(5) adaptive ODE solver, plain C ABI.
 *
 * Usage:
 *   rk45_t* s = rk45_create(n);
 *   rk45_set_tol(s, 1e-6, 1e-9);
 *   rk45_begin(s, f, ctx, p, y0, t0, t1, tEval, nEval, out);
 *   int status = rk45_advance(s, 0);      // 0 = run to completion
 *   ... out[i*n + j] holds y_j(tEval[i]) ...
 *   rk45_destroy(s);
 *
 * All workspace is allocated in rk45_create; begin/advance never allocate.
 * The solver keeps pointers to p, tEval and out (not copies) until the
 * integration finishes, so they must stay alive and unchanged meanwhile.
 */
#ifndef RK45_H
#define RK45_H

#ifdef __cplusplus
extern "C" {
#endif

/* Right-hand side: write dy/dt at (t, y) into dydt.
 * p   - user parameter vector (may be NULL), passed through untouched.
 * ctx - opaque user pointer, passed through untouched. */
typedef void (*rk45_rhs)(double t, const double* y, double* dydt,
                         const double* p, void* ctx);

typedef struct rk45_s rk45_t;

enum {
    RK45_RUNNING        =  1,  /* advance() stopped after its step budget; call again */
    RK45_OK             =  0,
    RK45_MAX_STEPS      = -1,  /* total maxSteps exceeded */
    RK45_STEP_UNDERFLOW = -2,  /* step size fell below hmin (or float resolution) */
    RK45_NONFINITE      = -3,  /* RHS produced NaN/Inf that step reduction could not avoid */
    RK45_BAD_INPUT      = -4   /* invalid arguments to begin() */
};

rk45_t* rk45_create(int n);
void    rk45_destroy(rk45_t* s);
int     rk45_dim(const rk45_t* s);

/* Options. They persist across solves until changed. */
void rk45_set_tol(rk45_t* s, double rtol, double atol);          /* default 1e-3, 1e-6 */
void rk45_set_atol_vec(rk45_t* s, const double* atolVec);         /* per-component atol, NULL to clear; pointer is kept */
void rk45_set_step(rk45_t* s, double h0, double hmin, double hmax); /* h0<=0: automatic; hmax<=0: |t1-t0| */
void rk45_set_safety(rk45_t* s, double safety);                   /* default 0.9 */
void rk45_set_max_steps(rk45_t* s, int maxSteps);                 /* default 100000, total per solve */

/* Start an integration from (t0, y0) to t1 (t1 < t0 integrates backwards).
 * tEval: nEval output times, monotonic in the direction of integration and
 * within [t0, t1]; out receives nEval*n values, row-major.
 * tEval/out may be NULL/0 when only the final state is wanted.
 * f is ignored by rk45_advance_linked. Returns RK45_OK or RK45_BAD_INPUT. */
int rk45_begin(rk45_t* s, rk45_rhs f, void* ctx, const double* p,
               const double* y0, double t0, double t1,
               const double* tEval, int nEval, double* out);

/* Take up to maxSliceSteps step attempts (0 = no slice limit).
 * Returns RK45_RUNNING if the slice ran out, otherwise a final status. */
int rk45_advance(rk45_t* s, int maxSliceSteps);

/* Convenience: begin + advance to completion. */
int rk45_solve(rk45_t* s, rk45_rhs f, void* ctx, const double* p,
               const double* y0, double t0, double t1,
               const double* tEval, int nEval, double* out);

/* State after (or during) an integration. */
double        rk45_t_current(const rk45_t* s);
const double* rk45_y_current(const rk45_t* s);  /* n values */
double        rk45_h_current(const rk45_t* s);
int           rk45_n_out(const rk45_t* s);      /* tEval points written so far */
int           rk45_nfev(const rk45_t* s);
int           rk45_naccept(const rk45_t* s);
int           rk45_nreject(const rk45_t* s);

#ifdef __cplusplus
}
#endif
#endif
