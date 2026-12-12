/**
 * Ponto de entrada: tema, roteamento por hash (#/riemann, #/area, #/volume),
 * transições entre telas e carregamento sob demanda de cada ferramenta.
 */
import { $, $$, paintRange } from './core/ui.js';
import { initKeyboard } from './core/keyboard.js';
import { startPreviews } from './home/previews.js';

const loaders = {
  riemann: () => import('./riemann/view.js'),
  area: () => import('./area/view.js'),
  volume: () => import('./volume/view.js'),
};
const views = {};
let current = null;

/* ---------- tema ---------- */
const root = document.documentElement;
$('#themeToggle').addEventListener('click', () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  const apply = () => {
    root.dataset.theme = next;
    localStorage.setItem('integrallab-theme', next);
    window.dispatchEvent(new CustomEvent('themechange'));
  };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(apply);
  else apply();
});

/* ---------- sliders: preenchimento da trilha ---------- */
document.addEventListener('input', e => { if (e.target.matches('input[type=range]')) paintRange(e.target); });
const refreshRanges = () => $$('input[type=range]').forEach(paintRange);

/* ---------- navegação ---------- */
const nav = $('.nav');
const indicator = $('.nav-indicator');
function placeIndicator() {
  const active = $('.nav a[aria-current=page]');
  nav.classList.toggle('has-active', !!active);
  if (!active) return;
  indicator.style.width = active.offsetWidth + 'px';
  indicator.style.transform = `translateX(${active.offsetLeft - 3}px)`;
}
new ResizeObserver(placeIndicator).observe(nav);

function parseHash() {
  const hash = location.hash;
  // compatibilidade com links antigos (#sim={json})
  if (hash.startsWith('#sim=')) {
    try {
      const old = JSON.parse(decodeURIComponent(hash.slice(5)));
      const q = new URLSearchParams({ f: old.expression ?? '', a: old.a ?? '', b: old.b ?? '', n: old.n ?? '', m: old.method ?? '' });
      history.replaceState(null, '', '#/riemann?' + q);
      return { route: 'riemann', params: q };
    } catch { /* link inválido: segue para o início */ }
  }
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const route = Object.hasOwn(loaders, path) ? path : 'home';
  return { route, params: new URLSearchParams(query) };
}

let navToken = 0;
async function navigate() {
  const { route, params } = parseHash();
  const token = ++navToken;

  if (route !== 'home' && !views[route]) {
    try {
      const mod = await loaders[route]();
      if (token !== navToken) return;
      views[route] = mod.default;
      views[route].mount($('#view-' + route));
    } catch (error) {
      console.error(error);
      $('#view-' + route).innerHTML = '<p style="padding:40px">Não foi possível carregar esta ferramenta. Recarregue a página.</p>';
    }
  }
  if (token !== navToken) return;

  const swap = () => {
    if (current && current !== route) views[current]?.hide?.();
    for (const section of $$('.view')) section.hidden = section.dataset.view !== route;
    for (const link of $$('.nav a')) {
      if (link.dataset.route === route) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    const section = $('#view-' + route);
    section.classList.remove('is-entering');
    void section.offsetWidth;
    section.classList.add('is-entering');
    setTimeout(() => section.classList.remove('is-entering'), 900);
    if (current !== route) window.scrollTo({ top: 0 });
    current = route;
    views[route]?.show?.(params);
    document.title = { home: 'IntegralLab — Riemann, áreas e volumes', riemann: 'Somas de Riemann — IntegralLab', area: 'Área entre curvas — IntegralLab', volume: 'Sólidos de revolução — IntegralLab' }[route];
    placeIndicator();
    refreshRanges();
  };

  const animate = document.startViewTransition && current !== null && current !== route && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (animate) document.startViewTransition(swap);
  else swap();
}

window.addEventListener('hashchange', navigate);

/* atalhos 1/2/3 na tela inicial; Esc volta ao início */
document.addEventListener('keydown', e => {
  if (e.target.closest('input, select, textarea, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (current === 'home' && ['1', '2', '3'].includes(e.key)) location.hash = '#/' + ['riemann', 'area', 'volume'][Number(e.key) - 1];
});

/* pré-carrega a ferramenta ao passar o mouse no cartão (navegação instantânea) */
for (const card of $$('[data-route]')) {
  card.addEventListener('pointerenter', () => loaders[card.dataset.route]?.().catch(() => {}), { once: true });
}

initKeyboard();
startPreviews();
navigate();
