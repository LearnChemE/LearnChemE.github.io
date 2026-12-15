/* rk45_impl.h - the step loop, instantiated with different RHS call styles.
 * Before including, define:
 *   RK45_ADVANCE_FN            name of the static function to generate
 *   RK45_CALL(s, t, y, dydt)   how to evaluate the right-hand side
 * Not include-guarded on purpose. */
#include <float.h>
#include <math.h>
#include <string.h>

static int RK45_ADVANCE_FN(rk45_t* s, int maxSliceSteps) {
    if (s->done) return s->status;

    const int n = s->n;
    const double dir = s->dir;
    double* const y = s->y;
    double* const ynew = s->ynew;
    double* const ys = s->ys;
    double* const* const K = s->K;

    if (!s->haveK1) {
        RK45_CALL(s, s->t, y, K[0]);
        s->nfev++;
        s->haveK1 = 1;
        if (!rk45__all_finite(K[0], n)) return rk45__finish(s, RK45_NONFINITE);
        if (s->h == 0.0) {
            double d0, d1;
            double h0 = rk45__hinit_base(s, &d0, &d1);
            RK45_CALL(s, s->t + dir * h0, ys, K[1]);
            s->nfev++;
            s->h = dir * rk45__hinit_finish(s, h0, d1);
        }
    }

    const double hmaxOpt = s->hmax > 0 ? s->hmax : fabs(s->t1 - s->t0);
    int attempts = 0;

    for (;;) {
        double remaining = (s->t1 - s->t) * dir;
        if (remaining <= 0) return rk45__finish(s, RK45_OK);
        if (maxSliceSteps > 0 && attempts >= maxSliceSteps) return RK45_RUNNING;
        if (s->steps >= s->maxSteps) return rk45__finish(s, RK45_MAX_STEPS);
        attempts++;
        s->steps++;

        double habs = fabs(s->h);
        if (habs > hmaxOpt) habs = hmaxOpt;
        int last = 0;
        /* Hit t1 exactly; also absorb a sliver smaller than 1% of h. */
        if (habs * 1.01 >= remaining) { habs = remaining; last = 1; }
        const double h = dir * habs;
        const double t = s->t;

        /* Stages 2..7. Stage 7's input is the 5th-order solution (A[6] = b), written into ynew. */
        for (int st = 1; st < 7; ++st) {
            const double* a = RK45_A[st];
            double* dst = (st == 6) ? ynew : ys;
            for (int i = 0; i < n; ++i) {
                double acc = 0.0;
                for (int j = 0; j < st; ++j) acc += a[j] * K[j][i];
                dst[i] = y[i] + h * acc;
            }
            RK45_CALL(s, (st == 6) ? (last ? s->t1 : t + h) : t + RK45_C[st] * h, dst, K[st]);
        }
        s->nfev += 6;

        double err = rk45__err_norm(s, ynew, h);

        if (!(err <= 1.0)) { /* reject; also catches NaN */
            s->nreject++;
            double fac = isfinite(err) ? fmax(0.2, s->safety * pow(err, -0.2)) : 0.2;
            habs *= fac;
            s->lastRejected = 1;
            s->h = dir * habs;
            if (habs < s->hmin || habs <= 16.0 * DBL_EPSILON * fmax(fabs(t), 1e-300)) {
                return rk45__finish(s, isfinite(err) ? RK45_STEP_UNDERFLOW : RK45_NONFINITE);
            }
            continue;
        }

        /* accept */
        double tnew = last ? s->t1 : t + h;
        if (s->iOut < s->nEval) rk45__emit_dense(s, t, tnew, h);
        memcpy(y, ynew, (size_t)n * sizeof(double));
        memcpy(K[0], K[6], (size_t)n * sizeof(double)); /* FSAL */
        s->t = tnew;
        s->naccept++;
        if (!rk45__all_finite(K[0], n)) return rk45__finish(s, RK45_NONFINITE);

        double fac = (err == 0.0) ? 5.0 : fmin(5.0, fmax(0.2, s->safety * pow(err, -0.2)));
        if (s->lastRejected && fac > 1.0) fac = 1.0;
        s->lastRejected = 0;
        habs *= fac;
        if (habs > hmaxOpt) habs = hmaxOpt;
        s->h = dir * habs;
    }
}
