/* rk45.c - Dormand-Prince RK4(5) core: setup, options, error norm, dense output.
 * The step loop lives in rk45_impl.h so it can be instantiated both with a
 * function-pointer RHS (this file) and with a direct, inlinable call
 * (rk45_linked.c). */
#include <float.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "rk45_internal.h"

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define RK45_API EMSCRIPTEN_KEEPALIVE
#else
#define RK45_API
#endif

/* ---- Tableau (unchanged from the original rk45.h, which was verified) ---- */
const double RK45_C[7] = { 0, 1.0/5.0, 3.0/10.0, 4.0/5.0, 8.0/9.0, 1.0, 1.0 };
const double RK45_A[7][6] = {
    { 0, 0, 0, 0, 0, 0 },
    { 1.0/5.0, 0, 0, 0, 0, 0 },
    { 3.0/40.0, 9.0/40.0, 0, 0, 0, 0 },
    { 44.0/45.0, -56.0/15.0, 32.0/9.0, 0, 0, 0 },
    { 19372.0/6561.0, -25360.0/2187.0, 64448.0/6561.0, -212.0/729.0, 0, 0 },
    { 9017.0/3168.0, -355.0/33.0, 46732.0/5247.0, 49.0/176.0, -5103.0/18656.0, 0 },
    { 35.0/384.0, 0, 500.0/1113.0, 125.0/192.0, -2187.0/6784.0, 11.0/84.0 } /* = b (FSAL) */
};
/* Error weights e = b - b*, b* = {5179/57600, 0, 7571/16695, 393/640, -92097/339200, 187/2100, 1/40} */
static const double E1 = 71.0/57600.0, E3 = -71.0/16695.0, E4 = 71.0/1920.0,
                    E5 = -17253.0/339200.0, E6 = 22.0/525.0, E7 = -1.0/40.0;
/* Dense output (Hairer & Wanner, DOPRI5 CONTD5) */
static const double D1 = -12715105075.0/11282082432.0, D3 = 87487479700.0/32700410799.0,
                    D4 = -10690763975.0/1880347072.0, D5 = 701980252875.0/199316789632.0,
                    D6 = -1453857185.0/822651844.0,   D7 = 69997945.0/29380423.0;

/* ---------------------------------------------------------------- setup */
RK45_API rk45_t* rk45_create(int n) {
    if (n <= 0) return NULL;
    rk45_t* s = (rk45_t*)calloc(1, sizeof(rk45_t));
    if (!s) return NULL;
    s->mem = (double*)calloc((size_t)10 * (size_t)n, sizeof(double));
    if (!s->mem) { free(s); return NULL; }
    s->n = n;
    s->y = s->mem;
    s->ynew = s->mem + n;
    s->ys = s->mem + 2 * n;
    for (int i = 0; i < 7; ++i) s->K[i] = s->mem + (3 + i) * n;
    s->rtol = 1e-3; s->atol = 1e-6; s->safety = 0.9;
    s->h0 = 0; s->hmin = 0; s->hmax = 0;
    s->maxSteps = 100000;
    s->done = 1; s->status = RK45_OK;
    return s;
}

RK45_API void rk45_destroy(rk45_t* s) {
    if (!s) return;
    free(s->mem);
    free(s);
}

RK45_API int rk45_dim(const rk45_t* s) { return s->n; }

RK45_API void rk45_set_tol(rk45_t* s, double rtol, double atol) { s->rtol = rtol; s->atol = atol; }
RK45_API void rk45_set_atol_vec(rk45_t* s, const double* atolVec) { s->atolVec = atolVec; }
RK45_API void rk45_set_step(rk45_t* s, double h0, double hmin, double hmax) {
    s->h0 = h0; s->hmin = hmin > 0 ? hmin : 0; s->hmax = hmax;
}
RK45_API void rk45_set_safety(rk45_t* s, double safety) { s->safety = safety; }
RK45_API void rk45_set_max_steps(rk45_t* s, int maxSteps) { s->maxSteps = maxSteps > 0 ? maxSteps : 100000; }

RK45_API double rk45_t_current(const rk45_t* s) { return s->t; }
RK45_API const double* rk45_y_current(const rk45_t* s) { return s->y; }
RK45_API double rk45_h_current(const rk45_t* s) { return s->h; }
RK45_API int rk45_n_out(const rk45_t* s) { return s->iOut; }
RK45_API int rk45_nfev(const rk45_t* s) { return s->nfev; }
RK45_API int rk45_naccept(const rk45_t* s) { return s->naccept; }
RK45_API int rk45_nreject(const rk45_t* s) { return s->nreject; }

RK45_API int rk45_begin(rk45_t* s, rk45_rhs f, void* ctx, const double* p,
                        const double* y0, double t0, double t1,
                        const double* tEval, int nEval, double* out) {
    const int n = s->n;
    s->done = 1;
    s->status = RK45_BAD_INPUT;
    if (!y0 || !isfinite(t0) || !isfinite(t1)) return RK45_BAD_INPUT;
    if (nEval < 0 || (nEval > 0 && (!tEval || !out))) return RK45_BAD_INPUT;
    if (!(s->rtol >= 0) || !(s->atol >= 0) || !(s->safety > 0 && s->safety < 1)) return RK45_BAD_INPUT;

    double dir = (t1 >= t0) ? 1.0 : -1.0;
    for (int i = 0; i < nEval; ++i) {
        double te = tEval[i];
        if (!isfinite(te) || (te - t0) * dir < 0 || (te - t1) * dir > 0) return RK45_BAD_INPUT;
        if (i > 0 && (te - tEval[i - 1]) * dir < 0) return RK45_BAD_INPUT;
    }
    for (int i = 0; i < n; ++i) {
        if (!isfinite(y0[i])) return RK45_BAD_INPUT;
        s->y[i] = y0[i];
    }

    s->f = f; s->ctx = ctx; s->p = p;
    s->t0 = t0; s->t1 = t1; s->dir = dir;
    s->tEval = tEval; s->nEval = nEval; s->out = out;
    s->t = t0;
    s->h = s->h0 > 0 ? dir * s->h0 : 0.0; /* 0 => choose automatically */
    s->iOut = 0; s->steps = 0; s->nfev = 0; s->naccept = 0; s->nreject = 0;
    s->haveK1 = 0; s->lastRejected = 0;
    s->started = 1; s->done = 0; s->status = RK45_RUNNING;

    /* Output points that coincide with t0 */
    while (s->iOut < nEval && (tEval[s->iOut] - t0) * dir <= 0) {
        memcpy(out + (size_t)s->iOut * n, s->y, (size_t)n * sizeof(double));
        s->iOut++;
    }
    if (t0 == t1) return rk45__finish(s, RK45_OK) == RK45_OK ? RK45_OK : RK45_BAD_INPUT;
    return RK45_OK;
}

/* ---------------------------------------------------------------- helpers */
int rk45__finish(rk45_t* s, int status) {
    s->done = 1;
    s->status = status;
    return status;
}

int rk45__all_finite(const double* v, int n) {
    for (int i = 0; i < n; ++i) if (!isfinite(v[i])) return 0;
    return 1;
}

static inline double sc_at(const rk45_t* s, int i, double a, double b) {
    double atol = s->atolVec ? s->atolVec[i] : s->atol;
    return atol + s->rtol * fmax(fabs(a), fabs(b));
}

/* RMS of the embedded error estimate, scaled by atol + rtol*max(|y|,|ynew|).
 * Returns NaN/Inf if anything is non-finite (caller rejects the step). */
double rk45__err_norm(const rk45_t* s, const double* ynew, double h) {
    const int n = s->n;
    const double *k1 = s->K[0], *k3 = s->K[2], *k4 = s->K[3],
                 *k5 = s->K[4], *k6 = s->K[5], *k7 = s->K[6];
    double acc = 0.0;
    for (int i = 0; i < n; ++i) {
        double e = h * (E1 * k1[i] + E3 * k3[i] + E4 * k4[i] + E5 * k5[i] + E6 * k6[i] + E7 * k7[i]);
        double r = e / sc_at(s, i, s->y[i], ynew[i]);
        acc += r * r;
        if (!isfinite(ynew[i])) return NAN;
    }
    return sqrt(acc / n);
}

/* Write every tEval point in (told, tnew] using the 4th-order continuous
 * extension. Must run before y and K[0] are overwritten for the next step. */
void rk45__emit_dense(rk45_t* s, double told, double tnew, double h) {
    const int n = s->n;
    const double dir = s->dir;
    const double *yold = s->y, *ynew = s->ynew;
    const double *k1 = s->K[0], *k3 = s->K[2], *k4 = s->K[3],
                 *k5 = s->K[4], *k6 = s->K[5], *k7 = s->K[6];
    while (s->iOut < s->nEval && (s->tEval[s->iOut] - tnew) * dir <= 0) {
        double te = s->tEval[s->iOut];
        double* row = s->out + (size_t)s->iOut * n;
        if (te == tnew) {
            memcpy(row, ynew, (size_t)n * sizeof(double));
        } else {
            double th = (te - told) / h, th1 = 1.0 - th;
            for (int i = 0; i < n; ++i) {
                double ydiff = ynew[i] - yold[i];
                double bspl = h * k1[i] - ydiff;
                double r4 = ydiff - h * k7[i] - bspl;
                double r5 = h * (D1 * k1[i] + D3 * k3[i] + D4 * k4[i] + D5 * k5[i] + D6 * k6[i] + D7 * k7[i]);
                row[i] = yold[i] + th * (ydiff + th1 * (bspl + th * (r4 + th1 * r5)));
            }
        }
        s->iOut++;
    }
}

/* Automatic initial step (Hairer, Norsett & Wanner, II.4), part 1.
 * Needs K[0] = f(t0, y0). Fills ys = y0 + h0*dir*f0 and returns h0. */
double rk45__hinit_base(const rk45_t* s, double* d0out, double* d1out) {
    const int n = s->n;
    const double* f0 = s->K[0];
    double d0 = 0, d1 = 0;
    for (int i = 0; i < n; ++i) {
        double sc = sc_at(s, i, s->y[i], s->y[i]);
        if (sc <= 0) sc = 1e-300;
        d0 += (s->y[i] / sc) * (s->y[i] / sc);
        d1 += (f0[i] / sc) * (f0[i] / sc);
    }
    d0 = sqrt(d0 / n); d1 = sqrt(d1 / n);
    double h0 = (d0 < 1e-5 || d1 < 1e-5) ? 1e-6 : 0.01 * d0 / d1;
    double span = fabs(s->t1 - s->t0);
    if (h0 > span) h0 = span;
    for (int i = 0; i < n; ++i) s->ys[i] = s->y[i] + s->dir * h0 * f0[i];
    *d0out = d0; *d1out = d1;
    return h0;
}

/* Part 2. Needs K[1] = f(t0 + dir*h0, ys). Returns |h|. */
double rk45__hinit_finish(const rk45_t* s, double h0, double d1) {
    const int n = s->n;
    double d2 = 0;
    for (int i = 0; i < n; ++i) {
        double sc = sc_at(s, i, s->y[i], s->y[i]);
        if (sc <= 0) sc = 1e-300;
        double v = (s->K[1][i] - s->K[0][i]) / sc;
        d2 += v * v;
    }
    d2 = sqrt(d2 / n) / h0;
    double h1;
    double dm = fmax(d1, d2);
    if (!isfinite(dm)) return h0;
    if (dm <= 1e-15) h1 = fmax(1e-6, h0 * 1e-3);
    else h1 = pow(0.01 / dm, 1.0 / 5.0);
    double h = fmin(100 * h0, h1);
    double span = fabs(s->t1 - s->t0);
    if (s->hmax > 0 && h > s->hmax) h = s->hmax;
    return h > span ? span : h;
}

/* ---------------------------------------------------------------- generic instantiation */
#define RK45_ADVANCE_FN rk45__advance_ptr
#define RK45_CALL(s, t, y, dy) (s)->f((t), (y), (dy), (s)->p, (s)->ctx)
#include "rk45_impl.h"
#undef RK45_ADVANCE_FN
#undef RK45_CALL

RK45_API int rk45_advance(rk45_t* s, int maxSliceSteps) {
    if (!s->f && !s->done) return rk45__finish(s, RK45_BAD_INPUT);
    return rk45__advance_ptr(s, maxSliceSteps);
}

RK45_API int rk45_solve(rk45_t* s, rk45_rhs f, void* ctx, const double* p,
                        const double* y0, double t0, double t1,
                        const double* tEval, int nEval, double* out) {
    int st = rk45_begin(s, f, ctx, p, y0, t0, t1, tEval, nEval, out);
    if (st != RK45_OK) return st;
    return rk45_advance(s, 0);
}
