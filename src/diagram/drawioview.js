// drawio 편집기 (12단계 보기 + 22단계 편집): 왼쪽 도형 팔레트(검색, 눌러서 또는 끌어서 추가), 가운데 격자 화면(선택 손잡이, 끌어서 이동·크기), 오른쪽 서식 패널(스타일/텍스트/배치),
// 아래 페이지 탭(+ 로 추가). 명령은 리본(ribbon())과 빠른 막대(undo/redo)로도 낸다.
// 우리 그리기 모델이 아는 것만 한다: 사각형, 둥근 사각형, 타원, 마름모, 삼각형, 육각형, 평행사변형, 글, 선(직선/직각). 그림자, 그라데이션, 그 밖의 모양은 없다.
// 편집은 원본 XML 노드를 직접 고치므로 다른 셀의 XML 은 그대로이고, 되돌리기는 전체 상태 사진(snapshot)으로 한다.
// 마인드맵 뷰어와 같은 계약: 보이는 탭에서만 그리고(onShow), 숨기면 SVG 를 비운다(onHide, 편집 상태는 모델에 남음).
import { t } from '../common/i18n.js';
import { openDrawio, DRAWIO_MIME } from './drawiomodel.js';
import { layoutPage, buildDrawioSvg } from './drawiosvg.js';
import { formatSize } from '../common/fileio.js';
import { svgEl } from '../common/svgsafe.js';
import { serializeSvgElement } from '../export/svgdom.js';
import { createHistory } from '../ribbon/ribboncore.js';
import { EDGE_KINDS, PALETTE, SWATCHES, resizeRect, searchShapes, snap, toHex } from './drawiopalette.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
const ZMIN = 0.1;
const ZMAX = 4;
const ZOOMS = [50, 75, 100, 125, 150, 200];
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export async function mountDrawio(container, { name, bytes, setSaveEnabled, startedAt, ribbonChanged }) {
  const model = openDrawio(bytes, name);
  const changedRibbon = () => { if (ribbonChanged) ribbonChanged(); };
  let pageIdx = 0;
  let zoom = 1;
  let sel = null; // 선택한 셀
  let layout = null;
  let svg = null;
  let needsDraw = true;
  let savedScroll = null;
  let fitPending = true;
  let disposed = false;
  let gridOn = true;
  let connect = null; // { style, from } 연결선 만들기 중
  let drag = null;
  let dragged = false;
  const hist = createHistory(60);
  const cur = () => model.pages[pageIdx];
  const narrow = () => window.matchMedia && window.matchMedia('(max-width: 800px)').matches;

  const root = el('div', { class: 'mm-root dx-edit-root', id: 'dx-root' });
  const comp = model.pages.some((p) => p.compressed);
  const info = el('div', { class: 'fileinfo', id: 'dx-info' });
  const setInfo = () => {
    info.textContent = name + ' | drawio | ' + t('도형·선 {n}개', { n: model.count() }) + ' | ' + t('페이지 {n}개', { n: model.pages.length }) + (comp ? ' | ' + t('압축 저장') : '') + ' | ' + formatSize(bytes.length);
  };
  setInfo();
  root.appendChild(info);
  root.appendChild(el('div', { class: 'notice', id: 'dx-note' }, t('도형 모양은 사각형, 둥근 사각형, 타원, 마름모, 삼각형, 육각형, 평행사변형, 글, 선만 그리고 그 밖의 모양은 회색 상자로 보여 줍니다. 도형을 끌어 옮기고 손잡이로 크기를 바꾸며, 저장해도 고치지 않은 도형은 그대로입니다.')));

  // ---- 위쪽 막대: 확대 비율 ----
  const bar = el('div', { class: 'mm-bar', id: 'dx-bar' });
  const bOut = el('button', { type: 'button', id: 'dx-zoom-out', 'aria-label': t('축소') }, '−');
  const bIn = el('button', { type: 'button', id: 'dx-zoom-in', 'aria-label': t('확대') }, '+');
  const zsel = el('select', { id: 'dx-zoomsel', 'aria-label': t('확대/축소 비율') });
  for (const z of ZOOMS) zsel.appendChild(el('option', { value: String(z) }, z + '%'));
  const zcustom = el('option', { value: 'x', hidden: '' }, '');
  zsel.appendChild(zcustom);
  const bFit = el('button', { type: 'button', id: 'dx-fit' }, t('화면에 맞추기'));
  const zl = el('span', { class: 'mm-zl', id: 'dx-zl', role: 'status' }, '100%');
  zl.hidden = true; // 값은 드롭다운에 보인다(기존 시험과 접근성을 위해 요소는 남긴다)
  bar.append(bOut, zsel, bIn, bFit, zl);

  // ---- 작업 영역: 왼쪽 팔레트 / 가운데 화면 / 오른쪽 서식 ----
  const work = el('div', { class: 'dx-work' });
  const palette = el('aside', { class: 'dx-palette', id: 'dx-palette', 'aria-label': t('도형 팔레트') });
  const search = el('input', { type: 'search', id: 'dx-shape-search', class: 'dx-search', placeholder: t('도형 검색'), 'aria-label': t('도형 검색'), autocomplete: 'off' });
  const shapeList = el('div', { class: 'dx-shapes', id: 'dx-shapes' });
  palette.append(search, shapeList);

  const center = el('div', { class: 'dx-center' });
  const scroll = el('div', { class: 'mm-scroll dx-scroll', id: 'dx-scroll', tabindex: '0', 'aria-label': t('drawio 화면(스크롤로 이동)') });
  const pagesBar = el('div', { class: 'dx-pages', id: 'dx-pages', role: 'tablist', 'aria-label': t('페이지') });
  center.append(scroll, pagesBar);

  const fmtPanel = el('aside', { class: 'dx-format', id: 'dx-format', 'aria-label': t('서식 패널') });
  work.append(palette, center, fmtPanel);

  const status = el('div', { class: 'xl-status', id: 'dx-status', role: 'status' });
  root.append(bar, work, status);
  container.appendChild(root);
  palette.hidden = narrow();
  fmtPanel.hidden = narrow();

  const say = (m, err) => {
    status.textContent = m;
    status.classList.toggle('err', !!err);
  };

  // ---- 서식 패널 구성 ----
  const tabsRow = el('div', { class: 'dx-ftabs', role: 'tablist' });
  const fTabs = {};
  let fTab = 'style';
  for (const [id, label] of [['style', t('스타일')], ['text', t('텍스트')], ['arrange', t('배치')]]) {
    const b = el('button', { type: 'button', role: 'tab', class: 'dx-ftab', 'data-ft': id }, label);
    b.addEventListener('click', () => { fTab = id; updatePanels(); });
    fTabs[id] = b;
    tabsRow.appendChild(b);
  }
  const fEmpty = el('p', { class: 'tm dx-fempty', id: 'dx-fempty' }, t('도형이나 선을 누르면 여기서 서식을 고칠 수 있습니다.'));
  const secStyle = el('div', { class: 'dx-fsec', id: 'dx-sec-style' });
  const secText = el('div', { class: 'dx-fsec', id: 'dx-sec-text' });
  const secArr = el('div', { class: 'dx-fsec', id: 'dx-sec-arrange' });
  fmtPanel.append(tabsRow, fEmpty, secStyle, secText, secArr);

  const btnRow = (...kids) => {
    const d = el('div', { class: 'mm-edit-btns' });
    d.append(...kids);
    return d;
  };
  const row = (label, ...kids) => {
    const r = el('div', { class: 'dx-frow' });
    r.appendChild(el('span', { class: 'dx-flabel' }, label));
    r.append(...kids);
    return r;
  };
  const num = (id, min, max, step = 1) => el('input', { type: 'number', id, class: 'dx-num', min: String(min), max: String(max), step: String(step) });
  const color = (id, label) => el('input', { type: 'color', id, class: 'dx-color', 'aria-label': label });
  const check = (id, label) => {
    const l = el('label', { class: 'dx-check' });
    const c = el('input', { type: 'checkbox', id });
    l.append(c, el('span', {}, label));
    return { l, c };
  };

  // 스타일 탭
  const swRow = el('div', { class: 'dx-swatches', id: 'dx-swatches' });
  for (const [fill, line] of SWATCHES) {
    const b = el('button', { type: 'button', class: 'dx-swatch', 'aria-label': t('색 견본 {color}', { color: fill }), 'data-fill': fill });
    b.style.background = fill;
    b.style.borderColor = line;
    b.addEventListener('click', () => styleOp([['fillColor', fill], ['strokeColor', line]]));
    swRow.appendChild(b);
  }
  const fillOn = check('dx-fill-on', t('채우기'));
  const fillCol = color('dx-fill', t('채우기 색'));
  const lineOn = check('dx-line-on', t('선'));
  const lineCol = color('dx-line', t('선 색'));
  const lineW = num('dx-linew', 1, 8);
  const opac = el('input', { type: 'range', id: 'dx-opacity', min: '10', max: '100', step: '10', 'aria-label': t('투명도') });
  const dashed = check('dx-dashed', t('점선'));
  const arrowOn = check('dx-arrow', t('화살표'));
  const edgeKind = el('select', { id: 'dx-edgekind', 'aria-label': t('연결선 모양') });
  edgeKind.append(el('option', { value: 'straight' }, t('직선')), el('option', { value: 'ortho' }, t('직각')));
  const rowSw = row(t('색 견본'), swRow);
  const rowFill = row('', fillOn.l, fillCol);
  const rowLine = row('', lineOn.l, lineCol, lineW);
  const rowOp = row(t('투명도'), opac);
  const rowDash = row('', dashed.l);
  const rowArrow = row('', arrowOn.l);
  const rowKind = row(t('연결선 모양'), edgeKind);
  secStyle.append(rowSw, rowFill, rowLine, rowOp, rowDash, rowArrow, rowKind);

  // 텍스트 탭
  const input = el('textarea', { class: 'mm-input', id: 'dx-input', rows: '2', 'aria-label': t('도형 글'), spellcheck: 'false', placeholder: t('도형을 누르면 글이 여기 나옵니다') });
  const bOk = el('button', { type: 'button', id: 'dx-ok', class: 'accent' }, t('글 고치기'));
  const selLabel = el('div', { class: 'mm-sel', id: 'dx-sel' }, t('고칠 도형이나 선을 눌러 주세요'));
  const fsize = num('dx-fsize', 6, 48);
  const fcol = color('dx-fcolor', t('글자 색'));
  const bold = check('dx-bold', t('굵게'));
  const alignSel = el('select', { id: 'dx-align', 'aria-label': t('가로 정렬') });
  alignSel.append(el('option', { value: 'left' }, t('왼쪽')), el('option', { value: 'center' }, t('가운데')), el('option', { value: 'right' }, t('오른쪽')));
  secText.append(selLabel, input, btnRow(bOk), row(t('글자 크기'), fsize), row(t('글자 색'), fcol), row('', bold.l), row(t('가로 정렬'), alignSel));

  // 배치 탭
  const gx = num('dx-x', -100000, 100000);
  const gy = num('dx-y', -100000, 100000);
  const gw = num('dx-w', 1, 100000);
  const gh = num('dx-h', 1, 100000);
  const bFront = el('button', { type: 'button', id: 'dx-front' }, t('맨 앞으로'));
  const bBack = el('button', { type: 'button', id: 'dx-back' }, t('맨 뒤로'));
  const bDel = el('button', { type: 'button', id: 'dx-del', class: 'danger-btn' }, t('삭제'));
  secArr.append(row('X', gx), row('Y', gy), row(t('너비'), gw), row(t('높이'), gh), btnRow(bFront, bBack, bDel));

  // ---- 동작 틀: 모든 편집은 사진을 찍고 실행 -> 기록 ----
  function entryFor(before) {
    let after = null;
    return {
      undo() { after = model.snapshot(); restoreSnap(before); },
      redo() { restoreSnap(after); },
    };
  }
  function restoreSnap(snap) {
    const selId = sel && sel.id;
    model.restore(snap);
    if (pageIdx >= model.pages.length) pageIdx = model.pages.length - 1;
    sel = selId ? cur().byId.get(selId) || null : null;
    setSaveEnabled(true);
    setInfo();
    buildPages();
    draw({ keep: 'same' });
    updatePanels();
  }
  // fn() 이 truthy 를 돌려주면 바뀐 것으로 보고 기록한다. 오류(userMessage)는 상태줄에 보인다.
  function op(fn) {
    const before = model.snapshot();
    let r;
    try {
      r = fn();
    } catch (e) {
      say((e && e.userMessage) || t('이 작업을 하지 못했습니다.'), true);
      return false;
    }
    if (!r) return false;
    hist.push(entryFor(before));
    setSaveEnabled(true);
    setInfo();
    draw({ keep: 'same' });
    updatePanels();
    changedRibbon();
    return r;
  }
  function styleOp(pairs) {
    if (!sel) return;
    const c = sel;
    op(() => {
      let any = false;
      for (const [k, v] of pairs) if (model.setStyleKey(cur(), c, k, v)) any = true;
      return any;
    });
  }

  // ---- 그리기 ----
  function addHandles(idx) {
    if (idx < 0 || !layout) return;
    const it = layout.items[idx];
    if (!it || it.kind !== 'vertex') return;
    const r = it.rect;
    const s = 9 / zoom;
    const g = svgEl('g', { 'data-kind': 'handles', 'pointer-events': 'all' });
    g.appendChild(svgEl('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: 'none', stroke: '#1d4ed8', 'stroke-width': 1 / zoom, 'stroke-dasharray': (4 / zoom) + ' ' + (3 / zoom), 'pointer-events': 'none' }));
    for (const h of HANDLES) {
      const cx = h.includes('w') ? r.x : h.includes('e') ? r.x + r.w : r.x + r.w / 2;
      const cy = h.includes('n') ? r.y : h.includes('s') ? r.y + r.h : r.y + r.h / 2;
      const hr = svgEl('rect', { x: cx - s / 2, y: cy - s / 2, width: s, height: s, fill: '#ffffff', stroke: '#1d4ed8', 'stroke-width': 1.5 / zoom, 'data-kind': 'handle' });
      hr.setAttribute('data-h', h);
      hr.style.cursor = h + '-resize';
      g.appendChild(hr);
    }
    svg.appendChild(g);
  }

  function draw({ fit = false, keep = null } = {}) {
    if (disposed) return;
    if (!scroll.clientWidth) {
      needsDraw = true;
      return;
    }
    needsDraw = false;
    layout = layoutPage(cur());
    if (fit || fitPending) {
      fitPending = false;
      const zx = (scroll.clientWidth - 4) / layout.width;
      const zy = (scroll.clientHeight - 4) / layout.height;
      zoom = Math.max(ZMIN, Math.min(1.5, zx, zy));
    }
    const selIdx = sel ? layout.items.findIndex((it) => it.cell === sel) : -1;
    const sx = scroll.scrollLeft;
    const sy = scroll.scrollTop;
    const cx = (sx + scroll.clientWidth / 2) / Math.max(1, svg ? svg.getAttribute('width') : 1);
    const cy = (sy + scroll.clientHeight / 2) / Math.max(1, svg ? svg.getAttribute('height') : 1);
    const prev = svg;
    svg = buildDrawioSvg(layout, { selectedIdx: selIdx, zoom });
    addHandles(selIdx);
    if (prev && prev.parentNode === scroll) scroll.replaceChild(svg, prev);
    else scroll.replaceChildren(svg);
    if (keep === 'center') {
      scroll.scrollLeft = cx * layout.width * zoom - scroll.clientWidth / 2;
      scroll.scrollTop = cy * layout.height * zoom - scroll.clientHeight / 2;
    } else if (keep === 'same') {
      scroll.scrollLeft = sx;
      scroll.scrollTop = sy;
    } else if (fit) {
      scroll.scrollLeft = 0;
      scroll.scrollTop = 0;
    }
    scroll.style.backgroundSize = 10 * zoom + 'px ' + 10 * zoom + 'px';
    scroll.classList.toggle('dx-nogrid', !gridOn);
    const pct = Math.round(zoom * 100);
    zl.textContent = pct + '%';
    if (ZOOMS.includes(pct)) zsel.value = String(pct);
    else { zcustom.textContent = pct + '%'; zsel.value = 'x'; }
    changedRibbon();
  }

  // ---- 패널 갱신 ----
  const fmtVal = (v) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '');
  function updatePanels() {
    const c = sel;
    for (const [id, b] of Object.entries(fTabs)) {
      b.setAttribute('aria-selected', String(id === fTab));
      b.classList.toggle('on', id === fTab);
    }
    fEmpty.hidden = !!c;
    secStyle.hidden = !c || fTab !== 'style';
    secText.hidden = !c || fTab !== 'text';
    secArr.hidden = !c || fTab !== 'arrange';
    tabsRow.hidden = !c;
    const canText = !!c && model.canEditText(c);
    bOk.disabled = !canText;
    input.disabled = !canText;
    selLabel.textContent = !c ? t('고칠 도형이나 선을 눌러 주세요') : t('선택: {text}', { text: c.text.replace(/\s+/g, ' ').slice(0, 40) || (c.edge ? t('(빈 선)') : t('(빈 도형)')) }) + (c.ro ? t(' (서식 있는 글이라 글자는 고칠 수 없음)') : '');
    if (!c) return;
    const st = c.style.map;
    const isEdge = !!c.edge;
    rowSw.hidden = isEdge;
    rowFill.hidden = isEdge;
    rowKind.hidden = !isEdge;
    rowArrow.hidden = !isEdge;
    rowOp.hidden = false;
    fillOn.c.checked = st.get('fillColor') !== 'none';
    fillCol.value = toHex(st.get('fillColor'), '#ffffff');
    fillCol.disabled = !fillOn.c.checked;
    const lineNone = st.get('strokeColor') === 'none';
    lineOn.c.checked = !lineNone;
    lineCol.value = toHex(st.get('strokeColor'), '#000000');
    lineCol.disabled = lineNone;
    lineW.value = fmtVal(Number(st.get('strokeWidth')) || 1);
    opac.value = String(Math.max(10, Math.min(100, Number(st.get('opacity')) || 100)));
    dashed.c.checked = st.get('dashed') === '1';
    arrowOn.c.checked = st.get('endArrow') !== 'none';
    edgeKind.value = /orthogonal|elbow/i.test(st.get('edgeStyle') || '') ? 'ortho' : 'straight';
    fsize.value = fmtVal(Number(st.get('fontSize')) || 12);
    fcol.value = toHex(st.get('fontColor'), '#111827');
    bold.c.checked = ((Number(st.get('fontStyle')) || 0) & 1) === 1;
    alignSel.value = st.get('align') || 'center';
    alignSel.disabled = isEdge;
    const g = c.geom;
    for (const [inp, v] of [[gx, g.x], [gy, g.y], [gw, g.w], [gh, g.h]]) {
      inp.value = fmtVal(v);
      inp.disabled = !c.vertex;
    }
    bFront.disabled = false;
    bBack.disabled = false;
    if (document.activeElement !== input) input.value = c.text;
  }

  // 서식 입력 -> 편집
  fillOn.c.addEventListener('change', () => styleOp([['fillColor', fillOn.c.checked ? toHex(fillCol.value, '#ffffff') : 'none']]));
  fillCol.addEventListener('change', () => styleOp([['fillColor', fillCol.value]]));
  lineOn.c.addEventListener('change', () => styleOp([['strokeColor', lineOn.c.checked ? toHex(lineCol.value, '#000000') : 'none']]));
  lineCol.addEventListener('change', () => styleOp([['strokeColor', lineCol.value]]));
  lineW.addEventListener('change', () => { const v = Math.max(1, Math.min(8, Number(lineW.value) || 1)); styleOp([['strokeWidth', String(v)]]); });
  opac.addEventListener('change', () => styleOp([['opacity', Number(opac.value) >= 100 ? null : opac.value]]));
  dashed.c.addEventListener('change', () => styleOp([['dashed', dashed.c.checked ? '1' : null]]));
  arrowOn.c.addEventListener('change', () => styleOp([['endArrow', arrowOn.c.checked ? 'classic' : 'none']]));
  edgeKind.addEventListener('change', () => styleOp([['edgeStyle', edgeKind.value === 'ortho' ? 'orthogonalEdgeStyle' : null]]));
  fsize.addEventListener('change', () => { const v = Math.max(6, Math.min(48, Math.round(Number(fsize.value) || 12))); styleOp([['fontSize', String(v)]]); });
  fcol.addEventListener('change', () => styleOp([['fontColor', fcol.value]]));
  bold.c.addEventListener('change', () => {
    if (!sel) return;
    const cur0 = Number(sel.style.map.get('fontStyle')) || 0;
    const nv = bold.c.checked ? cur0 | 1 : cur0 & ~1;
    styleOp([['fontStyle', nv ? String(nv) : null]]);
  });
  alignSel.addEventListener('change', () => styleOp([['align', alignSel.value]]));
  const geomField = (key, inp) => inp.addEventListener('change', () => {
    if (!sel || !sel.vertex) return;
    const v = Number(inp.value);
    if (!Number.isFinite(v)) { updatePanels(); return; }
    const c = sel;
    op(() => model.setGeometry(cur(), c, { [key]: v }));
  });
  geomField('x', gx); geomField('y', gy); geomField('w', gw); geomField('h', gh);
  bFront.addEventListener('click', () => reorder('front'));
  bBack.addEventListener('click', () => reorder('back'));
  bDel.addEventListener('click', () => deleteSel());
  function reorder(where) {
    if (!sel) return say(t('먼저 도형이나 선을 눌러 주세요.'), true);
    const c = sel;
    if (!op(() => model.reorder(cur(), c, where))) say(t('이미 그 위치입니다.'));
  }
  function deleteSel() {
    if (!sel) return say(t('먼저 도형이나 선을 눌러 주세요.'), true);
    const c = sel;
    const n = op(() => model.deleteCell(cur(), c));
    if (n) {
      sel = null;
      draw({ keep: 'same' });
      updatePanels();
      say(t('{n}개를 지웠습니다. 실행취소로 되돌릴 수 있습니다.', { n }));
    }
  }

  // ---- 선택, 글 고치기 ----
  function select(c, { redraw = true } = {}) {
    sel = c;
    input.value = c ? c.text : '';
    if (redraw) draw({ keep: 'same' });
    updatePanels();
    changedRibbon();
  }
  function commitText() {
    if (!sel) return say(t('고칠 도형을 먼저 눌러 주세요.'), true);
    const c = sel;
    const v = input.value;
    const r = op(() => model.setText(cur(), c, v));
    if (r) {
      say(t('글을 바꿨습니다.'));
      input.blur();
    } else if (!status.classList.contains('err')) say(t('바뀐 내용이 없습니다.'));
  }
  bOk.addEventListener('click', commitText);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commitText();
    } else if (e.key === 'Escape') input.blur();
  });

  // ---- 확대/축소 ----
  const setZoom = (z) => {
    zoom = Math.max(ZMIN, Math.min(ZMAX, z));
    draw({ keep: 'center' });
  };
  bIn.addEventListener('click', () => setZoom(zoom * 1.25));
  bOut.addEventListener('click', () => setZoom(zoom / 1.25));
  bFit.addEventListener('click', () => draw({ fit: true }));
  zsel.addEventListener('change', () => { if (zsel.value !== 'x') setZoom(Number(zsel.value) / 100); });

  // ---- 페이지 탭 ----
  function buildPages() {
    pagesBar.replaceChildren();
    model.pages.forEach((p, i) => {
      const b = el('button', { type: 'button', role: 'tab', class: 'dx-ptab', 'aria-selected': String(i === pageIdx), 'data-i': String(i) });
      b.textContent = p.name || t('페이지');
      b.title = p.name + ' (' + p.count + ')';
      b.addEventListener('click', () => goPage(i));
      pagesBar.appendChild(b);
    });
    const add = el('button', { type: 'button', id: 'dx-add-page', class: 'dx-ptab dx-padd', 'aria-label': t('페이지 추가'), title: t('페이지 추가') }, '+');
    add.disabled = !model.canAddPage();
    add.addEventListener('click', () => addPage());
    pagesBar.appendChild(add);
  }
  function goPage(i) {
    pageIdx = i;
    sel = null;
    connect = null;
    input.value = '';
    buildPages();
    draw({ fit: true });
    updatePanels();
  }
  function addPage() {
    const before = model.snapshot();
    try {
      model.addPage();
    } catch (e) {
      say((e && e.userMessage) || t('페이지를 더하지 못했습니다.'), true);
      return;
    }
    hist.push(entryFor(before));
    setSaveEnabled(true);
    setInfo();
    goPage(model.pages.length - 1);
    say(t('페이지를 추가했습니다.'));
    changedRibbon();
  }

  // ---- 도형 팔레트 ----
  function previewSvg(sh) {
    const s = svgEl('svg', { width: 40, height: 30, viewBox: '0 0 40 30', 'aria-hidden': 'true' });
    const common = { fill: '#ffffff', stroke: '#374151', 'stroke-width': 1.5 };
    const P = (pts) => svgEl('polygon', { points: pts, ...common });
    if (sh.id === 'ellipse') s.appendChild(svgEl('ellipse', { cx: 20, cy: 15, rx: 17, ry: 11, ...common }));
    else if (sh.id === 'circle') s.appendChild(svgEl('ellipse', { cx: 20, cy: 15, rx: 12, ry: 12, ...common }));
    else if (sh.id === 'diamond') s.appendChild(P('20,3 36,15 20,27 4,15'));
    else if (sh.id === 'triangle') s.appendChild(P('20,3 34,27 6,27'));
    else if (sh.id === 'hexagon') s.appendChild(P('10,4 30,4 37,15 30,26 10,26 3,15'));
    else if (sh.id === 'parallelogram') s.appendChild(P('10,4 37,4 30,26 3,26'));
    else if (sh.id === 'text') s.appendChild(svgEl('text', { x: 20, y: 21, 'text-anchor': 'middle', 'font-size': 16, fill: '#374151', 'font-family': 'sans-serif' }, 'T'));
    else if (sh.id === 'square') s.appendChild(svgEl('rect', { x: 10, y: 4, width: 20, height: 20, ...common }));
    else s.appendChild(svgEl('rect', { x: 4, y: 5, width: 32, height: 20, rx: sh.id === 'rounded' ? 6 : 0, ry: sh.id === 'rounded' ? 6 : 0, ...common }));
    return s;
  }
  function edgePreview(kind) {
    const s = svgEl('svg', { width: 40, height: 30, viewBox: '0 0 40 30', 'aria-hidden': 'true' });
    const d = kind.id === 'ortho' ? 'M4 24 L4 8 L34 8' : 'M4 24 L34 8';
    s.appendChild(svgEl('path', { d, fill: 'none', stroke: '#374151', 'stroke-width': 1.5 }));
    s.appendChild(svgEl('polygon', { points: '36,8 29,5 29,11', fill: '#374151', stroke: '#374151', 'stroke-width': 1 }));
    return s;
  }
  function renderPalette() {
    const q = search.value;
    shapeList.replaceChildren();
    for (const grp of PALETTE) {
      const list = searchShapes(q, grp.shapes);
      if (!list.length) continue;
      shapeList.appendChild(el('div', { class: 'dx-cat' }, t(grp.label)));
      const g = el('div', { class: 'dx-grid' });
      for (const sh of list) {
        const b = el('button', { type: 'button', class: 'dx-shape', draggable: 'true', 'data-shape': sh.id, title: t(sh.label) });
        b.append(previewSvg(sh), el('span', { class: 'dx-shape-label' }, t(sh.label)));
        b.addEventListener('click', () => addShape(sh));
        b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', 'dx-shape:' + sh.id); e.dataTransfer.effectAllowed = 'copy'; });
        g.appendChild(b);
      }
      shapeList.appendChild(g);
    }
    const eq = String(q || '').trim().toLocaleLowerCase();
    const edges = EDGE_KINDS.filter((k) => !eq || t(k.label).toLocaleLowerCase().includes(eq) || t('선').includes(eq));
    if (edges.length) {
      shapeList.appendChild(el('div', { class: 'dx-cat' }, t('선')));
      const g = el('div', { class: 'dx-grid' });
      for (const k of edges) {
        const b = el('button', { type: 'button', class: 'dx-shape', 'data-edge': k.id, title: t(k.label) });
        b.append(edgePreview(k), el('span', { class: 'dx-shape-label' }, t(k.label)));
        b.addEventListener('click', () => startConnect(k));
        g.appendChild(b);
      }
      shapeList.appendChild(g);
    }
    if (!shapeList.children.length) shapeList.appendChild(el('p', { class: 'tm' }, t('맞는 도형이 없습니다.')));
  }
  search.addEventListener('input', renderPalette);

  // 화면 중앙(또는 지정 위치)에 도형 추가. at: { cx, cy } 그림 좌표(없으면 보이는 화면의 가운데)
  function addShape(sh, at) {
    if (!layout) { say(t('화면이 보일 때 추가할 수 있습니다.'), true); return; }
    const z = zoom || 1;
    const gx0 = at ? at.cx : (scroll.scrollLeft + scroll.clientWidth / 2) / z;
    const gy0 = at ? at.cy : (scroll.scrollTop + scroll.clientHeight / 2) / z;
    const x = snap(gx0 - layout.ox - sh.w / 2, gridOn);
    const y = snap(gy0 - layout.oy - sh.h / 2, gridOn);
    const label = sh.text ? t(sh.text) : '';
    const c = op(() => model.addVertex(cur(), { x, y, w: sh.w, h: sh.h, text: label, style: sh.style }));
    if (c) {
      select(c);
      fTab = 'text';
      updatePanels();
      say(t('도형을 추가했습니다. 끌어서 옮기고 손잡이로 크기를 바꾸세요.'));
    }
  }
  function startConnect(kind) {
    connect = { style: kind.style, from: null };
    say(t('연결할 첫 번째 도형을 누르세요.'));
    changedRibbon();
  }
  function onConnectClick(c) {
    if (!connect) return false;
    if (!c.vertex) { say(t('도형을 눌러 주세요.'), true); return true; }
    if (!connect.from) {
      connect.from = c;
      say(t('두 번째 도형을 누르세요.'));
      return true;
    }
    const a = connect.from;
    const st = connect.style;
    connect = null;
    const e = op(() => model.addEdge(cur(), a, c, st));
    if (e) { select(e); say(t('연결선을 추가했습니다.')); }
    changedRibbon();
    return true;
  }
  // 선택한 선의 모양을 바꾸거나(선이 선택돼 있으면), 새 연결선 만들기를 시작한다
  function edgeCommand(kind) {
    if (sel && sel.edge) styleOp([['edgeStyle', kind.id === 'ortho' ? 'orthogonalEdgeStyle' : null]]);
    else startConnect(kind);
  }

  // ---- 캔버스: 선택, 끌기, 크기 ----
  let pressed = false; // 도형을 눌렀고 아직 그림을 다시 그리지 않음(누르는 도중에 그림을 바꾸면 click 이 엉뚱한 곳으로 간다)
  let ignoreClick = false;
  scroll.addEventListener('pointerdown', (e) => {
    if (e.button != null && e.button !== 0) return;
    const h = e.target.closest && e.target.closest('[data-kind="handle"]');
    const g = e.target.closest && e.target.closest('[data-kind="cell"]');
    dragged = false;
    if (h && sel && sel.vertex) {
      drag = { kind: 'resize', handle: h.getAttribute('data-h'), sx: e.clientX, sy: e.clientY, orig: { ...sel.geom }, cell: sel, before: null, moved: false };
      scroll.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (!g || !layout) return;
    const it = layout.items[Number(g.getAttribute('data-id'))];
    if (!it) return;
    if (connect) { onConnectClick(it.cell); e.preventDefault(); return; }
    if (sel !== it.cell) { select(it.cell, { redraw: false }); pressed = true; } else pressed = false;
    if (it.kind === 'vertex') {
      drag = { kind: 'move', sx: e.clientX, sy: e.clientY, orig: { ...it.cell.geom }, cell: it.cell, before: null, moved: false };
      try { scroll.setPointerCapture(e.pointerId); } catch { /* 일부 환경 */ }
      e.preventDefault();
    }
  });
  let raf = 0;
  scroll.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = (e.clientX - drag.sx) / zoom;
    const dy = (e.clientY - drag.sy) / zoom;
    if (!drag.moved && Math.hypot(dx, dy) * zoom < 4) return;
    if (!drag.moved) drag.before = model.snapshot();
    drag.moved = true;
    dragged = true;
    const c = drag.cell;
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!drag) return;
      if (drag.kind === 'move') model.setGeometry(cur(), c, { x: snap(drag.orig.x + dx, gridOn), y: snap(drag.orig.y + dy, gridOn) });
      else model.setGeometry(cur(), c, resizeRect(drag.orig, drag.handle, dx, dy, { snapOn: gridOn }));
      draw({ keep: 'same' });
      updatePanels();
    });
  });
  function endDrag() {
    const wasPressed = pressed;
    pressed = false;
    if (wasPressed || dragged) { ignoreClick = true; setTimeout(() => { ignoreClick = false; }, 60); }
    if (!drag) {
      if (wasPressed) draw({ keep: 'same' });
      return;
    }
    const d = drag;
    drag = null;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (!d.moved && wasPressed) draw({ keep: 'same' });
    if (d.moved) {
      hist.push(entryFor(d.before));
      setSaveEnabled(true);
      draw({ keep: 'same' });
      updatePanels();
      changedRibbon();
    }
  }
  scroll.addEventListener('pointerup', endDrag);
  scroll.addEventListener('pointercancel', endDrag);
  // 빈 곳을 누르면 선택 해제(끌기 직후의 click 은 무시한다)
  scroll.addEventListener('click', (e) => {
    if (ignoreClick) { ignoreClick = false; dragged = false; return; }
    dragged = false;
    if (e.target.closest && (e.target.closest('[data-kind="cell"]') || e.target.closest('[data-kind="handle"]'))) return;
    if (connect) { connect = null; say(t('연결선 만들기를 취소했습니다.')); changedRibbon(); return; }
    if (sel) select(null);
  });
  scroll.addEventListener('dblclick', (e) => {
    const g = e.target.closest && e.target.closest('[data-kind="cell"]');
    if (!g || !sel) return;
    fTab = 'text';
    if (fmtPanel.hidden) { fmtPanel.hidden = false; changedRibbon(); }
    updatePanels();
    input.focus();
    try { input.select(); } catch { /* 일부 환경 */ }
  });
  scroll.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const g = e.target.closest && e.target.closest('[data-kind="cell"]');
      if (g && layout) {
        e.preventDefault();
        const it = layout.items[Number(g.getAttribute('data-id'))];
        if (it) { if (connect) onConnectClick(it.cell); else select(it.cell); }
      }
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
      e.preventDefault();
      deleteSel();
    } else if (e.key === 'Escape' && connect) {
      connect = null;
      say(t('연결선 만들기를 취소했습니다.'));
      changedRibbon();
    }
  });
  // 팔레트에서 끌어 놓기
  scroll.addEventListener('dragover', (e) => { if ((e.dataTransfer.types || []).includes('text/plain')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  scroll.addEventListener('drop', (e) => {
    const txt = e.dataTransfer && e.dataTransfer.getData('text/plain');
    if (!txt || !txt.startsWith('dx-shape:')) return;
    e.preventDefault();
    e.stopPropagation();
    const sh = PALETTE.flatMap((g) => g.shapes).find((s) => s.id === txt.slice(9));
    if (!sh || !svg) return;
    const r = svg.getBoundingClientRect();
    addShape(sh, { cx: (e.clientX - r.left) / zoom, cy: (e.clientY - r.top) / zoom });
  });

  renderPalette();
  buildPages();
  updatePanels();
  draw({ fit: true });
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  const togglePanel = (p) => { p.hidden = !p.hidden; draw({ keep: 'same' }); changedRibbon(); };
  const fsOk = typeof document.fullscreenEnabled !== 'undefined' && document.fullscreenEnabled;
  const toggleFullscreen = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await root.requestFullscreen();
  };
  const addByIds = (id) => { const sh = PALETTE.flatMap((g) => g.shapes).find((s) => s.id === id); if (sh) addShape(sh); };

  return {
    canSave: false,
    dynamicSave: true,
    async getSave() {
      return { bytes: model.save(), mime: DRAWIO_MIME };
    },
    // 23단계 내보내기: 지금 페이지를 선택 표시·손잡이 없이 100% 크기로 다시 만든 SVG 문자열(svgsafe 허용 목록으로 만든 요소를 직렬화)
    exportSvg: () => serializeSvgElement(buildDrawioSvg(layoutPage(cur()), { zoom: 1, selectedIdx: -1 })),
    undo: () => { if (!hist.undo()) say(t('되돌릴 내용이 없습니다.')); changedRibbon(); },
    redo: () => { if (!hist.redo()) say(t('다시 실행할 내용이 없습니다.')); changedRibbon(); },
    canUndo: () => hist.canUndo(),
    canRedo: () => hist.canRedo(),
    // 21단계 리본: 이 편집기에 실제로 있는 명령만
    ribbon: () => [
      { tab: t('홈'), group: t('편집'), items: [
        { label: t('삭제'), icon: '🗑️', run: () => deleteSel(), disabled: () => !sel },
        { label: t('맨 앞으로'), icon: '⬆️', run: () => reorder('front'), disabled: () => !sel },
        { label: t('맨 뒤로'), icon: '⬇️', run: () => reorder('back'), disabled: () => !sel },
      ] },
      { tab: t('홈'), group: t('연결선'), items: EDGE_KINDS.map((k) => ({ label: t(k.label), icon: k.id === 'ortho' ? '⤵' : '↗', run: () => edgeCommand(k), active: () => !!connect && connect.style === k.style })) },
      { tab: t('삽입'), group: t('도형'), items: ['rect', 'rounded', 'ellipse', 'diamond', 'triangle', 'text'].map((id) => {
        const sh = PALETTE[0].shapes.find((s) => s.id === id);
        return { label: t(sh.label), icon: { rect: '▭', rounded: '▢', ellipse: '⬭', diamond: '◇', triangle: '△', text: 'T' }[id], run: () => addByIds(id) };
      }) },
      { tab: t('삽입'), group: t('페이지'), items: [{ label: t('페이지 추가'), icon: '📄', run: () => addPage(), disabled: () => !model.canAddPage() }] },
      { tab: t('보기'), group: t('확대/축소'), items: [
        { label: t('확대'), icon: '🔍', run: () => setZoom(zoom * 1.25) },
        { label: t('축소'), icon: '🔎', run: () => setZoom(zoom / 1.25) },
        { label: t('화면에 맞추기'), icon: '⤢', run: () => draw({ fit: true }) },
      ] },
      { tab: t('보기'), group: t('화면'), items: [
        { label: t('격자'), icon: '▦', run: () => { gridOn = !gridOn; draw({ keep: 'same' }); }, active: () => gridOn },
        { label: t('도형 패널'), icon: '◧', run: () => togglePanel(palette), active: () => !palette.hidden },
        { label: t('서식 패널'), icon: '◨', run: () => togglePanel(fmtPanel), active: () => !fmtPanel.hidden },
        ...(fsOk ? [{ label: t('전체 화면'), icon: '⛶', run: () => toggleFullscreen(), active: () => !!document.fullscreenElement }] : []),
      ] },
    ],
    getState() {
      return { format: 'drawio', count: model.count(), pages: model.pages.length, page: pageIdx, zoom, drawn: !!svg && !needsDraw, openMs, dirty: model.dirty, selected: sel ? sel.text : null, history: hist.size() };
    },
    onShow() {
      if (needsDraw || !svg) {
        draw({ keep: savedScroll ? 'same' : null });
        if (savedScroll) {
          scroll.scrollLeft = savedScroll.x;
          scroll.scrollTop = savedScroll.y;
          savedScroll = null;
        }
      }
    },
    onHide() {
      savedScroll = { x: scroll.scrollLeft, y: scroll.scrollTop };
      scroll.replaceChildren();
      svg = null;
      needsDraw = true;
    },
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
    },
  };
}
