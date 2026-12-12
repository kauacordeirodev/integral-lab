/** Utilitários de interface compartilhados pelas telas. */

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const nf = new Intl.NumberFormat('pt-BR', { maximumSignificantDigits: 10 });

/** Número em pt-BR com até 10 algarismos significativos; notação científica fora de [1e-6, 1e9]. */
export function fmt(x, digits = 10) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—';
  if (Math.abs(x) < 1e-13) return '0';
  if (Math.abs(x) >= 1e9 || Math.abs(x) < 1e-6) {
    return x.toExponential(Math.min(digits, 6) - 1).replace('.', ',').replace('e', ' × 10^').replace('^+', '^');
  }
  return digits === 10 ? nf.format(x) : new Intl.NumberFormat('pt-BR', { maximumSignificantDigits: digits }).format(x);
}

/** Rótulo de eixo coerente com o passo da grade. */
export function fmtTick(x, step) {
  if (Math.abs(x) < step * 1e-6) return '0';
  if (step >= 1e6 || step < 1e-4) return x.toExponential(1).replace('.', ',');
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return x.toFixed(decimals).replace('.', ',').replace('-', '−');
}

export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const easeOutCubic = t => 1 - (1 - t) ** 3;
export const easeInOutCubic = t => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Interpola um valor numérico exibido em um elemento (contagem suave). */
export function setNumber(el, value, format = fmt) {
  cancelAnimationFrame(el._raf);
  const from = el._value;
  el._value = value;
  if (!Number.isFinite(value) || !Number.isFinite(from) || from === value || reduceMotion()) {
    el.textContent = format(value);
    return;
  }
  const start = performance.now();
  const duration = 380;
  const frame = now => {
    const t = Math.min(1, (now - start) / duration);
    el.textContent = format(t === 1 ? value : from + (value - from) * easeOutCubic(t));
    if (t < 1) el._raf = requestAnimationFrame(frame);
  };
  el._raf = requestAnimationFrame(frame);
}

export function debounce(fn, ms = 120) {
  let id = 0;
  return (...args) => { clearTimeout(id); id = setTimeout(() => fn(...args), ms); };
}

let toastTimer = 0;
export function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

export async function copyText(text, okMessage = 'Copiado para a área de transferência') {
  try {
    await navigator.clipboard.writeText(text);
    toast(okMessage);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    toast(ok ? okMessage : 'Não foi possível copiar');
  }
}

export function download(blob, name) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Exporta um canvas com fundo e uma legenda de rodapé. */
export function exportCanvas(canvas, lines, name) {
  const css = getComputedStyle(document.documentElement);
  const out = document.createElement('canvas');
  const scale = Math.max(1, 1400 / canvas.width);
  out.width = Math.round(canvas.width * scale);
  const h = Math.round(canvas.height * scale);
  const pad = 28;
  out.height = h + pad * 2 + lines.length * 26;
  const c = out.getContext('2d');
  c.fillStyle = css.getPropertyValue('--surface').trim() || '#fff';
  c.fillRect(0, 0, out.width, out.height);
  c.drawImage(canvas, 0, 0, out.width, h);
  c.fillStyle = css.getPropertyValue('--text').trim() || '#111';
  c.font = '500 18px ui-sans-serif, system-ui, sans-serif';
  lines.forEach((line, i) => c.fillText(line, pad, h + pad + 18 + i * 26));
  out.toBlob(blob => { download(blob, name); toast('Imagem exportada'); });
}

/** Marcação MathML a partir da AST do parser (parênteses só onde a precedência exige). */
export function mathML(t) {
  return render(t).html;
}
const PREC = { '+': 1, '-': 1, '*': 2, neg: 3, '^': 4 };
const NAMES = { sin: 'sen', asin: 'arcsen', acos: 'arccos', atan: 'arctan' };
const paren = html => '<mrow><mo>(</mo>' + html + '<mo>)</mo></mrow>';
const startsWithLetter = t => t.op === 'x' || (t.op === 'num' && !!t.label) || (t.op === '^' && startsWithLetter(t.a))
  || (t.op === '*' && startsWithLetter(t.a)) || !['num', '+', '-', '*', '/', '^', 'neg'].includes(t.op);
function render(t) {
  const sub = (child, min) => { const r = render(child); return r.prec >= min ? r.html : paren(r.html); };
  switch (t.op) {
    case 'num':
      if (t.label === 'pi') return { html: '<mi>π</mi>', prec: 5 };
      if (t.label === 'e') return { html: '<mi>e</mi>', prec: 5 };
      return { html: '<mn>' + String(t.v).replace('.', ',') + '</mn>', prec: 5 };
    case 'x': return { html: '<mi>x</mi>', prec: 5 };
    case '+': return { html: sub(t.a, 1) + '<mo>+</mo>' + sub(t.b, 2), prec: 1 };
    case '-': return { html: sub(t.a, 1) + '<mo>−</mo>' + sub(t.b, 2), prec: 1 };
    case '*': {
      const invisible = t.a.op === 'num' && !t.a.label && startsWithLetter(t.b);
      return { html: sub(t.a, 2) + (invisible ? '<mo>&#x2062;</mo>' : '<mo>·</mo>') + sub(t.b, 3), prec: 2 };
    }
    case '/': return { html: '<mfrac><mrow>' + render(t.a).html + '</mrow><mrow>' + render(t.b).html + '</mrow></mfrac>', prec: 4.5 };
    case 'neg': return { html: '<mo>−</mo>' + sub(t.a, 3), prec: 3 };
    case '^': return { html: '<msup><mrow>' + sub(t.a, 5) + '</mrow><mrow>' + render(t.b).html + '</mrow></msup>', prec: 4 };
    case 'sqrt': return { html: '<msqrt>' + render(t.a).html + '</msqrt>', prec: 5 };
    case 'abs': return { html: '<mrow><mo>|</mo>' + render(t.a).html + '<mo>|</mo></mrow>', prec: 5 };
    case 'floor': return { html: '<mrow><mo>⌊</mo>' + render(t.a).html + '<mo>⌋</mo></mrow>', prec: 5 };
    case 'ceil': return { html: '<mrow><mo>⌈</mo>' + render(t.a).html + '<mo>⌉</mo></mrow>', prec: 5 };
    case 'exp': return { html: '<msup><mi>e</mi><mrow>' + render(t.a).html + '</mrow></msup>', prec: 4 };
    default:
      return { html: '<mrow><mi>' + (NAMES[t.op] || t.op) + '</mi><mo>&#x2061;</mo>' + paren(render(t.a).html) + '</mrow>', prec: 5 };
  }
}

/** Forma fechada vale a pena mostrar se não for um número já visível (ex.: 9). */
export const informative = exact => !!exact && /[/π√e]|ln/.test(exact);

export const math = inner => '<math display="block">' + inner + '</math>';

/** Inicializa um controle segmentado: botões [data-value] dentro de .seg. */
export function segmented(root, onChange) {
  const buttons = $$('button[data-value]', root);
  const indicator = document.createElement('span');
  indicator.className = 'seg-indicator';
  root.prepend(indicator);
  const place = () => {
    const active = buttons.find(b => b.getAttribute('aria-checked') === 'true');
    if (!active || !active.offsetWidth) return;
    indicator.style.width = active.offsetWidth + 'px';
    indicator.style.transform = 'translateX(' + active.offsetLeft + 'px)';
  };
  const api = {
    get value() { return buttons.find(b => b.getAttribute('aria-checked') === 'true')?.dataset.value; },
    set value(v) {
      for (const b of buttons) {
        b.setAttribute('aria-checked', String(b.dataset.value === v));
        b.tabIndex = b.dataset.value === v ? 0 : -1;
      }
      place();
    },
    place,
  };
  root.setAttribute('role', 'radiogroup');
  for (const b of buttons) {
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => { if (api.value !== b.dataset.value) { api.value = b.dataset.value; onChange(b.dataset.value); } });
    b.addEventListener('keydown', e => {
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      const i = (buttons.indexOf(b) + dir + buttons.length) % buttons.length;
      buttons[i].focus();
      buttons[i].click();
    });
  }
  new ResizeObserver(place).observe(root);
  return api;
}

/** Tabs simples: botões [data-tab] controlam painéis [data-panel]. */
export function tabs(root, onChange) {
  const buttons = $$('[role=tab]', root);
  const select = name => {
    for (const b of buttons) {
      const on = b.dataset.tab === name;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      $('#' + b.getAttribute('aria-controls')).hidden = !on;
    }
    onChange?.(name);
  };
  for (const b of buttons) {
    b.addEventListener('click', () => select(b.dataset.tab));
    b.addEventListener('keydown', e => {
      const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!dir) return;
      const i = (buttons.indexOf(b) + dir + buttons.length) % buttons.length;
      buttons[i].focus();
      select(buttons[i].dataset.tab);
    });
  }
  return { select, get value() { return buttons.find(b => b.getAttribute('aria-selected') === 'true')?.dataset.tab; } };
}

/** Marca um campo como inválido com mensagem acessível. */
export function fieldError(input, message) {
  const field = input.closest('.field');
  let msg = field?.querySelector('.field-error');
  if (message) {
    input.setAttribute('aria-invalid', 'true');
    if (field && !msg) {
      msg = document.createElement('p');
      msg.className = 'field-error';
      msg.id = input.id + '-error';
      field.append(msg);
      input.setAttribute('aria-describedby', msg.id);
    }
    if (msg) msg.textContent = message;
  } else {
    input.removeAttribute('aria-invalid');
    msg?.remove();
    input.removeAttribute('aria-describedby');
  }
}

/** Lê parâmetros de compartilhamento do hash (#/rota?chave=valor). */
export function shareURL(route, params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  return location.href.split('#')[0] + '#/' + route + '?' + q.toString();
}

/** Atualiza o preenchimento visual de um input range (use após mudar .value via código). */
export function paintRange(input) {
  const min = Number(input.min || 0), max = Number(input.max || 100);
  input.style.setProperty('--fill', ((Number(input.value) - min) / (max - min || 1)) * 100 + '%');
}
