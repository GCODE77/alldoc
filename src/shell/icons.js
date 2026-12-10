// 셸 아이콘과 작은 메뉴(DOM). 이름과 같은 사용자 글은 모두 textContent 로만 넣는다.
import { typeInfo } from '../library/libcore.js';
import logoUrl from '../assets/icon/alldoc.svg';
import { t } from '../common/i18n.js';

const SVGNS = 'http://www.w3.org/2000/svg';

// 공개 로고 두 개(원형 그대로, 색 변경 없음):
//  - Markdown mark: dcurtis/markdown-mark, CC0 1.0(퍼블릭 도메인 헌정)
//  - HTML5 Logo: W3C, CC BY 3.0 (저작자 표시 "HTML5 Logo by W3C, CC BY 3.0" 는 라이선스 화면과 THIRD_PARTY_NOTICES.md 에 있다)
// 만들기는 createElementNS 와 setAttribute 만 쓴다(HTML 문자열 삽입 없음). 그 밖의 형식은 아래의 글자 아이콘을 쓴다.
function el(tag, attrs, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
export function markdownMark() {
  const s = el('svg', { viewBox: '0 0 208 128', focusable: 'false', 'aria-hidden': 'true' });
  el('rect', { width: '198', height: '118', x: '5', y: '5', ry: '10', stroke: '#000', 'stroke-width': '10', fill: 'none' }, s);
  el('path', { d: 'M30 98V30h20l20 25 20-25h20v68H90V59L70 84 50 59v39zm125 0l-30-33h20V30h20v35h20z', fill: '#000' }, s);
  return s;
}
export function html5Logo() {
  const s = el('svg', { viewBox: '0 0 512 512', focusable: 'false', 'aria-hidden': 'true' });
  el('path', { fill: '#E44D26', d: 'M71 460L30 0h451l-41 460-185 52' }, s);
  el('path', { fill: '#F16529', d: 'M256 472l149-41 35-394H256' }, s);
  el('path', { fill: '#EBEBEB', d: 'M256 208h-75l-5-58h80V94H114l1 15 14 156h127zM256 355h-1l-63-17-4-45h-56l8 89 116 32h1z' }, s);
  el('path', { fill: '#fff', d: 'M255 208v57h70l-7 73-63 17v59l116-32 1-10 13-150 2-15h-16zM255 94v56h137l1-12 3-29 1-15z' }, s);
  return s;
}
const LOGOS = { md: markdownMark, html: html5Logo };

// 형식 아이콘: md, html 은 공개 로고, 나머지는 색 둥근 사각형 + 글자
export function typeBadge(type) {
  const info = typeInfo(type);
  const s = document.createElement('span');
  s.className = 'ftype';
  s.setAttribute('aria-hidden', 'true');
  s.title = info.label;
  if (LOGOS[type]) {
    s.classList.add('ftype-logo', 'ftype-' + type);
    s.appendChild(LOGOS[type]());
    return s;
  }
  s.style.background = info.color;
  s.textContent = info.glyph;
  return s;
}

function svg(pathD, { size = 18, stroke = true } = {}) {
  const e = document.createElementNS(SVGNS, 'svg');
  e.setAttribute('viewBox', '0 0 24 24');
  e.setAttribute('width', String(size));
  e.setAttribute('height', String(size));
  e.setAttribute('aria-hidden', 'true');
  e.setAttribute('focusable', 'false');
  const p = document.createElementNS(SVGNS, 'path');
  p.setAttribute('d', pathD);
  p.setAttribute('fill', stroke ? 'none' : 'currentColor');
  if (stroke) { p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linejoin', 'round'); p.setAttribute('stroke-linecap', 'round'); }
  e.appendChild(p);
  return e;
}
export const houseIcon = () => svg('M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10');
export const starIcon = (on) => svg('M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z', { stroke: !on }); // on 이면 채운 별
export const menuIcon = () => svg('M4 7h16M4 12h16M4 17h16');
export const folderIcon = () => svg('M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z');
export const clockIcon = () => svg('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2');
export const sparkIcon = () => svg('M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z');
export const plusIcon = () => svg('M12 5v14M5 12h14');
export const toolsIcon = () => svg('M5 3h9l5 5v13H5zM14 3v5h5M8 13h8M8 17h5');
export const searchIcon = () => svg('M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4');

export function logoImg() {
  const i = document.createElement('img');
  i.src = logoUrl;
  i.alt = '';
  i.width = 28;
  i.height = 28;
  i.className = 'brand-logo';
  return i;
}

let closeCurrent = null;
// 작은 메뉴: items = [{ label, run, danger }]. 바깥을 누르거나 Esc 를 누르면 닫힌다.
export function openMenu(anchor, items, { label = t('메뉴') } = {}) {
  if (closeCurrent) closeCurrent();
  const m = document.createElement('div');
  m.className = 'ctx-menu';
  m.setAttribute('role', 'menu');
  m.setAttribute('aria-label', label);
  const close = () => {
    m.remove();
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
    if (closeCurrent === close) closeCurrent = null;
  };
  const onDoc = (e) => { if (!m.contains(e.target) && e.target !== anchor) close(); };
  const onKey = (e) => { if (e.key === 'Escape') { close(); anchor.focus?.(); } };
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.className = 'ctx-item' + (it.danger ? ' danger' : '');
    b.textContent = it.label;
    b.addEventListener('click', () => { close(); it.run(); });
    m.appendChild(b);
  }
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth;
  const h = m.offsetHeight;
  m.style.left = Math.max(4, Math.min(window.innerWidth - w - 4, r.right - w)) + 'px';
  m.style.top = Math.max(4, Math.min(window.innerHeight - h - 4, r.bottom + 2)) + 'px';
  document.addEventListener('pointerdown', onDoc, true);
  document.addEventListener('keydown', onKey, true);
  closeCurrent = close;
  m.querySelector('button')?.focus();
  return close;
}
