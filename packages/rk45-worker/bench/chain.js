export function rhs(t, y, d, p) {
  const k = p[0], n = p[1];
  d[0] = k * (y[1] - 2 * y[0]);
  for (let i = 1; i < n - 1; ++i) d[i] = k * (y[i - 1] - 2 * y[i] + y[i + 1]);
  d[n - 1] = k * (y[n - 2] - 2 * y[n - 1]);
}
