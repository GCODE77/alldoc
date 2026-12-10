// 빠른 전환(Ctrl+Shift+P): 열린 탭과 최근 보관함 파일을 이름으로 찾아 바로 간다. 입력창 + 목록(방향키, Enter, Esc). 글은 모두 textContent 로만 넣는다.
import { t } from '../common/i18n.js';
import { moveIndex, rankItems } from '../common/quickswitch.js';
import { typeBadge } from './icons.js';

function el(tag, props = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}

// getItems(): [{kind, id, label, type, dirty, active}], onPick(item). 이미 열려 있으면 닫는다.
export function openSwitcher({ getItems, onPick }) {
  const old = document.getElementById('switcher');
  if (old) { old.remove(); return; }
  const prevFocus = document.activeElement;
  const ov = el('div', { id: 'switcher', class: 'overlay switcher-ov', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('빠른 전환') });
  const sheet = el('section', { class: 'sheet switcher' });
  const input = el('input', { id: 'switcher-input', type: 'text', class: 'dlg-input', autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'switcher-list', 'aria-autocomplete': 'list', placeholder: t('열린 문서와 최근 파일 찾기') });
  const list = el('ul', { id: 'switcher-list', class: 'switcher-list', role: 'listbox', 'aria-label': t('검색 결과') });
  const hint = el('p', { class: 'tm switcher-hint' }, t('↑↓ 이동, Enter 열기, Esc 닫기'));
  sheet.append(input, list, hint);
  ov.appendChild(sheet);
  document.body.appendChild(ov);

  const all = getItems();
  let shown = [];
  let idx = -1;
  const close = () => {
    ov.remove();
    if (prevFocus && prevFocus.focus && document.contains(prevFocus)) { try { prevFocus.focus(); } catch { /* 무시 */ } }
  };
  function paint() {
    list.replaceChildren();
    shown.forEach((it, i) => {
      const li = el('li', { id: 'sw-' + i, class: 'switcher-item' + (i === idx ? ' on' : ''), role: 'option', 'aria-selected': String(i === idx) });
      if (it.type) li.appendChild(typeBadge(it.type));
      const name = el('span', { class: 'sw-name' }, (it.dirty ? '● ' : '') + it.label);
      const kind = el('span', { class: 'sw-kind' }, it.kind === 'tab' ? (it.active ? t('지금 보는 탭') : t('열린 탭')) : t('최근 파일'));
      li.append(name, kind);
      li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i); });
      list.appendChild(li);
    });
    if (!shown.length) list.appendChild(el('li', { class: 'switcher-empty', role: 'presentation' }, t('찾는 문서가 없습니다.')));
    if (idx >= 0) input.setAttribute('aria-activedescendant', 'sw-' + idx); else input.removeAttribute('aria-activedescendant');
    const cur = list.children[idx];
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }
  function refilter() {
    shown = rankItems(input.value, all, 30);
    idx = shown.length ? 0 : -1;
    paint();
  }
  function pick(i) {
    const it = shown[i];
    if (!it) return;
    close();
    onPick(it);
  }
  input.addEventListener('input', refilter);
  ov.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); idx = moveIndex(idx, 1, shown.length); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); idx = moveIndex(idx, -1, shown.length); paint(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(idx); }
    else if (e.key === 'Tab') { e.preventDefault(); }
  });
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
  refilter();
  input.focus();
}
