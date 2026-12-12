/**
 * Miniaturas animadas dos cartões da tela inicial.
 * Rodam apenas quando visíveis (IntersectionObserver) e respeitam movimento reduzido.
 */
import { $$, reduceMotion } from '../core/ui.js';

let palette = null;
const readPalette = () => {
  const css = getComputedStyle(document.documentElement);
  const get = n => css.getPropertyValue(n).trim();
  palette = { f: get('--c-f'), g: get('--c-g'), pos: get('--c-pos'), neg: get('--c-neg'), posLine: get('--c-pos-line'), axis: get('--plot-axis'), text: get('--text'), solid: get('--solid') };
};
window.addEventListener('themechange', () => { readPalette(); });

const ease = t => 0.5 - Math.cos(Math.PI * t) / 2;

/* Riemann: retângulos de ponto médio que se refinam e voltam. */
function drawRiemann(c, w, h, t) {
  const f = x => 0.55 + 0.25 * Math.sin(2.4 * x + 0.6) + 0.12 * Math.sin(5.1 * x);
  const X = x => 24 + x * (w - 48), Y = y => h - 22 - y * (h - 48);
  const phase = (t / 5200) % 1;
  const k = ease(phase < 0.5 ? phase * 2 : 2 - phase * 2);
  const n = Math.round(3 + k * 29);
  c.strokeStyle = palette.axis; c.globalAlpha = .5; c.lineWidth = 1;
  c.beginPath(); c.moveTo(16, Y(0) + .5); c.lineTo(w - 16, Y(0) + .5); c.stroke(); c.globalAlpha = 1;
  for (let i = 0; i < n; i++) {
    const x0 = i / n, x1 = (i + 1) / n, y = f((x0 + x1) / 2);
    c.fillStyle = palette.pos;
    c.fillRect(X(x0), Y(y), X(x1) - X(x0), Y(0) - Y(y));
    c.strokeStyle = palette.posLine; c.globalAlpha = .75; c.lineWidth = 1;
    c.strokeRect(X(x0) + .5, Y(y) + .5, X(x1) - X(x0) - 1, Y(0) - Y(y));
    c.globalAlpha = 1;
  }
  c.strokeStyle = palette.f; c.lineWidth = 2.5; c.beginPath();
  for (let i = 0; i <= 120; i++) { const x = i / 120; i ? c.lineTo(X(x), Y(f(x))) : c.moveTo(X(x), Y(f(x))); }
  c.stroke();
  c.fillStyle = palette.text; c.globalAlpha = .55; c.font = '500 11px ui-monospace, monospace'; c.fillText('n = ' + n, w - 64, 20); c.globalAlpha = 1;
}

/* Área: região entre duas curvas preenchida por uma varredura. */
function drawArea(c, w, h, t) {
  const f = x => 0.78 - 0.55 * (x - 0.5) ** 2 * 3 + 0.06 * Math.sin(9 * x);
  const g = x => 0.22 + 0.32 * x * x + 0.05 * Math.sin(6 * x + 1);
  const X = x => 20 + x * (w - 40), Y = y => h - 16 - y * (h - 32);
  const phase = (t / 4200) % 1;
  const sweep = phase < 0.7 ? ease(phase / 0.7) : 1;
  const fade = phase > 0.88 ? 1 - (phase - 0.88) / 0.12 : 1;
  const a = 0.08, b = 0.92, end = a + (b - a) * sweep;
  c.globalAlpha = fade;
  c.beginPath();
  for (let i = 0; i <= 80; i++) { const x = a + (end - a) * i / 80; i ? c.lineTo(X(x), Y(f(x))) : c.moveTo(X(x), Y(f(x))); }
  for (let i = 80; i >= 0; i--) { const x = a + (end - a) * i / 80; c.lineTo(X(x), Y(g(x))); }
  c.closePath(); c.fillStyle = palette.pos; c.fill();
  c.strokeStyle = palette.posLine; c.lineWidth = 1.5; c.globalAlpha = fade * .8;
  c.beginPath(); c.moveTo(X(end), Y(f(end))); c.lineTo(X(end), Y(g(end))); c.stroke();
  c.globalAlpha = 1;
  for (const [fn, color] of [[g, palette.g], [f, palette.f]]) {
    c.strokeStyle = color; c.lineWidth = 2.5; c.beginPath();
    for (let i = 0; i <= 120; i++) { const x = i / 120; i ? c.lineTo(X(x), Y(fn(x))) : c.moveTo(X(x), Y(fn(x))); }
    c.stroke();
  }
}

/* Volume: torno em arame, girando em torno do eixo horizontal. */
function drawVolume(c, w, h, t) {
  const r = x => 0.34 + 0.2 * Math.sin(Math.PI * x * 1.1 + 0.2) + 0.08 * Math.cos(5 * x);
  const cx = w / 2, cy = h / 2, L = w * 0.36, S = h * 0.44;
  const spin = t / 1400;
  const tilt = 0.42 + 0.12 * Math.sin(t / 3000);
  const P = (x, ang) => {
    const rad = r(x), y = rad * Math.cos(ang), z = rad * Math.sin(ang);
    return { px: cx + (x - 0.5) * 2 * L + z * S * Math.sin(tilt) * 0.55, py: cy - y * S, z };
  };
  c.strokeStyle = palette.axis; c.globalAlpha = .45; c.setLineDash([4, 4]); c.lineWidth = 1;
  c.beginPath(); c.moveTo(cx - L - 16, cy); c.lineTo(cx + L + 16, cy); c.stroke(); c.setLineDash([]);
  // anéis (seções transversais)
  for (let i = 0; i <= 10; i++) {
    const x = i / 10;
    c.beginPath();
    for (let k = 0; k <= 48; k++) { const p = P(x, k / 48 * Math.PI * 2); k ? c.lineTo(p.px, p.py) : c.moveTo(p.px, p.py); }
    c.strokeStyle = palette.solid; c.globalAlpha = .28; c.lineWidth = 1; c.stroke();
  }
  // meridianos que giram
  const M = 14;
  for (let m = 0; m < M; m++) {
    const ang = spin + m / M * Math.PI * 2;
    const front = Math.sin(ang);
    c.beginPath();
    for (let i = 0; i <= 60; i++) { const p = P(i / 60, ang); i ? c.lineTo(p.px, p.py) : c.moveTo(p.px, p.py); }
    c.strokeStyle = palette.solid; c.globalAlpha = 0.25 + 0.65 * Math.max(0, front); c.lineWidth = front > 0 ? 1.8 : 1; c.stroke();
  }
  // perfil gerador
  c.globalAlpha = 1; c.strokeStyle = palette.f; c.lineWidth = 2.5; c.beginPath();
  for (let i = 0; i <= 60; i++) { const x = i / 60; const px = cx + (x - 0.5) * 2 * L, py = cy - r(x) * S; i ? c.lineTo(px, py) : c.moveTo(px, py); }
  c.stroke();
  c.globalAlpha = 1;
}

const DRAW = { riemann: drawRiemann, area: drawArea, volume: drawVolume };

export function startPreviews() {
  readPalette();
  const items = $$('canvas[data-preview]').map(canvas => ({ canvas, draw: DRAW[canvas.dataset.preview], visible: false, w: 0, h: 0 }));
  const sizeOf = item => {
    const box = item.canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    item.w = box.width; item.h = box.height;
    item.canvas.width = Math.round(box.width * dpr);
    item.canvas.height = Math.round(box.height * dpr);
    item.canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      const item = items.find(i => i.canvas === e.target);
      item.visible = e.isIntersecting;
    }
  });
  const ro = new ResizeObserver(entries => {
    for (const e of entries) { const item = items.find(i => i.canvas === e.target); sizeOf(item); paint(item, performance.now()); }
  });
  for (const item of items) { io.observe(item.canvas); ro.observe(item.canvas); }

  const paint = (item, now) => {
    if (!item.w) return;
    const c = item.canvas.getContext('2d');
    c.clearRect(0, 0, item.w, item.h);
    item.draw(c, item.w, item.h, now);
  };
  const still = 1800; // quadro usado com movimento reduzido
  const loop = now => {
    const motion = !reduceMotion();
    for (const item of items) if (item.visible && !item.canvas.closest('[hidden]')) paint(item, motion ? now : still);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
