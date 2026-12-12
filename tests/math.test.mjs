import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, readNumber, quadrature, approximate, roots, recognize, certify } from '../js/core/math.js';
import { calculate } from '../js/riemann/model.js';
import { computeArea, suggestLimits } from '../js/area/model.js';
import { computeVolume, axisOf, slices } from '../js/volume/model.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);
const P = parse;

test('parser: sintaxe usual, multiplicação implícita e vírgula decimal', () => {
  close(P('2x^2').fn(3), 18);
  close(P('xsin(x)').fn(2), 2 * Math.sin(2));
  close(P('2xe^x').fn(1), 2 * Math.E);
  close(P('0,5x').fn(4), 2);
  close(P('|x-2|').fn(0), 2);
  close(P('2|x|').fn(-3), 6);
  close(P('sen(x)').fn(1), Math.sin(1));
  close(P('-x^2').fn(3), -9);
  close(P('e^x^2').fn(1), Math.E);
  close(P('√(4)').fn(0), 2);
  close(P('2pi').fn(0), 2 * Math.PI);
  close(P('1e-3').fn(0), 0.001);
  assert.equal(P('sen(x)').key, P('sin(x)').key);
  for (const bad of ['x^(', 'foo(x)', '2*', ')', 'x$']) assert.throws(() => P(bad));
  assert.throws(() => readNumber('x+1'));
  close(readNumber('pi/4'), Math.PI / 4);
});

test('quadratura e domínio', () => {
  close(quadrature(Math.sin, 0, Math.PI).value, 2);
  close(quadrature(x => Math.exp(-x * x), -8, 8).value, Math.sqrt(Math.PI), 1e-9);
  assert.throws(() => certify(P('1/x').ast, -1, 1));
  assert.throws(() => certify(P('tan(x)').ast, -2, 2));
  assert.throws(() => certify(P('ln(x)').ast, -1, 1));
  certify(P('sqrt(4-x^2)').ast, -2, 2);
});

test('raízes e reconhecimento de formas fechadas', () => {
  const r = roots(x => x * x - 2, -3, 3);
  assert.equal(r.length, 2);
  close(r[1], Math.SQRT2);
  assert.equal(recognize(32 * Math.PI / 3), '32π/3');
  assert.equal(recognize(1 / 6), '1/6');
  assert.equal(recognize(2 * Math.SQRT2), '2√2');
  assert.equal(recognize(6 * Math.PI ** 2), '6π²');
  assert.equal(recognize(0.123456789123), null);
});

test('Riemann: limites invertidos, métodos e singularidades', () => {
  const run = o => calculate({ parsed: P('2x^2'), a: 0, b: 2, n: 10, method: 'mid', ...o });
  const direct = run(), reverse = run({ a: 2, b: 0, convergence: true });
  close(reverse.ref.value, -16 / 3);
  close(reverse.ref.area, direct.ref.area);
  close(reverse.model.sum, -direct.model.sum);
  assert.equal(reverse.model.rows[0].x0, 2);
  assert.equal(reverse.series.length, 5);
  close(run({ a: 2, b: 0, method: 'left' }).model.sum, -run({ method: 'right' }).model.sum);
  close(run({ method: 'simpson' }).model.sum, 16 / 3);
  assert.match(run({ method: 'simpson', n: 3 }).methodError, /par/);
  for (const e of ['1/x', '1/(x-0.1234567)', 'tan(x)']) assert.throws(() => calculate({ parsed: P(e), a: 2, b: -2, n: 10, method: 'mid' }));
  assert.throws(() => run({ n: 100000 }));
  close(calculate({ parsed: P('x'), a: -2, b: 2, n: 4, method: 'left' }).ref.area, 4);
  close(calculate({ parsed: P('1/sqrt(1-x^2)'), a: -1, b: 1, n: 10, method: 'mid' }).ref.value, Math.PI);
  close(calculate({ parsed: P('floor(x)'), a: -2, b: 2, n: 8, method: 'left' }).ref.area, 4);
});

test('Área entre curvas', () => {
  const area = (f, g, a, b) => computeArea({ f: P(f), g: P(g), a, b });
  close(area('x', 'x^2', 0, 1).area, 1 / 6);
  close(area('sqrt(x)', 'x^2', 0, 1).area, 1 / 3);
  close(area('sin(x)', 'cos(x)', Math.PI / 4, 5 * Math.PI / 4).area, 2 * Math.SQRT2);
  const cubic = area('x^3', 'x', -1, 1);
  close(cubic.area, 0.5);
  close(cubic.signed, 0, 1e-12);
  assert.equal(cubic.crossings.length, 1);
  assert.equal(cubic.regions.length, 2);
  close(area('sin(x)', '0', 0, 2 * Math.PI).area, 4);
  close(area('2-x^2', '|x|', -1, 1).area, 7 / 3);
  close(area('x', 'x^2', 1, 0).signed, -1 / 6);
  const lim = suggestLimits(P('4-x^2'), P('x^2-4'), -1, 1);
  close(lim[0], -2, 1e-9);
  close(lim[1], 2, 1e-9);
});

test('Volumes de revolução', () => {
  const vol = (f, g, a, b, kind = 'x', k = 0) => computeVolume({ f: P(f), g: P(g), a, b, axis: axisOf(kind, k) });
  close(vol('sqrt(4-x^2)', '0', -2, 2).volume, 32 * Math.PI / 3);
  close(vol('x/2', '0', 0, 4).volume, 16 * Math.PI / 3);
  close(vol('sqrt(x)', '0', 0, 4).volume, 8 * Math.PI);
  const washer = vol('x', 'x^2', 0, 1);
  close(washer.volume, 2 * Math.PI / 15);
  assert.equal(washer.method, 'Arruelas');
  assert.equal(vol('x', '0', 0, 1).method, 'Discos');
  close(vol('3+sqrt(1-x^2)', '3-sqrt(1-x^2)', -1, 1).volume, 6 * Math.PI ** 2, 1e-8);
  close(vol('2+sin(x)', '0', 0, 2 * Math.PI).volume, 9 * Math.PI ** 2);
  close(vol('x', 'x^2', 0, 1, 'h', -1).volume, 7 * Math.PI / 15);
  const shells = vol('x^2', '0', 0, 2, 'y');
  close(shells.volume, 8 * Math.PI);
  assert.equal(shells.method, 'Cascas cilíndricas');
  close(vol('4-x^2', '0', 0, 2, 'v', -1).volume, 56 * Math.PI / 3);
  close(vol('sin(x)', '0', 0, Math.PI, 'y').volume, 2 * Math.PI ** 2);
  // região que atravessa o eixo horizontal: o sólido é gerado pela maior distância
  close(vol('x', '0', -1, 1).volume, 2 * Math.PI / 3);
  close(vol('1', '-2', 0, 1).volume, 4 * Math.PI);
  assert.throws(() => vol('x', '0', -1, 1, 'y'), /atravessa/);
  // as fatias convergem para o volume exato
  const v = vol('sqrt(x)', '0', 0, 4);
  const s = slices({ f: P('sqrt(x)'), g: P('0'), lo: 0, hi: 4, axis: axisOf('x', 0) }, 200);
  close(s.sum, v.volume, 1e-6);
});
