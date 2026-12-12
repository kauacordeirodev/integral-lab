/** Tela: Sólidos de revolução. */
import { parse, readNumber, recognize } from '../core/math.js';
import { Plot } from '../core/plot.js';
import { $, $$, informative, fmt, setNumber, debounce, copyText, exportCanvas, mathML, math, segmented, fieldError, shareURL, paintRange, reduceMotion, easeInOutCubic, toast } from '../core/ui.js';
import { presets, axisOf, computeVolume, slices, radii } from './model.js';

const TAU = Math.PI * 2;
const state = { f: null, g: null, a: 0, b: 4, axis: { type: 'h', k: 0 }, axisKind: 'x', result: null, slices: null, error: '', hover: null, anim: 0 };
let el = {};
let plot, axisSeg, modeSeg, scene = null;

async function mount(root) {
  el = {
    root, preset: $('#v-preset'), f: $('#v-f'), g: $('#v-g'), a: $('#v-a'), b: $('#v-b'), k: $('#v-k'), kField: $('#v-k-field'),
    n: $('#v-n'), nOut: $('#v-n-out'), explode: $('#v-explode'), explodeOut: $('#v-explode-out'), slicesField: $('#v-slices-field'),
    angle: $('#v-angle'), angleOut: $('#v-angle-out'), play: $('#v-play'),
    region: $('#v-region'), mesh: $('#v-mesh'), glass: $('#v-glass'), spin: $('#v-spin'),
    formula: $('#v-formula'), method: $('#v-method-name'), sub: $('#v-sub'), profileSub: $('#v-profile-sub'),
    alert: $('#v-viewport .plot-alert'), loading: $('#v-loading'), viewport: $('#v-viewport'), card: $('#v-viewport-card'),
    volume: $('#v-volume'), volumeNote: $('#v-volume-note'), approx: $('#v-approx'), approxLabel: $('#v-approx-label'), approxNote: $('#v-approx-note'), area: $('#v-area'),
  };

  el.preset.append(new Option('Escolha um exemplo…', ''));
  for (const p of presets) el.preset.append(new Option(p.name, p.id));
  el.preset.addEventListener('change', () => { if (el.preset.value !== '') applyPreset(presets[+el.preset.value]); });

  axisSeg = segmented($('#v-axis'), kind => {
    state.axisKind = kind;
    el.kField.hidden = kind === 'x' || kind === 'y';
    $('label[for=v-k]').textContent = kind === 'h' ? 'k (eixo y = k)' : 'k (eixo x = k)';
    el.preset.value = '';
    update(true);
  });
  modeSeg = segmented($('#v-mode'), mode => {
    el.slicesField.hidden = mode !== 'slices';
    paintRange(el.n); paintRange(el.explode);
    scene?.setOptions({ mode });
    renderMetrics();
  });

  plot = new Plot($('#v-plot'), { draw, hover, fit: frame, leave: () => { state.hover = null; } });

  const typed = debounce(() => update(true), 220);
  for (const input of [el.f, el.g, el.a, el.b, el.k]) {
    input.addEventListener('input', () => { el.preset.value = ''; typed(); });
    input.addEventListener('change', () => update(true));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  }
  el.n.addEventListener('input', () => { el.nOut.textContent = el.n.value; updateSlices(); });
  el.explode.addEventListener('input', () => { el.explodeOut.textContent = el.explode.value + '%'; scene?.setOptions({ explode: el.explode.value / 100 }); });
  el.angle.addEventListener('input', () => { stopRevolve(); setAngle(Number(el.angle.value)); });
  el.play.addEventListener('click', () => (state.anim ? stopRevolve() : revolve()));
  for (const [box, key] of [[el.region, 'region'], [el.mesh, 'mesh'], [el.glass, 'glass'], [el.spin, 'spin']]) {
    box.addEventListener('change', () => scene?.setOptions({ [key]: box.checked }));
  }
  $('#v-reset').addEventListener('click', () => scene?.fit(true));
  $('#v-full').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else el.card.requestFullscreen?.().catch(() => toast('Tela cheia indisponível'));
  });
  $('[data-action=png]', root).addEventListener('click', () => {
    if (!scene) return;
    exportCanvas(scene.snapshot(), [
      'f(x) = ' + el.f.value + '   ·   g(x) = ' + el.g.value + '   ·   [' + el.a.value + ', ' + el.b.value + ']   ·   ' + axisText(),
      el.method.textContent + '   ·   Volume: ' + el.volume.textContent + (state.exact ? ' = ' + state.exact : ''),
    ], 'integrallab-volume.png');
  });
  $('[data-action=copy]', root).addEventListener('click', () => copyText([
    'IntegralLab · Sólido de revolução',
    'f(x) = ' + el.f.value, 'g(x) = ' + el.g.value, 'Intervalo: [' + el.a.value + ', ' + el.b.value + ']',
    'Rotação em torno de ' + axisText(), 'Método: ' + el.method.textContent,
    'Volume: ' + el.volume.textContent + (state.exact ? ' = ' + state.exact : ''),
    'Área da região: ' + el.area.textContent,
  ].join('\n')));
  $('[data-action=share]', root).addEventListener('click', () => copyText(shareURL('volume', {
    f: el.f.value, g: el.g.value, a: el.a.value, b: el.b.value, eixo: state.axisKind, k: el.k.value,
  }), 'Link copiado'));

  window.addEventListener('themechange', () => { scene?.setTheme(); plot.request(); });

  // Three.js só é baixado quando a tela de volume é aberta.
  try {
    const { SolidScene } = await import('./scene.js');
    scene = new SolidScene(el.viewport);
    scene.setOptions({ angle: TAU, mode: modeSeg.value, explode: el.explode.value / 100, region: el.region.checked, mesh: el.mesh.checked, glass: el.glass.checked, spin: el.spin.checked });
    el.loading.hidden = true;
    if (state.visible) scene.start();
    if (state.result) pushScene(true);
  } catch (error) {
    console.error(error);
    el.loading.textContent = 'Seu navegador não conseguiu iniciar o 3D (WebGL). Os cálculos continuam disponíveis.';
  }
}

function show(params) {
  state.visible = true;
  if (params?.has('f')) {
    el.f.value = params.get('f');
    el.g.value = params.get('g') ?? '0';
    if (params.has('a')) el.a.value = params.get('a');
    if (params.has('b')) el.b.value = params.get('b');
    if (params.has('k')) el.k.value = params.get('k');
    const kind = params.get('eixo');
    if (['x', 'y', 'h', 'v'].includes(kind)) setAxis(kind);
    history.replaceState(null, '', '#/volume');
    state.result = null;
  }
  for (const r of [el.n, el.explode, el.angle]) paintRange(r);
  plot.resize();
  scene?.start();
  scene?.resize();
  if (!state.result) { update(true); revolve(); }
}

function hide() {
  state.visible = false;
  stopRevolve();
  scene?.stop();
  if (document.fullscreenElement) document.exitFullscreen();
}

/* ---------------- cálculo ---------------- */

function setAxis(kind) {
  state.axisKind = kind;
  axisSeg.value = kind;
  el.kField.hidden = kind === 'x' || kind === 'y';
  $('label[for=v-k]').textContent = kind === 'h' ? 'k (eixo y = k)' : 'k (eixo x = k)';
}

function applyPreset(p) {
  el.f.value = p.f; el.g.value = p.g; el.a.value = p.a; el.b.value = p.b; el.k.value = p.k;
  setAxis(p.axis);
  el.preset.value = p.id;
  update(true);
  revolve();
}

function readAll() {
  let ok = true;
  const field = (input, fn) => { try { const v = fn(); fieldError(input, ''); return v; } catch (e) { fieldError(input, e.message); ok = false; return null; } };
  const f = field(el.f, () => parse(el.f.value));
  const g = field(el.g, () => parse(el.g.value || '0'));
  const a = field(el.a, () => readNumber(el.a.value, 'o limite a'));
  const b = field(el.b, () => readNumber(el.b.value, 'o limite b'));
  const k = el.kField.hidden ? 0 : field(el.k, () => readNumber(el.k.value, 'k'));
  if (el.kField.hidden) fieldError(el.k, '');
  return ok ? { f, g, a, b, axis: axisOf(state.axisKind, k) } : null;
}

function update(refit = false) {
  const input = readAll();
  state.result = null;
  state.error = '';
  if (!input) state.error = 'Corrija os campos destacados.';
  else {
    Object.assign(state, input);
    try { state.result = computeVolume(input); } catch (e) { state.error = e.message; }
  }
  if (state.result) {
    state.slices = slices({ ...input, lo: state.result.lo, hi: state.result.hi }, Number(el.n.value));
    pushScene(refit);
    if (refit) plot.fit(!reduceMotion());
  }
  render();
}

function updateSlices() {
  if (!state.result) return;
  state.slices = slices({ f: state.f, g: state.g, axis: state.axis, lo: state.result.lo, hi: state.result.hi }, Number(el.n.value));
  pushScene(false);
  renderMetrics();
  plot.request();
}

function pushScene(refit) {
  if (!scene || !state.result) return;
  scene.setData({ f: state.f, g: state.g, lo: state.result.lo, hi: state.result.hi, axis: state.axis, slices: state.slices }, { refit });
}

/* ---------------- animação da revolução ---------------- */

function setAngle(deg) {
  el.angle.value = Math.round(deg);
  el.angleOut.textContent = Math.round(deg) + '°';
  paintRange(el.angle);
  scene?.setOptions({ angle: deg / 360 * TAU });
}

function revolve() {
  stopRevolve();
  if (reduceMotion()) { setAngle(360); return; }
  el.play.setAttribute('aria-pressed', 'true');
  el.play.innerHTML = '<svg><use href="#i-pause"/></svg>';
  const start = performance.now(), duration = 2400;
  const step = now => {
    const t = Math.min(1, (now - start) / duration);
    setAngle(360 * easeInOutCubic(t));
    if (t < 1) state.anim = requestAnimationFrame(step); else stopRevolve();
  };
  setAngle(0);
  state.anim = requestAnimationFrame(step);
}

function stopRevolve() {
  cancelAnimationFrame(state.anim);
  state.anim = 0;
  if (!el.play) return;
  el.play.setAttribute('aria-pressed', 'false');
  el.play.innerHTML = '<svg><use href="#i-play"/></svg>';
}

/* ---------------- renderização ---------------- */

const axisText = () => {
  const { type, k } = state.axis;
  if (state.axisKind === 'x') return 'eixo x';
  if (state.axisKind === 'y') return 'eixo y';
  return (type === 'h' ? 'y = ' : 'x = ') + fmt(k, 6);
};

function formulaHTML() {
  const { f, g, axis } = state;
  let lower = '<mi>a</mi>', upper = '<mi>b</mi>';
  try { lower = mathML(parse(el.a.value).ast); } catch { /* símbolo */ }
  try { upper = mathML(parse(el.b.value).ast); } catch { /* símbolo */ }
  const int = '<msubsup><mo>∫</mo><mrow>' + lower + '</mrow><mrow>' + upper + '</mrow></msubsup>';
  const dx = '<mspace width="0.2em"/><mi mathvariant="normal">d</mi><mi>x</mi>';
  const gZero = g.ast.op === 'num' && g.ast.v === 0;
  const kText = '<mn>' + fmt(Math.abs(axis.k), 6) + '</mn>';
  const fx = '<mi>f</mi><mo stretchy="false">(</mo><mi>x</mi><mo stretchy="false">)</mo>', gx = '<mi>g</mi><mo stretchy="false">(</mo><mi>x</mi><mo stretchy="false">)</mo>';
  if (axis.type === 'h') {
    if (gZero) {
      const inner = axis.k === 0 ? fx : fx + '<mo>' + (axis.k > 0 ? '−' : '+') + '</mo>' + kText;
      return math('<mi>V</mi><mo>=</mo><mi>π</mi>' + int + '<msup><mrow><mo stretchy="false">[</mo>' + inner + '<mo stretchy="false">]</mo></mrow><mn>2</mn></msup>' + dx);
    }
    return math('<mi>V</mi><mo>=</mo><mi>π</mi>' + int + '<mrow><mo stretchy="false">(</mo><msup><mi>R</mi><mn>2</mn></msup><mo>−</mo><msup><mi>r</mi><mn>2</mn></msup><mo stretchy="false">)</mo></mrow>' + dx);
  }
  const radius = axis.k === 0 && state.result.lo >= 0 ? '<mi>x</mi>'
    : '<mrow><mo>|</mo><mi>x</mi><mo>' + (axis.k >= 0 ? '−' : '+') + '</mo>' + kText + '<mo>|</mo></mrow>';
  const height = gZero ? fx : '<mrow><mo>|</mo>' + fx + '<mo>−</mo>' + gx + '<mo>|</mo></mrow>';
  return math('<mi>V</mi><mo>=</mo><mn>2</mn><mi>π</mi>' + int + radius + '<mo>·</mo>' + height + dx);
}

function render() {
  const r = state.result;
  el.alert.hidden = !state.error;
  el.alert.textContent = state.error;
  if (r) {
    const html = formulaHTML();
    if (el.formula.innerHTML !== html) el.formula.innerHTML = html;
    el.method.textContent = r.method;
    el.sub.textContent = 'em torno de ' + axisText() + ' · x ∈ [' + fmt(r.lo, 5) + ', ' + fmt(r.hi, 5) + ']';
    el.profileSub.textContent = r.method === 'Cascas cilíndricas' ? 'Raio |x − k| · altura |f − g|' : r.method === 'Discos' ? 'Raio R(x) = distância de f ao eixo' : 'R(x) externo · r(x) interno';
  }
  setNumber(el.volume, r?.volume);
  state.exact = r && r.error < 1e-9 ? recognize(r.volume, 1e-9) : null;
  el.volumeNote.innerHTML = r ? (informative(state.exact) ? '= <span class="exact">' + state.exact + '</span> · ' : '') + r.method.toLowerCase() : '';
  setNumber(el.area, r?.area);
  renderMetrics();
  plot.request();
}

function renderMetrics() {
  const r = state.result, s = state.slices;
  const n = Number(el.n.value);
  if (!r || !s) { el.approx.textContent = '—'; el.approxNote.textContent = ''; return; }
  const kind = r.method === 'Cascas cilíndricas' ? (n === 1 ? 'casca' : 'cascas') : r.method === 'Discos' ? (n === 1 ? 'disco' : 'discos') : (n === 1 ? 'arruela' : 'arruelas');
  el.approxLabel.textContent = 'Soma de ' + n + ' ' + kind;
  setNumber(el.approx, s.sum);
  el.approxNote.textContent = 'erro ' + fmt(Math.abs(s.sum - r.volume), 3) + (modeSeg.value === 'slices' ? '' : ' · veja em “Fatias”');
}

/* ---------------- perfil 2D ---------------- */

function frame() {
  const r = state.result;
  if (!r) return null;
  const { f, g, axis } = state;
  let ymin = Infinity, ymax = -Infinity;
  for (let i = 0; i <= 300; i++) {
    const x = r.lo + (r.hi - r.lo) * i / 300;
    for (const y of [f.fn(x), g.fn(x)]) if (Number.isFinite(y)) { ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
  }
  let xmin = r.lo, xmax = r.hi;
  if (axis.type === 'h') { const y0 = ymin, y1 = ymax; ymin = Math.min(y0, 2 * axis.k - y1, axis.k); ymax = Math.max(y1, 2 * axis.k - y0, axis.k); }
  else { xmin = Math.min(xmin, 2 * axis.k - r.hi, axis.k); xmax = Math.max(xmax, 2 * axis.k - r.lo, axis.k); }
  ymin = Math.min(ymin, 0); ymax = Math.max(ymax, 0);
  const w = xmax - xmin || 1, h = ymax - ymin || 1;
  return { xmin: xmin - w * 0.12, xmax: xmax + w * 0.12, ymin: ymin - h * 0.15, ymax: ymax + h * 0.15 };
}

function draw(p, c) {
  const r = state.result;
  if (!r) return;
  const { f, g, axis } = state;
  const col = p.palette;
  const N = 300;
  const path = (fx, fy, dash, color, width = 1.5, alpha = 1) => {
    c.strokeStyle = color; c.lineWidth = width; c.globalAlpha = alpha; c.setLineDash(dash || []);
    c.beginPath();
    for (let i = 0; i <= N; i++) { const x = r.lo + (r.hi - r.lo) * i / N; const X = p.sx(fx(x)), Y = p.sy(fy(x)); i ? c.lineTo(X, Y) : c.moveTo(X, Y); }
    c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
  };
  // reflexo da região (indica o sólido)
  const mirrorX = axis.type === 'v' ? x => 2 * axis.k - x : x => x;
  const mirrorY = axis.type === 'h' ? y => 2 * axis.k - y : y => y;
  path(mirrorX, x => mirrorY(f.fn(x)), [4, 4], col.f, 1.25, 0.45);
  path(mirrorX, x => mirrorY(g.fn(x)), [4, 4], col.g, 1.25, 0.45);

  p.fillBetween(f.fn, g.fn, r.lo, r.hi, { pos: col.pos, neg: col.pos });
  // fatias representativas no modo "Fatias"
  if (modeSeg.value === 'slices' && state.slices) {
    c.strokeStyle = col.posLine; c.lineWidth = 1; c.globalAlpha = 0.8;
    for (const s of state.slices.items) {
      const xm = (s.x0 + s.x1) / 2, top = Math.max(f.fn(xm), g.fn(xm)), bottom = Math.min(f.fn(xm), g.fn(xm));
      c.strokeRect(p.sx(s.x0) + .5, p.sy(top) + .5, p.sx(s.x1) - p.sx(s.x0) - 1, p.sy(bottom) - p.sy(top));
    }
    c.globalAlpha = 1;
  }
  p.curve(g, col.g, { width: 2 });
  p.curve(f, col.f, { width: 2 });
  // eixo de rotação
  c.strokeStyle = col.accent; c.lineWidth = 1.75; c.setLineDash([8, 5]);
  c.beginPath();
  if (axis.type === 'h') { c.moveTo(0, p.sy(axis.k)); c.lineTo(p.w, p.sy(axis.k)); }
  else { c.moveTo(p.sx(axis.k), 0); c.lineTo(p.sx(axis.k), p.h); }
  c.stroke(); c.setLineDash([]);

  // raio na posição do cursor
  const x = state.hover;
  if (x !== null && x >= r.lo && x <= r.hi) {
    const yf = f.fn(x), yg = g.fn(x);
    c.strokeStyle = col.hi; c.lineWidth = 2.5; c.lineCap = 'round';
    c.beginPath();
    if (axis.type === 'h') {
      const far = Math.abs(yf - axis.k) >= Math.abs(yg - axis.k) ? yf : yg;
      c.moveTo(p.sx(x), p.sy(axis.k)); c.lineTo(p.sx(x), p.sy(far));
    } else {
      c.moveTo(p.sx(x), p.sy(Math.min(yf, yg))); c.lineTo(p.sx(x), p.sy(Math.max(yf, yg)));
      c.stroke();
      c.setLineDash([3, 3]); c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(p.sx(axis.k), p.sy((yf + yg) / 2)); c.lineTo(p.sx(x), p.sy((yf + yg) / 2));
    }
    c.stroke(); c.setLineDash([]);
  }
}

function hover(x) {
  const r = state.result;
  state.hover = x;
  if (!r || x < r.lo || x > r.hi) return null;
  const yf = state.f.fn(x), yg = state.g.fn(x);
  if (state.axis.type === 'h') {
    const [R, rr] = radii(yf, yg, state.axis.k);
    return '<b>x</b> = ' + fmt(x, 5) + '<br><b>R(x)</b> = ' + fmt(R, 6) + (rr > 0 ? '<br><b>r(x)</b> = ' + fmt(rr, 6) : '')
      + '<br><b>Área da seção</b> = ' + fmt(Math.PI * (R * R - rr * rr), 6);
  }
  const radius = Math.abs(x - state.axis.k), height = Math.abs(yf - yg);
  return '<b>x</b> = ' + fmt(x, 5) + '<br><b>Raio</b> = ' + fmt(radius, 6) + '<br><b>Altura</b> = ' + fmt(height, 6)
    + '<br><b>Área lateral</b> = ' + fmt(2 * Math.PI * radius * height, 6);
}

export default { mount, show, hide };
