/* Linked instantiation must give bitwise-identical results to the pointer one. */
#include <stdio.h>
#include <string.h>
#include "rk45.h"
#include "rk45_model.h"
int rk45_advance_linked(rk45_t* s, int maxSliceSteps);

RK45_MODEL void rk45_model_rhs(double t, const double* y, double* dy, const double* p, void* c) {
    (void)t; (void)c;
    dy[0] = p[0] * (y[1] - y[0]); dy[1] = y[0] * (p[1] - y[2]) - y[1]; dy[2] = y[0] * y[1] - p[2] * y[2];
}
int main(void) {
    double p[3] = { 10, 28, 8.0 / 3.0 }, y0[3] = { 1, 1, 1 }, tE[200], a[600], b[600];
    for (int i = 0; i < 200; ++i) tE[i] = i * 0.1;
    rk45_t* s = rk45_create(3);
    rk45_set_tol(s, 1e-8, 1e-10);
    int s1 = rk45_solve(s, rk45_model_rhs, NULL, p, y0, 0, tE[199], tE, 200, a);
    rk45_begin(s, NULL, NULL, p, y0, 0, tE[199], tE, 200, b);
    int s2 = rk45_advance_linked(s, 0);
    int eq = memcmp(a, b, sizeof a) == 0;
    printf("pointer status=%d linked status=%d bitwise equal=%d\n", s1, s2, eq);
    rk45_destroy(s);
    return !(eq && s1 == 0 && s2 == 0);
}
