// Jacketed PFR, co-current. Same equations as pfr.c. y = [Ta, X, T], p = [r, dH]
const Cpc = 4.185, U = 300 / 3600, Cao = 15, Cpo = 159, rhoC = 1000, Vc = 800 / 3600,
  Vr = 3.4, rhoA = 600, MWa = 58.12, Ef = 40000, Rgas = 8.314, A1 = 1e6 / 3600;

export function rhs(t, y, res, p) {
  const r = p[0], dH = p[1];
  const Ta = y[0], X = y[1], T = y[2];
  const areaFactor = Math.PI * r * r / 10000;
  const jacketFactor = (Math.PI * 4 - Math.PI * r * r) / 10000;
  const Vdot_r = Vr * areaFactor;
  const Vdot_c = Vc * jacketFactor;
  const kf = A1 * Math.exp(-Ef / (Rgas * T));
  const kr = A1 * Math.exp(-((Ef - dH * 1000) / (Rgas * T)));
  const rate = -(kf * Cao * (1 - X) - kr * Cao * X);
  res[0] = U * (2 / r) * (T - Ta) / (Vdot_c * rhoC * Cpc);
  res[1] = (-rate) / (Vdot_r * Cao);
  res[2] = (rate * dH * 1000 - U * (2 / r) * (T - Ta)) / (Cpo * Vdot_r * (rhoA / MWa));
}
