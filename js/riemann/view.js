/** Tela: Somas de Riemann. */
import { parse, readNumber, recognize } from '../core/math.js';
import { Plot } from '../core/plot.js';
import {
  $, $$, fmt, setNumber, debounce, copyText, download, exportCanvas, mathML, math, segmented, tabs,
  fieldError, shareURL, toast, paintRange, reduceMotion, informative,
} from '../core/ui.js';
import { catalog, calculate, METHODS } from './model.js';

const state = {
  parsed: null, a: 0, b: 3, n: 10, method: 'left',
  result: null, error: '', hoverRow: -1, page: 0, tab: 'compare', timer: 0,
};
let el = {};
let plot, method, panelTabs;
let mounted = false;

function mount(root) {
  el = {
    root,
    preset: $('#r-preset'), f: $('#r-f'), a: $('#r-a'), b: $('#r-b'), n: $('#r-n'), nOut: $('#r-n-out'),
    formula: $('#r-formula'), sub: $('#r-sub'), title: $('#r-title'), alert: $('.plot-alert', root),
    sum: $('#r-sum'), sumLabel: $('#r-sum-label'), sumNote: $('#r-sum-note'),
    ref: $('#r-ref'), refNote: $('#r-ref-note'), err: $('#r-err'), errNote: $('#r-err-note'), geo: $('#r-geo'),
    play: $('#r-play'), hide: $('#r-hide'),
    compare: $('#r-compare'), table: $('#r-table'), page: $('#r-page'), conv: $('#r-conv'), convLegend: $('#r-conv-legend'),
    showArea: $('#r-show-area'), showShapes: $('#r-show-shapes'), showPoints: $('#r-show-points'), showCurve: $('#r-show-curve'),
  };

  // exemplos agrupados por categoria
  const placeholder = new Option('Escolha um exemplo…', '');
  el.preset.append(placeholder);
  for (const category of [...new Set(catalog.map(q => q.category))]) {
    const group = document.createElement('optgroup');
    group.label = category;
    for (const q of catalog.filter(q => q.category === category)) group.append(new Option(q.expr + '  —  ' + q.description, q.id));
    el.preset.append(group);
  }
  el.preset.addEventListener('change', () => { if (el.preset.value !== '') applyPreset(catalog[+el.preset.value]); });

  plot = new Plot($('#r-plot'), { draw, hover, fit: frame, leave: () => { state.hoverRow = -1; if (state.tab === 'table') renderTable(); } });
  method = segmented($('#r-method'), value => { stop(); state.method = value; if (value === 'simpson' && state.n % 2) setN(state.n + 1, false); update(); });
  panelTabs = tabs($('.tabs', root), name => { state.tab = name; if (name === 'convergence' && !state.result?.series) update(); else renderTab(); });

  const typed = debounce(() => update(true), 140);
  for (const input of [el.f, el.a, el.b]) {
    input.addEventListener('input', () => { stop(); el.preset.value = ''; typed(); });
    input.addEventListener('change', () => { stop(); update(true); });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  }
  el.n.addEventListener('input', () => { stop(); setN(Number(el.n.value)); });
  $('#r-minus').addEventListener('click', () => { stop(); setN(state.n - step()); });
  $('#r-plus').addEventListener('click', () => { stop(); setN(state.n + step()); });
  $('#r-restart').addEventListener('click', () => { stop(); setN(step()); });
  el.play.addEventListener('click', () => (state.timer ? stop() : play()));

  for (const box of [el.showArea, el.showShapes, el.showPoints, el.showCurve]) box.addEventListener('change', () => plot.request());

  el.hide.addEventListener('click', () => {
    const on = el.hide.getAttribute('aria-pressed') !== 'true';
    el.hide.setAttribute('aria-pressed', String(on));
    el.hide.querySelector('span').textContent = on ? 'Mostrar valores' : 'Ocultar valores';
    root.classList.toggle('values-hidden', on);
  });

  $$('[data-plot]', root).forEach(b => b.addEventListener('click', () => {
    if (b.dataset.plot === 'in') plot.zoom(0.75); else if (b.dataset.plot === 'out') plot.zoom(1.33); else plot.fit();
  }));
  $('[data-action=png]', root).addEventListener('click', () => exportCanvas(plot.canvas, [
    'f(x) = ' + el.f.value + '   ·   ' + el.sub.textContent,
    'Soma: ' + el.sum.textContent + '   ·   Integral: ' + el.ref.textContent + '   ·   Erro: ' + el.err.textContent,
  ], 'integrallab-riemann.png'));
  $('[data-action=copy]', root).addEventListener('click', () => copyText(summary()));
  $('[data-action=share]', root).addEventListener('click', () =>
    copyText(shareURL('riemann', { f: el.f.value, a: el.a.value, b: el.b.value, n: state.n, m: state.method }), 'Link copiado'));

  $('#r-prev').addEventListener('click', () => { state.page--; renderTable(); });
  $('#r-next').addEventListener('click', () => { state.page++; renderTable(); });
  $('#r-csv').addEventListener('click', exportCSV);

  window.addEventListener('themechange', () => { plot.request(); if (state.tab === 'convergence') drawConvergence(); });
  new ResizeObserver(() => { if (state.tab === 'convergence') drawConvergence(); }).observe(el.conv.parentElement);
  mounted = true;
}

function show(params) {
  if (params?.has('f')) {
    el.f.value = params.get('f');
    if (params.has('a')) el.a.value = params.get('a');
    if (params.has('b')) el.b.value = params.get('b');
    const m = params.get('m');
    if (m && Object.hasOwn(METHODS, m)) { state.method = m; method.value = m; }
    const n = parseInt(params.get('n'), 10);
    if (n >= 1 && n <= 500) state.n = n;
    history.replaceState(null, '', '#/riemann');
  }
  method.value = state.method;
  el.n.value = state.n;
  el.nOut.textContent = state.n;
  paintRange(el.n);
  plot.resize();
  update(!state.result);
}

function hide() { stop(); }

/* ---------------- cálculo ---------------- */

function applyPreset(q) {
  stop();
  el.f.value = q.expr;
  el.a.value = fmtLimit(q.a);
  el.b.value = fmtLimit(q.b);
  el.preset.value = q.id;
  update(true);
}
const fmtLimit = v => {
  const r = recognize(v);
  return r && r.includes('π') ? r.replace('π', 'pi').replace('−', '-') : String(Math.round(v * 1e6) / 1e6);
};

function update(refit = false) {
  state.error = '';
  state.result = null;
  let parsed = null;
  try { parsed = parse(el.f.value); fieldError(el.f, ''); } catch (e) { fieldError(el.f, e.message); state.error = 'Corrija f(x).'; }
  let a, b;
  try { a = readNumber(el.a.value, 'o limite a'); fieldError(el.a, ''); } catch (e) { fieldError(el.a, e.message); state.error ||= 'Corrija o limite a.'; }
  try { b = readNumber(el.b.value, 'o limite b'); fieldError(el.b, ''); } catch (e) { fieldError(el.b, e.message); state.error ||= 'Corrija o limite b.'; }

  if (!state.error) {
    state.parsed = parsed;
    state.a = a;
    state.b = b;
    try {
      state.result = calculate({ parsed, a, b, n: state.n, method: state.method, convergence: state.tab === 'convergence' });
    } catch (e) { state.error = e.message; }
    if (refit) plot.fit(!reduceMotion());
  }
  if (!state.parsed) state.parsed = parsed;
  render();
}

function frame() {
  if (!state.parsed) return null;
  return Plot.frame([state.parsed.fn], state.a, state.b);
}

const step = () => (state.method === 'simpson' ? 2 : 1);

function setN(n, recompute = true) {
  n = Math.max(step(), Math.min(500, Math.round(n)));
  if (state.method === 'simpson' && n % 2) n += n < 500 ? 1 : -1;
  state.n = n;
  el.n.value = n;
  el.nOut.textContent = n;
  paintRange(el.n);
  if (recompute) update();
}

function play() {
  if (!state.result) return;
  if (state.n >= 500) setN(step());
  el.play.setAttribute('aria-pressed', 'true');
  el.play.querySelector('span').textContent = 'Pausar';
  const tick = () => {
    if (state.n >= 500) { stop(); return; }
    const inc = Math.max(step(), Math.round(state.n * 0.07 / step()) * step());
    setN(state.n + inc);
    state.timer = setTimeout(tick, state.n < 16 ? 260 : 110);
  };
  state.timer = setTimeout(tick, 120);
}

function stop() {
  clearTimeout(state.timer);
  state.timer = 0;
  if (!mounted) return;
  el.play.setAttribute('aria-pressed', 'false');
  el.play.querySelector('span').textContent = 'Refinar';
}

/* ---------------- renderização ---------------- */

function render() {
  const { result: r, parsed } = state;
  const name = METHODS[state.method].name;

  // fórmula
  if (parsed) {
    let lower = '<mi>a</mi>', upper = '<mi>b</mi>';
    try { lower = mathML(parse(el.a.value).ast); } catch { /* mantém símbolo */ }
    try { upper = mathML(parse(el.b.value).ast); } catch { /* mantém símbolo */ }
    const html = math('<mrow><msubsup><mo>∫</mo><mrow>' + lower + '</mrow><mrow>' + upper + '</mrow></msubsup><mrow>'
      + mathML(parsed.ast) + '</mrow><mspace width="0.2em"/><mi mathvariant="normal">d</mi><mi>x</mi></mrow>');
    if (el.formula.innerHTML !== html) el.formula.innerHTML = html;
  }

  el.title.textContent = name;
  el.sub.textContent = 'n = ' + state.n + ' · Δx = ' + fmt((state.b - state.a) / state.n, 6) + ' · [' + fmt(state.a, 6) + ', ' + fmt(state.b, 6) + ']';
  el.sumLabel.textContent = 'Soma · ' + name;

  const alert = state.error || r?.methodError;
  el.alert.hidden = !alert;
  el.alert.textContent = alert || '';

  const sum = r?.model?.sum;
  setNumber(el.sum, sum);
  el.sumNote.textContent = r?.model ? r.model.rows.length + (state.method === 'simpson' ? ' parábolas' : state.method === 'trap' ? ' trapézios' : ' retângulos') : '';
  setNumber(el.ref, r?.ref.value);
  const exact = r && r.ref.error < 1e-11 ? recognize(r.ref.value) : null;
  const showExact = informative(exact);
  el.refNote.innerHTML = r ? (showExact ? '= <span class="exact">' + exact + '</span> · ' : '') + r.ref.kind : '';
  const err = Math.abs(sum - r?.ref.value);
  setNumber(el.err, Number.isFinite(err) ? err : NaN);
  el.errNote.textContent = Number.isFinite(err) && Math.abs(r.ref.value) > 1e-12 ? 'Relativo: ' + fmt(err / Math.abs(r.ref.value) * 100, 4) + '%' : '';
  setNumber(el.geo, r?.ref.area);

  plot.canvas.setAttribute('aria-label', 'Gráfico de f(x) = ' + el.f.value + ', método ' + name + ', ' + el.sub.textContent);
  renderTab();
  plot.request();
}

function renderTab() {
  if (state.tab === 'compare') renderCompare();
  if (state.tab === 'table') renderTable();
  if (state.tab === 'convergence') drawConvergence();
}

function renderCompare() {
  const r = state.result;
  if (!r) { el.compare.innerHTML = '<table><tbody><tr><td>Sem dados.</td></tr></tbody></table>'; return; }
  const errors = Object.keys(METHODS).map(k => Math.abs(r.comparison[k] - r.ref.value));
  const finite = errors.filter(Number.isFinite).map(e => Math.log10(Math.max(e, 1e-16)));
  const maxLog = Math.max(...finite), minLog = -16;
  let html = '<table><thead><tr><th>Método</th><th>Aproximação</th><th>Erro absoluto</th><th>Erro relativo</th><th>Ordem</th></tr></thead><tbody>';
  Object.entries(METHODS).forEach(([k, m], i) => {
    const v = r.comparison[k], e = errors[i];
    const width = Number.isFinite(e) ? Math.max(2, 70 * (Math.log10(Math.max(e, 1e-16)) - minLog) / (maxLog - minLog || 1)) : 0;
    const note = k === 'simpson' && state.n % 2 ? ' <span class="label-hint">(n+1)</span>' : '';
    html += '<tr' + (k === state.method ? ' class="is-current"' : '') + '><td>' + m.name + note + '</td><td>' + fmt(v)
      + '</td><td>' + fmt(e, 4) + '<span class="bar" style="width:' + width + 'px"></span></td><td>'
      + (Number.isFinite(e) && Math.abs(r.ref.value) > 1e-12 ? fmt(e / Math.abs(r.ref.value) * 100, 3) + '%' : '—')
      + '</td><td>O(Δx' + (m.order > 1 ? '<sup>' + m.order + '</sup>' : '') + ')</td></tr>';
  });
  el.compare.innerHTML = html + '</tbody></table>';
}

const PAGE = 20;
function renderTable() {
  const rows = state.result?.model?.rows || [];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  state.page = Math.max(0, Math.min(state.page, pages - 1));
  el.page.textContent = rows.length ? 'Página ' + (state.page + 1) + ' de ' + pages + ' · ' + rows.length + ' linhas' : '';
  $('#r-prev').disabled = state.page === 0;
  $('#r-next').disabled = state.page >= pages - 1;
  let html = '<table><thead><tr><th>i</th><th>Intervalo</th><th>x*</th><th>Altura(s)</th><th>Contribuição</th><th>Soma acumulada</th></tr></thead><tbody>';
  let acc = rows.slice(0, state.page * PAGE).reduce((s, row) => s + row.contribution, 0);
  for (const row of rows.slice(state.page * PAGE, state.page * PAGE + PAGE)) {
    acc += row.contribution;
    html += '<tr' + (row.i - 1 === state.hoverRow ? ' class="is-current"' : '') + '><td>' + row.i + '</td><td>[' + fmt(row.x0, 6) + '; ' + fmt(row.x1, 6)
      + ']</td><td>' + fmt(row.xs, 6) + '</td><td>' + row.ys.map(y => fmt(y, 6)).join(' · ') + '</td><td>' + fmt(row.contribution, 8)
      + '</td><td>' + fmt(acc, 8) + '</td></tr>';
  }
  el.table.innerHTML = html + '</tbody></table>';
}

function exportCSV() {
  const rows = state.result?.model?.rows;
  if (!rows) { toast('Sem tabela para exportar'); return; }
  const head = 'i;x_inicio;x_fim;x_amostra;alturas;delta_x;contribuicao\r\n';
  const body = rows.map(r => [r.i, r.x0, r.x1, r.xs, r.ys.join(' | '), r.dx, r.contribution].join(';')).join('\r\n');
  download(new Blob(['﻿' + head + body], { type: 'text/csv;charset=utf-8' }), 'integrallab-riemann.csv');
  toast('CSV exportado');
}

function summary() {
  return [
    'IntegralLab · Somas de Riemann',
    'f(x) = ' + el.f.value + ' em [' + el.a.value + ', ' + el.b.value + ']',
    METHODS[state.method].name + ', n = ' + state.n,
    'Soma: ' + el.sum.textContent,
    'Integral: ' + el.ref.textContent + ' (' + (state.result?.ref.kind || '—') + ')',
    'Erro absoluto: ' + el.err.textContent,
    'Área geométrica: ' + el.geo.textContent,
  ].join('\n');
}

/* ---------------- gráfico ---------------- */

function draw(p, c) {
  const { parsed, result: r } = state;
  if (!parsed) return;
  const col = p.palette;
  const f = parsed.fn;
  if (el.showArea.checked && r) p.fillBetween(f, () => 0, state.a, state.b, { pos: col.pos, neg: col.neg });

  const rows = r?.model?.rows;
  if (rows && el.showShapes.checked) {
    const dense = rows.length > 120;
    rows.forEach((row, j) => {
      const selected = j === state.hoverRow;
      const positive = row.contribution * Math.sign(state.b - state.a) >= 0;
      const pts = shape(row);
      c.beginPath();
      c.moveTo(p.sx(row.x0), p.sy(0));
      for (const [x, y] of pts) c.lineTo(p.sx(x), p.sy(y));
      c.lineTo(p.sx(row.x1), p.sy(0));
      c.closePath();
      c.fillStyle = positive ? col.pos : col.neg;
      c.fill();
      if (selected) { c.globalAlpha = 0.28; c.fillStyle = col.hi; c.fill(); c.globalAlpha = 1; }
      c.strokeStyle = selected ? col.hi : positive ? col.posLine : col.negLine;
      c.lineWidth = selected ? 2.25 : dense ? 0.6 : 1;
      c.globalAlpha = selected ? 1 : dense ? 0.55 : 0.9;
      c.stroke();
      c.globalAlpha = 1;
    });
  }
  if (rows && el.showPoints.checked && rows.length <= 250) {
    for (const row of rows) {
      const dots = row.ys.length === 1 ? [[row.xs, row.ys[0]]] : row.ys.length === 2 ? [[row.x0, row.ys[0]], [row.x1, row.ys[1]]] : [[row.x0, row.ys[0]], [row.xs, row.ys[1]], [row.x1, row.ys[2]]];
      for (const [x, y] of dots) p.dot(x, y, row.contribution * Math.sign(state.b - state.a) >= 0 ? col.posLine : col.negLine, rows.length > 60 ? 2 : 3.2, rows.length <= 60);
    }
  }
  if (el.showCurve.checked) p.curve(parsed, col.f);
  p.marker(state.a, 'a');
  p.marker(state.b, 'b');
}

/** Contorno superior de uma figura (retângulo, trapézio ou parábola de Simpson). */
function shape(row) {
  if (row.ys.length === 1) return [[row.x0, row.ys[0]], [row.x1, row.ys[0]]];
  if (row.ys.length === 2) return [[row.x0, row.ys[0]], [row.x1, row.ys[1]]];
  const pts = [];
  const [y0, y1, y2] = row.ys;
  for (let k = 0; k <= 24; k++) {
    const t = k / 12; // t ∈ [0, 2]
    const y = y0 * (t - 1) * (t - 2) / 2 - y1 * t * (t - 2) + y2 * t * (t - 1) / 2;
    pts.push([row.x0 + (row.x1 - row.x0) * k / 24, y]);
  }
  return pts;
}

function hover(x) {
  const { parsed, result: r } = state;
  if (!parsed) return null;
  const rows = r?.model?.rows || [];
  const lo = Math.min(state.a, state.b), hi = Math.max(state.a, state.b);
  let idx = -1;
  if (x >= lo && x <= hi && rows.length) {
    idx = Math.min(rows.length - 1, Math.floor((x - state.a) / (state.b - state.a) * rows.length));
  }
  if (idx !== state.hoverRow) {
    state.hoverRow = idx;
    if (state.tab === 'table' && idx >= 0) { state.page = Math.floor(idx / PAGE); renderTable(); }
  }
  const y = parsed.fn(x);
  let html = '<b>x</b> = ' + fmt(x, 5) + '<br><b>f(x)</b> = ' + fmt(y, 6);
  if (idx >= 0) {
    const row = rows[idx];
    html += '<br><span class="muted">Figura ' + row.i + ' · [' + fmt(row.x0, 4) + '; ' + fmt(row.x1, 4) + ']</span><br><b>Contribuição</b> = ' + fmt(row.contribution, 6);
  }
  return html;
}

/* ---------------- convergência (log-log) ---------------- */

function seriesColors() {
  const css = getComputedStyle(document.documentElement);
  return [1, 2, 3, 4, 5].map(i => css.getPropertyValue('--s' + i).trim());
}

function drawConvergence() {
  const canvas = el.conv;
  const box = canvas.parentElement.getBoundingClientRect();
  if (!box.width) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = box.width - 16, h = box.height - 8;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = getComputedStyle(document.documentElement);
  const text = css.getPropertyValue('--plot-text').trim(), grid = css.getPropertyValue('--plot-grid').trim();
  c.clearRect(0, 0, w, h);
  const series = state.result?.series;
  if (!series) { el.convLegend.textContent = state.error ? '' : 'Calculando…'; return; }

  const colors = seriesColors();
  const floor = 1e-16;
  const all = series.flat().map(p => p.err).filter(e => Number.isFinite(e)).map(e => Math.max(e, floor));
  const yMax = Math.ceil(Math.log10(Math.max(...all, 1e-15)));
  const yMin = Math.max(-16, Math.floor(Math.log10(Math.min(...all))));
  const L = 52, R = w - 12, T = 12, B = h - 30;
  const X = n => L + (Math.log10(n) - Math.log10(2)) / (Math.log10(500) - Math.log10(2)) * (R - L);
  const Y = e => B - (Math.log10(Math.max(e, floor)) - yMin) / (yMax - yMin || 1) * (B - T);

  c.font = '11px ui-sans-serif, system-ui, sans-serif';
  c.strokeStyle = grid; c.fillStyle = text; c.lineWidth = 1;
  c.textAlign = 'right'; c.textBaseline = 'middle';
  const stepY = Math.max(1, Math.ceil((yMax - yMin) / 6));
  for (let k = yMin; k <= yMax; k += stepY) {
    const y = Y(10 ** k);
    c.beginPath(); c.moveTo(L, Math.round(y) + .5); c.lineTo(R, Math.round(y) + .5); c.stroke();
    c.fillText('10' + sup(k), L - 8, y);
  }
  c.textAlign = 'center'; c.textBaseline = 'top';
  for (const n of [2, 5, 10, 20, 50, 100, 200, 500]) {
    const x = X(n);
    c.beginPath(); c.moveTo(Math.round(x) + .5, T); c.lineTo(Math.round(x) + .5, B); c.stroke();
    c.fillText(n, x, B + 8);
  }
  c.textAlign = 'right'; c.fillText('n', R, B + 8);
  // n atual
  c.strokeStyle = text; c.globalAlpha = .5; c.setLineDash([3, 4]);
  c.beginPath(); c.moveTo(X(Math.max(2, state.n)), T); c.lineTo(X(Math.max(2, state.n)), B); c.stroke();
  c.setLineDash([]); c.globalAlpha = 1;

  const legend = [];
  Object.values(METHODS).forEach((m, i) => {
    const pts = series[i].filter(p => Number.isFinite(p.err));
    c.strokeStyle = colors[i]; c.fillStyle = colors[i]; c.lineWidth = Object.keys(METHODS)[i] === state.method ? 2.5 : 1.5;
    c.beginPath();
    pts.forEach((p, j) => (j ? c.lineTo(X(p.n), Y(p.err)) : c.moveTo(X(p.n), Y(p.err))));
    c.stroke();
    for (const p of pts) { c.beginPath(); c.arc(X(p.n), Y(p.err), 2.4, 0, Math.PI * 2); c.fill(); }
    legend.push('<span><i style="background:' + colors[i] + '"></i>' + m.name + ' · ordem ≈ ' + observedOrder(pts) + '</span>');
  });
  el.convLegend.innerHTML = legend.join('');
}

const sup = k => String(k).replace('-', '⁻').replace(/\d/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);

/** Inclinação (−) da reta de mínimos quadrados em log-log, ignorando erros no nível de arredondamento. */
function observedOrder(pts) {
  const use = pts.filter(p => p.n >= 8 && p.err > 1e-12);
  if (use.length < 3) return '—';
  const xs = use.map(p => Math.log10(p.n)), ys = use.map(p => Math.log10(p.err));
  const mx = xs.reduce((s, v) => s + v, 0) / xs.length, my = ys.reduce((s, v) => s + v, 0) / ys.length;
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  return fmt(-slope, 2);
}

export default { mount, show, hide };
