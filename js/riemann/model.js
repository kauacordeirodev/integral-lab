/** Catálogo de funções e cálculo das somas de Riemann (sem DOM). */
import { parse, certify, quadrature, approximate, METHODS } from '../core/math.js';

// [expressão, categoria, a, b, descrição, primitiva?]
const RAW = [
  ['x', 'Polinomiais', -2, 2, 'Cancelamento por simetria', x => x * x / 2],
  ['x^2', 'Polinomiais', 0, 3, 'Parábola', x => x ** 3 / 3],
  ['x^3', 'Polinomiais', -2, 2, 'Função ímpar', x => x ** 4 / 4],
  ['x^4', 'Polinomiais', 0, 2, 'Quártica', x => x ** 5 / 5],
  ['2x+1', 'Polinomiais', 0, 3, 'Reta — trapézios são exatos', x => x * x + x],
  ['x^2-4', 'Polinomiais', -3, 3, 'Muda de sinal', x => x ** 3 / 3 - 4 * x],
  ['-x^2+4', 'Polinomiais', -2, 2, 'Concavidade para baixo', x => -(x ** 3) / 3 + 4 * x],
  ['x^3-3x', 'Polinomiais', -2, 2, 'Três raízes', x => x ** 4 / 4 - 1.5 * x * x],
  ['x^4-5x^2+4', 'Polinomiais', -3, 3, 'Quatro raízes', x => x ** 5 / 5 - 5 * x ** 3 / 3 + 4 * x],
  ['sin(x)', 'Trigonométricas', 0, Math.PI, 'Meia onda (integral = 2)', x => -Math.cos(x)],
  ['cos(x)', 'Trigonométricas', 0, Math.PI, 'Áreas que se cancelam', Math.sin],
  ['sin(2x)', 'Trigonométricas', 0, Math.PI, 'Frequência dupla', x => -Math.cos(2 * x) / 2],
  ['sin(x)+cos(x)', 'Trigonométricas', 0, Math.PI, 'Superposição', x => -Math.cos(x) + Math.sin(x)],
  ['tan(x)', 'Trigonométricas', -1, 1, 'Assíntotas em π/2 + kπ', x => -Math.log(Math.abs(Math.cos(x)))],
  ['sin(x^2)', 'Trigonométricas', 0, 3, 'Frequência variável (Fresnel)'],
  ['x*sin(x)', 'Trigonométricas', 0, 6, 'Amplitude crescente', x => Math.sin(x) - x * Math.cos(x)],
  ['e^x', 'Exponenciais e logaritmos', 0, 1, 'Integral = e − 1', Math.exp],
  ['e^(-x)', 'Exponenciais e logaritmos', 0, 3, 'Decaimento', x => -Math.exp(-x)],
  ['e^(-x^2)', 'Exponenciais e logaritmos', -2, 2, 'Gaussiana'],
  ['e^(x^2)', 'Exponenciais e logaritmos', 0, 1, 'Sem primitiva elementar'],
  ['2^x', 'Exponenciais e logaritmos', 0, 3, 'Base 2', x => 2 ** x / Math.log(2)],
  ['ln(x)', 'Exponenciais e logaritmos', 1, 4, 'Logaritmo natural', x => x * Math.log(x) - x],
  ['1/x', 'Racionais e raízes', 1, 4, 'Hipérbole', x => Math.log(Math.abs(x))],
  ['1/(1+x^2)', 'Racionais e raízes', -2, 2, 'arctan(b) − arctan(a)', Math.atan],
  ['1/(1+x^4)', 'Racionais e raízes', -2, 2, 'Racional suave'],
  ['sqrt(x)', 'Racionais e raízes', 0, 4, 'Raiz quadrada', x => 2 * x ** 1.5 / 3],
  ['sqrt(4-x^2)', 'Racionais e raízes', -2, 2, 'Semicírculo (integral = 2π)', x => (x * Math.sqrt(Math.max(0, 4 - x * x)) + 4 * Math.asin(Math.max(-1, Math.min(1, x / 2)))) / 2],
  ['1/sqrt(1-x^2)', 'Racionais e raízes', -1, 1, 'Imprópria convergente (= π)', Math.asin],
  ['abs(x)', 'Outras', -2, 2, 'Valor absoluto', x => x * Math.abs(x) / 2],
  ['abs(sin(x))', 'Outras', 0, 2 * Math.PI, 'Onda retificada'],
  ['sinc(x)', 'Outras', -6, 6, 'sin(x)/x contínua'],
  ['floor(x)', 'Outras', 0, 4, 'Degraus'],
];

export const catalog = RAW.map(([expr, category, a, b, description, primitive], id) => ({
  id, expr, category, a, b, description, primitive, key: parse(expr).key,
}));

export { METHODS };

const cache = new Map();

/** Integral de referência e área geométrica de f em [lo, hi] (lo < hi). */
export function reference(parsed, lo, hi) {
  const key = parsed.key + '|' + lo + '|' + hi;
  if (cache.has(key)) return cache.get(key);
  const preset = catalog.find(q => q.key === parsed.key);
  let result;

  if (preset?.expr === '1/sqrt(1-x^2)' && lo >= -1 && hi <= 1 && (lo === -1 || hi === 1)) {
    const v = Math.asin(hi) - Math.asin(lo);
    result = { value: v, area: v, error: 0, kind: 'Analítica (imprópria, por limite)', improper: true };
  } else if (preset?.expr === 'floor(x)') {
    const F = x => { const k = Math.floor(x); return k * x - k * (k + 1) / 2; };
    const v = F(hi) - F(lo);
    const area = lo >= 0 ? v : hi <= 0 ? -v : -(F(0) - F(lo)) + (F(hi) - F(0));
    result = { value: v, area, error: 0, kind: 'Analítica (soma dos degraus)' };
  } else {
    if (parsed.key === parse('1/x').key && lo <= 0 && hi >= 0) throw new Error('A integral de 1/x diverge em intervalos que contêm 0.');
    certify(parsed.ast, lo, hi);
    const q = quadrature(parsed.fn, lo, hi);
    const g = quadrature(x => Math.abs(parsed.fn(x)), lo, hi);
    const exact = preset?.primitive ? preset.primitive(hi) - preset.primitive(lo) : NaN;
    if (!q.ok && !Number.isFinite(exact)) throw new Error('A quadratura não atingiu a tolerância. Reduza o intervalo.');
    result = Number.isFinite(exact)
      ? { value: exact, area: g.value, error: 0, kind: 'Analítica (primitiva conhecida)' }
      : { value: q.value, area: g.value, error: q.error, kind: 'Numérica (Simpson adaptativo)' };
  }
  cache.set(key, result);
  if (cache.size > 40) cache.delete(cache.keys().next().value);
  return result;
}

export const CONVERGENCE_N = [2, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 500];

/**
 * Calcula tudo o que a tela precisa. Lança erro só para entradas inválidas;
 * falhas de um método específico ficam em `methodError`.
 */
export function calculate({ parsed, a, b, n, method, convergence = false }) {
  if (!Number.isInteger(n) || n < 1 || n > 500) throw new Error('Use de 1 a 500 subdivisões.');
  if (Math.abs(b - a) < 1e-10) throw new Error('Escolha limites distintos.');
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const base = reference(parsed, lo, hi);
  const ref = { ...base, value: a > b ? -base.value : base.value };
  const out = { ref, model: null, methodError: '', comparison: {}, series: null };
  try { out.model = approximate(parsed.fn, a, b, n, method); } catch (e) { out.methodError = e.message; }
  const sum = (count, rule) => { try { return approximate(parsed.fn, a, b, count, rule).sum; } catch { return NaN; } };
  for (const rule of Object.keys(METHODS)) {
    out.comparison[rule] = rule === method && out.model ? out.model.sum : (rule === 'simpson' && n % 2 ? sum(n + 1, rule) : sum(n, rule));
  }
  if (convergence) {
    out.series = Object.keys(METHODS).map(rule => CONVERGENCE_N.map(count => ({ n: count, err: Math.abs(sum(count, rule) - ref.value) })));
  }
  return out;
}
