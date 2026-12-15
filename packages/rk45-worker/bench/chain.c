/* Diffusion chain, n arbitrary (read from p[1]). p = { k, n } */
#include "rk45_model.h"
RK45_MODEL void rk45_model_rhs(double t, const double* y, double* d, const double* p, void* ctx) {
    (void)t; (void)ctx;
    const double k = p[0]; const int n = (int)p[1];
    d[0] = k * (y[1] - 2 * y[0]);
    for (int i = 1; i < n - 1; ++i) d[i] = k * (y[i - 1] - 2 * y[i] + y[i + 1]);
    d[n - 1] = k * (y[n - 2] - 2 * y[n - 1]);
}
