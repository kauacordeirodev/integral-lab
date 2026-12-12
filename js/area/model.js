/** Área entre curvas: interseções, regiões e integrais (sem DOM). */
import { certify, quadrature, roots } from '../core/math.js';

// [f, g, a, b, descrição]
export const presets = [
  ['x', 'x^2', '0', '1', 'Reta e parábola'],
  ['sqrt(x)', 'x^2', '0', '1', 'Raiz e parábola'],
  ['4-x^2', 'x^2-4', '-2', '2', 'Parábolas opostas'],
  ['sin(x)', 'cos(x)', 'pi/4', '5pi/4', 'Seno e cosseno'],
  ['x^3', 'x', '-1', '1', 'Curvas que se cruzam três vezes'],
  ['2-x^2', '|x|', '-1', '1', 'Parábola e módulo'],
  ['e^x', 'x+1', '0', '2', 'Exponencial e tangente'],
  ['sin(x)', '0', '0', '2pi', 'Área ≠ integral'],
  ['1/x', '1/x^2', '1', '3', 'Hipérboles'],
  ['x^2-2x', '-x^2+4', '-1', '2', 'Duas parábolas'],
].map(([f, g, a, b, description], id) => ({ id, f, g, a, b, description }));

/**
 * @param {{f: {fn, ast}, g: {fn, ast}, a: number, b: number}} input
 * @returns {{regions, area, signed, crossings, points, error}} — points inclui encontros nos extremos
 */
export function computeArea({ f, g, a, b }) {
  if (Math.abs(b - a) < 1e-10) throw new Error('Escolha limites distintos.');
  const lo = Math.min(a, b), hi = Math.max(a, b);
  certify(f.ast, lo, hi);
  certify(g.ast, lo, hi);
  const h = x => f.fn(x) - g.fn(x);
  const tol = (hi - lo) * 1e-9;
  const points = roots(h, lo, hi);
  const crossings = points.filter(x => x > lo + tol && x < hi - tol);
  const cuts = [lo, ...crossings, hi];
  const regions = [];
  let area = 0, signed = 0, error = 0;
  for (let i = 0; i < cuts.length - 1; i++) {
    const l = cuts[i], r = cuts[i + 1];
    if (r - l < tol) continue;
    const q = quadrature(h, l, r, 1e-11);
    if (!q.ok) throw new Error('A quadratura não convergiu em [' + l.toFixed(4) + ', ' + r.toFixed(4) + '].');
    const mid = h((l + r) / 2);
    regions.push({ l, r, value: q.value, area: Math.abs(q.value), top: (Math.abs(mid) > 1e-14 ? mid : q.value) >= 0 ? 'f' : 'g' });
    area += Math.abs(q.value);
    signed += q.value;
    error += q.error;
  }
  return { regions, area, signed: a > b ? -signed : signed, crossings, points, error };
}

/** Soma de n faixas de ponto médio de |f − g|. */
export function stripSum(f, g, a, b, n) {
  const lo = Math.min(a, b), hi = Math.max(a, b), dx = (hi - lo) / n;
  let s = 0;
  for (let i = 0; i < n; i++) { const x = lo + (i + 0.5) * dx; s += Math.abs(f.fn(x) - g.fn(x)) * dx; }
  return s;
}

/**
 * Sugere limites nas interseções perto do intervalo atual.
 * Até 4 interseções: usa a primeira e a última; senão, o par que contém o centro.
 */
export function suggestLimits(f, g, a, b) {
  const c = (a + b) / 2;
  const span = Math.max(4, Math.abs(b - a) * 2);
  const h = x => f.fn(x) - g.fn(x);
  const xs = roots(h, c - span, c + span, 4000);
  if (xs.length < 2) return null;
  if (xs.length <= 4) return [xs[0], xs[xs.length - 1]];
  let best = null;
  for (let i = 0; i < xs.length - 1; i++) {
    const d = xs[i] <= c && c <= xs[i + 1] ? 0 : Math.min(Math.abs(xs[i] - c), Math.abs(xs[i + 1] - c));
    if (!best || d < best.d) best = { d, pair: [xs[i], xs[i + 1]] };
  }
  return best.pair;
}
