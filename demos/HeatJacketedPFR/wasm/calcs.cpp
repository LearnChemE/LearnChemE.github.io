#include "calcs.h"

#include <iostream>

// ---------- ODE right-hand side ----------
ODEFunc create_rhs_cocurrent(double r, double dH) {
    // { Ta, X, T }
    return [r, dH](double t, const double y[3], double res[3]) {
        // Unpack the state variables
        double Ta = y[0], X = y[1], T = y[2]; // K, unitless, K
        // Compute the volumetric flow rates based on the reactor radius and coolant area
        double areaFactor = M_PI * r * r / 10000; // cm^2 to m^2 conversion
        double jacketFactor = (M_PI * 4 - M_PI * r * r) / 10000; // cm^2 to m^2
        double Vdot_r = Vr * areaFactor; // m^3/s
        double Vdot_c = Vc * jacketFactor; // m^3/s

        // Compute the reaction rates
        double kf = A1 * exp(-Ef / (Rgas * T)); // 1/s
        double kr = A1 * exp(-((Ef - dH * 1000) / (Rgas * T))); // 1/s
        double rate = -(kf * Cao * (1 - X) - kr * Cao * X); // kmol/(m^3 s) conversion
        
        // State derivatives in d/dV
        double dTa = U * (2 / r) * (T - Ta) / (Vdot_c * rhoC * Cpc);
        double dX = (-rate) / (Vdot_r * Cao); // m^-3
        double dT = (rate * dH * 1000 - U * (2 / r) * (T - Ta)) / (Cpo * Vdot_r * (rhoA / MWa));

        res[0] = dTa; res[1] = dX; res[2] = dT;
    };
}

double fluxLimiter(double r, TVDMethod method) {
    if (method == TVDMethod::SUPERBEE) {
        double a = fmax(fmin(2.0 * r, 1), fmin(r, 2.0));
        return fmax(0, a);
    }
    else if (method == TVDMethod::MINMOD) {
        return fmax(0, fmin(1.0, r));
    }
    else if (method == TVDMethod::VANLEER) {
        return (r + fabs(r)) / (1.0 + fabs(r));
    }
    else { // upwind only
        return 0.0;
    }
}

/**
 * Compute the flux at a cell interface using the specified TVD method.
 * @param phi_n The value of the variable in the cell downwind of the face (next).
 * @param phi_p The value of the variable in the cell upwind of the face (previous).
 * @param phi_pp The value of the variable in the cell two cells upwind of the face (previous previous).
 * @param method The TVD method to use for flux computation.
 * @return The computed flux at the cell interface.
 */
double computeFlux(double phi_n, double phi_p, double phi_pp, TVDMethod method) {
    double r = (phi_p - phi_pp != 0) ? (phi_n - phi_p) / (phi_p - phi_pp) : 0.0;
    double limiter = fluxLimiter(r, method);
    return phi_p + 0.5 * limiter * (phi_p - phi_pp);
}

/**
 * Countercurrent steady-state balances, in d/dV with V measured along the reactant flow.
 * The reactant enters at V = 0; the coolant enters at V = Vmax and flows toward V = 0.
 *
 *   Mole balance (reactor):  dX/dV  =  -r_A / F_A0                          X(0)     = 0
 *   Energy (reactor):        dT/dV  =  (r_A dH - U a (T - Ta)) / (F_A0 Cpo)  T(0)     = 305 K
 *   Energy (coolant):        dTa/dV = -U a (T - Ta) / (m Cpc)               Ta(Vmax) = TTAin
 *
 * The reactor balances are identical to co-current flow. Only the coolant balance changes sign,
 * because the coolant travels in the -V direction. Its boundary condition is at the far end,
 * so CounterCurrentCalc::solve() shoots on the unknown coolant outlet temperature Ta(0).
 */
ODEFunc create_rhs_countercurrent(double r, double dH) {
    ODEFunc cocurrent = create_rhs_cocurrent(r, dH);
    return [cocurrent](double V, const double y[3], double res[3]) {
        cocurrent(V, y, res);
        res[0] = -res[0]; // coolant flows against the reactant
    };
}


/**
 * Co-current calculation class. nSteps becomes a division of time instead of space for the solver.
 */
CoCurrentCalc::CoCurrentCalc(double r, double dH, double TTAin, double tStart, double tEnd, unsigned int nSteps) : nSteps(nSteps) {
    this->rhs = create_rhs_cocurrent(r, dH);
    this->solver_ = new RK45Solver();

    // Allocate results arrays
    this->result[0] = new double[nSteps];
    this->result[1] = new double[nSteps];
    this->result[2] = new double[nSteps];

    // Save initial conditions
    this->result[0][0] = TTAin; // Initial condition for Ta
    this->result[1][0] = 0.0;   // Initial condition for X
    this->result[2][0] = 305.0; // Initial condition for T

    this->tStep = (tEnd - tStart) / (nSteps - 1);

    // Evaluation grid, owned by this object so the view handed to JS is freed with it
    this->tEval = new double[nSteps];
    for (unsigned int i = 0; i < nSteps; ++i) {
        this->tEval[i] = tStart + i * tStep;
    }
}

CoCurrentCalc::~CoCurrentCalc() {
    delete this->solver_;
    delete[] this->result[0];
    delete[] this->result[1];
    delete[] this->result[2];
    delete[] this->tEval;
}
    
void CoCurrentCalc::solve() {
    double y0[3] = {
        this->result[0][0],
        this->result[1][0],
        this->result[2][0]
    }; // Initial conditions: Ta = TTAin, X = 0, T = 305

    this->converged_ = false;
    for (unsigned int i = 0; i < nSteps - 1; ++i) {

        RK45Result res = this->solver_->solve(this->rhs, y0, 3, 0.0, tStep, 0.02, 1e-8, 4, 1e-6, 1e-3, 0.9);
        if (res.y == nullptr || !std::isfinite(res.y[0]) || !std::isfinite(res.y[2])) {
            // Integration failed: mark the rest of the profile as missing
            for (unsigned int j = i + 1; j < nSteps; ++j) {
                this->result[0][j] = NAN;
                this->result[1][j] = NAN;
                this->result[2][j] = NAN;
            }
            delete[] res.y;
            return;
        }

        // Store results
        this->result[0][i+1] = res.y[0]; // Ta
        this->result[1][i+1] = res.y[1]; // X
        this->result[2][i+1] = res.y[2]; // T

        // Update initial conditions for next step
        y0[0] = res.y[0];
        y0[1] = res.y[1];
        y0[2] = res.y[2];

        delete[] res.y; // Free the result array
    }
    this->converged_ = true;
}

double* CoCurrentCalc::getResultArray(int index) {
    if (index < 0 || index > 2) {
        // throw std::out_of_range("Index must be 0, 1, or 2.");
        index = 0;
    }
    return this->result[index];
}

/**
 * Counter current calculation class. nSteps divides the reactor volume [0, len].
 */
CounterCurrentCalc::CounterCurrentCalc(double r, double dH, double TTAin, double len, unsigned int nSteps) : TTAin(TTAin), nSteps(nSteps) {
    this->dx = len / (nSteps - 1);
    this->rhs = create_rhs_countercurrent(r, dH);
    this->solver_ = new RK45Solver();

    // Allocate results arrays
    this->result[0] = new double[nSteps];
    this->result[1] = new double[nSteps];
    this->result[2] = new double[nSteps];

    // Evaluation grid, owned by this object so the view handed to JS is freed with it
    this->tEval = new double[nSteps];
    for (unsigned int i = 0; i < nSteps; ++i) {
        this->tEval[i] = i * dx;
    }
}

CounterCurrentCalc::~CounterCurrentCalc() {
    delete this->solver_;
    delete[] this->result[0];
    delete[] this->result[1];
    delete[] this->result[2];
    delete[] this->tEval;
}

/**
 * Integrate from V = 0 to V = len with a guessed coolant outlet temperature Ta(0),
 * storing the profiles in result[]. Returns Ta(len), or NaN if the integration diverged.
 */
double CounterCurrentCalc::integrate(double Ta0) {
    double y[3] = { Ta0, 0.0, 305.0 }; // Ta(0) guessed; X(0) = 0, T(0) = 305 K
    this->result[0][0] = y[0];
    this->result[1][0] = y[1];
    this->result[2][0] = y[2];

    // Tighter tolerances than co-current: with rtol = 1e-3 the adaptive stepping makes Ta(len)
    // jitter by ~0.05 K as Ta0 changes, which stalls the root finder below.
    for (unsigned int i = 0; i < nSteps - 1; ++i) {
        RK45Result res = this->solver_->solve(this->rhs, y, 3, 0.0, dx, dx, 1e-8, 4, 1e-8, 1e-7, 0.9);
        if (res.y == nullptr) return NAN; // step size underflow
        y[0] = res.y[0]; y[1] = res.y[1]; y[2] = res.y[2];
        delete[] res.y;

        if (!std::isfinite(y[0]) || !std::isfinite(y[2])) return NAN;

        this->result[0][i+1] = y[0]; // Ta
        this->result[1][i+1] = y[1]; // X
        this->result[2][i+1] = y[2]; // T
    }
    return y[0];
}

/**
 * Shooting method: find Ta(0) such that the coolant temperature at V = len equals TTAin.
 */
void CounterCurrentCalc::solve() {
    auto residual = [this](double Ta0) { return this->integrate(Ta0) - this->TTAin; };

    // Bracket the root. The coolant outlet temperature starts at TTAin and steps outward,
    // in the direction the residual points, with a growing step.
    this->converged_ = false;
    double a = TTAin, fa = residual(a);
    if (fa == 0.0) { this->converged_ = true; return; }
    double dir = (fa < 0.0) ? 1.0 : -1.0;
    double step = 5.0;
    double b = a + dir * step, fb = residual(b);
    while (std::isfinite(fb) && fa * fb > 0.0 && step < 1000.0) {
        a = b; fa = fb;
        step *= 2.0;
        b = a + dir * step;
        fb = residual(b);
    }
    if (!std::isfinite(fb) || fa * fb > 0.0) {
        // No bracket found: converged_ stays false, so the caller discards result[].
        return;
    }

    // Illinois (modified regula falsi): bracketed, so it can't diverge, but converges superlinearly.
    double c = b, fc = fb;
    int side = 0;
    for (int iter = 0; iter < 60; ++iter) {
        c = (a * fb - b * fa) / (fb - fa);
        fc = residual(c);
        if (std::fabs(fc) < 1e-4 || std::fabs(b - a) < 1e-9) break;

        if (fc * fb > 0.0) {
            b = c; fb = fc;
            if (side == -1) fa *= 0.5;
            side = -1;
        } else {
            a = c; fa = fc;
            if (side == 1) fb *= 0.5;
            side = 1;
        }
    }

    // The last residual() call was at c, so result[] already holds the converged profile.
    // Accept it if the coolant feed temperature is matched to within 0.01 K.
    this->converged_ = std::isfinite(fc) && std::fabs(fc) < 1e-2;
}

double* CounterCurrentCalc::getResultArray(int index) {
    if (index < 0 || index > 2) {
        // throw std::out_of_range("Index must be 0, 1, or 2.");
        index = 0;
    }
    return this->result[index];
}

// WebAssembly Bindings (Only compiles when using emcc)
#ifdef __EMSCRIPTEN__
#include <emscripten/bind.h>
using namespace emscripten;

val CoCurrentCalc::getResultView(int idx) const {
    // std::cout << "Providing concentration view." << std::endl;
    return val(typed_memory_view(nSteps, result[idx]));
}

val CounterCurrentCalc::getResultView(int idx) const {
    // std::cout << "Providing concentration view." << std::endl;
    return val(typed_memory_view(nSteps, result[idx]));
}

// Views into memory owned by the calc object: copy them (.slice()) in JS before calling delete().
val CoCurrentCalc::getTEval() const {
    return val(typed_memory_view(nSteps, tEval));
}

val CounterCurrentCalc::getTEval() const {
    return val(typed_memory_view(nSteps, tEval));
}

EMSCRIPTEN_BINDINGS(my_class_example) {
    class_<CoCurrentCalc>("CoCurrentCalc")
        .constructor<double, double, double, double, double, unsigned int>()
        .function("solve", &CoCurrentCalc::solve)
        .function("converged", &CoCurrentCalc::converged)
        .function("getResultView", &CoCurrentCalc::getResultView)
        .function("getTEval", &CoCurrentCalc::getTEval);
    class_<CounterCurrentCalc>("CounterCurrentCalc")
        .constructor<double, double, double, double, unsigned int>()
        .function("solve", &CounterCurrentCalc::solve)
        .function("converged", &CounterCurrentCalc::converged)
        .function("getResultView", &CounterCurrentCalc::getResultView)
        .function("getTEval", &CounterCurrentCalc::getTEval);
}
#endif

// Native Entry Point (Ignored by WebAssembly)
#ifndef __EMSCRIPTEN__
#include <iostream>

int main() {
    std::cout << "[Native C++] Starting native execution..." << std::endl;
    uint n = 5; // Number of steps for results storage
    
    CoCurrentCalc calc(0.6, -10.0, 290.0, 0.0, 10.0, n);
    calc.solve();
    
    // Print results
    for (uint i = 0; i < n; ++i) {
        std::cout << "tStamp " << i << ": Ta = " << calc.getResultArray(0)[i] << ", X = " << calc.getResultArray(1)[i] << ", T = " << calc.getResultArray(2)[i] << std::endl;
    }

    // Countercurrent: Ta at the last point must equal the coolant feed temperature
    CounterCurrentCalc counter(0.6, -10.0, 290.0, Vmax, 401);
    counter.solve();
    for (uint i = 0; i < 401; i += 100) {
        std::cout << "[counter] V " << i * Vmax / 400 << ": Ta = " << counter.getResultArray(0)[i] << ", X = " << counter.getResultArray(1)[i] << ", T = " << counter.getResultArray(2)[i] << std::endl;
    }

    return 0;
}
#endif