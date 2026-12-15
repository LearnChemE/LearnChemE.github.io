/* Lorenz system. p = { sigma, rho, beta } */
#include "rk45_model.h"

RK45_MODEL void rk45_model_rhs(double t, const double* y, double* dydt, const double* p, void* ctx) {
    (void)t; (void)ctx;
    dydt[0] = p[0] * (y[1] - y[0]);
    dydt[1] = y[0] * (p[1] - y[2]) - y[1];
    dydt[2] = y[0] * y[1] - p[2] * y[2];
}
