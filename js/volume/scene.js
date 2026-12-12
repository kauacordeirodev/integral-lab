/**
 * Cena 3D do sólido de revolução (Three.js).
 * O sólido é construído girando o contorno da região no plano (u, d):
 *   u = coordenada ao longo do eixo, d = distância (com sinal) ao eixo.
 * Cada cadeia de pontos vira uma superfície; com revolução parcial, a própria
 * região aparece como face de corte nos ângulos 0 e θ.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { radii } from './model.js';
import { reduceMotion, easeInOutCubic } from '../core/ui.js';

const TAU = Math.PI * 2;
const SAMPLES = 240;

export class SolidScene {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    container.prepend(this.renderer.domElement);
    this.renderer.domElement.setAttribute('aria-label', 'Sólido de revolução em 3D');
    this.renderer.domElement.setAttribute('role', 'img');

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.01, 5000);
    this.camera.position.set(4, 3, 9);
    this.scene.add(this.camera);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8090a0, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(3, 4, 2);
    this.camera.add(key); // a luz principal acompanha a câmera
    const rim = new THREE.DirectionalLight(0xffffff, 0.55);
    rim.position.set(-6, -2, -5);
    this.scene.add(rim);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.autoRotateSpeed = 1.6;
    this.controls.addEventListener('change', () => { this.dirty = true; });

    this.solid = new THREE.Group();
    this.overlay = new THREE.Group();
    this.helpers = new THREE.Group();
    this.scene.add(this.solid, this.overlay, this.helpers);

    this.options = { angle: TAU, mode: 'solid', explode: 0.4, n: 8, mesh: false, glass: false, region: true, spin: false };
    this.data = null;
    this.dirty = true;
    this.readTheme();
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  /* ---------- tema e materiais ---------- */
  readTheme() {
    const css = getComputedStyle(document.documentElement);
    const get = n => new THREE.Color(css.getPropertyValue(n).trim() || '#888');
    const solid = get('--solid');
    this.colors = { solid, alt: solid.clone().offsetHSL(0, -0.06, 0.1), cut: get('--c-g'), f: get('--c-f'), g: get('--c-g'), axis: get('--accent'), grid: get('--plot-grid'), text: get('--plot-axis') };
    this.dark = document.documentElement.dataset.theme === 'dark';
    this.makeMaterials();
  }

  makeMaterials() {
    const glass = this.options.glass;
    const c = this.colors;
    for (const m of Object.values(this.mats || {})) m.dispose();
    const surface = color => new THREE.MeshStandardMaterial({
      color, roughness: 0.42, metalness: 0.06, side: THREE.DoubleSide,
      transparent: glass, opacity: glass ? 0.38 : 1, depthWrite: !glass,
    });
    this.mats = {
      solid: surface(c.solid),
      alt: surface(c.alt),
      cut: new THREE.MeshStandardMaterial({ color: c.cut, roughness: 0.6, metalness: 0, side: THREE.DoubleSide, transparent: glass, opacity: glass ? 0.55 : 1, depthWrite: !glass }),
      region: new THREE.MeshBasicMaterial({ color: c.cut, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      wire: new THREE.LineBasicMaterial({ color: this.dark ? 0xffffff : 0x111318, transparent: true, opacity: this.dark ? 0.22 : 0.2 }),
      edge: new THREE.LineBasicMaterial({ color: this.dark ? 0xffffff : 0x10131a, transparent: true, opacity: this.dark ? 0.35 : 0.3 }),
      f: new THREE.LineBasicMaterial({ color: c.f }),
      g: new THREE.LineBasicMaterial({ color: c.g }),
      axis: new THREE.LineDashedMaterial({ color: c.axis, dashSize: 0.1, gapSize: 0.07 }),
      coord: new THREE.LineBasicMaterial({ color: c.text, transparent: true, opacity: 0.55 }),
    };
  }

  setTheme() { this.readTheme(); this.build(); }

  /* ---------- dados e opções ---------- */

  /** @param {{f, g, lo, hi, axis: {type, k}, slices?: {items}}} data */
  setData(data, { refit = false } = {}) {
    const { f, g, lo, hi, axis } = data;
    const pts = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const x = lo + (hi - lo) * i / SAMPLES;
      const yf = f.fn(x), yg = g.fn(x);
      if (Number.isFinite(yf) && Number.isFinite(yg)) pts.push({ x, yf, yg });
    }
    // lado da região em relação a um eixo horizontal: o corte em θ = 0 coincide com a região
    const mean = pts.reduce((acc, p) => acc + (p.yf + p.yg) / 2, 0) / Math.max(1, pts.length);
    const side = axis.type === 'h' && mean < axis.k ? -1 : 1;
    this.data = { ...data, pts, side };
    this.bounds = this.computeBounds();
    this.build();
    if (refit || !this.fitted) { this.fit(this.fitted); this.fitted = true; }
  }

  setOptions(patch) {
    const glassChanged = 'glass' in patch && patch.glass !== this.options.glass;
    Object.assign(this.options, patch);
    if (glassChanged) this.makeMaterials();
    this.controls.autoRotate = this.options.spin;
    this.build();
  }

  computeBounds() {
    const { pts, axis } = this.data;
    const box = new THREE.Box3();
    if (axis.type === 'h') {
      let maxR = 0;
      for (const p of pts) maxR = Math.max(maxR, radii(p.yf, p.yg, axis.k)[0]);
      box.min.set(pts[0].x, axis.k - maxR, -maxR);
      box.max.set(pts[pts.length - 1].x, axis.k + maxR, maxR);
    } else {
      let maxD = 0, ymin = Infinity, ymax = -Infinity;
      for (const p of pts) {
        maxD = Math.max(maxD, Math.abs(p.x - axis.k));
        ymin = Math.min(ymin, p.yf, p.yg);
        ymax = Math.max(ymax, p.yf, p.yg);
      }
      box.min.set(axis.k - maxD, ymin, -maxD);
      box.max.set(axis.k + maxD, ymax, maxD);
    }
    // inclui a região plana (pode ficar do outro lado do eixo)
    for (const p of pts) { box.expandByPoint(new THREE.Vector3(p.x, p.yf, 0)); box.expandByPoint(new THREE.Vector3(p.x, p.yg, 0)); }
    return box;
  }

  /* ---------- geometria ---------- */

  point(u, d, theta) {
    const { type, k } = this.data.axis;
    return type === 'h'
      ? [u, k + d * Math.cos(theta), d * Math.sin(theta)]
      : [k + d * Math.cos(theta), u, d * Math.sin(theta)];
  }

  /** Superfície gerada por uma cadeia [[u, d], ...] girada de 0 a θ. */
  revolve(chain, theta, segs) {
    const cols = segs + 1;
    const pos = new Float32Array(chain.length * cols * 3);
    let o = 0;
    for (const [u, d] of chain) {
      for (let j = 0; j <= segs; j++) {
        const p = this.point(u, d, theta * j / segs);
        pos[o++] = p[0]; pos[o++] = p[1]; pos[o++] = p[2];
      }
    }
    const idx = [];
    for (let i = 0; i < chain.length - 1; i++) {
      for (let j = 0; j < segs; j++) {
        const a = i * cols + j, b = a + cols;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /** Faixa plana entre duas cadeias, no ângulo θ (face de corte / região). */
  band(A, B, theta) {
    const pos = new Float32Array(A.length * 2 * 3);
    let o = 0;
    for (let i = 0; i < A.length; i++) {
      for (const [u, d] of [A[i], B[i]]) { const p = this.point(u, d, theta); pos[o++] = p[0]; pos[o++] = p[1]; pos[o++] = p[2]; }
    }
    const idx = [];
    for (let i = 0; i < A.length - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /** Contorno (cadeias A, B e extremidades) do sólido contínuo. */
  solidChains() {
    const { pts, axis } = this.data;
    if (axis.type === 'h') {
      const rr = pts.map(p => radii(p.yf, p.yg, axis.k));
      const s = this.data.side;
      const A = pts.map((p, i) => [p.x, s * rr[i][0]]);
      const B = pts.map((p, i) => [p.x, s * rr[i][1]]);
      return { A, B, ends: [[B[0], A[0]], [B[B.length - 1], A[A.length - 1]]], inner: rr.some(r => r[1] > 1e-9) };
    }
    const A = pts.map(p => [Math.max(p.yf, p.yg), p.x - axis.k]);
    const B = pts.map(p => [Math.min(p.yf, p.yg), p.x - axis.k]);
    return { A, B, ends: [[B[0], A[0]], [B[B.length - 1], A[A.length - 1]]], inner: true };
  }

  sliceChains() {
    const { slices, axis, lo, hi } = this.data;
    const items = slices?.items || [];
    const n = items.length;
    const gap = this.options.explode * (hi - lo) / Math.max(1, n) * 0.9;
    return items.map((s, i) => {
      if (axis.type === 'h') {
        const du = (i - (n - 1) / 2) * gap;
        const u0 = s.x0 + du, u1 = s.x1 + du;
        const side = this.data.side;
        const A = [[u0, side * s.R], [u1, side * s.R]], B = [[u0, side * s.r], [u1, side * s.r]];
        return { A, B, ends: [[B[0], A[0]], [B[1], A[1]]], inner: s.r > 1e-9 };
      }
      const outward = axis.k <= lo + 1e-12 ? i : n - 1 - i;
      const sign = (s.x0 + s.x1) / 2 - axis.k >= 0 ? 1 : -1;
      const d0 = s.x0 - axis.k + sign * outward * gap, d1 = s.x1 - axis.k + sign * outward * gap;
      const A = [[s.top, d0], [s.top, d1]], B = [[s.bottom, d0], [s.bottom, d1]];
      return { A, B, ends: [[B[0], A[0]], [B[1], A[1]]], inner: true };
    });
  }

  clear(group) {
    for (const child of [...group.children]) {
      child.geometry?.dispose();
      if (child.material?.map) { child.material.map.dispose(); child.material.dispose(); }
      group.remove(child);
    }
  }

  build() {
    if (!this.data) return;
    this.clear(this.solid);
    this.clear(this.overlay);
    this.clear(this.helpers);
    const { angle, mode, mesh, region } = this.options;
    const theta = Math.max(1e-4, Math.min(TAU, angle));
    const partial = theta < TAU - 1e-6;
    const nonzero = chain => chain.some(([, d]) => Math.abs(d) > 1e-9);
    const long = chain => Math.hypot(chain[0][0] - chain[1][0], chain[0][1] - chain[1][1]) > 1e-9;

    if (mode === 'solid') {
      const segs = Math.max(6, Math.ceil(128 * theta / TAU));
      const { A, B, ends, inner } = this.solidChains();
      this.add(this.solid, this.revolve(A, theta, segs), this.mats.solid);
      if (inner && nonzero(B)) this.add(this.solid, this.revolve(B, theta, segs), this.mats.solid);
      for (const e of ends) if (long(e) && nonzero(e)) this.add(this.solid, this.revolve(e, theta, segs), this.mats.solid);
      if (partial) {
        this.add(this.solid, this.band(A, B, 0), this.mats.cut);
        this.add(this.solid, this.band(A, B, theta), this.mats.cut);
      }
      if (mesh) this.wireframe(A, inner ? B : null, theta);
    } else {
      const segs = Math.max(6, Math.ceil(72 * theta / TAU));
      this.sliceChains().forEach((s, i) => {
        const mat = i % 2 ? this.mats.alt : this.mats.solid;
        const parts = [this.revolve(s.A, theta, segs)];
        if (s.inner && nonzero(s.B)) parts.push(this.revolve(s.B, theta, segs));
        for (const e of s.ends) if (long(e) && nonzero(e)) parts.push(this.revolve(e, theta, segs));
        for (const geo of parts) {
          this.add(this.solid, geo, mat);
          const edges = new THREE.EdgesGeometry(geo, 30);
          this.solid.add(new THREE.LineSegments(edges, this.mats.edge));
        }
        if (partial) {
          this.add(this.solid, this.band(s.A, s.B, 0), this.mats.cut);
          this.add(this.solid, this.band(s.A, s.B, theta), this.mats.cut);
        }
      });
    }

    if (region) this.drawRegion();
    this.drawHelpers();
    this.dirty = true;
  }

  add(group, geo, mat) { const m = new THREE.Mesh(geo, mat); group.add(m); return m; }

  wireframe(A, B, theta) {
    const verts = [];
    const segs = Math.max(6, Math.ceil(96 * theta / TAU));
    const push = (p, q) => verts.push(...p, ...q);
    for (const chain of [A, B].filter(Boolean)) {
      const every = Math.max(1, Math.round(chain.length / 28));
      for (let i = 0; i < chain.length; i += every) {
        const [u, d] = chain[i];
        for (let j = 0; j < segs; j++) push(this.point(u, d, theta * j / segs), this.point(u, d, theta * (j + 1) / segs));
      }
      const meridians = Math.max(2, Math.round(24 * theta / TAU));
      for (let m = 0; m <= meridians; m++) {
        const t = theta * m / meridians;
        for (let i = 0; i < chain.length - 1; i++) push(this.point(...chain[i], t), this.point(...chain[i + 1], t));
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    this.solid.add(new THREE.LineSegments(geo, this.mats.wire));
  }

  /** Região geradora no plano z = 0 (coordenadas originais) e as curvas f e g. */
  drawRegion() {
    const { pts } = this.data;
    const pos = new Float32Array(pts.length * 6);
    pts.forEach((p, i) => pos.set([p.x, p.yf, 0, p.x, p.yg, 0], i * 6));
    const idx = [];
    for (let i = 0; i < pts.length - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, this.mats.region);
    mesh.renderOrder = 2;
    this.overlay.add(mesh);
    for (const [key, mat] of [['yf', this.mats.f], ['yg', this.mats.g]]) {
      const line = new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(p.x, p[key], 0)));
      const l = new THREE.Line(line, mat);
      l.renderOrder = 3;
      this.overlay.add(l);
    }
  }

  drawHelpers() {
    const b = this.bounds, { type, k } = this.data.axis;
    const size = b.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z, 1e-6);
    const pad = span * 0.18;
    // eixo de rotação (tracejado)
    const ends = type === 'h'
      ? [new THREE.Vector3(b.min.x - pad, k, 0), new THREE.Vector3(b.max.x + pad, k, 0)]
      : [new THREE.Vector3(k, b.min.y - pad, 0), new THREE.Vector3(k, b.max.y + pad, 0)];
    const axisLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(ends), this.mats.axis);
    this.mats.axis.dashSize = span * 0.025;
    this.mats.axis.gapSize = span * 0.018;
    axisLine.computeLineDistances();
    this.helpers.add(axisLine);
    // eixos coordenados x e y no plano z = 0
    const xr = [Math.min(b.min.x, 0) - pad * 0.6, Math.max(b.max.x, 0) + pad * 0.6];
    const yr = [Math.min(b.min.y, 0) - pad * 0.6, Math.max(b.max.y, 0) + pad * 0.6];
    const coords = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(xr[0], 0, 0), new THREE.Vector3(xr[1], 0, 0),
      new THREE.Vector3(0, yr[0], 0), new THREE.Vector3(0, yr[1], 0),
    ]);
    this.helpers.add(new THREE.LineSegments(coords, this.mats.coord));
    this.helpers.add(this.label('x', new THREE.Vector3(xr[1] + span * 0.03, 0, 0), span));
    this.helpers.add(this.label('y', new THREE.Vector3(0, yr[1] + span * 0.03, 0), span));
  }

  label(text, position, span) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const c = canvas.getContext('2d');
    c.font = 'italic 600 40px "Times New Roman", serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#' + this.colors.text.getHexString();
    c.fillText(text, 32, 34);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
    sprite.position.copy(position);
    sprite.scale.setScalar(span * 0.06);
    return sprite;
  }

  /* ---------- câmera, laço de renderização ---------- */

  fit(animate = true) {
    if (!this.bounds) return;
    const center = this.bounds.getCenter(new THREE.Vector3());
    const radius = Math.max(this.bounds.getSize(new THREE.Vector3()).length() / 2, 1e-3);
    const fov = this.camera.fov * Math.PI / 180;
    const aspect = this.camera.aspect || 1;
    const dist = radius / Math.sin(fov / 2) * (aspect < 1 ? 1 / Math.max(aspect, 0.5) : 1) * 0.95;
    const dir = new THREE.Vector3(0.62, 0.42, 1).normalize();
    const target = { pos: center.clone().addScaledVector(dir, dist), look: center };
    this.camera.near = dist / 200;
    this.camera.far = dist * 50;
    this.camera.updateProjectionMatrix();
    this.controls.minDistance = radius * 0.2;
    this.controls.maxDistance = dist * 6;
    if (!animate || reduceMotion()) {
      this.camera.position.copy(target.pos);
      this.controls.target.copy(target.look);
      this.controls.update();
      this.dirty = true;
      return;
    }
    this.tween = { from: { pos: this.camera.position.clone(), look: this.controls.target.clone() }, to: target, start: performance.now(), duration: 800 };
  }

  resize() {
    const { width, height } = this.container.getBoundingClientRect();
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  start() {
    this.renderer.setAnimationLoop(now => {
      if (this.tween) {
        const t = Math.min(1, (now - this.tween.start) / this.tween.duration), k = easeInOutCubic(t);
        this.camera.position.lerpVectors(this.tween.from.pos, this.tween.to.pos, k);
        this.controls.target.lerpVectors(this.tween.from.look, this.tween.to.look, k);
        if (t === 1) this.tween = null;
        this.dirty = true;
      }
      const moved = this.controls.update();
      if (moved || this.dirty) {
        this.renderer.render(this.scene, this.camera);
        this.dirty = false;
      }
    });
  }

  stop() { this.renderer.setAnimationLoop(null); }

  snapshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement;
  }
}
