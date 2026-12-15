/* Native accuracy / robustness tests for the rk45 core. */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "rk45.h"

static int failures = 0;
#define CHECK(cond, ...) do { if (!(cond)) { failures++; printf("  FAIL: "); printf(__VA_ARGS__); printf("\n"); } } while (0)

/* ---------- models ---------- */
static void decay(double t, const double* y, double* dy, const double* p, void* c) { (void)t; (void)c; dy[0] = -p[0] * y[0]; }
static void osc(double t, const double* y, double* dy, const double* p, void* c) { (void)t; (void)p; (void)c; dy[0] = y[1]; dy[1] = -y[0]; }
static void tdep(double t, const double* y, double* dy, const double* p, void* c) { (void)y; (void)p; (void)c; dy[0] = cos(t); }
static void lorenz(double t, const double* y, double* dy, const double* p, void* c) {
    (void)t; (void)c;
    dy[0] = p[0] * (y[1] - y[0]); dy[1] = y[0] * (p[1] - y[2]) - y[1]; dy[2] = y[0] * y[1] - p[2] * y[2];
}
static void nan_after_1(double t, const double* y, double* dy, const double* p, void* c) { (void)p; (void)c; dy[0] = t > 1.0 ? NAN : -y[0]; }
static void blowup(double t, const double* y, double* dy, const double* p, void* c) { (void)t; (void)p; (void)c; dy[0] = y[0] * y[0]; }
static int calls = 0;
static void counted_decay(double t, const double* y, double* dy, const double* p, void* c) { calls++; decay(t, y, dy, p, c); }

/* ---------- reference: classical RK4, fixed tiny step ---------- */
static void rk4_ref(rk45_rhs f, const double* p, int n, const double* y0, double t0, double t1, double h, double* yout) {
    double y[8], k1[8], k2[8], k3[8], k4[8], tmp[8];
    memcpy(y, y0, n * sizeof(double));
    long steps = lround((t1 - t0) / h); h = (t1 - t0) / steps;
    double t = t0;
    for (long s = 0; s < steps; ++s) {
        f(t, y, k1, p, 0);
        for (int i = 0; i < n; ++i) tmp[i] = y[i] + 0.5 * h * k1[i];
        f(t + 0.5 * h, tmp, k2, p, 0);
        for (int i = 0; i < n; ++i) tmp[i] = y[i] + 0.5 * h * k2[i];
        f(t + 0.5 * h, tmp, k3, p, 0);
        for (int i = 0; i < n; ++i) tmp[i] = y[i] + h * k3[i];
        f(t + h, tmp, k4, p, 0);
        for (int i = 0; i < n; ++i) y[i] += h / 6.0 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
        t = t0 + (s + 1) * h;
    }
    memcpy(yout, y, n * sizeof(double));
}

int main(void) {
    /* 1. exponential decay, dense output vs analytic */
    {
        printf("decay: y' = -2y, tEval every 0.05 on [0,5]\n");
        rk45_t* s = rk45_create(1);
        rk45_set_tol(s, 1e-8, 1e-12);
        double p[1] = { 2.0 }, y0[1] = { 1.0 }, tE[101], out[101];
        for (int i = 0; i <= 100; ++i) tE[i] = 0.05 * i;
        int st = rk45_solve(s, decay, NULL, p, y0, 0, 5, tE, 101, out);
        double maxrel = 0;
        for (int i = 0; i <= 100; ++i) maxrel = fmax(maxrel, fabs(out[i] - exp(-2 * tE[i])) / (exp(-2 * tE[i]) + 1e-4));
        printf("  status=%d nfev=%d acc=%d rej=%d maxrel=%.2e\n", st, rk45_nfev(s), rk45_naccept(s), rk45_nreject(s), maxrel);
        CHECK(st == RK45_OK, "status %d", st);
        CHECK(rk45_n_out(s) == 101, "nOut %d", rk45_n_out(s));
        CHECK(maxrel < 1e-6, "dense output error %.3e", maxrel);
        CHECK(rk45_t_current(s) == 5.0, "t end %.17g", rk45_t_current(s));
        rk45_destroy(s);
    }
    /* 2. oscillator forward then backward */
    {
        printf("oscillator: forward to 20 and backward to 0\n");
        rk45_t* s = rk45_create(2);
        rk45_set_tol(s, 1e-9, 1e-12);
        double y0[2] = { 1, 0 }, tE[3] = { 0, 10, 20 }, out[6];
        int st = rk45_solve(s, osc, NULL, NULL, y0, 0, 20, tE, 3, out);
        double e = fmax(fabs(out[4] - cos(20)), fabs(out[5] + sin(20)));
        printf("  fwd status=%d err=%.2e nfev=%d\n", st, e, rk45_nfev(s));
        CHECK(st == RK45_OK && e < 1e-6, "fwd err %.3e", e);
        double yb0[2] = { out[4], out[5] }, tB[2] = { 10, 0 }, outB[4];
        st = rk45_solve(s, osc, NULL, NULL, yb0, 20, 0, tB, 2, outB);
        double eb = fmax(fabs(outB[2] - 1), fabs(outB[3]));
        printf("  bwd status=%d err=%.2e\n", st, eb);
        CHECK(st == RK45_OK && eb < 1e-6, "bwd err %.3e", eb);
        rk45_destroy(s);
    }
    /* 3. non-autonomous: y' = cos t from t0 = 3 (the original restarted at t=0 each segment) */
    {
        printf("non-autonomous: y' = cos(t), t in [3, 8]\n");
        rk45_t* s = rk45_create(1);
        rk45_set_tol(s, 1e-9, 1e-12);
        double y0[1] = { 0 }, tE[1] = { 8 }, out[1];
        int st = rk45_solve(s, tdep, NULL, NULL, y0, 3, 8, tE, 1, out);
        double e = fabs(out[0] - (sin(8) - sin(3)));
        printf("  status=%d err=%.2e\n", st, e);
        CHECK(st == RK45_OK && e < 1e-7, "err %.3e", e);
        rk45_destroy(s);
    }
    /* 4. Lorenz vs fixed-step RK4 reference; also slice-resume must be bitwise identical */
    {
        printf("lorenz: t in [0,2], rtol 1e-6 atol 1e-9, vs RK4(h=1e-5)\n");
        double p[3] = { 10, 28, 8.0 / 3.0 }, y0[3] = { 1, 1, 1 }, tE[5] = { 0.5, 1.0, 1.5, 1.75, 2.0 }, out[15], out2[15];
        rk45_t* s = rk45_create(3);
        rk45_set_tol(s, 1e-6, 1e-9);
        int st = rk45_solve(s, lorenz, NULL, p, y0, 0, 2, tE, 5, out);
        double maxe = 0, ref[3];
        for (int k = 0; k < 5; ++k) {
            rk4_ref(lorenz, p, 3, y0, 0, tE[k], 1e-5, ref);
            for (int i = 0; i < 3; ++i) maxe = fmax(maxe, fabs(out[k * 3 + i] - ref[i]) / (1e-9 + 1e-6 * fabs(ref[i])));
        }
        printf("  status=%d nfev=%d acc=%d rej=%d max scaled err=%.2f (1.0 = tolerance)\n", st, rk45_nfev(s), rk45_naccept(s), rk45_nreject(s), maxe);
        CHECK(st == RK45_OK, "status %d", st);
        CHECK(maxe < 50, "lorenz global error %.2f x tolerance", maxe); /* global error accumulates; local is controlled */

        rk45_begin(s, lorenz, NULL, p, y0, 0, 2, tE, 5, out2);
        int slices = 0;
        while ((st = rk45_advance(s, 3)) == RK45_RUNNING) slices++;
        printf("  sliced: %d slices, status=%d, bitwise equal=%d\n", slices, st, memcmp(out, out2, sizeof out) == 0);
        CHECK(st == RK45_OK && memcmp(out, out2, sizeof out) == 0, "sliced run differs");
        rk45_destroy(s);
    }
    /* 5. NaN from the RHS must terminate with NONFINITE, not hang */
    {
        printf("nan rhs after t=1\n");
        rk45_t* s = rk45_create(1);
        double y0[1] = { 1 };
        int st = rk45_solve(s, nan_after_1, NULL, NULL, y0, 0, 5, NULL, 0, NULL);
        printf("  status=%d t=%.6f nfev=%d\n", st, rk45_t_current(s), rk45_nfev(s));
        CHECK(st == RK45_NONFINITE, "status %d", st);
        CHECK(rk45_t_current(s) <= 1.0 + 1e-9 && rk45_t_current(s) > 0.99, "stopped at t=%.6f", rk45_t_current(s));
        rk45_destroy(s);
    }
    /* 6. finite-time blow-up y' = y^2, y(0)=1 (singular at t=1) */
    {
        printf("blowup y'=y^2 to t=2\n");
        rk45_t* s = rk45_create(1);
        rk45_set_step(s, 0, 1e-10, 0);
        double y0[1] = { 1 };
        int st = rk45_solve(s, blowup, NULL, NULL, y0, 0, 2, NULL, 0, NULL);
        printf("  status=%d t=%.9f nfev=%d\n", st, rk45_t_current(s), rk45_nfev(s));
        CHECK(st == RK45_STEP_UNDERFLOW || st == RK45_NONFINITE, "status %d", st);
        CHECK(fabs(rk45_t_current(s) - 1.0) < 1e-3, "stopped at t=%.6f", rk45_t_current(s));
        rk45_destroy(s);
    }
    /* 7. maxSteps, bad input */
    {
        printf("maxSteps / bad input\n");
        rk45_t* s = rk45_create(1);
        rk45_set_max_steps(s, 5);
        rk45_set_step(s, 1e-3, 0, 1e-3);
        double p[1] = { 1 }, y0[1] = { 1 }, tBad[2] = { 2, 1 }, o[2];
        int st = rk45_solve(s, decay, NULL, p, y0, 0, 10, NULL, 0, NULL);
        CHECK(st == RK45_MAX_STEPS, "maxsteps status %d", st);
        st = rk45_solve(s, decay, NULL, p, y0, 0, 10, tBad, 2, o);
        CHECK(st == RK45_BAD_INPUT, "non-monotonic tEval status %d", st);
        double yn[1] = { NAN };
        st = rk45_solve(s, decay, NULL, p, yn, 0, 10, NULL, 0, NULL);
        CHECK(st == RK45_BAD_INPUT, "nan y0 status %d", st);
        rk45_destroy(s);
    }
    /* 8. workspace reuse: second solve identical to first, no extra state leaks */
    {
        printf("reuse\n");
        rk45_t* s = rk45_create(1);
        double p[1] = { 1 }, y0[1] = { 1 }, tE[1] = { 3 }, a[1], b[1];
        calls = 0; rk45_solve(s, counted_decay, NULL, p, y0, 0, 3, tE, 1, a); int c1 = calls;
        calls = 0; rk45_solve(s, counted_decay, NULL, p, y0, 0, 3, tE, 1, b); int c2 = calls;
        CHECK(a[0] == b[0] && c1 == c2 && c1 == rk45_nfev(s), "reuse mismatch %g %g %d %d", a[0], b[0], c1, c2);
        rk45_destroy(s);
    }

    printf(failures ? "\n%d FAILURE(S)\n" : "\nall native tests passed\n", failures);
    return failures != 0;
}
