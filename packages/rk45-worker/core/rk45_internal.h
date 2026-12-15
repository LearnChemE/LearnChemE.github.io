#ifndef RK45_INTERNAL_H
#define RK45_INTERNAL_H

#include "rk45.h"

struct rk45_s {
    int n;

    /* options */
    double rtol, atol, h0, hmin, hmax, safety;
    const double* atolVec;
    int maxSteps;

    /* problem */
    rk45_rhs f;
    void* ctx;
    const double* p;
    double t0, t1, dir;
    const double* tEval;
    int nEval;
    double* out;

    /* integration state */
    double t, h;
    int iOut, steps, nfev, naccept, nreject;
    int started, done, status, haveK1, lastRejected;

    /* workspace (contiguous block) */
    double* mem;
    double* y;      /* current state */
    double* ynew;   /* 5th order candidate */
    double* ys;     /* stage input */
    double* K[7];   /* stage derivatives */
};

/* Shared helpers used by the advance implementations. */
double rk45__err_norm(const rk45_t* s, const double* ynew, double h);
void   rk45__emit_dense(rk45_t* s, double told, double tnew, double h);
double rk45__hinit_base(const rk45_t* s, double* d0, double* d1);
double rk45__hinit_finish(const rk45_t* s, double h0, double d1);
int    rk45__finish(rk45_t* s, int status);
int    rk45__all_finite(const double* v, int n);

/* Dormand-Prince tableau (verified against Dormand & Prince 1980 / Hairer DOPRI5). */
extern const double RK45_C[7];
extern const double RK45_A[7][6];

#endif
