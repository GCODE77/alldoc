// 화이트보드 뷰어 (13단계, 28단계 리본 통일): 도구 팔레트(선택, 펜, 형광펜, 지우개, 도형 8종, 선/화살표/연결선, 글상자, 스티커 메모 8색),
// 여러 개 선택(상자 끌기, Shift/Ctrl 클릭), 정렬/분포/순서/그룹/잠금/복제, 여러 쪽, 템플릿 7종, 확대(Ctrl+휠, 두 손가락), F5 발표.
// 마인드맵·drawio 뷰어와 같은 계약: 보이는 탭에서만 그리고(onShow), 숨기면 SVG 를 비운다(onHide, 편집 상태는 모델에 남음).
// 입력은 pointer events 하나로 마우스·터치·펜을 다룬다. 요소 위에서는 touch-action:none(끌기), 빈 곳에서는 스크롤, 펜/그리기 도구에서는 어디서나 none.
import { t } from '../common/i18n.js';
import { openWhiteboard, WB_MIME, isLive, parseClipboard, canBindText } from './wbmodel.js';
import { HANDLES, MIN_SIZE, boxCenterOf, cornersOf, handlePoint, resizeBox, rotateHandlePoint, rotatedAngle } from './wbxform.js';
import { layoutScene, buildWhiteboardSvg, elBox } from './wbsvg.js';
import { SHAPE_KINDS, STICKY_COLORS, TEMPLATES, makeShape, makeLine, makeText, makeSticky, makeConnector, alignDeltas, distributeDeltas, buildTemplate } from './wbtools.js';
import { svgEl } from '../common/svgsafe.js';
import { serializeSvgElement } from '../export/svgdom.js';
import { formatSize } from '../common/fileio.js';
import { askConfirm, askText } from '../common/ui.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
const ZMIN = 0.05;
const ZMAX = 4;
const DRAG_PX = 5;
const KIND = { rectangle: t('사각형'), ellipse: t('타원'), diamond: t('마름모'), line: t('선'), arrow: t('화살표'), text: t('글'), freedraw: t('손그림'), image: t('그림'), frame: t('틀') };
const DRAW_TOOLS = new Set(['pen', 'highlighter', 'eraser', 'shape', 'line', 'arrow', 'connector', 'text', 'sticky']);

export async function mountWhiteboard(container, { name, bytes, setSaveEnabled, startedAt, ribbonChanged }) {
  const model = openWhiteboard(bytes, name);
  let zoom = 1;
  let sel = new Set(); // 선택한 요소 객체들(그룹, 도형 안 글 포함)
  let layout = null;
  let origin = null;
  let svg = null;
  let needsDraw = true;
  let savedScroll = null;
  let fitPending = true;
  let disposed = false;
  let tool = 'select';
  let toolArg = 'rect'; // shape 의 종류, sticky 의 색
  let gesture = null;
  let present = null;
  const cur = { stroke: '#1971c2', fill: '#d0ebff', width: 2, pen: '#1e1e1e', hl: '#ffd43b' };
  const pointers = new Map(); // 두 손가락 확대용
  let pinch = null;

  const root = el('div', { class: 'mm-root wb-root', id: 'wb-root' });
  const types = model.countByType();
  const info = el('div', { class: 'fileinfo', id: 'wb-info' });
  const setInfo = () => {
    info.textContent = name + ' | ' + t('화이트보드') + ' | ' + t('요소 {n}개', { n: model.countAll() }) + (model.pageCount > 1 ? ' | ' + t('{n}쪽 중 {i}쪽', { n: model.pageCount, i: model.cur + 1 }) : '') + ' | ' + formatSize(bytes.length);
  };
  setInfo();
  root.appendChild(info);
  root.appendChild(el('div', { class: 'notice wb-dup', id: 'wb-note' }, t('도형, 선, 화살표, 글, 손그림, 스티커 메모를 그리고 옮깁니다. 그림, 틀 등 그 밖의 요소는 회색 상자로 보이며 저장해도 그대로입니다. 손그림 느낌과 원본 글꼴은 쓰지 않아 모양이 조금 다를 수 있습니다.')));

  // 리본이 없을 때를 위한 간단한 줄(리본이 있으면 숨김)
  const bar = el('div', { class: 'mm-bar wb-dup', id: 'wb-bar' });
  const bSel = el('button', { type: 'button', id: 'wb-mode-select', 'aria-pressed': 'true' }, t('선택·이동'));
  const bPen = el('button', { type: 'button', id: 'wb-mode-pen', 'aria-pressed': 'false' }, t('펜'));
  const bUndo = el('button', { type: 'button', id: 'wb-undo' }, t('되돌리기'));
  const bOut = el('button', { type: 'button', id: 'wb-zoom-out', 'aria-label': t('축소') }, '−');
  const bIn = el('button', { type: 'button', id: 'wb-zoom-in', 'aria-label': t('확대') }, '+');
  const bFit = el('button', { type: 'button', id: 'wb-fit' }, t('화면에 맞추기'));
  const zl = el('span', { class: 'mm-zl', id: 'wb-zl', role: 'status' }, '100%');
  bar.append(bSel, bPen, bUndo, bOut, zl, bIn, bFit);
  const scroll = el('div', { class: 'mm-scroll wb-scroll', id: 'wb-scroll', tabindex: '0', 'aria-label': t('화이트보드 화면(스크롤로 이동)') });

  const edit = el('div', { class: 'mm-edit', id: 'wb-edit' });
  const selLabel = el('div', { class: 'mm-sel', id: 'wb-sel' }, t('고칠 도형이나 글을 눌러 주세요'));
  const input = el('textarea', { class: 'mm-input', id: 'wb-input', rows: '2', 'aria-label': t('도형 글'), spellcheck: 'false', placeholder: t('글이 있는 도형을 누르면 글이 여기 나옵니다') });
  const row = el('div', { class: 'mm-edit-btns' });
  const bOk = el('button', { type: 'button', id: 'wb-ok', class: 'accent' }, t('글 고치기'));
  const bDel = el('button', { type: 'button', id: 'wb-del' }, t('삭제'));
  row.append(bOk, bDel);
  edit.append(selLabel, input, row);
  const status = el('div', { class: 'xl-status', id: 'wb-status', role: 'status' });
  root.append(bar, scroll, edit, status);
  container.appendChild(root);

  const notify = (light) => { if (ribbonChanged) ribbonChanged(light); };
  const say = (m, err) => {
    status.textContent = m;
    status.classList.toggle('err', !!err);
  };
  const selList = () => [...sel].filter(isLive);
  const first = () => selList()[0] || null;
  // 글자 요소가 도형에 묶였으면 도형을 "대표"로 본다
  const reps = () => selList().filter((e) => !(e.type === 'text' && e.containerId && sel.has(model.byId(e.containerId))));
  const idxSet = () => new Set(selList().map((e) => model.elements.indexOf(e)));
  const setSel = (list) => {
    sel = new Set();
    for (const e of list) for (const x of model.moveSet(e)) sel.add(x);
  };
  const clearSel = () => { sel = new Set(); };

  function updateButtons() {
    sel = new Set(selList());
    const s = first();
    const canText = reps().length === 1 && !!s && model.canEditText(reps()[0]);
    bOk.disabled = !canText;
    input.disabled = !canText;
    bDel.disabled = !sel.size;
    bUndo.disabled = !model.canUndo;
    bSel.setAttribute('aria-pressed', String(tool === 'select'));
    bPen.setAttribute('aria-pressed', String(tool === 'pen'));
    bSel.classList.toggle('accent', tool === 'select');
    bPen.classList.toggle('accent', tool === 'pen');
    scroll.classList.toggle('wb-pen', DRAW_TOOLS.has(tool));
    const r = reps();
    selLabel.textContent = !r.length ? t('고칠 도형이나 글을 눌러 주세요') : r.length > 1 ? t('{n}개 선택', { n: r.length }) : t('선택: {kind}', { kind: KIND[r[0].type] || t('요소({type})', { type: String(r[0].type).slice(0, 20) }) }) + (canText ? ' "' + model.getText(r[0]).replace(/\s+/g, ' ').slice(0, 30) + '"' : t(' (글 없음)'));
    input.value = canText ? model.getText(r[0]) : '';
    zl.textContent = Math.round(zoom * 100) + '%';
  }
  function afterChange() {
    setSaveEnabled(model.dirty);
    setInfo();
  }

  function draw({ fit = false, keep = null, marquee = null } = {}) {
    if (disposed) return;
    if (!scroll.clientWidth) {
      needsDraw = true;
      return;
    }
    needsDraw = false;
    layout = layoutScene(model);
    const prevO = origin;
    if (fit || fitPending || !origin) origin = { x: layout.minX, y: layout.minY };
    else origin = { x: Math.min(origin.x, layout.minX), y: Math.min(origin.y, layout.minY) };
    if (fit || fitPending) {
      fitPending = false;
      const zx = (scroll.clientWidth - 4) / layout.width;
      const zy = (scroll.clientHeight - 4) / layout.height;
      zoom = Math.max(ZMIN, Math.min(1.5, zx, zy));
    }
    const sx = scroll.scrollLeft;
    const sy = scroll.scrollTop;
    const cx = (sx + scroll.clientWidth / 2) / Math.max(1, svg ? Number(svg.getAttribute('width')) : 1);
    const cy = (sy + scroll.clientHeight / 2) / Math.max(1, svg ? Number(svg.getAttribute('height')) : 1);
    const prev = svg;
    svg = buildWhiteboardSvg(model, layout, { zoom, selectedSet: idxSet(), origin, marquee });
    if (prev && prev.parentNode === scroll) scroll.replaceChild(svg, prev);
    else scroll.replaceChildren(svg);
    if (keep === 'center') {
      scroll.scrollLeft = cx * Number(svg.getAttribute('width')) - scroll.clientWidth / 2;
      scroll.scrollTop = cy * Number(svg.getAttribute('height')) - scroll.clientHeight / 2;
    } else if (keep === 'same') {
      scroll.scrollLeft = sx + (prevO ? (prevO.x - origin.x) * zoom : 0);
      scroll.scrollTop = sy + (prevO ? (prevO.y - origin.y) * zoom : 0);
    } else if (fit) {
      scroll.scrollLeft = 0;
      scroll.scrollTop = 0;
    }
    zl.textContent = Math.round(zoom * 100) + '%';
    addHandles();
  }
  // 29단계: 선택 틀의 크기 조절 손잡이 8개와 회전 손잡이(선택 도구일 때, 잠긴 요소가 없을 때)
  const CURSORS = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };
  function addHandles() {
    if (!svg || tool !== 'select' || present || !sel.size) return;
    const fr = model.selectionFrame(selList());
    if (!fr) return;
    const z = zoom;
    const sz = 10 / z;
    const g = svgEl('g', { 'data-kind': 'handles' });
    g.appendChild(svgEl('polygon', { points: cornersOf(fr.box, fr.angle).map((c) => c[0] + ',' + c[1]).join(' '), fill: 'none', stroke: '#1d4ed8', 'stroke-width': 1.5 / z, 'pointer-events': 'none' }));
    const deg = (fr.angle * 180) / Math.PI;
    const flatW = fr.box.w < 1;
    const flatH = fr.box.h < 1;
    for (const h of HANDLES) {
      if ((flatW && /[ew]/.test(h)) || (flatH && /[ns]/.test(h))) continue;
      const p = handlePoint(fr.box, fr.angle, h);
      const r = svgEl('rect', { x: p.x - sz / 2, y: p.y - sz / 2, width: sz, height: sz, fill: '#ffffff', stroke: '#1d4ed8', 'stroke-width': 1.5 / z, 'data-handle': h, 'pointer-events': 'all', role: 'button', 'aria-label': t('크기 조절 손잡이') });
      if (deg) r.setAttribute('transform', 'rotate(' + deg + ' ' + p.x + ' ' + p.y + ')');
      r.style.cursor = CURSORS[h];
      r.style.touchAction = 'none';
      g.appendChild(r);
    }
    const tp = handlePoint(fr.box, fr.angle, 'n');
    const rp = rotateHandlePoint(fr.box, fr.angle, 26 / z);
    g.appendChild(svgEl('line', { x1: tp.x, y1: tp.y, x2: rp.x, y2: rp.y, stroke: '#1d4ed8', 'stroke-width': 1.5 / z, 'pointer-events': 'none' }));
    const rc = svgEl('circle', { cx: rp.x, cy: rp.y, r: sz * 0.6, fill: '#ffffff', stroke: '#1d4ed8', 'stroke-width': 1.5 / z, 'data-handle': 'rot', 'pointer-events': 'all', role: 'button', 'aria-label': t('회전 손잡이') });
    rc.style.cursor = 'grab';
    rc.style.touchAction = 'none';
    g.appendChild(rc);
    svg.appendChild(g);
  }
  // 바뀐 뒤 공통 마무리
  function changed(msg, { fit = false } = {}) {
    afterChange();
    draw({ keep: 'same', fit });
    updateButtons();
    notify(true);
    if (msg) say(msg);
  }

  const setZoom = (z, around) => {
    const old = zoom;
    zoom = Math.max(ZMIN, Math.min(ZMAX, z));
    if (around && svg) {
      // 가리킨 점이 제자리에 있게 한다
      const r = scroll.getBoundingClientRect();
      const px = around.x - r.left;
      const py = around.y - r.top;
      const fx = (scroll.scrollLeft + px) / old;
      const fy = (scroll.scrollTop + py) / old;
      draw({ keep: null });
      scroll.scrollLeft = fx * zoom - px;
      scroll.scrollTop = fy * zoom - py;
    } else draw({ keep: 'center' });
    notify(true);
  };
  bIn.addEventListener('click', () => setZoom(zoom * 1.25));
  bOut.addEventListener('click', () => setZoom(zoom / 1.25));
  bFit.addEventListener('click', () => { draw({ fit: true }); notify(true); });

  const TOOL_HINT = {
    pen: t('펜: 화면을 손가락이나 마우스로 그으면 선이 추가됩니다.'),
    highlighter: t('형광펜: 그은 자리가 반투명하게 칠해집니다.'),
    eraser: t('지우개: 지울 선이나 도형 위를 지나가세요. 한 번에 되돌릴 수 있습니다.'),
    shape: t('도형: 끌어서 크기를 정하세요(그냥 누르면 기본 크기).'),
    line: t('선: 끌어서 그으세요.'),
    arrow: t('화살표: 끌어서 그으세요.'),
    connector: t('연결선: 한 도형에서 다른 도형으로 끌어 잇습니다. 도형을 옮기면 끝이 따라옵니다.'),
    text: t('글상자: 놓을 자리를 누르세요.'),
    sticky: t('스티커 메모: 놓을 자리를 누르세요.'),
  };
  function setTool(m, arg) {
    tool = m;
    if (arg) toolArg = arg;
    if (m !== 'select') clearSel();
    draw({ keep: 'same' });
    updateButtons();
    notify(true);
    say(TOOL_HINT[m] || '');
  }
  bSel.addEventListener('click', () => setTool('select'));
  bPen.addEventListener('click', () => setTool('pen'));

  // 쪽 추가/삭제/이름 바꾸기도 일어난 순서대로 되돌린다(model.undoAny)
  function pageChanged(msg) {
    clearSel();
    fitPending = true;
    origin = null;
    afterChange();
    draw({ fit: true });
    updateButtons();
    notify(false);
    say(msg);
  }
  function doUndo() {
    const r = model.undoAny();
    if (!r) return say(t('되돌릴 내용이 없습니다.'));
    clearSel();
    if (r === 'page') pageChanged(t('쪽 변경을 되돌렸습니다.'));
    else changed(t('되돌렸습니다.'));
  }
  function doRedo() {
    const r = model.redoAny();
    if (!r) return say(t('다시 실행할 내용이 없습니다.'));
    clearSel();
    if (r === 'page') pageChanged(t('쪽 변경을 다시 실행했습니다.'));
    else changed(t('다시 실행했습니다.'));
  }
  bUndo.addEventListener('click', doUndo);

  // ---- 포인터(마우스·터치·펜) ----
  const toScene = (cx, cy) => {
    const r = svg.getBoundingClientRect();
    return [origin.x + (cx - r.left) / zoom, origin.y + (cy - r.top) / zoom];
  };
  function nodesFor(list) {
    const targets = new Set();
    for (const e of model.moveSetMany(list)) {
      const it = layout.items.find((i) => i.el === e);
      if (it) targets.add(String(it.target));
    }
    return [...svg.querySelectorAll('[data-kind="el"]')].filter((g) => targets.has(g.getAttribute('data-id'))).concat([...svg.querySelectorAll('[data-kind="selection"], [data-kind="handles"]')]);
  }
  const elAt = (target) => {
    const g = target && target.closest ? target.closest('[data-kind="el"]') : null;
    return g ? model.elements[Number(g.getAttribute('data-id'))] || null : null;
  };
  const preview = (n) => { svg.appendChild(n); return n; };

  scroll.addEventListener('pointerdown', (e) => {
    if (!svg || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (e.pointerType === 'touch') {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        // 두 손가락: 하던 동작을 취소하고 확대 시작
        if (gesture) cancelGesture();
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom };
        return;
      }
    }
    if (!e.isPrimary || gesture || pinch) return;
    const p = toScene(e.clientX, e.clientY);
    const hit = elAt(e.target);
    const base = { id: e.pointerId, sx: e.clientX, sy: e.clientY, p0: p, pt: e.pointerType };
    const hh = tool === 'select' && e.target && e.target.closest ? e.target.closest('[data-handle]') : null;
    if (hh) {
      const fr = model.selectionFrame(selList());
      if (fr) {
        const id = hh.getAttribute('data-handle');
        const pv = preview(svgEl('polygon', { points: cornersOf(fr.box, fr.angle).map((c) => c[0] + ',' + c[1]).join(' '), fill: 'rgba(29,78,216,0.06)', stroke: '#1d4ed8', 'stroke-width': 1.5 / zoom, 'stroke-dasharray': '6 4', 'pointer-events': 'none' }));
        gesture = id === 'rot' ? { ...base, kind: 'rotate', fr, center: boxCenterOf(fr.box), pv, ang: fr.angle } : { ...base, kind: 'resize', fr, handle: id, pv, nb: fr.box };
        e.preventDefault();
      }
    } else if (tool === 'pen' || tool === 'highlighter') {
      const hl = tool === 'highlighter';
      const path = preview(svgEl('path', { d: 'M' + p[0] + ' ' + p[1], fill: 'none', stroke: hl ? cur.hl : cur.pen, 'stroke-width': hl ? 14 : cur.width, 'stroke-opacity': hl ? 0.4 : 1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'pointer-events': 'none' }));
      gesture = { ...base, kind: 'pen', hl, pts: [p], path };
      e.preventDefault();
    } else if (tool === 'eraser') {
      gesture = { ...base, kind: 'erase', hits: new Set(), nodes: [] };
      eraseAt(gesture, e.clientX, e.clientY);
      e.preventDefault();
    } else if (tool === 'shape' || tool === 'line' || tool === 'arrow' || tool === 'connector') {
      let pv;
      if (tool === 'shape') pv = preview(svgEl('rect', { x: p[0], y: p[1], width: 0, height: 0, fill: 'none', stroke: '#1d4ed8', 'stroke-dasharray': '6 4', 'pointer-events': 'none' }));
      else pv = preview(svgEl('line', { x1: p[0], y1: p[1], x2: p[0], y2: p[1], stroke: '#1d4ed8', 'stroke-width': 2, 'stroke-dasharray': '6 4', 'pointer-events': 'none' }));
      gesture = { ...base, kind: 'make', pv, src: tool === 'connector' ? hit : null };
      e.preventDefault();
    } else if (tool === 'text' || tool === 'sticky') {
      gesture = { ...base, kind: 'place' };
      e.preventDefault();
    } else {
      const multi = e.shiftKey || e.ctrlKey || e.metaKey;
      if (hit) {
        if (multi) {
          const set = model.moveSet(hit);
          if (sel.has(hit)) for (const x of set) sel.delete(x);
          else for (const x of set) sel.add(x);
          draw({ keep: 'same' });
          updateButtons();
          notify(true);
          gesture = { ...base, kind: 'noop' };
        } else {
          if (!sel.has(hit)) { setSel([hit]); draw({ keep: 'same' }); updateButtons(); notify(true); }
          gesture = { ...base, kind: 'maybe-move', hit, moving: false, nodes: [] };
        }
      } else if (e.pointerType === 'touch') gesture = { ...base, kind: 'bg' };
      else gesture = { ...base, kind: 'marquee', add: multi, rect: null };
    }
    try {
      scroll.setPointerCapture(e.pointerId);
    } catch {
      /* 합성 이벤트 등 */
    }
  });
  function eraseAt(g, cx, cy) {
    const node = document.elementFromPoint(cx, cy);
    const gg = node && node.closest ? node.closest('[data-kind="el"]') : null;
    if (!gg || gg.style.display === 'none') return;
    const target = model.elements[Number(gg.getAttribute('data-id'))];
    if (!target || target.locked === true) return;
    for (const x of model.moveSet(target)) g.hits.add(x);
    const ids = new Set([gg.getAttribute('data-id')]);
    for (const n of svg.querySelectorAll('[data-kind="el"]')) if (ids.has(n.getAttribute('data-id'))) { n.style.display = 'none'; g.nodes.push(n); }
  }
  scroll.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.d > 0 && Math.abs(d - pinch.d) > 6) {
        setZoom(pinch.z * (d / pinch.d), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        pinch.d = d;
        pinch.z = zoom;
      }
      e.preventDefault();
      return;
    }
    if (!gesture || e.pointerId !== gesture.id) return;
    const g = gesture;
    if (g.kind === 'pen') {
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const ev of evs.length ? evs : [e]) {
        const p = toScene(ev.clientX, ev.clientY);
        g.pts.push(p);
        g.path.setAttribute('d', g.path.getAttribute('d') + ' L' + Math.round(p[0] * 10) / 10 + ' ' + Math.round(p[1] * 10) / 10);
      }
      e.preventDefault();
    } else if (g.kind === 'erase') {
      eraseAt(g, e.clientX, e.clientY);
      e.preventDefault();
    } else if (g.kind === 'make') {
      const p = toScene(e.clientX, e.clientY);
      if (g.pv.tagName === 'rect') {
        g.pv.setAttribute('x', Math.min(g.p0[0], p[0]));
        g.pv.setAttribute('y', Math.min(g.p0[1], p[1]));
        g.pv.setAttribute('width', Math.abs(p[0] - g.p0[0]));
        g.pv.setAttribute('height', Math.abs(p[1] - g.p0[1]));
      } else {
        g.pv.setAttribute('x2', p[0]);
        g.pv.setAttribute('y2', p[1]);
      }
      e.preventDefault();
    } else if (g.kind === 'marquee') {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (!g.rect && Math.hypot(dx, dy) < DRAG_PX) return;
      const p = toScene(e.clientX, e.clientY);
      g.rect = { x: Math.min(g.p0[0], p[0]), y: Math.min(g.p0[1], p[1]), w: Math.abs(p[0] - g.p0[0]), h: Math.abs(p[1] - g.p0[1]) };
      let m = svg.querySelector('[data-kind="marquee"]');
      if (!m) m = preview(svgEl('rect', { fill: 'rgba(29,78,216,0.08)', stroke: '#1d4ed8', 'stroke-width': 1, 'pointer-events': 'none', 'data-kind': 'marquee' }));
      m.setAttribute('x', g.rect.x);
      m.setAttribute('y', g.rect.y);
      m.setAttribute('width', g.rect.w);
      m.setAttribute('height', g.rect.h);
      e.preventDefault();
    } else if (g.kind === 'resize') {
      const p = toScene(e.clientX, e.clientY);
      g.nb = resizeBox(g.fr.box, g.fr.angle, g.handle, p[0] - g.p0[0], p[1] - g.p0[1], { keep: e.shiftKey });
      g.pv.setAttribute('points', cornersOf(g.nb, g.fr.angle).map((c) => c[0] + ',' + c[1]).join(' '));
      e.preventDefault();
    } else if (g.kind === 'rotate') {
      const p = toScene(e.clientX, e.clientY);
      g.ang = rotatedAngle(g.center, g.fr.angle, { x: g.p0[0], y: g.p0[1] }, { x: p[0], y: p[1] }, e.shiftKey);
      g.pv.setAttribute('points', cornersOf(g.fr.box, g.ang).map((c) => c[0] + ',' + c[1]).join(' '));
      e.preventDefault();
    } else if (g.kind === 'maybe-move') {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (!g.moving && Math.hypot(dx, dy) < DRAG_PX) return;
      if (!g.moving) {
        g.moving = true;
        g.nodes = nodesFor(selList());
      }
      for (const n of g.nodes) n.setAttribute('transform', 'translate(' + dx / zoom + ' ' + dy / zoom + ')');
      e.preventDefault();
    }
  });
  function cancelGesture() {
    const g = gesture;
    gesture = null;
    if (!g) return;
    if (g.path) g.path.remove();
    if (g.pv) g.pv.remove();
    if (g.kind === 'erase') for (const n of g.nodes) n.style.display = '';
    if (g.kind === 'maybe-move') for (const n of g.nodes) n.removeAttribute('transform');
    const m = svg && svg.querySelector('[data-kind="marquee"]');
    if (m) m.remove();
  }
  async function endGesture(e, cancel) {
    pointers.delete(e.pointerId);
    if (pinch) {
      if (pointers.size < 2) pinch = null;
      return;
    }
    if (!gesture || e.pointerId !== gesture.id) return;
    const g = gesture;
    if (cancel) {
      cancelGesture();
      return;
    }
    gesture = null;
    try {
      scroll.releasePointerCapture(e.pointerId);
    } catch {
      /* 무시 */
    }
    const p = toScene(e.clientX, e.clientY);
    if (g.kind === 'pen') {
      g.path.remove();
      const made = g.hl ? model.addStroke(g.pts, { color: cur.hl, width: 14, opacity: 40 }) : model.addStroke(g.pts, { color: cur.pen, width: cur.width });
      if (made) changed(g.hl ? t('형광펜 선을 추가했습니다.') : t('선을 추가했습니다.'));
    } else if (g.kind === 'erase') {
      for (const n of g.nodes) n.style.display = '';
      if (g.hits.size && model.removeMany([...g.hits])) changed(t('{n}개를 지웠습니다.', { n: [...g.hits].filter((x) => !(x.type === 'text' && x.containerId)).length }));
    } else if (g.kind === 'make') {
      g.pv.remove();
      const dragged = Math.hypot(e.clientX - g.sx, e.clientY - g.sy) >= DRAG_PX;
      let made = [];
      if (tool === 'shape') {
        let [x, y, w, h] = [Math.min(g.p0[0], p[0]), Math.min(g.p0[1], p[1]), Math.abs(p[0] - g.p0[0]), Math.abs(p[1] - g.p0[1])];
        if (!dragged || w < 12 || h < 12) { w = 140; h = 90; x = g.p0[0] - w / 2; y = g.p0[1] - h / 2; }
        made = [makeShape(toolArg, x, y, w, h, { stroke: cur.stroke, fill: cur.fill, width: cur.width })];
      } else if (!dragged) {
        return say(t('끌어서 그어 주세요.'));
      } else if (tool === 'connector') {
        const dst = elAt(document.elementFromPoint(e.clientX, e.clientY));
        const a = g.src && g.src.type !== 'text' && g.src.type !== 'arrow' ? g.src : null;
        const b = dst && dst.type !== 'text' && dst.type !== 'arrow' ? dst : null;
        if (a && b && a !== b) {
          try {
            model.batch(() => {
              model._touch(a);
              model._touch(b);
              const c = makeConnector(a, b, { stroke: cur.stroke === '#1971c2' ? '#495057' : cur.stroke, width: cur.width });
              made = [c];
              model.add(c);
            });
          } catch (err) {
            return say((err && err.userMessage) || t('연결선을 만들지 못했습니다.'), true);
          }
          made = [];
          setTool('select');
          changed(t('연결선을 만들었습니다. 도형을 옮기면 끝이 따라옵니다.'));
          return;
        }
        made = [makeLine(g.p0[0], g.p0[1], p[0], p[1], { stroke: cur.stroke, width: cur.width }, true)];
        say(t('두 도형 위에서 끌면 도형에 붙는 연결선이 됩니다. 이번에는 화살표로 그렸습니다.'));
      } else made = [makeLine(g.p0[0], g.p0[1], p[0], p[1], { stroke: cur.stroke, width: cur.width }, tool === 'arrow')];
      if (made.length) {
        try {
          model.addMany(made);
        } catch (err) {
          return say((err && err.userMessage) || t('추가하지 못했습니다.'), true);
        }
        tool = 'select';
        setSel(made);
        changed(t('추가했습니다.'));
      }
    } else if (g.kind === 'resize') {
      g.pv.remove();
      if (g.nb && g.nb.w >= MIN_SIZE - 1e-9 && model.resizeSelection(selList(), g.fr.box, g.nb)) changed(t('크기를 바꿨습니다.'));
    } else if (g.kind === 'rotate') {
      g.pv.remove();
      if (model.rotateSelection(selList(), g.ang - g.fr.angle, g.center)) changed(t('돌렸습니다.'));
    } else if (g.kind === 'place') {
      const isSticky = tool === 'sticky';
      const txt = await askText(isSticky ? t('스티커 메모') : t('글상자'), { initial: '', hint: isSticky ? t('메모에 적을 내용') : t('상자에 넣을 글'), okLabel: t('넣기') });
      if (txt == null || disposed) return;
      const s = String(txt).trim();
      if (!s) return;
      let made;
      if (isSticky) made = makeSticky(g.p0[0] - 80, g.p0[1] - 60, toolArg, s);
      else made = [makeText(g.p0[0], g.p0[1], s, { fontSize: 22, stroke: cur.pen })];
      model.addMany(made);
      tool = 'select';
      setSel(made);
      changed(t('추가했습니다.'));
    } else if (g.kind === 'maybe-move') {
      if (g.moving) {
        const dx = (e.clientX - g.sx) / zoom;
        const dy = (e.clientY - g.sy) / zoom;
        if (model.moveMany(selList(), dx, dy)) changed(t('옮겼습니다.'));
        else {
          for (const n of g.nodes) n.removeAttribute('transform');
          if (selList().some((x) => x.locked === true)) say(t('잠긴 요소는 옮길 수 없습니다.'), true);
        }
      } else {
        updateButtons();
        notify(true);
      }
    } else if (g.kind === 'marquee') {
      const m = svg.querySelector('[data-kind="marquee"]');
      if (m) m.remove();
      if (g.rect) {
        const r = g.rect;
        const hits = layout.items.filter((i) => !(i.el.type === 'text' && i.target !== i.idx) && i.box.x < r.x + r.w && i.box.x + i.box.w > r.x && i.box.y < r.y + r.h && i.box.y + i.box.h > r.y).map((i) => i.el);
        if (!g.add) clearSel();
        for (const h of hits) for (const x of model.moveSet(h)) sel.add(x);
      } else if (!g.add) clearSel();
      draw({ keep: 'same' });
      updateButtons();
      notify(true);
    } else if (g.kind === 'bg') {
      if (sel.size) {
        clearSel();
        draw({ keep: 'same' });
        updateButtons();
        notify(true);
      }
    }
  }
  scroll.addEventListener('pointerup', (e) => { endGesture(e, false); });
  scroll.addEventListener('pointercancel', (e) => { endGesture(e, true); });
  scroll.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey) || !svg) return;
    e.preventDefault();
    setZoom(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), { x: e.clientX, y: e.clientY });
  }, { passive: false });

  // 글 고치기/넣기(더블클릭, 글 고치기 버튼)
  async function editTextOf(target) {
    if (!target || target.locked === true) return;
    const has = model.canEditText(target);
    if (!has && !canBindText(target)) return say(t('이 요소에는 글을 넣을 수 없습니다. 글상자를 따로 놓아 주세요.'));
    const txt = await askText(t('글 고치기'), { initial: has ? model.getText(target) : '', hint: t('도형 안에 들어갈 글'), okLabel: t('확인') });
    if (txt == null || disposed) return;
    try {
      if (has) {
        if (!model.setText(target, txt)) return say(t('바뀐 내용이 없습니다.'));
      } else if (!model.addBoundText(target, txt)) return say(t('바뀐 내용이 없습니다.'));
    } catch (err) {
      return say((err && err.userMessage) || t('이 요소를 고치지 못했습니다.'), true);
    }
    changed(t('글을 바꿨습니다.'));
  }
  scroll.addEventListener('dblclick', (e) => {
    if (tool !== 'select') return;
    const hit = elAt(e.target);
    if (hit) { const c = hit.type === 'text' && hit.containerId ? model.byId(hit.containerId) || hit : hit; editTextOf(c); }
  });
  scroll.addEventListener('keydown', onKey);
  function onKey(e) {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') { if (tool !== 'select') setTool('select'); else if (sel.size) { clearSel(); draw({ keep: 'same' }); updateButtons(); notify(true); } }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSel(); }
    else if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
    else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); doRedo(); }
    else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); setSel(model.live().filter((x) => !(x.type === 'text' && x.containerId))); draw({ keep: 'same' }); updateButtons(); notify(true); }
    else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
    else if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); if (e.shiftKey) ungroup(); else group(); }
    else if (e.key === 'F5') { e.preventDefault(); startPresent(); }
    else if (e.altKey && e.key.startsWith('Arrow') && sel.size) {
      e.preventDefault();
      const k = e.shiftKey ? 1 : 10;
      keyResize(e.key === 'ArrowRight' ? k : e.key === 'ArrowLeft' ? -k : 0, e.key === 'ArrowDown' ? k : e.key === 'ArrowUp' ? -k : 0);
    }
    else if (e.altKey && (e.key === '[' || e.key === ']') && sel.size) { e.preventDefault(); rotateBy(e.key === ']' ? 15 : -15); }
    else if (e.key.startsWith('Arrow') && sel.size) {
      e.preventDefault();
      const k = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -k : e.key === 'ArrowRight' ? k : 0;
      const dy = e.key === 'ArrowUp' ? -k : e.key === 'ArrowDown' ? k : 0;
      if (model.moveMany(selList(), dx, dy)) changed('');
    }
  }
  const onWinKey = (e) => { if (e.key === 'F5' && root.offsetParent !== null && !present) { e.preventDefault(); startPresent(); } };
  window.addEventListener('keydown', onWinKey);

  function commit() {
    const r = reps();
    if (r.length !== 1) return say(t('고칠 도형이나 글을 먼저 눌러 주세요.'), true);
    let ch;
    try {
      ch = model.setText(r[0], input.value);
    } catch (err) {
      return say((err && err.userMessage) || t('이 요소를 고치지 못했습니다.'), true);
    }
    if (!ch) return say(t('바뀐 내용이 없습니다.'));
    changed(t('글을 바꿨습니다.'));
    input.blur();
  }
  bOk.addEventListener('click', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') input.blur();
  });
  bDel.addEventListener('click', () => removeSel());

  // ---- 편집 동작 ----
  function removeSel() {
    const list = reps();
    if (!list.length) return say(t('지울 요소를 먼저 눌러 주세요.'), true);
    const n = list.length;
    if (model.removeMany(selList())) {
      clearSel();
      changed(t('{n}개를 지웠습니다. 되돌리기(Ctrl+Z)로 복구할 수 있습니다.', { n }));
    } else say(t('잠긴 요소는 지울 수 없습니다.'), true);
  }
  function unitsOf(list) {
    // 그룹은 한 덩어리로 본다
    const map = new Map();
    for (const e of model.moveSetMany(list)) {
      if (e.type === 'text' && e.containerId) continue;
      const k = Array.isArray(e.groupIds) && e.groupIds.length ? 'g' + e.groupIds[e.groupIds.length - 1] : e.id;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(e);
    }
    return [...map.values()].map((els) => {
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const e of els) { const b = elBox(e); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
      return { els, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
    });
  }
  function align(how) {
    const us = unitsOf(selList());
    if (us.length < 2) return say(t('두 개 이상 선택해 주세요.'), true);
    const d = alignDeltas(us.map((u) => u.box), how);
    let n = 0;
    model.batch(() => { us.forEach((u, i) => { if (model.moveMany(u.els, d[i][0], d[i][1])) n++; }); });
    changed(n ? t('맞췄습니다.') : t('이미 맞춰져 있습니다.'));
  }
  function distribute(axis) {
    const us = unitsOf(selList());
    if (us.length < 3) return say(t('세 개 이상 선택해 주세요.'), true);
    const d = distributeDeltas(us.map((u) => u.box), axis);
    let n = 0;
    model.batch(() => { us.forEach((u, i) => { if ((d[i][0] || d[i][1]) && model.moveMany(u.els, d[i][0], d[i][1])) n++; }); });
    changed(n ? t('같은 간격으로 늘어놓았습니다.') : t('이미 같은 간격입니다.'));
  }
  function order(how) {
    if (!sel.size) return say(t('먼저 요소를 선택해 주세요.'), true);
    changed(model.reorder(selList(), how) ? t('순서를 바꿨습니다.') : t('더 옮길 수 없습니다.'));
  }
  function group() {
    const g = model.group(selList());
    if (!g) return say(t('서로 다른 요소를 두 개 이상 선택해 주세요.'), true);
    setSel(selList());
    changed(t('묶었습니다.'));
  }
  function ungroup() {
    if (!model.ungroup(selList())) return say(t('묶인 요소가 아닙니다.'), true);
    changed(t('묶음을 풀었습니다.'));
  }
  function lock(on) {
    if (!sel.size) return say(t('먼저 요소를 선택해 주세요.'), true);
    changed(model.setLocked(selList(), on) ? (on ? t('잠갔습니다. 잠긴 요소는 옮기거나 고칠 수 없습니다.') : t('잠금을 풀었습니다.')) : t('바뀐 것이 없습니다.'));
  }
  function duplicate() {
    if (!sel.size) return say(t('먼저 요소를 선택해 주세요.'), true);
    let made;
    try {
      made = model.duplicate(selList());
    } catch (err) {
      return say((err && err.userMessage) || t('복제하지 못했습니다.'), true);
    }
    setSel(made);
    changed(t('복제했습니다.'));
  }
  function style(patch) {
    // 선택이 있으면 선택에, 없으면 새로 그릴 것의 기본값에
    if (!sel.size) {
      if ('strokeColor' in patch) { if (tool === 'highlighter') cur.hl = patch.strokeColor; else if (tool === 'pen' || tool === 'text') cur.pen = patch.strokeColor; else cur.stroke = patch.strokeColor; }
      if ('backgroundColor' in patch) cur.fill = patch.backgroundColor;
      if ('strokeWidth' in patch) cur.width = patch.strokeWidth;
      notify(true);
      return;
    }
    let ch;
    try {
      ch = model.setStyle(selList(), patch);
    } catch (err) {
      return say((err && err.userMessage) || t('서식을 바꾸지 못했습니다.'), true);
    }
    if (ch) changed('');
    else say(sel.size && selList().every((x) => x.locked === true) ? t('잠긴 요소는 고칠 수 없습니다.') : t('바뀐 것이 없습니다.'));
  }

  // ---- 29단계: 키보드·리본으로 크기 조절/회전, 복사·붙여넣기 ----
  function keyResize(dw, dh) {
    const fr = model.selectionFrame(selList());
    if (!fr) return say(t('잠긴 요소는 고칠 수 없습니다.'), true);
    const nb = { x: fr.box.x, y: fr.box.y, w: Math.max(MIN_SIZE, fr.box.w + dw), h: Math.max(MIN_SIZE, fr.box.h + dh) };
    if (fr.box.w < 1) nb.w = fr.box.w;
    if (fr.box.h < 1) nb.h = fr.box.h;
    if (model.resizeSelection(selList(), fr.box, nb)) changed('');
  }
  function rotateBy(deg) {
    if (!sel.size) return say(t('먼저 요소를 선택해 주세요.'), true);
    const fr = model.selectionFrame(selList());
    if (!fr) return say(t('잠긴 요소는 고칠 수 없습니다.'), true);
    if (model.rotateSelection(selList(), (deg * Math.PI) / 180, boxCenterOf(fr.box))) changed(t('돌렸습니다.'));
  }
  function resetRotation() {
    const fr = model.selectionFrame(selList());
    if (!fr) return say(t('먼저 요소를 선택해 주세요.'), true);
    if (fr.angle === 0 || fr.els.length !== 1) return say(t('바뀐 것이 없습니다.'));
    if (model.rotateSelection(selList(), -fr.angle, boxCenterOf(fr.box))) changed(t('돌렸습니다.'));
  }
  let clipText = ''; // 앱 안 클립보드(시스템 클립보드를 못 읽을 때 대신 쓴다)
  let pasteN = 1;
  function doCopy(cut, ev) {
    const list = selList();
    if (!list.length) return say(t('먼저 요소를 선택해 주세요.'), true);
    const json = model.clipboardJson(list);
    if (!json) return;
    clipText = json;
    pasteN = cut ? 0 : 1;
    if (ev && ev.clipboardData) {
      ev.clipboardData.setData('text/plain', json);
      ev.preventDefault();
    } else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(json).catch(() => {});
    if (cut) {
      if (model.removeMany(list)) {
        clearSel();
        changed(t('잘라냈습니다. 붙여넣기(Ctrl+V)로 다시 놓을 수 있습니다.'));
      } else say(t('잠긴 요소는 지울 수 없습니다.'), true);
    } else say(t('복사했습니다. 붙여넣기(Ctrl+V)로 놓을 수 있습니다.'));
  }
  async function doPaste(ev) {
    let text = '';
    if (ev && ev.clipboardData) {
      text = ev.clipboardData.getData('text/plain');
      ev.preventDefault();
    } else if (navigator.clipboard && navigator.clipboard.readText) {
      try {
        text = await navigator.clipboard.readText();
      } catch {
        text = '';
      }
    }
    if (disposed) return;
    let parsed = parseClipboard(text);
    if (!parsed && !String(text || '').trim()) parsed = parseClipboard(clipText);
    if (!parsed) return say(t('붙여넣을 수 있는 화이트보드 내용이 아닙니다.'), true);
    let made;
    try {
      made = model.pasteClipboard(parsed, 24 * pasteN, 24 * pasteN);
    } catch (err) {
      return say((err && err.userMessage) || t('붙여넣지 못했습니다.'), true);
    }
    pasteN++;
    tool = 'select';
    setSel(made.filter((x) => !(x.type === 'text' && x.containerId)));
    changed(t('붙여넣었습니다.'));
  }
  scroll.addEventListener('copy', (e) => { if (!(e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName))) doCopy(false, e); });
  scroll.addEventListener('cut', (e) => { if (!(e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName))) doCopy(true, e); });
  scroll.addEventListener('paste', (e) => { if (!(e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName))) doPaste(e); });

  // ---- 쪽 ----
  function gotoPage(i) {
    if (!model.setPage(i)) return;
    clearSel();
    fitPending = true;
    origin = null;
    draw({ fit: true });
    setInfo();
    updateButtons();
    notify(true);
  }
  async function newPage() {
    try {
      model.addPage();
    } catch (err) {
      return say((err && err.userMessage) || t('쪽을 만들지 못했습니다.'), true);
    }
    clearSel();
    fitPending = true;
    origin = null;
    afterChange();
    draw({ fit: true });
    updateButtons();
    notify(true);
    say(t('새 쪽을 만들었습니다.'));
  }
  async function renamePage() {
    const nm = await askText(t('쪽 이름'), { initial: model.pageNames()[model.cur], okLabel: t('확인') });
    if (nm == null || !model.renamePage(model.cur, nm)) return;
    afterChange();
    notify(false);
  }
  async function deletePage() {
    if (model.pageCount <= 1) return say(t('쪽이 하나뿐이라 지울 수 없습니다.'), true);
    const ok = await askConfirm(t('"{name}" 쪽과 그 안의 모든 요소를 지울까요? 되돌리기(Ctrl+Z)로 복구할 수 있습니다.', { name: model.pageNames()[model.cur] }), { okLabel: t('지우기'), title: t('쪽 삭제') });
    if (!ok || disposed) return;
    model.removePage(model.cur);
    clearSel();
    fitPending = true;
    origin = null;
    afterChange();
    draw({ fit: true });
    updateButtons();
    notify(false);
    say(t('쪽을 지웠습니다.'));
  }

  // ---- 템플릿 ----
  function insertTemplate(id) {
    const b = model.contentBounds();
    const ox = b ? b.x : 0;
    const oy = b ? b.y + b.h + 80 : 0;
    let made;
    try {
      made = buildTemplate(id, ox, oy);
      model.addMany(made);
    } catch (err) {
      return say((err && err.userMessage) || t('템플릿을 넣지 못했습니다.'), true);
    }
    setSel(made.filter((x) => !x.containerId));
    changed(t('템플릿을 넣었습니다. 글은 두 번 눌러 고치세요.'));
    const it = layout && layout.items.find((i) => i.el === made[0]);
    if (it) {
      scroll.scrollLeft = Math.max(0, (it.box.x - origin.x) * zoom - 20);
      scroll.scrollTop = Math.max(0, (it.box.y - origin.y) * zoom - 20);
    }
  }

  // ---- F5 발표 ----
  function startPresent() {
    if (present || disposed) return;
    const startPage = model.cur;
    const ov = el('div', { class: 'wb-present', id: 'wb-present', role: 'dialog', 'aria-label': t('발표'), tabindex: '-1' });
    const stage = el('div', { class: 'wb-present-stage' });
    const hint = el('div', { class: 'wb-present-hint' });
    const x = el('button', { type: 'button', class: 'wb-present-x', 'aria-label': t('발표 끝내기') }, '✕');
    ov.append(stage, hint, x);
    document.body.appendChild(ov);
    let page = model.cur;
    const show = () => {
      model.setPage(page);
      const lay = layoutScene(model);
      const z = Math.min((window.innerWidth - 16) / lay.width, (window.innerHeight - 16) / lay.height, 3);
      stage.replaceChildren(buildWhiteboardSvg(model, lay, { zoom: z, selectedIdx: -1 }));
      hint.textContent = model.pageNames()[page] + '  ' + (page + 1) + ' / ' + model.pageCount + '  ·  ' + t('← → 쪽 이동, Esc 끝내기');
    };
    const end = () => {
      window.removeEventListener('keydown', key, true);
      ov.remove();
      present = null;
      model.setPage(startPage);
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
      draw({ keep: 'same' });
      updateButtons();
      notify(true);
    };
    const go = (d) => {
      page = Math.max(0, Math.min(model.pageCount - 1, page + d));
      show();
    };
    function key(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); }
      else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); go(1); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); go(-1); }
    }
    window.addEventListener('keydown', key, true);
    x.addEventListener('click', end);
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target === stage) go(1); });
    present = { end };
    show();
    ov.focus();
    if (ov.requestFullscreen) ov.requestFullscreen().catch(() => {});
  }

  // ---- 리본 ----
  const WIDTHS = [1, 2, 4, 6, 8];
  const SIZES = [14, 18, 20, 24, 32, 48];
  const noSel = () => !sel.size;
  const toolActive = (m, a) => () => tool === m && (a === undefined || toolArg === a);
  const colorNow = (k) => () => {
    const s = first();
    if (s) {
      const v = k === 'fill' ? s.backgroundColor : s.strokeColor;
      return /^#[0-9a-fA-F]{6}$/.test(v) ? v : '';
    }
    return k === 'fill' ? cur.fill : tool === 'highlighter' ? cur.hl : tool === 'pen' || tool === 'text' ? cur.pen : cur.stroke;
  };
  function ribbonGroups() {
    const home = t('홈');
    const edt = t('편집');
    const ins = t('삽입');
    const vw = t('보기');
    return [
      { tab: home, group: t('실행 취소'), items: [
        { label: t('실행취소'), icon: '↶', run: doUndo, disabled: () => !model.canUndo, small: true },
        { label: t('다시실행'), icon: '↷', run: doRedo, disabled: () => !model.canRedo, small: true },
      ] },
      { tab: home, group: t('도구'), items: [
        { label: t('선택'), icon: '↖', title: t('선택·이동(Esc)'), run: () => setTool('select'), active: toolActive('select') },
        { label: t('펜'), icon: '✎', run: () => setTool('pen'), active: toolActive('pen') },
        { label: t('형광펜'), icon: '🖍', run: () => setTool('highlighter'), active: toolActive('highlighter') },
        { label: t('지우개'), icon: '⌫', run: () => setTool('eraser'), active: toolActive('eraser') },
      ], row: true },
      { tab: home, group: t('도형'), items: [
        { kind: 'menu', label: t('도형'), icon: '◻', title: t('도형 8종 중 골라 끌어서 그리기'), items: () => SHAPE_KINDS.map((k) => ({ label: t(k.label), active: toolActive('shape', k.id), run: () => setTool('shape', k.id) })) },
        { label: t('선'), icon: '╱', run: () => setTool('line'), active: toolActive('line') },
        { label: t('화살표'), icon: '→', run: () => setTool('arrow'), active: toolActive('arrow') },
        { label: t('연결선'), icon: '⤳', title: t('도형에서 도형으로 이어지는 화살표'), run: () => setTool('connector'), active: toolActive('connector') },
        { label: t('글상자'), icon: 'T', run: () => setTool('text'), active: toolActive('text') },
      ], row: true },
      { tab: home, group: t('스티커 메모'), items: STICKY_COLORS.map((c) => ({ label: t(c.label), icon: '■', small: true, title: t('스티커 메모') + ': ' + t(c.label), run: () => setTool('sticky', c.id), active: toolActive('sticky', c.id), iconColor: c.fill })) },
      { tab: home, group: t('서식'), items: [
        { kind: 'color', label: t('선 색'), icon: '✏', defaultColor: '#1971c2', color: colorNow('stroke'), run: (c) => style({ strokeColor: c || '#1e1e1e' }), noneLabel: t('검정') },
        { kind: 'color', label: t('채움색'), icon: '▩', defaultColor: '#d0ebff', color: colorNow('fill'), run: (c) => style({ backgroundColor: c || 'transparent' }), noneLabel: t('채우지 않음') },
        { kind: 'select', label: t('굵기'), options: () => WIDTHS.map((w) => ({ value: String(w), label: String(w) })), value: () => String(first() ? first().strokeWidth : cur.width), run: (v) => style({ strokeWidth: Number(v) }), width: 56 },
        { kind: 'select', label: t('선 모양'), options: () => [['solid', t('실선')], ['dashed', t('파선')], ['dotted', t('점선')]].map(([v, l]) => ({ value: v, label: l })), value: () => (first() ? first().strokeStyle : 'solid'), run: (v) => style({ strokeStyle: v }), width: 70, disabled: noSel },
        { kind: 'select', label: t('글자 크기'), options: () => SIZES.map((s) => ({ value: String(s), label: String(s) })), value: () => { const x = selList().find((q) => q.type === 'text'); return x ? String(x.fontSize) : ''; }, run: (v) => style({ fontSize: Number(v) }), width: 56, disabled: () => !selList().some((q) => q.type === 'text') },
      ], row: true },
      { tab: edt, group: t('정렬'), items: [
        { kind: 'menu', label: t('맞춤'), icon: '⫶', title: t('선택한 요소끼리 맞추기(2개 이상)'), items: () => [['left', t('왼쪽 맞춤')], ['centerH', t('가운데 맞춤')], ['right', t('오른쪽 맞춤')], ['top', t('위쪽 맞춤')], ['centerV', t('중간 맞춤')], ['bottom', t('아래쪽 맞춤')]].map(([v, l]) => ({ label: l, run: () => align(v) })), disabled: () => reps().length < 2 },
        { kind: 'menu', label: t('간격'), icon: '⇔', title: t('같은 간격으로 늘어놓기(3개 이상)'), items: () => [{ label: t('가로 간격 같게'), run: () => distribute('h') }, { label: t('세로 간격 같게'), run: () => distribute('v') }], disabled: () => reps().length < 3 },
      ] },
      { tab: edt, group: t('순서'), items: [
        { label: t('맨 앞으로'), icon: '⤒', run: () => order('front'), disabled: noSel, small: true },
        { label: t('앞으로'), icon: '↑', run: () => order('forward'), disabled: noSel, small: true },
        { label: t('뒤로'), icon: '↓', run: () => order('backward'), disabled: noSel, small: true },
        { label: t('맨 뒤로'), icon: '⤓', run: () => order('back'), disabled: noSel, small: true },
      ], row: true },
      { tab: edt, group: t('묶기와 잠금'), items: [
        { label: t('그룹'), icon: '▣', title: t('선택한 요소 묶기(Ctrl+G)'), run: group, disabled: () => reps().length < 2 },
        { label: t('그룹 풀기'), icon: '▢', title: t('Ctrl+Shift+G'), run: ungroup, disabled: () => !model.hasGroup(selList()) },
        { label: t('잠금'), icon: '🔒', run: () => lock(true), disabled: () => !selList().some((x) => x.locked !== true) },
        { label: t('잠금 풀기'), icon: '🔓', run: () => lock(false), disabled: () => !selList().some((x) => x.locked === true) },
      ], row: true },
      { tab: edt, group: t('편집'), items: [
        { label: t('복제'), icon: '⧉', title: t('Ctrl+D'), run: duplicate, disabled: noSel },
        { label: t('삭제'), icon: '🗑', title: t('Delete'), run: removeSel, disabled: noSel },
        { label: t('모두 선택'), icon: '▦', title: t('Ctrl+A'), run: () => { setSel(model.live().filter((x) => !(x.type === 'text' && x.containerId))); draw({ keep: 'same' }); updateButtons(); notify(true); } },
        { label: t('글 고치기'), icon: '✎', title: t('도형 안의 글을 넣거나 고치기(두 번 누르기)'), run: () => editTextOf(reps()[0]), disabled: () => reps().length !== 1 },
      ], row: true },
      { tab: edt, group: t('클립보드'), items: [
        { label: t('복사'), icon: '📄', title: t('Ctrl+C'), run: () => doCopy(false), disabled: noSel, small: true },
        { label: t('잘라내기'), icon: '✂', title: t('Ctrl+X'), run: () => doCopy(true), disabled: noSel, small: true },
        { label: t('붙여넣기'), icon: '📥', title: t('Ctrl+V'), run: () => doPaste(null), small: true },
      ], row: true },
      { tab: edt, group: t('크기와 회전'), items: [
        { kind: 'menu', label: t('회전'), icon: '⟳', title: t('선택한 요소 돌리기(Alt+[ , Alt+])'), items: () => [[-90, t('왼쪽으로 90도')], [90, t('오른쪽으로 90도')], [-15, t('왼쪽으로 15도')], [15, t('오른쪽으로 15도')]].map(([d, l]) => ({ label: l, run: () => rotateBy(d) })).concat([{ label: t('회전 없애기'), run: resetRotation }]), disabled: noSel },
      ] },
      { tab: ins, group: t('템플릿'), items: [
        { kind: 'menu', label: t('템플릿'), icon: '📋', title: t('칸반, SWOT, KPT 등 틀을 지금 쪽 아래에 넣기'), items: () => TEMPLATES.map((k) => ({ label: t(k.label), run: () => insertTemplate(k.id) })) },
      ] },
      { tab: ins, group: t('도형'), items: [
        { kind: 'menu', label: t('도형'), icon: '◻', items: () => SHAPE_KINDS.map((k) => ({ label: t(k.label), run: () => setTool('shape', k.id) })) },
        { label: t('글상자'), icon: 'T', run: () => setTool('text'), active: toolActive('text') },
        { label: t('연결선'), icon: '⤳', run: () => setTool('connector'), active: toolActive('connector') },
      ], row: true },
      { tab: ins, group: t('쪽'), items: [
        { label: t('새 쪽'), icon: '➕', run: newPage },
      ] },
      { tab: vw, group: t('확대'), items: [
        { label: t('축소'), icon: '➖', run: () => setZoom(zoom / 1.25) },
        { label: t('확대'), icon: '➕', run: () => setZoom(zoom * 1.25) },
        { label: t('화면에 맞추기'), icon: '⛶', run: () => { draw({ fit: true }); notify(true); } },
        { label: t('100%'), icon: '1:1', run: () => setZoom(1) },
      ] },
      { tab: vw, group: t('쪽'), items: [
        { kind: 'select', label: t('쪽 이동'), options: () => model.pageNames().map((n, i) => ({ value: String(i), label: (i + 1) + '. ' + n })), value: () => String(model.cur), run: (v) => gotoPage(Number(v)), width: 130 },
        { label: t('새 쪽'), icon: '➕', run: newPage, small: true },
        { label: t('쪽 이름'), icon: '✎', run: renamePage, small: true },
        { label: t('쪽 삭제'), icon: '🗑', run: deletePage, small: true, disabled: () => model.pageCount <= 1 },
      ], row: true },
      { tab: vw, group: t('발표'), items: [
        { label: t('발표'), icon: '▶', title: t('F5: 전체 화면으로 쪽을 차례로 보여 주기'), run: startPresent },
      ] },
    ];
  }

  updateButtons();
  draw({ fit: true });
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  return {
    canSave: false,
    dynamicSave: true,
    ribbon: ribbonGroups,
    undo: doUndo,
    redo: doRedo,
    canUndo: () => model.canUndo,
    canRedo: () => model.canRedo,
    async getSave() {
      const out = model.save();
      return { bytes: out, mime: WB_MIME };
    },
    // 23단계 내보내기: 지금 쪽의 전체 장면을 선택 표시 없이 100% 크기로 다시 만든 SVG 문자열
    exportSvg() {
      const lay = layoutScene(model);
      return serializeSvgElement(buildWhiteboardSvg(model, lay, { zoom: 1, selectedIdx: -1, origin: { x: lay.minX, y: lay.minY } }));
    },
    getState() {
      const s = first();
      return { format: 'whiteboard', count: model.count(), types, zoom, mode: tool === 'pen' ? 'pen' : 'select', tool, pages: model.pageCount, page: model.cur, selectedCount: reps().length, drawn: !!svg && !needsDraw, openMs, dirty: model.dirty, undoDepth: model.undoStack.length, selected: s ? model.getText(s) || String(s.type) : null };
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
      if (present) present.end();
      savedScroll = { x: scroll.scrollLeft, y: scroll.scrollTop };
      gesture = null;
      scroll.replaceChildren();
      svg = null;
      needsDraw = true;
    },
    dispose() {
      disposed = true;
      if (present) present.end();
      window.removeEventListener('keydown', onWinKey);
    },
  };
}
