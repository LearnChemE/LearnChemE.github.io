// Lorenz system for the JS backend. p = [sigma, rho, beta]
export function rhs(t, y, dydt, p) {
  dydt[0] = p[0] * (y[1] - y[0]);
  dydt[1] = y[0] * (p[1] - y[2]) - y[1];
  dydt[2] = y[0] * y[1] - p[2] * y[2];
}
