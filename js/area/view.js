/** Tela: Área entre curvas. */
import { parse, readNumber, recognize } from '../core/math.js';
import { Plot } from '../core/plot.js';
import { $, $$, informative, fmt, setNumber, debounce, copyText, exportCanvas, mathML, math, fieldError, shareURL, toast, paintRange, reduceMotion, easeInOutCubic } from '../core/ui.js';
import { presets, computeArea, stripSum, suggestLimits } from './model.js';

const state = { f: null, g: null, a: 0, b: 1, result: null, error: '', sweep: 1, hover: null };
let el = {};
let plot;

function mount(root) {
  el = {
    root, preset: $('#a-preset'), f: $('#a-f'), g: $('#a-g'), a: $('#a-a'), b: $('#a-b'),
    strips: $('#a-strips'), n: $('#a-n'), nOut: $('#a-n-out'), nRow: $('#a-n-row'),
    formula: $('#a-formula'), sub: $('#a-sub'), alert: $('.plot-alert', root),
    area: $('#a-area'), areaNote: $('#a-area-note'), signed: $('#a-signed'), cross: $('#a-cross'), crossNote: $('#a-cross-note'),
    approx: $('#a-approx'), approxLabel: $('#a-approx-label'), approxNote: $('#a-approx-note'), regions: $('#a-regions'),
  };
  el.preset.append(new Option('Escolha um exemplo…', ''));
  for (const p of presets) el.preset.append(new Option(p.description + '  —  ' + p.f + '  e  ' + p.g, p.id));
  el.preset.addEventListener('change', () => { if (el.preset.value !== '') applyPreset(presets[+el.preset.value]); });

  plot = new Plot($('#a-plot'), { draw, hover, fit: frame, leave: () => { state.hover = null; } });

  const typed = debounce(() => update(true), 140);
  for (const input of [el.f, el.g, el.a, el.b]) {
    input.addEventListener('input', () => { el.preset.value = ''; typed(); });
    input.addEventListener('change', () => update(true));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  }
  $('#a-detect').addEventListener('click', detect);
  el.strips.addEventListener('change', () => { el.nRow.hidden = !el.strips.checked; paintRange(el.n); renderMetrics(); plot.request(); });
  el.n.addEventListener('input', () => { el.nOut.textContent = el.n.value; renderMetrics(); plot.request(); });

  $$('[data-plot]', root).forEach(b => b.addEventListener('click', () => {
    if (b.dataset.plot === 'in') plot.zoom(0.75); else if (b.dataset.plot === 'out') plot.zoom(1.33); else plot.fit();
  }));
  $('[data-action=png]', root).addEventListener('click', () => exportCanvas(plot.canvas, [
    'f(x) = ' + el.f.value + '   ·   g(x) = ' + el.g.value + '   ·   [' + el.a.value + ', ' + el.b.value + ']',
    'Área: ' + el.area.textContent + '   ·   ∫(f − g) dx: ' + el.signed.textContent,
  ], 'integrallab-area.png'));
  $('[data-action=copy]', root).addEventListener('click', () => copyText([
    'IntegralLab · Área entre curvas',
    'f(x) = ' + el.f.value, 'g(x) = ' + el.g.value, 'Intervalo: [' + el.a.value + ', ' + el.b.value + ']',
    'Área: ' + el.area.textContent + (state.exact ? ' = ' + state.exact : ''),
    '∫ (f − g) dx: ' + el.signed.textContent,
    'Interseções: ' + (state.result?.points.map(x => fmt(x, 6)).join('; ') || 'nenhuma'),
  ].join('\n')));
  $('[data-action=share]', root).addEventListener('click', () =>
    copyText(shareURL('area', { f: el.f.value, g: el.g.value, a: el.a.value, b: el.b.value }), 'Link copiado'));
  window.addEventListener('themechange', () => plot.request());
}

function show(params) {
  if (params?.has('f')) {
    el.f.value = params.get('f');
    el.g.value = params.get('g') ?? '0';
    if (params.has('a')) el.a.value = params.get('a');
    if (params.has('b')) el.b.value = params.get('b');
    history.replaceState(null, '', '#/area');
  }
  paintRange(el.n);
  plot.resize();
  if (!state.result) { update(true); sweep(); }
}

/* ---------------- cálculo ---------------- */

function readAll() {
  let ok = true;
  const field = (input, fn) => { try { const v = fn(); fieldError(input, ''); return v; } catch (e) { fieldError(input, e.message); ok = false; return null; } };
  const f = field(el.f, () => parse(el.f.value));
  const g = field(el.g, () => parse(el.g.value || '0'));
  const a = field(el.a, () => readNumber(el.a.value, 'o limite a'));
  const b = field(el.b, () => readNumber(el.b.value, 'o limite b'));
  return ok ? { f, g, a, b } : null;
}

function update(refit = false) {
  const input = readAll();
  state.result = null;
  state.error = '';
  if (!input) state.error = 'Corrija os campos destacados.';
  else {
    Object.assign(state, input);
    try { state.result = computeArea(input); } catch (e) { state.error = e.message; }
    if (refit) plot.fit(!reduceMotion());
  }
  render();
}

function applyPreset(p) {
  el.f.value = p.f; el.g.value = p.g; el.a.value = p.a; el.b.value = p.b;
  el.preset.value = p.id;
  update(true);
  sweep();
}

function detect() {
  const input = readAll();
  if (!input) return;
  const pair = suggestLimits(input.f, input.g, input.a, input.b);
  if (!pair) { toast('Nenhum par de interseções encontrado perto do intervalo'); return; }
  el.a.value = limitText(pair[0]);
  el.b.value = limitText(pair[1]);
  update(true);
  sweep();
  toast('Limites ajustados: [' + fmt(pair[0], 6) + ', ' + fmt(pair[1], 6) + ']');
}

const limitText = v => {
  const r = recognize(v, 1e-9);
  if (r && !r.includes('√') && !r.includes('e') && !r.includes('ln')) return r.replace('π', 'pi').replace('−', '-');
  return String(Number(v.toPrecision(12)));
};

/** Animação de preenchimento da região, da esquerda para a direita. */
function sweep() {
  if (reduceMotion()) { state.sweep = 1; plot.request(); return; }
  const start = performance.now();
  cancelAnimationFrame(state.sweepRaf);
  const stepFrame = now => {
    state.sweep = easeInOutCubic(Math.min(1, (now - start) / 750));
    plot.render();
    if (state.sweep < 1) state.sweepRaf = requestAnimationFrame(stepFrame);
  };
  state.sweep = 0;
  state.sweepRaf = requestAnimationFrame(stepFrame);
}

function frame() {
  if (!state.f) return null;
  return Plot.frame([state.f.fn, state.g.fn], state.a, state.b, { padX: 0.25 });
}

/* ---------------- renderização ---------------- */

function render() {
  const r = state.result;
  if (state.f && state.g) {
    const gZero = state.g.ast.op === 'num' && state.g.ast.v === 0;
    let lower = '<mi>a</mi>', upper = '<mi>b</mi>';
    try { lower = mathML(parse(el.a.value).ast); } catch { /* símbolo */ }
    try { upper = mathML(parse(el.b.value).ast); } catch { /* símbolo */ }
    const gPart = ['+', '-'].includes(state.g.ast.op) ? '<mrow><mo>(</mo>' + mathML(state.g.ast) + '<mo>)</mo></mrow>' : mathML(state.g.ast);
    const inner = gZero ? mathML(state.f.ast) : mathML(state.f.ast) + '<mo>−</mo>' + gPart;
    const html = math('<mrow><mi>A</mi><mo>=</mo><msubsup><mo>∫</mo><mrow>' + lower + '</mrow><mrow>' + upper + '</mrow></msubsup>'
      + '<mrow><mo stretchy="true">|</mo>' + inner + '<mo stretchy="true">|</mo></mrow><mspace width="0.2em"/><mi mathvariant="normal">d</mi><mi>x</mi></mrow>');
    if (el.formula.innerHTML !== html) el.formula.innerHTML = html;
  }

  el.alert.hidden = !state.error;
  el.alert.textContent = state.error;
  el.sub.textContent = r ? '[' + fmt(Math.min(state.a, state.b), 6) + ', ' + fmt(Math.max(state.a, state.b), 6) + '] · ' + r.regions.length + (r.regions.length === 1 ? ' região' : ' regiões') : '';

  setNumber(el.area, r?.area);
  state.exact = r && r.error < 1e-10 ? recognize(r.area, 1e-9) : null;
  el.areaNote.innerHTML = r ? (informative(state.exact) ? '= <span class="exact">' + state.exact + '</span>' : 'erro estimado ' + fmt(Math.max(r.error, 1e-15), 2)) : '';
  setNumber(el.signed, r?.signed);
  el.cross.textContent = r ? String(r.points.length) : '—';
  el.crossNote.textContent = r?.points.length ? 'x = ' + r.points.slice(0, 4).map(x => fmt(x, 5)).join('; ') + (r.points.length > 4 ? '…' : '') : r ? 'as curvas não se encontram' : '';
  renderMetrics();
  renderRegions();
  plot.canvas.setAttribute('aria-label', 'Região entre f(x) = ' + el.f.value + ' e g(x) = ' + el.g.value + '. Área ' + el.area.textContent);
  plot.request();
}

function renderMetrics() {
  const r = state.result;
  const n = Number(el.n.value);
  if (!el.strips.checked || !r) {
    el.approxLabel.textContent = 'Faixas';
    el.approx.textContent = '—';
    el.approx._value = undefined;
    el.approxNote.textContent = r ? 'ative as faixas no painel' : '';
    return;
  }
  const s = stripSum(state.f, state.g, state.a, state.b, n);
  el.approxLabel.textContent = n + (n === 1 ? ' faixa' : ' faixas');
  setNumber(el.approx, s);
  el.approxNote.textContent = 'erro ' + fmt(Math.abs(s - r.area), 3);
}

function renderRegions() {
  const r = state.result;
  if (!r) { el.regions.innerHTML = '<table><tbody><tr><td>' + (state.error || 'Sem dados.') + '</td></tr></tbody></table>'; return; }
  const max = Math.max(...r.regions.map(q => q.area), 1e-300);
  let html = '<table><thead><tr><th>Região</th><th>Intervalo</th><th>Acima</th><th>Área</th><th>∫ (f − g) dx</th></tr></thead><tbody>';
  r.regions.forEach((q, i) => {
    html += '<tr><td>' + (i + 1) + '</td><td>[' + fmt(q.l, 6) + '; ' + fmt(q.r, 6) + ']</td><td><span class="tag ' + q.top + '">' + q.top + '(x)</span></td><td>'
      + fmt(q.area, 8) + '<span class="bar" style="width:' + Math.max(2, 60 * q.area / max) + 'px;background:var(' + (q.top === 'f' ? '--c-pos-line' : '--c-neg-line') + ')"></span></td><td>' + fmt(q.value, 8) + '</td></tr>';
  });
  html += '<tr><td><b>Total</b></td><td></td><td></td><td><b>' + fmt(r.area, 10) + '</b></td><td>' + fmt(r.signed, 10) + '</td></tr>';
  el.regions.innerHTML = html + '</tbody></table>';
}

/* ---------------- gráfico ---------------- */

function draw(p, c) {
  const { f, g, result: r } = state;
  if (!f || !g) return;
  const col = p.palette;
  const lo = Math.min(state.a, state.b), hi = Math.max(state.a, state.b);
  if (r) {
    const end = lo + (hi - lo) * state.sweep;
    if (end > lo) p.fillBetween(f.fn, g.fn, lo, end, { pos: col.pos, neg: col.neg, samples: 700 });
    if (state.sweep < 1) {
      c.strokeStyle = col.accent; c.lineWidth = 2;
      c.beginPath(); c.moveTo(p.sx(end), p.sy(f.fn(end))); c.lineTo(p.sx(end), p.sy(g.fn(end))); c.stroke();
    }
  }
  if (r && el.strips.checked) {
    const n = Number(el.n.value), dx = (hi - lo) / n;
    for (let i = 0; i < n; i++) {
      const xm = lo + (i + 0.5) * dx, top = f.fn(xm), bottom = g.fn(xm);
      const x0 = p.sx(lo + i * dx), x1 = p.sx(lo + (i + 1) * dx);
      const y0 = p.sy(Math.max(top, bottom)), y1 = p.sy(Math.min(top, bottom));
      c.fillStyle = top >= bottom ? col.pos : col.neg;
      c.fillRect(x0, y0, x1 - x0, y1 - y0);
      c.strokeStyle = top >= bottom ? col.posLine : col.negLine;
      c.lineWidth = n > 80 ? 0.6 : 1;
      c.strokeRect(x0 + .5, y0 + .5, Math.max(0, x1 - x0 - 1), y1 - y0);
    }
  }
  p.curve(g, col.g);
  p.curve(f, col.f);
  p.marker(state.a, 'a');
  p.marker(state.b, 'b');
  if (r) for (const x of r.points) p.dot(x, f.fn(x), col.text, 4.5);
  const h = state.hover;
  if (h !== null && h >= lo && h <= hi) {
    const yf = f.fn(h), yg = g.fn(h);
    if (Number.isFinite(yf) && Number.isFinite(yg)) {
      c.strokeStyle = col.hi; c.lineWidth = 3; c.lineCap = 'round';
      c.beginPath(); c.moveTo(p.sx(h), p.sy(yf)); c.lineTo(p.sx(h), p.sy(yg)); c.stroke();
      p.dot(h, yf, col.f, 4.5);
      p.dot(h, yg, col.g, 4.5);
    }
  }
}

function hover(x) {
  const { f, g } = state;
  state.hover = x;
  if (!f || !g) return null;
  const yf = f.fn(x), yg = g.fn(x);
  return '<b>x</b> = ' + fmt(x, 5) + '<br><b>f(x)</b> = ' + fmt(yf, 6) + '<br><b>g(x)</b> = ' + fmt(yg, 6)
    + '<br><b>f − g</b> = ' + fmt(yf - yg, 6);
}

export default { mount, show, hide() { cancelAnimationFrame(state.sweepRaf); } };
