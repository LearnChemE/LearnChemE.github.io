/* Jacketed PFR, co-current. A faithful port of create_rhs_cocurrent from the
 * original wasm/calcs.cpp (units per second), *including* its known issue:
 * dX uses F_A0 = Vdot_r*Cao while dT uses Vdot_r*rhoA/MWa (see review).
 * Independent variable: reactor volume V (m^3). y = { Ta, X, T }, p = { r, dH } */
#include "rk45_model.h"

#define Cpc  4.185
#define U    (300.0 / 3600)
#define Cao  15.0
#define Cpo  159.0
#define rhoC 1000.0
#define Vc   (800.0 / 3600)
#define Vr   3.4
#define rhoA 600.0
#define MWa  58.12
#define Ef   40000.0
#define Rgas 8.314
#define A1   (1.0e6 / 3600)

RK45_MODEL void rk45_model_rhs(double t, const double* y, double* res, const double* p, void* ctx) {
    (void)t; (void)ctx;
    const double r = p[0], dH = p[1];
    const double Ta = y[0], X = y[1], T = y[2];
    const double areaFactor = M_PI * r * r / 10000;
    const double jacketFactor = (M_PI * 4 - M_PI * r * r) / 10000;
    const double Vdot_r = Vr * areaFactor;
    const double Vdot_c = Vc * jacketFactor;
    const double kf = A1 * exp(-Ef / (Rgas * T));
    const double kr = A1 * exp(-((Ef - dH * 1000) / (Rgas * T)));
    const double rate = -(kf * Cao * (1 - X) - kr * Cao * X);
    res[0] = U * (2 / r) * (T - Ta) / (Vdot_c * rhoC * Cpc);
    res[1] = (-rate) / (Vdot_r * Cao);
    res[2] = (rate * dH * 1000 - U * (2 / r) * (T - Ta)) / (Cpo * Vdot_r * (rhoA / MWa));
}
