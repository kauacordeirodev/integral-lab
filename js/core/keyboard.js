/**
 * Teclado matemático: painel inferior que escreve no último campo .math-input focado.
 * Útil em celulares/tablets e em aula (projetor).
 */
import { $, $$ } from './ui.js';

// [rótulo, texto inserido, sufixo (fecha parênteses ao redor da seleção) | ação]
const GROUPS = {
  basic: [
    ['x'], ['π', 'pi'], ['e'], ['('], ['7'], ['8'], ['9'], ['÷', '/'],
    ['x²', '^2'], ['xⁿ', '^'], ['√', 'sqrt(', ')'], [')'], ['4'], ['5'], ['6'], ['×', '*'],
    ['sen', 'sin(', ')'], ['cos', 'cos(', ')'], ['ln', 'ln(', ')'], ['|x|', 'abs(', ')'], ['1'], ['2'], ['3'], ['−', '-'],
    ['←', null, 'left'], ['→', null, 'right'], ['⌫', null, 'erase'], ['eˣ', 'e^('], ['0'], [','], ['+'], ['OK', null, 'apply'],
  ],
  functions: [
    ['sen', 'sin(', ')'], ['cos', 'cos(', ')'], ['tan', 'tan(', ')'], ['√', 'sqrt(', ')'],
    ['ln', 'ln(', ')'], ['log', 'log(', ')'], ['exp', 'exp(', ')'], ['|x|', 'abs(', ')'],
    ['arcsen', 'asin(', ')'], ['arccos', 'acos(', ')'], ['arctan', 'atan(', ')'], ['sinc', 'sinc(', ')'],
    ['⌊x⌋', 'floor(', ')'], ['⌈x⌉', 'ceil(', ')'], ['⌫', null, 'erase'], ['OK', null, 'apply'],
  ],
};
const ACTION_LABELS = { left: 'Mover cursor à esquerda', right: 'Mover cursor à direita', erase: 'Apagar', apply: 'Aplicar e fechar' };

export function initKeyboard() {
  const sheet = $('#keyboard');
  const toggle = $('#keyboardToggle');
  const keys = $('#keys');
  const target = $('#keyboardTarget');
  let field = null;

  document.addEventListener('focusin', e => {
    if (!e.target.matches?.('.math-input')) return;
    field = e.target;
    const label = document.querySelector(`label[for="${field.id}"]`);
    target.textContent = 'Editando ' + (label?.firstChild?.textContent.trim() || 'campo');
  });

  const setOpen = open => {
    sheet.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('keyboard-open', open);
    if (open && !field) {
      const visible = $$('.view:not([hidden]) .math-input')[0];
      if (visible) { field = visible; visible.focus({ preventScroll: true }); }
    }
  };
  toggle.addEventListener('click', () => setOpen(sheet.hidden));
  $('#keyboardClose').addEventListener('click', () => setOpen(false));
  window.addEventListener('hashchange', () => { field = null; target.textContent = 'Toque em um campo'; });

  function press(label, insertion, suffix) {
    if (!field || !document.contains(field) || field.closest('[hidden]')) {
      field = $$('.view:not([hidden]) .math-input')[0];
      if (!field) return;
    }
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    if (insertion === null) {
      if (suffix === 'apply') { field.dispatchEvent(new Event('change', { bubbles: true })); setOpen(false); return; }
      if (suffix === 'left' || suffix === 'right') {
        const pos = suffix === 'left' ? Math.max(0, start - 1) : Math.min(field.value.length, end + 1);
        field.setSelectionRange(pos, pos);
        field.focus({ preventScroll: true });
        return;
      }
    }
    const selected = field.value.slice(start, end);
    const token = insertion === null ? '' : (insertion ?? label) + (suffix ? selected + suffix : '');
    const from = insertion === null && start === end ? Math.max(0, start - 1) : start;
    field.value = field.value.slice(0, from) + token + field.value.slice(end);
    const caret = from + token.length - (suffix && insertion !== null && !selected ? suffix.length : 0);
    field.setSelectionRange(caret, caret);
    field.focus({ preventScroll: true });
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function render(group) {
    keys.replaceChildren(...GROUPS[group].map(([label, insertion, suffix]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (insertion === null) { b.dataset.action = suffix; b.setAttribute('aria-label', ACTION_LABELS[suffix]); }
      b.addEventListener('pointerdown', e => e.preventDefault()); // mantém o foco no campo
      b.addEventListener('click', () => press(label, insertion, suffix));
      return b;
    }));
  }
  for (const tab of $$('[data-keys]')) {
    tab.addEventListener('click', () => {
      for (const other of $$('[data-keys]')) other.setAttribute('aria-selected', String(other === tab));
      render(tab.dataset.keys);
    });
  }
  render('basic');
}
