/**
 * Plot: gráfico cartesiano 2D em canvas, reutilizado pelas três ferramentas.
 * Arrastar move, roda/pinça ampliam no ponto do cursor, duplo clique reenquadra.
 * Cores vêm de variáveis CSS (--plot-*), então o tema claro/escuro é automático.
 */
import { interval, evaluate } from './math.js';
import { fmtTick, easeOutCubic, reduceMotion } from './ui.js';

const niceStep = raw => {
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
};

export class Plot {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ draw?: (plot: Plot, ctx: CanvasRenderingContext2D) => void,
   *           hover?: (x: number, y: number, px: number, py: number) => string | null,
   *           click?: (x: number, y: number) => void,
   *           fit?: () => {xmin:number,xmax:number,ymin:number,ymax:number} | null }} options
   */
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.options = options;
    this.view = { xmin: -5, xmax: 5, ymin: -3, ymax: 3 };
    this.w = 0;
    this.h = 0;
    this.frame = 0;
    this.pointers = new Map();
    this.hoverPoint = null;
    this.tooltip = canvas.parentElement.querySelector('.plot-tooltip');
    this.bind();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
  }

  /* ---------- coordenadas ---------- */
  sx(x) { const v = this.view; return (x - v.xmin) / (v.xmax - v.xmin) * this.w; }
  sy(y) { const v = this.view; return this.h - (y - v.ymin) / (v.ymax - v.ymin) * this.h; }
  ix(px) { const v = this.view; return v.xmin + px / this.w * (v.xmax - v.xmin); }
  iy(py) { const v = this.view; return v.ymin + (this.h - py) / this.h * (v.ymax - v.ymin); }

  resize() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = box.width;
    this.h = box.height;
    this.canvas.width = Math.round(box.width * dpr);
    this.canvas.height = Math.round(box.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render();
  }

  request() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.render(); });
  }

  /** Enquadra a janela; anima a transição salvo se animate=false ou movimento reduzido. */
  setView(target, animate = true) {
    if (!target || ![target.xmin, target.xmax, target.ymin, target.ymax].every(Number.isFinite)) return;
    cancelAnimationFrame(this.tween);
    if (!animate || reduceMotion() || !this.w) { this.view = { ...target }; this.request(); return; }
    const from = { ...this.view };
    const start = performance.now();
    const step = now => {
      const t = Math.min(1, (now - start) / 420);
      const k = easeOutCubic(t);
      for (const key of Object.keys(target)) this.view[key] = from[key] + (target[key] - from[key]) * k;
      this.render();
      if (t < 1) this.tween = requestAnimationFrame(step);
    };
    this.tween = requestAnimationFrame(step);
  }

  fit(animate = true) {
    const target = this.options.fit?.();
    if (target) this.setView(target, animate);
  }

  /** Janela que mostra [a, b] com folga e a faixa de valores das funções dadas (percentis 2–98). */
  static frame(fns, a, b, { padX = 0.18, padY = 0.16, includeZero = true } = {}) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const ys = includeZero ? [0] : [];
    for (const f of fns) {
      for (let i = 0; i <= 400; i++) {
        const y = f(lo + (hi - lo) * i / 400);
        if (Number.isFinite(y)) ys.push(y);
      }
    }
    ys.sort((p, q) => p - q);
    let ymin = ys[Math.floor((ys.length - 1) * 0.02)] ?? -1;
    let ymax = ys[Math.ceil((ys.length - 1) * 0.98)] ?? 1;
    if (includeZero) { ymin = Math.min(0, ymin); ymax = Math.max(0, ymax); }
    const gap = ymax - ymin || 2;
    const width = hi - lo || 2;
    return { xmin: lo - width * padX, xmax: hi + width * padX, ymin: ymin - gap * padY, ymax: ymax + gap * padY };
  }

  zoomAt(px, py, k) {
    const v = this.view;
    const x = this.ix(px), y = this.iy(py);
    const w = (v.xmax - v.xmin) * k, h = (v.ymax - v.ymin) * k;
    if (w < 1e-9 || w > 1e8 || h < 1e-9 || h > 1e8) return;
    const fx = px / this.w, fy = py / this.h;
    this.view = { xmin: x - w * fx, xmax: x + w * (1 - fx), ymin: y - h * (1 - fy), ymax: y + h * fy };
    this.request();
  }

  zoom(k) { this.zoomAt(this.w / 2, this.h / 2, k); }

  /* ---------- interação ---------- */
  bind() {
    const c = this.canvas;
    c.addEventListener('pointerdown', e => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      this.dragStart = { x: e.offsetX, y: e.offsetY, view: { ...this.view }, moved: false };
      cancelAnimationFrame(this.tween);
      c.classList.add('grabbing');
    });
    c.addEventListener('pointermove', e => {
      const prev = this.pointers.get(e.pointerId);
      if (prev && this.pointers.size === 2) {
        const [p1, p2] = [...this.pointers.values()];
        const before = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        prev.x = e.offsetX; prev.y = e.offsetY;
        const [q1, q2] = [...this.pointers.values()];
        const after = Math.hypot(q1.x - q2.x, q1.y - q2.y);
        if (before > 0 && after > 0) this.zoomAt((q1.x + q2.x) / 2, (q1.y + q2.y) / 2, before / after);
        return;
      }
      if (prev && this.dragStart) {
        const d = this.dragStart;
        const dx = (e.offsetX - d.x) / this.w * (d.view.xmax - d.view.xmin);
        const dy = (e.offsetY - d.y) / this.h * (d.view.ymax - d.view.ymin);
        if (Math.abs(e.offsetX - d.x) + Math.abs(e.offsetY - d.y) > 3) d.moved = true;
        this.view = { xmin: d.view.xmin - dx, xmax: d.view.xmax - dx, ymin: d.view.ymin + dy, ymax: d.view.ymax + dy };
        this.request();
      }
      this.setHover(e.offsetX, e.offsetY);
    });
    const end = e => {
      const d = this.dragStart;
      if (d && !d.moved && this.pointers.size === 1) this.options.click?.(this.ix(e.offsetX), this.iy(e.offsetY));
      this.pointers.delete(e.pointerId);
      if (!this.pointers.size) { this.dragStart = null; c.classList.remove('grabbing'); }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') this.setHover(null); });
    c.addEventListener('wheel', e => {
      e.preventDefault();
      this.zoomAt(e.offsetX, e.offsetY, Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) / 600));
    }, { passive: false });
    c.addEventListener('dblclick', () => this.fit());
    c.addEventListener('keydown', e => {
      const v = this.view, dx = (v.xmax - v.xmin) * 0.08, dy = (v.ymax - v.ymin) * 0.08;
      const moves = { ArrowLeft: [-dx, 0], ArrowRight: [dx, 0], ArrowUp: [0, dy], ArrowDown: [0, -dy] };
      if (e.key === '+' || e.key === '=') this.zoom(0.8);
      else if (e.key === '-') this.zoom(1.25);
      else if (e.key === '0') this.fit();
      else if (moves[e.key]) {
        const [mx, my] = moves[e.key];
        this.view = { xmin: v.xmin + mx, xmax: v.xmax + mx, ymin: v.ymin + my, ymax: v.ymax + my };
        this.request();
      } else return;
      e.preventDefault();
    });
  }

  setHover(px, py) {
    this.hoverPoint = px === null ? null : { px, py, x: this.ix(px), y: this.iy(py) };
    if (px === null) this.options.leave?.();
    const html = this.hoverPoint && this.options.hover ? this.options.hover(this.hoverPoint.x, this.hoverPoint.y, px, py) : null;
    if (this.tooltip) {
      if (html) {
        this.tooltip.innerHTML = html;
        this.tooltip.classList.add('show');
        const tw = this.tooltip.offsetWidth, th = this.tooltip.offsetHeight;
        const left = px + 16 + tw > this.w ? px - tw - 16 : px + 16;
        const top = Math.max(8, Math.min(this.h - th - 8, py - th - 12));
        this.tooltip.style.transform = `translate(${left}px, ${top}px)`;
      } else this.tooltip.classList.remove('show');
    }
    this.request();
  }

  /* ---------- desenho ---------- */
  colors() {
    const css = getComputedStyle(this.canvas);
    const get = name => css.getPropertyValue(name).trim();
    return {
      bg: get('--plot-bg'), grid: get('--plot-grid'), minor: get('--plot-grid-minor'), axis: get('--plot-axis'),
      text: get('--plot-text'), f: get('--c-f'), g: get('--c-g'), pos: get('--c-pos'), neg: get('--c-neg'),
      posLine: get('--c-pos-line'), negLine: get('--c-neg-line'), accent: get('--accent'), hi: get('--c-highlight'),
    };
  }

  render() {
    if (!this.w) return;
    const c = this.ctx, w = this.w, h = this.h;
    this.palette = this.colors();
    const col = this.palette;
    c.clearRect(0, 0, w, h);
    c.fillStyle = col.bg;
    c.fillRect(0, 0, w, h);
    this.drawGrid();
    c.save();
    this.options.draw?.(this, c);
    c.restore();
    this.drawLabels();
    if (this.hoverPoint) {
      c.strokeStyle = col.axis;
      c.globalAlpha = 0.35;
      c.setLineDash([3, 4]);
      c.beginPath();
      c.moveTo(Math.round(this.hoverPoint.px) + 0.5, 0);
      c.lineTo(Math.round(this.hoverPoint.px) + 0.5, h);
      c.stroke();
      c.setLineDash([]);
      c.globalAlpha = 1;
    }
  }

  steps() {
    const v = this.view;
    return {
      x: niceStep((v.xmax - v.xmin) / Math.max(4, this.w / 110)),
      y: niceStep((v.ymax - v.ymin) / Math.max(3, this.h / 80)),
    };
  }

  drawGrid() {
    const c = this.ctx, v = this.view, col = this.palette, { x: xs, y: ys } = this.steps();
    // grade menor e maior (com passos independentes em x e y)
    c.lineWidth = 1;
    for (const [sxStep, syStep, color] of [[xs / 5, ys / 5, col.minor], [xs, ys, col.grid]]) {
      c.strokeStyle = color;
      c.beginPath();
      for (let x = Math.ceil(v.xmin / sxStep) * sxStep, i = 0; x <= v.xmax && i < 500; x += sxStep, i++) {
        const px = Math.round(this.sx(x)) + 0.5; c.moveTo(px, 0); c.lineTo(px, this.h);
      }
      for (let y = Math.ceil(v.ymin / syStep) * syStep, i = 0; y <= v.ymax && i < 500; y += syStep, i++) {
        const py = Math.round(this.sy(y)) + 0.5; c.moveTo(0, py); c.lineTo(this.w, py);
      }
      c.stroke();
    }
    // eixos
    c.strokeStyle = col.axis;
    c.lineWidth = 1.25;
    c.beginPath();
    const ax = Math.round(this.sx(0)) + 0.5, ay = Math.round(this.sy(0)) + 0.5;
    if (ay >= 0 && ay <= this.h) { c.moveTo(0, ay); c.lineTo(this.w, ay); }
    if (ax >= 0 && ax <= this.w) { c.moveTo(ax, 0); c.lineTo(ax, this.h); }
    c.stroke();
  }

  drawLabels() {
    const c = this.ctx, v = this.view, col = this.palette, { x: xs, y: ys } = this.steps();
    c.font = '11px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    c.fillStyle = col.text;
    const ay = Math.min(this.h - 16, Math.max(4, this.sy(0) + 5));
    c.textAlign = 'center';
    c.textBaseline = 'top';
    for (let x = Math.ceil(v.xmin / xs) * xs, i = 0; x <= v.xmax && i < 60; x += xs, i++) {
      if (Math.abs(x) < xs * 1e-6) continue;
      const label = fmtTick(x, xs);
      this.halo(label, this.sx(x), ay);
    }
    const ax = Math.min(this.w - 6, Math.max(6, this.sx(0) - 6));
    const onLeft = this.sx(0) - 6 < 40;
    c.textAlign = onLeft ? 'left' : 'right';
    c.textBaseline = 'middle';
    for (let y = Math.ceil(v.ymin / ys) * ys, i = 0; y <= v.ymax && i < 60; y += ys, i++) {
      if (Math.abs(y) < ys * 1e-6 || this.sy(y) < 24) continue;
      this.halo(fmtTick(y, ys), onLeft ? Math.max(6, this.sx(0) + 6) : ax, this.sy(y));
    }
  }

  halo(text, x, y) {
    const c = this.ctx;
    c.save();
    c.strokeStyle = this.palette.bg;
    c.lineWidth = 3;
    c.lineJoin = 'round';
    c.strokeText(text, x, y);
    c.restore();
    c.fillText(text, x, y);
  }

  /** Caminho de y = f(x) com quebras em descontinuidades e assíntotas. */
  curve(parsed, color, { width = 2.25, from = this.view.xmin, to = this.view.xmax, dash = null } = {}) {
    const c = this.ctx;
    const samples = Math.min(1600, Math.max(300, Math.round(this.w * 1.5)));
    const vy = this.view.ymax - this.view.ymin;
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    if (dash) c.setLineDash(dash);
    c.beginPath();
    let prev = null;
    for (let i = 0; i <= samples; i++) {
      const x = from + (to - from) * i / samples;
      const y = parsed.fn(x);
      if (!Number.isFinite(y)) { prev = null; continue; }
      let joined = false;
      if (prev && Math.abs(y - prev.y) < vy * 2 && !hasJump(parsed.ast, prev.x, x)) {
        joined = Math.abs(y - prev.y) < vy * 0.25 || continuous(parsed.ast, prev.x, x);
      }
      const py = Math.max(-this.h, Math.min(this.h * 2, this.sy(y)));
      if (joined) c.lineTo(this.sx(x), py); else c.moveTo(this.sx(x), py);
      prev = { x, y };
    }
    c.stroke();
    c.setLineDash([]);
  }

  /** Preenche a região entre top(x) e bottom(x) em [a, b], colorindo conforme o sinal de top − bottom. */
  fillBetween(top, bottom, a, b, { pos, neg, samples = 600 } = {}) {
    const c = this.ctx;
    const lo = Math.min(a, b), hi = Math.max(a, b);
    let run = [];
    let sign = 0;
    const flush = () => {
      if (run.length > 1) {
        c.beginPath();
        run.forEach(([x, t], i) => (i ? c.lineTo(this.sx(x), this.sy(t)) : c.moveTo(this.sx(x), this.sy(t))));
        for (let i = run.length - 1; i >= 0; i--) c.lineTo(this.sx(run[i][0]), this.sy(run[i][2]));
        c.closePath();
        c.fillStyle = sign >= 0 ? pos : neg;
        c.fill();
      }
      run = [];
    };
    let prevX = null, prevD = null;
    for (let i = 0; i <= samples; i++) {
      const x = lo + (hi - lo) * i / samples;
      const t = top(x), u = bottom(x);
      if (!Number.isFinite(t) || !Number.isFinite(u) || Math.abs(this.sy(t)) > this.h * 50) { flush(); prevX = null; continue; }
      const d = t - u;
      const s = d > 0 ? 1 : d < 0 ? -1 : sign;
      if (prevX !== null && s !== sign && sign !== 0 && prevD !== null) {
        // fecha no cruzamento (interpolação linear)
        const xc = prevX + (x - prevX) * prevD / (prevD - d);
        const yc = top(xc);
        run.push([xc, yc, yc]);
        flush();
        run.push([xc, yc, yc]);
      }
      sign = s || sign;
      run.push([x, t, u]);
      prevX = x; prevD = d;
    }
    flush();
  }

  /** Linha vertical tracejada com rótulo (limites de integração). */
  marker(x, label) {
    const c = this.ctx, px = Math.round(this.sx(x)) + 0.5, col = this.palette;
    c.strokeStyle = col.axis;
    c.globalAlpha = 0.6;
    c.setLineDash([4, 4]);
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(px, 0); c.lineTo(px, this.h); c.stroke();
    c.setLineDash([]);
    c.globalAlpha = 1;
    if (label) {
      c.font = '600 11px ui-sans-serif, system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'top';
      c.fillStyle = col.text;
      this.halo(label, Math.max(14, Math.min(this.w - 14, px)), 8);
    }
  }

  dot(x, y, color, r = 4, ring = true) {
    const c = this.ctx;
    c.beginPath();
    c.arc(this.sx(x), this.sy(y), r, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
    if (ring) { c.strokeStyle = this.palette.bg; c.lineWidth = 2; c.stroke(); }
  }
}

/** Verdadeiro se f é contínua e finita em [x0, x1] segundo a aritmética intervalar. */
function continuous(ast, x0, x1) {
  try {
    interval(ast, Math.min(x0, x1), Math.max(x0, x1));
    return !hasJump(ast, x0, x1);
  } catch { return false; }
}
function hasJump(t, a, b) {
  if ((t.op === 'floor' || t.op === 'ceil') && Math.floor(evalSafe(t.a, a)) !== Math.floor(evalSafe(t.a, b))) return true;
  return !!((t.a && hasJump(t.a, a, b)) || (t.b && hasJump(t.b, a, b)));
}
const evalSafe = (t, x) => { try { return evaluate(t, x); } catch { return NaN; } };
