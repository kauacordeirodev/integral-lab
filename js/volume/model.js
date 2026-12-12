/**
 * Sólidos de revolução (sem DOM).
 * Eixo horizontal (y = k): discos/arruelas, V = π ∫ (R² − r²) dx.
 * Eixo vertical (x = k):   cascas,          V = 2π ∫ |x − k| · |f − g| dx.
 */
import { certify, quadrature } from '../core/math.js';

export const presets = [
  { name: 'Paraboloide', f: 'sqrt(x)', g: '0', a: '0', b: '4', axis: 'x', k: '0' },
  { name: 'Esfera de raio 2', f: 'sqrt(4-x^2)', g: '0', a: '-2', b: '2', axis: 'x', k: '0' },
  { name: 'Cone', f: 'x/2', g: '0', a: '0', b: '4', axis: 'x', k: '0' },
  { name: 'Vaso', f: '2+sin(x)', g: '0', a: '0', b: '2pi', axis: 'x', k: '0' },
  { name: 'Toro', f: '3+sqrt(1-x^2)', g: '3-sqrt(1-x^2)', a: '-1', b: '1', axis: 'x', k: '0' },
  { name: 'Arruelas: reta e parábola', f: 'x', g: 'x^2', a: '0', b: '1', axis: 'x', k: '0' },
  { name: 'Arruelas em torno de y = −1', f: 'x', g: 'x^2', a: '0', b: '1', axis: 'h', k: '-1' },
  { name: 'Cascas: parábola em torno do eixo y', f: 'x^2', g: '0', a: '0', b: '2', axis: 'y', k: '0' },
  { name: 'Cascas em torno de x = −1', f: '4-x^2', g: '0', a: '0', b: '2', axis: 'v', k: '-1' },
  { name: 'Tigela: seno em torno do eixo y', f: 'sin(x)', g: '0', a: '0', b: 'pi', axis: 'y', k: '0' },
  { name: 'Trombeta de Gabriel (truncada)', f: '1/x', g: '0', a: '1', b: '10', axis: 'x', k: '0' },
].map((p, id) => ({ id, ...p }));

/** Normaliza o eixo: {type: 'h' | 'v', k}. */
export const axisOf = (kind, k) => ({ type: kind === 'x' || kind === 'h' ? 'h' : 'v', k: kind === 'x' || kind === 'y' ? 0 : k });

/** Raios externo e interno da seção a uma distância do eixo horizontal y = k. */
export function radii(yf, yg, k) {
  const lo = Math.min(yf, yg) - k, hi = Math.max(yf, yg) - k;
  if (lo <= 0 && hi >= 0) return [Math.max(-lo, hi), 0];
  return [Math.max(Math.abs(lo), Math.abs(hi)), Math.min(Math.abs(lo), Math.abs(hi))];
}

export function computeVolume({ f, g, a, b, axis }) {
  if (Math.abs(b - a) < 1e-10) throw new Error('Escolha limites distintos.');
  const lo = Math.min(a, b), hi = Math.max(a, b);
  certify(f.ast, lo, hi);
  certify(g.ast, lo, hi);
  const { type, k } = axis;
  if (type === 'v' && k > lo + 1e-12 && k < hi - 1e-12) {
    throw new Error('O eixo x = ' + round(k) + ' atravessa a região. Use k ≤ ' + round(lo) + ' ou k ≥ ' + round(hi) + '.');
  }
  const integrand = type === 'h'
    ? x => { const [R, r] = radii(f.fn(x), g.fn(x), k); return Math.PI * (R * R - r * r); }
    : x => 2 * Math.PI * Math.abs(x - k) * Math.abs(f.fn(x) - g.fn(x));
  const q = quadrature(integrand, lo, hi, 1e-10);
  if (!q.ok) throw new Error('A integração não convergiu; reduza o intervalo.');
  const area = quadrature(x => Math.abs(f.fn(x) - g.fn(x)), lo, hi, 1e-10);

  let method = 'Cascas cilíndricas';
  if (type === 'h') {
    let hollow = false;
    for (let i = 0; i <= 200 && !hollow; i++) {
      const x = lo + (hi - lo) * i / 200;
      hollow = radii(f.fn(x), g.fn(x), k)[1] > 1e-9;
    }
    method = hollow ? 'Arruelas' : 'Discos';
  }
  return { volume: q.value, error: q.error, area: area.value, method, lo, hi, integrand };
}

/** Soma de n fatias (ponto médio) e a geometria de cada uma. */
export function slices({ f, g, lo, hi, axis }, n) {
  const dx = (hi - lo) / n;
  const items = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const x0 = lo + i * dx, x1 = x0 + dx, xm = x0 + dx / 2;
    const yf = f.fn(xm), yg = g.fn(xm);
    if (axis.type === 'h') {
      const [R, r] = radii(yf, yg, axis.k);
      sum += Math.PI * (R * R - r * r) * dx;
      items.push({ x0, x1, R, r });
    } else {
      sum += 2 * Math.PI * Math.abs(xm - axis.k) * Math.abs(yf - yg) * dx;
      items.push({ x0, x1, bottom: Math.min(yf, yg), top: Math.max(yf, yg) });
    }
  }
  return { sum, items };
}

const round = v => Math.round(v * 1e4) / 1e4;
