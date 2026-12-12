/**
 * Núcleo matemático do IntegralLab.
 * - Parser próprio (AST), sem eval/Function.
 * - Aritmética intervalar para certificar o domínio antes de integrar.
 * - Simpson adaptativo para referências numéricas.
 * Não depende do DOM: roda no navegador e no Node (testes).
 */

const FUNCS = {
  sin: Math.sin, sen: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  exp: Math.exp, ln: Math.log, log: Math.log10, sqrt: Math.sqrt, abs: Math.abs,
  floor: Math.floor, ceil: Math.ceil,
  sinc: x => (x === 0 ? 1 : Math.sin(x) / x),
};

/** Nomes reconhecidos ao separar identificadores colados (ex.: "xsin" → x · sin). */
const NAMES = [...Object.keys(FUNCS), 'pi', 'x', 'e'].sort((a, b) => b.length - a.length);

function splitIdentifier(word) {
  const parts = [];
  let i = 0;
  while (i < word.length) {
    const name = NAMES.find(n => word.startsWith(n, i));
    if (!name) throw new Error('Nome desconhecido: ' + word);
    parts.push(name);
    i += name.length;
  }
  return parts;
}

function normalize(source) {
  return String(source)
    .toLowerCase()
    .replace(/[−–]/g, '-')
    .replace(/[×·]/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/√/g, 'sqrt')
    .replace(/,/g, '.') // vírgula decimal (pt-BR)
    .trim();
}

function tokenize(s) {
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m;
    if (/^\s/.test(rest)) { i++; continue; }
    if ((m = rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/))) {
      tokens.push({ t: 'n', v: Number(m[0]) });
      i += m[0].length;
    } else if ((m = rest.match(/^[a-z]+/))) {
      for (const name of splitIdentifier(m[0])) tokens.push({ t: 'id', v: name });
      i += m[0].length;
    } else if ('+-*/^()|'.includes(rest[0])) {
      tokens.push({ t: rest[0] });
      i++;
    } else {
      throw new Error('Símbolo inválido: ' + rest[0]);
    }
  }
  return tokens;
}

/**
 * Converte texto em AST. Precedência: + − < * / (e multiplicação implícita) < unário < ^ (à direita).
 * Retorna { ast, fn, key }.
 */
export function parse(source) {
  const s = normalize(source);
  if (!s) throw new Error('Digite uma expressão.');
  if (s.length > 200) throw new Error('Use até 200 caracteres.');
  const ts = tokenize(s);
  let p = 0;
  let absDepth = 0;
  const peek = () => ts[p]?.t;
  const take = t => (peek() === t ? (p++, true) : false);
  const need = t => { if (!take(t)) throw new Error('Esperado “' + t + '”.'); };

  function expr() {
    let a = term();
    while (peek() === '+' || peek() === '-') {
      const op = ts[p++].t;
      a = { op, a, b: term() };
    }
    return a;
  }
  function term() {
    let a = unary();
    for (;;) {
      let op;
      const t = peek();
      if (t === '*' || t === '/') op = ts[p++].t;
      else if (t === 'n' || t === 'id' || t === '(' || (t === '|' && absDepth === 0)) op = '*';
      else break;
      a = { op, a, b: unary() };
    }
    return a;
  }
  function unary() {
    if (take('+')) return unary();
    if (take('-')) return { op: 'neg', a: unary() };
    return power();
  }
  function power() {
    const a = primary();
    return take('^') ? { op: '^', a, b: unary() } : a;
  }
  function primary() {
    if (take('(')) { const a = expr(); need(')'); return a; }
    if (take('|')) {
      absDepth++;
      const a = expr();
      absDepth--;
      need('|');
      return { op: 'abs', a };
    }
    const t = ts[p++];
    if (t?.t === 'n') return { op: 'num', v: t.v };
    if (t?.t === 'id') {
      if (t.v === 'x') return { op: 'x' };
      if (t.v === 'pi') return { op: 'num', v: Math.PI, label: 'pi' };
      if (t.v === 'e') return { op: 'num', v: Math.E, label: 'e' };
      if (Object.hasOwn(FUNCS, t.v)) {
        need('(');
        const a = expr();
        need(')');
        return { op: t.v === 'sen' ? 'sin' : t.v, a };
      }
    }
    throw new Error(t ? 'Expressão incompleta perto de “' + (t.v ?? t.t) + '”.' : 'Expressão incompleta.');
  }

  const ast = expr();
  if (p !== ts.length) throw new Error('Confira os parênteses.');
  const key = format(ast);
  return { ast, fn: x => evaluate(ast, x), key, source: String(source) };
}

export function evaluate(t, x) {
  switch (t.op) {
    case 'num': return t.v;
    case 'x': return x;
    case '+': return evaluate(t.a, x) + evaluate(t.b, x);
    case '-': return evaluate(t.a, x) - evaluate(t.b, x);
    case '*': return evaluate(t.a, x) * evaluate(t.b, x);
    case '/': return evaluate(t.a, x) / evaluate(t.b, x);
    case '^': return evaluate(t.a, x) ** evaluate(t.b, x);
    case 'neg': return -evaluate(t.a, x);
    default: return FUNCS[t.op](evaluate(t.a, x));
  }
}

/** Forma canônica com parênteses explícitos (também serve como chave de cache). */
export function format(t) {
  if (t.op === 'num') return t.label === 'pi' ? 'π' : t.label || String(t.v);
  if (t.op === 'x') return 'x';
  if (t.op === 'neg') return '−(' + format(t.a) + ')';
  if (t.b) return '(' + format(t.a) + ' ' + ({ '*': '·' }[t.op] || t.op) + ' ' + format(t.b) + ')';
  return t.op + '(' + format(t.a) + ')';
}

/** Lê um número (limite, constante) aceitando pi, e, frações e vírgula decimal. */
export function readNumber(text, label = 'valor') {
  if (!String(text).trim()) throw new Error('Preencha ' + label + '.');
  const parsed = parse(text);
  if (containsX(parsed.ast)) throw new Error(cap(label) + ' não pode conter x.');
  const v = parsed.fn(0);
  if (!Number.isFinite(v) || Math.abs(v) > 1e6) throw new Error(cap(label) + ': use um número finito entre −10⁶ e 10⁶.');
  return v;
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
export const containsX = t => t.op === 'x' || (!!t.a && containsX(t.a)) || (!!t.b && containsX(t.b));

/* ------------------------------------------------------------------ */
/* Aritmética intervalar                                               */
/* ------------------------------------------------------------------ */

const extent = a => [Math.min(...a), Math.max(...a)];

/** Envoltória de f em [l, r]; lança erro se houver possível polo ou saída do domínio real. */
export function interval(t, l, r) {
  if (t.op === 'num') return [t.v, t.v];
  if (t.op === 'x') return [l, r];
  const a = interval(t.a, l, r);
  const b = t.b ? interval(t.b, l, r) : null;
  let z;
  switch (t.op) {
    case '+': z = [a[0] + b[0], a[1] + b[1]]; break;
    case '-': z = [a[0] - b[1], a[1] - b[0]]; break;
    case 'neg': z = [-a[1], -a[0]]; break;
    case '*': z = extent([a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]]); break;
    case '/':
      if (b[0] <= 0 && b[1] >= 0) throw new Error('Denominador pode se anular');
      z = extent([a[0] / b[0], a[0] / b[1], a[1] / b[0], a[1] / b[1]]);
      break;
    case '^':
      if (b[0] === b[1] && Number.isInteger(b[0])) {
        const k = b[0];
        if (k < 0 && a[0] <= 0 && a[1] >= 0) throw new Error('Potência singular');
        const even = k > 0 && k % 2 === 0 && a[0] <= 0 && a[1] >= 0;
        z = extent([a[0] ** k, a[1] ** k, ...(even ? [0] : [])]);
      } else {
        if (a[0] < 0 || (a[0] === 0 && b[0] <= 0)) throw new Error('Potência fora do domínio real');
        z = extent([a[0] ** b[0], a[0] ** b[1], a[1] ** b[0], a[1] ** b[1]]);
      }
      break;
    case 'ln': case 'log':
      if (a[0] <= 0) throw new Error('Logaritmo exige argumento positivo');
      z = a.map(FUNCS[t.op]);
      break;
    case 'sqrt':
      if (a[0] < 0) throw new Error('Raiz exige argumento não negativo');
      z = a.map(Math.sqrt);
      break;
    case 'tan': {
      const first = Math.ceil((a[0] - Math.PI / 2) / Math.PI);
      const last = Math.floor((a[1] - Math.PI / 2) / Math.PI);
      if (first <= last) throw new Error('Intervalo contém assíntota da tangente');
      z = a.map(Math.tan);
      break;
    }
    case 'sin': case 'cos': case 'sinc': z = [-1, 1]; break;
    case 'abs':
      z = [a[0] <= 0 && a[1] >= 0 ? 0 : Math.min(...a.map(Math.abs)), Math.max(...a.map(Math.abs))];
      break;
    case 'asin': case 'acos':
      if (a[0] < -1 || a[1] > 1) throw new Error('Argumento fora de [−1, 1]');
      z = extent(a.map(FUNCS[t.op]));
      break;
    default: z = extent(a.map(FUNCS[t.op]));
  }
  if (!z.every(Number.isFinite)) throw new Error('Valores excessivos ou não reais');
  return z;
}

/** Certifica que f está definida e limitada em todo [a, b] (subdividindo até 32·2¹⁰ partes). */
export function certify(ast, a, b) {
  let budget = 20000;
  function walk(l, r, depth) {
    if (--budget < 0) throw new Error('Domínio não certificado: expressão muito complexa.');
    try { interval(ast, l, r); } catch (e) {
      if (depth === 0) throw new Error(e.message + ' em [' + round(l) + ', ' + round(r) + '].');
      const m = (l + r) / 2;
      walk(l, m, depth - 1);
      walk(m, r, depth - 1);
    }
  }
  for (let i = 0; i < 32; i++) walk(a + (b - a) * i / 32, a + (b - a) * (i + 1) / 32, 10);
}
const round = v => Math.round(v * 1e4) / 1e4;

/* ------------------------------------------------------------------ */
/* Integração                                                          */
/* ------------------------------------------------------------------ */

/** Simpson adaptativo com extrapolação de Richardson. */
export function quadrature(f, a, b, tol = 1e-10) {
  let count = 0;
  let err = 0;
  let ok = true;
  const ev = x => {
    if (++count > 200000) throw new Error('Limite de avaliações atingido.');
    const y = f(x);
    if (!Number.isFinite(y)) throw new Error('Valor indefinido em x = ' + round(x) + '.');
    return y;
  };
  function rec(a, b, fa, fm, fb, s, eps, depth) {
    const m = (a + b) / 2;
    const fl = ev((a + m) / 2);
    const fr = ev((m + b) / 2);
    const sl = (m - a) * (fa + 4 * fl + fm) / 6;
    const sr = (b - m) * (fm + 4 * fr + fb) / 6;
    const delta = sl + sr - s;
    if (Math.abs(delta) <= 15 * eps) { err += Math.abs(delta) / 15; return sl + sr + delta / 15; }
    if (depth === 0) { ok = false; err += Math.abs(delta) / 15; return sl + sr; }
    return rec(a, m, fa, fl, fm, sl, eps / 2, depth - 1) + rec(m, b, fm, fr, fb, sr, eps / 2, depth - 1);
  }
  let sum = 0;
  const parts = 16;
  for (let i = 0; i < parts; i++) {
    const l = a + (b - a) * i / parts;
    const r = a + (b - a) * (i + 1) / parts;
    const m = (l + r) / 2;
    const fa = ev(l), fm = ev(m), fb = ev(r);
    sum += rec(l, r, fa, fm, fb, (r - l) * (fa + 4 * fm + fb) / 6, tol / parts, 22);
  }
  return { value: sum, error: err, ok: ok || err <= tol * 10, count };
}

export const METHODS = {
  left: { name: 'Esquerda', short: 'Esq.', order: 1 },
  right: { name: 'Direita', short: 'Dir.', order: 1 },
  mid: { name: 'Ponto médio', short: 'Médio', order: 2 },
  trap: { name: 'Trapézios', short: 'Trap.', order: 2 },
  simpson: { name: 'Simpson 1/3', short: 'Simpson', order: 4 },
};

/** Soma de Riemann (ou regra composta) com soma compensada de Kahan. */
export function approximate(f, a, b, n, method) {
  if (method === 'simpson' && n % 2) throw new Error('Simpson 1/3 exige n par.');
  const dx = (b - a) / n;
  const step = method === 'simpson' ? 2 : 1;
  const rows = [];
  let sum = 0, c = 0;
  const ev = x => {
    const y = f(x);
    if (!Number.isFinite(y)) throw new Error('Amostra indefinida em x = ' + round(x) + '.');
    return y;
  };
  for (let i = 0; i < n; i += step) {
    const x0 = a + i * dx;
    const x1 = a + (i + step) * dx;
    const xs = method === 'left' ? x0 : method === 'right' ? x1 : (x0 + x1) / 2;
    let ys, contribution;
    if (method === 'trap') { ys = [ev(x0), ev(x1)]; contribution = dx * (ys[0] + ys[1]) / 2; }
    else if (method === 'simpson') { ys = [ev(x0), ev(xs), ev(x1)]; contribution = dx * (ys[0] + 4 * ys[1] + ys[2]) / 3; }
    else { ys = [ev(xs)]; contribution = dx * ys[0]; }
    const y = contribution - c;
    const t = sum + y;
    c = (t - sum) - y;
    sum = t;
    rows.push({ i: rows.length + 1, x0, x1, xs, ys, dx, contribution });
  }
  return { sum, rows, dx };
}

/* ------------------------------------------------------------------ */
/* Raízes e reconhecimento de formas fechadas                           */
/* ------------------------------------------------------------------ */

/** Zeros de h em [a, b] por varredura de sinal + bissecção. Inclui toques (mínimos de |h| ≈ 0). */
export function roots(h, a, b, samples = 2000) {
  const out = [];
  const scale = Math.max(1e-12, ...Array.from({ length: 65 }, (_, i) => Math.abs(h(a + (b - a) * i / 64))).filter(Number.isFinite));
  const eps = scale * 1e-10;
  let x0 = a, y0 = h(a);
  if (Number.isFinite(y0) && Math.abs(y0) <= eps) out.push(a);
  for (let i = 1; i <= samples; i++) {
    const x1 = a + (b - a) * i / samples;
    const y1 = h(x1);
    if (Number.isFinite(y0) && Number.isFinite(y1)) {
      if (Math.abs(y1) <= eps) out.push(x1);
      else if (y0 * y1 < 0 && Math.abs(y0) > eps) {
        let l = x0, r = x1, fl = y0;
        for (let k = 0; k < 80; k++) {
          const m = (l + r) / 2, fm = h(m);
          if (fm === 0) { l = r = m; break; }
          if (fl * fm < 0) r = m; else { l = m; fl = fm; }
        }
        out.push((l + r) / 2);
      }
    }
    x0 = x1; y0 = y1;
  }
  const tol = (b - a) * 1e-9 + 1e-12;
  return out.filter((x, i) => i === 0 || x - out[i - 1] > Math.max(tol, (b - a) / samples / 2));
}

/** Melhor fração p/q com q ≤ maxQ (frações contínuas). */
function rational(r, maxQ = 64) {
  let h0 = 0, h1 = 1, k0 = 1, k1 = 0, x = r;
  for (let i = 0; i < 24; i++) {
    const a = Math.floor(x);
    const h2 = a * h1 + h0, k2 = a * k1 + k0;
    if (k2 > maxQ) break;
    h0 = h1; h1 = h2; k0 = k1; k1 = k2;
    if (Math.abs(x - a) < 1e-12) break;
    x = 1 / (x - a);
  }
  return [h1, k1];
}

const CONSTANTS = [
  ['', 1], ['π', Math.PI], ['π²', Math.PI ** 2], ['√2', Math.SQRT2], ['√3', Math.sqrt(3)],
  ['e', Math.E], ['ln 2', Math.LN2], ['π√2', Math.PI * Math.SQRT2],
];

/** Tenta identificar v como (p/q)·c para constantes usuais. Retorna texto ou null. */
export function recognize(v, tol = 1e-9) {
  if (!Number.isFinite(v) || Math.abs(v) < 1e-12 || Math.abs(v) > 1e6) return null;
  for (const [label, c] of CONSTANTS) {
    const r = v / c;
    const [p, q] = rational(Math.abs(r));
    if (!q || p === 0) continue;
    if (Math.abs(Math.abs(r) - p / q) > tol * Math.max(1, Math.abs(r))) continue;
    const sign = v < 0 ? '−' : '';
    if (!label) return sign + (q === 1 ? String(p) : p + '/' + q);
    const num = p === 1 ? label : p + (label.startsWith('ln') ? ' ' : '') + label;
    return sign + (q === 1 ? num : num + '/' + q);
  }
  return null;
}

export const MathLab = { parse, evaluate, format, interval, certify, quadrature, approximate, roots, recognize, readNumber };
