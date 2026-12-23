// 슬라이드 편집기 화면(27단계): 왼쪽 슬라이드 썸네일(추가/복제/삭제/끌어서 순서/숨기기), 슬라이드 캔버스(선택, 이동, 크기, 회전, 제자리 글 편집), 메모 창, 되돌리기.
// 모델 연산은 deck.js, shapes.js, text.js 에 있고 이 파일은 DOM 과 입력만 맡는다.
import { getAttr, localName, elChildren, textOf } from '../mindmap/xmlmini.js';
import { child, userError, T, resolvePath } from './deck.js';
import { renderSlide, prepareMedia, renderText, slideCtx } from './render.js';
import { allTxBodies, applyItems, collectItems, applySlides, slideInfo } from './aitext.js';
import { parseTxBody, rebuild, commit, applyRunProps, allRange, setParaProp, paraLen, readPPr, newTxBody, changeRunCase } from './text.js';
import { topShapes, shapeKind, effectiveXfrm, setXfrm, addTextBox, addShape, addPicture, addTable, removeShape, zOrder, alignPositions, boundsOf, setFill, setLine, canFill, exportShape, importShape, phOf, shapeName, shapeId, copyLook, pasteLook } from './shapes.js';
import { fillOf, lineOf } from './dml.js';
import { computeSnap, clampZoom, nextPreset, prevPreset } from './slidesize.js';
import { t } from '../common/i18n.js';
import { setThemeColors, paletteOf, setAnim, animOf, canEditAnim, setExit, exitOf, setEmph, emphOf, setPath, pathOf, listEffects, moveEffect, setEffectProps, removeEffect, setByParagraph, paraCount, readThemeColors, setThemeColorSlots } from './themeanim.js';
import { createAnimPane, askThemeColors } from './animpane.js';

const PT = 96 / 72;
const EMU_PX = 9525;
const STATES_MAX = 60;
const THUMB_W = 168;
const kids = (el, n) => (el ? elChildren(el, n) : []);
const first = (el, n) => kids(el, n)[0] || null;
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
let clipboard = null; // { deck, items: [{ el, media }] }

export function createEditor(host, deck, hooks) {
  const { setSaveEnabled, ribbonChanged, toast } = hooks;
  const view = { zoom: 1, notes: false, rulerless: true };
  let cur = 0;
  let sel = [];
  let edit = null;
  let disposed = false;
  let drag = null;
  let guides = [];
  const states = [deck.snapshot()];
  let si = 0;
  let savedSi = 0;
  let renderSeq = 0;

  const root = h('div', 'ps-root');
  const side = h('div', 'ps-side');
  side.setAttribute('role', 'listbox');
  side.setAttribute('aria-label', t('슬라이드 목록'));
  const main = h('div', 'ps-main');
  const wrap = h('div', 'ps-wrap');
  wrap.tabIndex = 0;
  wrap.setAttribute('aria-label', t('슬라이드 편집 화면'));
  const stage = h('div', 'ps-stage');
  const scaler = h('div', 'ps-scaler');
  const overlay = h('div', 'ps-overlay');
  stage.append(scaler, overlay);
  wrap.appendChild(stage);
  const notesBox = h('div', 'ps-notes');
  notesBox.hidden = true;
  const notesLabel = h('label', 'ps-notes-label', t('발표자 메모'));
  const notesArea = h('textarea', 'ps-notes-area');
  notesArea.setAttribute('aria-label', t('발표자 메모'));
  notesArea.rows = 3;
  notesArea.placeholder = t('여기에 이 슬라이드의 메모를 적습니다');
  notesBox.append(notesLabel, notesArea);
  main.append(wrap, notesBox);
  root.append(side, main);
  host.appendChild(root);
  // 36B: 애니메이션 창(오른쪽). E 가 만들어진 뒤 붙인다
  let animPane = null;
  const ctxMenu = h('div', 'ps-menu');
  ctxMenu.hidden = true;
  root.appendChild(ctxMenu);

  const sync = () => { if (!disposed && ribbonChanged) ribbonChanged(true); };
  const part = () => deck.slide(cur).part;
  const slideNode = () => scaler.firstChild;
  const sw = () => deck.size.cx / EMU_PX;
  const sh = () => deck.size.cy / EMU_PX;
  const dirty = () => { if (setSaveEnabled) setSaveEnabled(si !== savedSi); };
  const fail = (e) => { if (toast) toast((e && e.userMessage) || (e && e.message) || t('실행하지 못했습니다.'), true); };

  // ---------------------------------------------------------------- 배율
  function fitScale() {
    const aw = Math.max(80, wrap.clientWidth - 24);
    const ah = Math.max(60, wrap.clientHeight - 24);
    return Math.max(0.05, Math.min(aw / sw(), ah / sh()));
  }
  const scale = () => fitScale() * view.zoom;
  function layout() {
    const k = scale();
    stage.style.width = Math.round(sw() * k) + 'px';
    stage.style.height = Math.round(sh() * k) + 'px';
    scaler.style.transform = 'scale(' + k + ')';
    drawOverlay();
  }

  // ---------------------------------------------------------------- 되돌리기
  function pushState() {
    states.length = si + 1;
    states.push(deck.snapshot());
    si++;
    if (states.length > STATES_MAX) { states.shift(); si--; savedSi--; }
    dirty();
  }
  async function exec(fn, opts = {}) {
    if (edit) endEdit(true);
    let r;
    try { r = fn(); } catch (e) { fail(e); return false; }
    pushState();
    if (opts.go != null) cur = Math.max(0, Math.min(deck.count - 1, opts.go));
    if (opts.sel !== undefined) sel = opts.sel || [];
    await refresh({ all: !!opts.all });
    return r === undefined ? true : r;
  }
  async function undo() {
    if (edit) endEdit(true);
    if (si <= 0) return;
    si--;
    deck.restore(states[si]);
    afterRestore();
  }
  async function redo() {
    if (edit) endEdit(true);
    if (si >= states.length - 1) return;
    si++;
    deck.restore(states[si]);
    afterRestore();
  }
  async function afterRestore() {
    cur = Math.max(0, Math.min(deck.count - 1, cur));
    sel = [];
    dirty();
    await refresh({ all: true });
  }

  // ---------------------------------------------------------------- 그리기
  async function refresh({ all = false } = {}) {
    if (disposed) return;
    const seq = ++renderSeq;
    const p = part();
    await prepareMedia(deck, p);
    if (seq !== renderSeq || disposed) return;
    const node = renderSlide(deck, p, { slideNo: cur + 1, hints: true });
    scaler.replaceChildren(node);
    scaler.style.width = sw() + 'px';
    scaler.style.height = sh() + 'px';
    // 선택한 개체를 새 XML 요소에서 다시 찾는다(되돌리기 뒤에는 요소가 새로 만들어졌다)
    sel = sel.filter((e) => topShapes(p).includes(e));
    layout();
    if (all) buildThumbs();
    else updateThumb(cur);
    updateThumbSel();
    loadNotes();
    if (animPane) animPane.render();
    sync();
  }
  const nodeOf = (el) => [...slideNode().querySelectorAll('.pp-shapes > .pp-sh')].find((n) => n._sh === el) || null;

  // ---------------------------------------------------------------- 선택 표시
  function frameOf(el) {
    return effectiveXfrm(deck, part(), el);
  }
  function drawOverlay() {
    overlay.replaceChildren();
    if (!slideNode()) return;
    const k = scale();
    for (const el of sel) {
      const f = frameOf(el);
      if (!f) continue;
      const b = h('div', 'ps-selbox' + (edit && edit.el === el ? ' editing' : ''));
      b.style.left = (f.x / EMU_PX) * k + 'px';
      b.style.top = (f.y / EMU_PX) * k + 'px';
      b.style.width = (f.cx / EMU_PX) * k + 'px';
      b.style.height = (f.cy / EMU_PX) * k + 'px';
      if (f.rot) b.style.transform = 'rotate(' + f.rot + 'deg)';
      if (sel.length === 1 && !edit) {
        const dirs = !f.rot ? ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] : [];
        for (const d of dirs) { const hd = h('div', 'ps-handle ps-h-' + d); hd.dataset.handle = d; b.appendChild(hd); }
        const rh = h('div', 'ps-handle ps-h-rot');
        rh.dataset.handle = 'rot';
        rh.title = t('돌리기');
        b.appendChild(rh);
      }
      overlay.appendChild(b);
    }
    for (const g of guides) {
      const l = h('div', 'ps-guide ps-guide-' + g.axis);
      if (g.axis === 'v') l.style.left = (g.pos / EMU_PX) * k + 'px';
      else l.style.top = (g.pos / EMU_PX) * k + 'px';
      overlay.appendChild(l);
    }
  }
  function setSel(list) {
    sel = list;
    drawOverlay();
    if (animPane) animPane.render();
    sync();
  }

  // ---------------------------------------------------------------- 썸네일 패널
  const thumbs = [];
  let io = null;
  function buildThumbs() {
    side.replaceChildren();
    thumbs.length = 0;
    if (io) io.disconnect();
    io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { renderThumb(Number(e.target.dataset.i)); io.unobserve(e.target); } }, { root: side, rootMargin: '200px' }) : null;
    const n = deck.count;
    for (let i = 0; i < n; i++) {
      const b = h('div', 'ps-thumb');
      b.dataset.i = String(i);
      b.draggable = true;
      b.tabIndex = 0;
      b.setAttribute('role', 'option');
      b.setAttribute('aria-label', t('슬라이드 {n}', { n: i + 1 }));
      const num = h('span', 'ps-thumb-num', String(i + 1));
      const v = h('div', 'ps-thumb-view');
      v.style.width = THUMB_W + 'px';
      v.style.height = Math.round(THUMB_W * (sh() / sw())) + 'px';
      const hid = h('span', 'ps-thumb-hid', t('숨김'));
      b.append(num, v, hid);
      b.addEventListener('click', () => go(i));
      b.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') go(i);
        else if (e.key === 'Delete') { go(i).then(() => E.deleteSlide()); } else if (e.key === 'ArrowDown') { e.preventDefault(); go(Math.min(deck.count - 1, i + 1)).then(() => side.children[cur] && side.children[cur].focus()); } else if (e.key === 'ArrowUp') { e.preventDefault(); go(Math.max(0, i - 1)).then(() => side.children[cur] && side.children[cur].focus()); }
      });
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); go(i).then(() => openMenu(e.clientX, e.clientY)); });
      b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', 'slide:' + i); e.dataTransfer.effectAllowed = 'move'; b.classList.add('dragging'); });
      b.addEventListener('dragend', () => { b.classList.remove('dragging'); for (const x of side.children) x.classList.remove('drop-before', 'drop-after'); });
      b.addEventListener('dragover', (e) => { e.preventDefault(); const r = b.getBoundingClientRect(); const after = e.clientY > r.top + r.height / 2; for (const x of side.children) x.classList.remove('drop-before', 'drop-after'); b.classList.add(after ? 'drop-after' : 'drop-before'); });
      b.addEventListener('drop', (e) => {
        e.preventDefault();
        const m = /^slide:(\d+)$/.exec(e.dataTransfer.getData('text/plain') || '');
        for (const x of side.children) x.classList.remove('drop-before', 'drop-after');
        if (!m) return;
        const from = Number(m[1]);
        const r = b.getBoundingClientRect();
        let to = i + (e.clientY > r.top + r.height / 2 ? 1 : 0);
        if (from < to) to--;
        if (from !== to) E.moveSlide(from, to);
      });
      side.appendChild(b);
      thumbs.push({ b, v, hid });
      if (io) io.observe(b);
      else renderThumb(i);
      hid.hidden = !deck.isHidden(i);
      b.classList.toggle('is-hidden', deck.isHidden(i));
    }
    updateThumbSel();
  }
  async function renderThumb(i) {
    const s = deck.slide(i);
    const th = thumbs[i];
    if (!s || !th) return;
    try {
      await prepareMedia(deck, s.part);
      const live = deck.slide(i);
      if (!live || !thumbs[i] || thumbs[i] !== th) return;
      const node = renderSlide(deck, live.part, { slideNo: i + 1 });
      const k = THUMB_W / sw();
      node.style.transform = 'scale(' + k + ')';
      node.style.transformOrigin = '0 0';
      th.v.replaceChildren(node);
      th.v.dataset.ver = String(live.part.ver) + ':' + live.part.path;
    } catch { /* 썸네일 실패는 무시 */ }
  }
  function updateThumb(i) { renderThumb(i); const th = thumbs[i]; if (th) { th.hid.hidden = !deck.isHidden(i); th.b.classList.toggle('is-hidden', deck.isHidden(i)); } }
  function updateThumbSel() {
    thumbs.forEach((th, i) => { th.b.classList.toggle('on', i === cur); th.b.setAttribute('aria-selected', String(i === cur)); });
    const on = thumbs[cur];
    if (on && on.b.scrollIntoView) { try { on.b.scrollIntoView({ block: 'nearest' }); } catch { /* 무시 */ } }
  }
  async function go(i) {
    if (i < 0 || i >= deck.count) return;
    if (edit) endEdit();
    cur = i;
    sel = [];
    closeMenu();
    await refresh();
  }

  // ---------------------------------------------------------------- 슬라이드 메뉴(오른쪽 단추)
  function closeMenu() { ctxMenu.hidden = true; }
  function openMenu(x, y) {
    ctxMenu.replaceChildren();
    const items = [
      [t('새 슬라이드'), () => E.newSlide()],
      [t('슬라이드 복제'), () => E.duplicateSlide()],
      [t('슬라이드 삭제'), () => E.deleteSlide()],
      [deck.isHidden(cur) ? t('숨기기 해제') : t('슬라이드 숨기기'), () => E.toggleHidden()],
      [t('위로 옮기기'), () => E.moveSlide(cur, cur - 1)],
      [t('아래로 옮기기'), () => E.moveSlide(cur, cur + 1)],
    ];
    for (const [label, fn] of items) {
      const b = h('button', 'ps-menu-item', label);
      b.type = 'button';
      b.addEventListener('click', () => { closeMenu(); fn(); });
      ctxMenu.appendChild(b);
    }
    ctxMenu.hidden = false;
    const r = root.getBoundingClientRect();
    ctxMenu.style.left = Math.max(0, Math.min(x - r.left, r.width - 170)) + 'px';
    ctxMenu.style.top = Math.max(0, Math.min(y - r.top, r.height - 200)) + 'px';
  }
  document.addEventListener('pointerdown', (e) => { if (!ctxMenu.hidden && !ctxMenu.contains(e.target)) closeMenu(); }, true);

  // ---------------------------------------------------------------- 메모
  let notesTimer = 0;
  function loadNotes() {
    const ok = deck.canEditNotes(cur);
    notesArea.disabled = !ok;
    notesArea.value = deck.getNotes(cur);
    notesArea.title = ok ? '' : t('이 파일에는 메모 마스터가 없어 메모를 새로 만들 수 없습니다.');
  }
  notesArea.addEventListener('change', () => {
    const v = notesArea.value;
    if (v === deck.getNotes(cur)) return;
    exec(() => deck.setNotes(cur, v));
  });
  void notesTimer;

  // ---------------------------------------------------------------- 포인터: 선택, 이동, 크기, 회전
  const topNode = (target) => {
    let n = target;
    while (n && n !== scaler) {
      if (n.classList && n.classList.contains('pp-sh') && n.parentElement && n.parentElement.classList.contains('pp-shapes')) return n;
      n = n.parentElement;
    }
    return null;
  };
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    closeMenu();
    wrap.focus({ preventScroll: true });
    const hd = e.target.closest && e.target.closest('[data-handle]');
    if (hd && !edit) { startHandle(e, hd.dataset.handle); return; }
    if (edit && edit.container.contains(e.target)) {
      if (painter) document.addEventListener('pointerup', () => setTimeout(paintText, 0), { once: true });
      return;
    }
    const node = topNode(e.target);
    if (painter && node) { paintAt(e, node); return; }
    if (!node) {
      if (painter) setPainter(null);
      if (edit) endEdit();
      setSel([]);
      return;
    }
    if (edit && edit.node !== node) endEdit();
    if (edit) return;
    const el = node._sh;
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      setSel(sel.includes(el) ? sel.filter((x) => x !== el) : [...sel, el]);
      return;
    }
    if (!sel.includes(el)) setSel([el]);
    startMove(e);
  });
  stage.addEventListener('dblclick', (e) => {
    const hit = document.elementFromPoint(e.clientX, e.clientY) || e.target;
    if (hit.closest && hit.closest('[data-handle]')) return;
    const node = topNode(hit);
    if (!node || edit) return;
    const td = hit.closest && hit.closest('td');
    beginEdit(node, td && td._tx ? td : null, 'end');
  });
  // 글 상자가 아직 없는 자리 표시자는 빈 글 상자를 만들어 준 뒤 편집을 시작한다
  async function beginEdit(node, td, mode) {
    const el = node._sh;
    if (!td && !node._tx && shapeKind(el) === 'sp') {
      await exec(() => { const tb = newTxBody('', { bodyPr: '<a:bodyPr/>' }); tb.name = 'p:txBody'; el.children.push(tb); el.selfClosing = false; part().touch(); }, { sel: [el] });
      node = nodeOf(el);
      if (!node) return;
    }
    if (!td && !node._tx) return;
    startEdit(node, td, mode);
  }

  function snapTargets(exceptEls) {
    const v = [0, deck.size.cx / 2, deck.size.cx];
    const hh = [0, deck.size.cy / 2, deck.size.cy];
    for (const el of topShapes(part())) {
      if (exceptEls.includes(el)) continue;
      const f = frameOf(el);
      if (!f) continue;
      v.push(f.x, f.x + f.cx / 2, f.x + f.cx);
      hh.push(f.y, f.y + f.cy / 2, f.y + f.cy);
    }
    return [{ v, h: hh }];
  }
  function startMove(e) {
    const items = sel.map((el) => ({ el, f: frameOf(el), node: nodeOf(el) })).filter((x) => x.f && x.node);
    if (!items.length) return;
    const bb = boundsOf(items.map((i) => ({ x: i.f.x, y: i.f.y, cx: i.f.cx, cy: i.f.cy })));
    const targets = snapTargets(sel);
    drag = { type: 'move', sx: e.clientX, sy: e.clientY, items, bb, moved: false, targets, dx: 0, dy: 0 };
  }
  function startHandle(e, which) {
    const el = sel[0];
    const f = frameOf(el);
    const node = nodeOf(el);
    if (!f || !node) return;
    e.preventDefault();
    drag = { type: which === 'rot' ? 'rot' : 'resize', which, sx: e.clientX, sy: e.clientY, el, f, node, kind: shapeKind(el), moved: false };
    try { stage.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
  }
  const setNodeFrame = (node, f) => {
    node.style.left = f.x / EMU_PX + 'px';
    node.style.top = f.y / EMU_PX + 'px';
    node.style.width = f.cx / EMU_PX + 'px';
    node.style.height = f.cy / EMU_PX + 'px';
  };
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const k = scale();
    const dxp = (e.clientX - drag.sx) / k;
    const dyp = (e.clientY - drag.sy) / k;
    if (!drag.moved && Math.hypot(dxp, dyp) * k < 3) return;
    if (!drag.moved) { try { stage.setPointerCapture(e.pointerId); } catch { /* 무시 */ } }
    drag.moved = true;
    if (drag.type === 'move') {
      let dx = dxp * EMU_PX;
      let dy = dyp * EMU_PX;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const thr = (6 / k) * EMU_PX;
      const sn = computeSnap({ x: drag.bb.x + dx, y: drag.bb.y + dy, w: drag.bb.cx, h: drag.bb.cy }, drag.targets, thr);
      if (sn.x != null) dx = sn.x - drag.bb.x;
      if (sn.y != null) dy = sn.y - drag.bb.y;
      guides = sn.guides;
      drag.dx = dx;
      drag.dy = dy;
      for (const it of drag.items) setNodeFrame(it.node, { x: it.f.x + dx, y: it.f.y + dy, cx: it.f.cx, cy: it.f.cy });
      for (const it of drag.items) { const bx = [...overlay.querySelectorAll('.ps-selbox')]; void bx; }
      drawOverlayLive(drag.items.map((it) => ({ x: it.f.x + dx, y: it.f.y + dy, cx: it.f.cx, cy: it.f.cy, rot: it.f.rot })));
    } else if (drag.type === 'resize') {
      const f = drag.f;
      const w = drag.which;
      const dx = dxp * EMU_PX;
      const dy = dyp * EMU_PX;
      let x = f.x;
      let y = f.y;
      let cx = f.cx;
      let cy = f.cy;
      if (w.includes('e')) cx = f.cx + dx;
      if (w.includes('w')) { cx = f.cx - dx; x = f.x + dx; }
      if (w.includes('s')) cy = f.cy + dy;
      if (w.includes('n')) { cy = f.cy - dy; y = f.y + dy; }
      const keep = (drag.kind === 'pic' && w.length === 2) !== !!e.shiftKey && w.length === 2;
      if (keep && f.cx > 0 && f.cy > 0) {
        const r = f.cx / f.cy;
        if (Math.abs(cx - f.cx) / f.cx > Math.abs(cy - f.cy) / f.cy) cy = cx / r; else cx = cy * r;
        if (w.includes('w')) x = f.x + f.cx - cx;
        if (w.includes('n')) y = f.y + f.cy - cy;
      }
      const MIN = 91440;
      if (cx < MIN) { if (w.includes('w')) x -= MIN - cx; cx = MIN; }
      if (cy < MIN) { if (w.includes('n')) y -= MIN - cy; cy = MIN; }
      drag.next = { x, y, cx, cy };
      setNodeFrame(drag.node, drag.next);
      drawOverlayLive([{ ...drag.next, rot: 0 }], true);
    } else if (drag.type === 'rot') {
      const f = drag.f;
      const r = slideNode().getBoundingClientRect();
      const cxp = r.left + ((f.x + f.cx / 2) / EMU_PX) * k;
      const cyp = r.top + ((f.y + f.cy / 2) / EMU_PX) * k;
      let ang = (Math.atan2(e.clientY - cyp, e.clientX - cxp) * 180) / Math.PI + 90;
      if (e.shiftKey) ang = Math.round(ang / 15) * 15;
      ang = ((ang % 360) + 360) % 360;
      drag.rot = Math.round(ang * 10) / 10;
      drag.node.style.transform = 'rotate(' + drag.rot + 'deg)';
      drawOverlayLive([{ ...f, rot: drag.rot }], true);
    }
  });
  function drawOverlayLive(frames, noHandles) {
    const boxes = overlay.querySelectorAll('.ps-selbox');
    const k = scale();
    frames.forEach((f, i) => {
      const b = boxes[i];
      if (!b) return;
      b.style.left = (f.x / EMU_PX) * k + 'px';
      b.style.top = (f.y / EMU_PX) * k + 'px';
      b.style.width = (f.cx / EMU_PX) * k + 'px';
      b.style.height = (f.cy / EMU_PX) * k + 'px';
      b.style.transform = f.rot ? 'rotate(' + f.rot + 'deg)' : '';
    });
    void noHandles;
    for (const g of overlay.querySelectorAll('.ps-guide')) g.remove();
    for (const g of guides) {
      const l = h('div', 'ps-guide ps-guide-' + g.axis);
      if (g.axis === 'v') l.style.left = (g.pos / EMU_PX) * k + 'px';
      else l.style.top = (g.pos / EMU_PX) * k + 'px';
      overlay.appendChild(l);
    }
  }
  const endDrag = async (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    guides = [];
    try { stage.releasePointerCapture && stage.releasePointerCapture(e.pointerId); } catch { /* 무시 */ }
    if (!d.moved) { drawOverlay(); return; }
    if (d.type === 'move') {
      await exec(() => { for (const it of d.items) setXfrm(it.el, { x: it.f.x + d.dx, y: it.f.y + d.dy, cx: it.f.cx, cy: it.f.cy }); part().touch(); }, { sel });
    } else if (d.type === 'resize' && d.next) {
      await exec(() => { setXfrm(d.el, d.next); part().touch(); }, { sel });
    } else if (d.type === 'rot' && d.rot != null) {
      await exec(() => { setXfrm(d.el, { x: d.f.x, y: d.f.y, cx: d.f.cx, cy: d.f.cy, rot: d.rot }); part().touch(); }, { sel });
    }
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  // ---------------------------------------------------------------- 글 편집
  const isPlaceholderBr = (br) => {
    if (br.parentElement && br.parentElement.classList.contains('pp-end')) return true;
    let n = br.nextSibling;
    while (n) {
      if (n.nodeType === 3 && n.data) return false;
      if (n.nodeType === 1 && !(n.tagName === 'BR' && isPlaceholderBr(n)) && !n.classList.contains('pp-bu')) return false;
      n = n.nextSibling;
    }
    // 부모 span 의 뒤 형제도 확인
    const par = br.parentElement;
    if (par && par.classList.contains('pp-r')) { let m = par.nextSibling; while (m) { if ((m.nodeType === 3 && m.data) || (m.nodeType === 1 && !m.classList.contains('pp-bu') && m.textContent)) return false; m = m.nextSibling; } }
    return true;
  };
  function nodeLen(n) {
    if (n.nodeType === 3) return n.data.length;
    if (n.nodeType !== 1) return 0;
    if (n.classList.contains('pp-bu')) return 0;
    if (n.tagName === 'BR') return isPlaceholderBr(n) ? 0 : 1;
    let s = 0;
    for (const c of n.childNodes) s += nodeLen(c);
    return s;
  }
  function paraEls(container) {
    const out = [];
    for (const c of container.childNodes) {
      if (c.nodeType === 1 && c.tagName === 'DIV') out.push(c);
    }
    return out;
  }
  function offsetIn(para, node, off) {
    let count = 0;
    let done = false;
    const walk = (n) => {
      if (done) return;
      if (n === node) {
        if (n.nodeType === 3) count += off;
        else for (let i = 0; i < off && i < n.childNodes.length; i++) count += nodeLen(n.childNodes[i]);
        done = true;
        return;
      }
      if (n.nodeType === 3) { count += n.data.length; return; }
      if (n.nodeType !== 1 || n.classList.contains('pp-bu')) return;
      if (n.tagName === 'BR') { count += isPlaceholderBr(n) ? 0 : 1; return; }
      for (const c of n.childNodes) { walk(c); if (done) return; }
    };
    walk(para);
    return count;
  }
  function pointOf(container, node, off) {
    const ps = paraEls(container);
    if (node === container) {
      const i = Math.min(off, ps.length);
      return i >= ps.length ? { p: ps.length - 1, o: nodeLen(ps[ps.length - 1] || container) } : { p: i, o: 0 };
    }
    for (let i = 0; i < ps.length; i++) if (ps[i].contains(node) || ps[i] === node) return { p: i, o: offsetIn(ps[i], node, off) };
    return null;
  }
  function selOffsets() {
    if (!edit) return null;
    const s = window.getSelection();
    if (!s || !s.rangeCount) return null;
    const r = s.getRangeAt(0);
    if (!edit.container.contains(r.startContainer) || !edit.container.contains(r.endContainer)) return null;
    const a = pointOf(edit.container, r.startContainer, r.startOffset);
    const b = pointOf(edit.container, r.endContainer, r.endOffset);
    if (!a || !b) return null;
    return { from: a, to: b, collapsed: r.collapsed };
  }
  function domPoint(container, p, o) {
    const ps = paraEls(container);
    const para = ps[Math.min(p, ps.length - 1)];
    if (!para) return { node: container, off: 0 };
    let left = o;
    let result = null;
    const walk = (n) => {
      if (result) return;
      if (n.nodeType === 3) {
        if (left <= n.data.length) { result = { node: n, off: left }; return; }
        left -= n.data.length;
        return;
      }
      if (n.nodeType !== 1 || n.classList.contains('pp-bu')) return;
      if (n.tagName === 'BR') {
        if (isPlaceholderBr(n)) return;
        if (left <= 0) { result = { node: n.parentNode, off: [...n.parentNode.childNodes].indexOf(n) }; return; }
        left -= 1;
        return;
      }
      for (const c of [...n.childNodes]) walk(c);
    };
    walk(para);
    return result || { node: para, off: para.childNodes.length };
  }
  function setSelOffsets(from, to) {
    const s = window.getSelection();
    if (!s) return;
    const a = domPoint(edit.container, from.p, from.o);
    const b = domPoint(edit.container, to.p, to.o);
    const r = document.createRange();
    try { r.setStart(a.node, a.off); r.setEnd(b.node, b.off); s.removeAllRanges(); s.addRange(r); } catch { /* 무시 */ }
  }
  // DOM -> 문단 명세
  function specFromDom(container) {
    const spec = [];
    const blocks = [];
    for (const c of container.childNodes) {
      if (c.nodeType === 1 && c.tagName === 'DIV') blocks.push(c);
      else if (c.nodeType === 3 && c.data.trim()) { const d = document.createElement('div'); d.appendChild(c.cloneNode()); blocks.push(d); } else if (c.nodeType === 1 && c.tagName !== 'BR') { const d = document.createElement('div'); d.appendChild(c.cloneNode(true)); blocks.push(d); }
    }
    for (const b of blocks) {
      const runs = [];
      let lastId = null;
      const walk = (n, id) => {
        if (n.nodeType === 3) { if (n.data) { runs.push({ id, text: n.data.replace(/ /g, ' ') }); } return; }
        if (n.nodeType !== 1 || n.classList.contains('pp-bu')) return;
        if (n.tagName === 'BR') { if (!isPlaceholderBr(n)) runs.push({ br: true, id }); return; }
        let nid = id;
        if (n.dataset && n.dataset.id) { nid = n.dataset.id; lastId = nid; }
        if (n.dataset && n.dataset.fld) { runs.push({ id: n.dataset.id, text: '' }); return; }
        for (const c of n.childNodes) walk(c, nid);
      };
      for (const c of b.childNodes) walk(c, lastId);
      spec.push({ src: b.dataset && b.dataset.p != null && b.dataset.p !== '' ? Number(b.dataset.p) : null, runs });
    }
    return spec;
  }
  function startEdit(node, target, mode) {
    const holder = target || node;
    const tx = holder._tx;
    if (!tx || !tx.model.editable) { if (toast) toast(t('이 글은 편집기에서 직접 고칠 수 없는 요소가 들어 있어 그대로 보존됩니다.'), true); return; }
    const container = holder.querySelector('.pp-tx-in');
    if (!container) return;
    if (edit) endEdit();
    edit = { node, holder, tx, container, el: node._sh, before: si, changed: false };
    sel = [node._sh];
    node.classList.add('pp-editing');
    node.classList.remove('pp-empty-ph');
    container.contentEditable = 'true';
    container.spellcheck = false;
    container.classList.add('ps-editing-in');
    container.addEventListener('input', onEditInput);
    container.addEventListener('compositionstart', () => { if (edit) edit.composing = true; });
    container.addEventListener('compositionend', () => { if (edit) edit.composing = false; });
    container.addEventListener('keydown', onEditKey);
    container.addEventListener('paste', onEditPaste);
    container.addEventListener('drop', (e) => e.preventDefault());
    container.addEventListener('beforeinput', (e) => { if (/^format|insertFromDrop|insertFromYank|historyUndo|historyRedo/.test(e.inputType) && !/^(historyUndo|historyRedo)$/.test(e.inputType)) e.preventDefault(); });
    drawOverlay();
    container.focus();
    const s = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(container);
    if (mode === 'end') r.collapse(false);
    s.removeAllRanges();
    s.addRange(r);
    sync();
  }
  function onEditInput() {
    if (!edit) return;
    if (!edit.changed && setSaveEnabled) setSaveEnabled(true); // 쓰는 중에도 자동 저장이 예약되게
    edit.changed = true;
  }
  // 자동 저장용(57단계): 쓰던 글을 문서에 담되 편집은 그대로 이어 간다. 한글을 조합하는 중이면 끝날 때까지 기다린다
  async function flushEdit() {
    for (let k = 0; k < 50 && edit && edit.composing; k++) await new Promise((r) => setTimeout(r, 200));
    if (!edit || !edit.changed || edit.composing) return;
    const r = document.activeElement === edit.container ? selOffsets() : null;
    syncModelFromDom();
    edit.changed = false;
    commitEditModel(r);
  }
  function onEditPaste(e) {
    e.preventDefault();
    const text = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
    if (text) { try { document.execCommand('insertText', false, text.replace(/\r\n?/g, '\n')); } catch { /* 무시 */ } edit.changed = true; }
  }
  function onEditKey(e) {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape' && painter) { e.preventDefault(); setPainter(null); return; }
    if (e.key === 'Escape') { e.preventDefault(); endEdit(); wrap.focus({ preventScroll: true }); return; }
    if (mod && !e.shiftKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'b') { e.preventDefault(); E.bold(); } else if (k === 'i') { e.preventDefault(); E.italic(); } else if (k === 'u') { e.preventDefault(); E.underline(); }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) edit.changed = true;
  }
  document.addEventListener('selectionchange', () => { if (edit) { cancelAnimationFrame(selRaf); selRaf = requestAnimationFrame(sync); } });
  let selRaf = 0;
  function syncModelFromDom() {
    if (!edit) return;
    rebuild(edit.tx.model, specFromDom(edit.container));
  }
  // 편집 끝. 바뀐 내용은 XML 에 쓰고 되돌리기 기록에 남긴다.
  function endEdit(noRefresh) {
    if (!edit) return;
    const ed = edit;
    syncModelFromDom();
    ed.container.contentEditable = 'false';
    ed.container.classList.remove('ps-editing-in');
    ed.node.classList.remove('pp-editing');
    edit = null;
    let changed = false;
    try { changed = commit(ed.tx.model); } catch (e) { fail(e); }
    if (changed) { part().touch(); pushState(); }
    if (!noRefresh) refresh();
    else if (changed) refresh();
    sync();
  }
  // 글 모델이 바뀐 뒤: XML 반영, 기록, 편집 DOM 다시 그리기(선택 범위 유지)
  function commitEditModel(selR) {
    const ed = edit;
    const changed = commit(ed.tx.model);
    if (changed) { part().touch(); pushState(); }
    const txb = ed.tx.model.tb;
    const r = renderText(ed.tx.scope.ctx, txb, { ph: ed.tx.ph, slideNo: cur + 1, fontScale: ed.tx.fontScale, defColor: ed.tx.defColor, hint: false });
    const c = ed.container;
    c.replaceChildren(...r.root.childNodes);
    ed.tx.model = r.model;
    if (selR) setSelOffsets(selR.from, selR.to);
    updateThumb(cur);
    sync();
  }

  // ---------------------------------------------------------------- 글 명령 적용
  // fnModel(model, range|null): 모델 하나에 적용
  async function applyText(fnModel, { needSel = false } = {}) {
    if (edit) {
      syncModelFromDom();
      const r = selOffsets();
      const m = edit.tx.model;
      const rng = r && !r.collapsed ? { from: r.from, to: r.to } : allRange(m);
      fnModel(m, rng, !!(r && !r.collapsed));
      commitEditModel(r);
      return true;
    }
    if (!sel.length) return false;
    void needSel;
    return exec(() => {
      let any = false;
      for (const el of sel) {
        for (const tb of allTxBodies(el)) {
          const m = parseTxBody(tb);
          if (!m.editable) continue;
          fnModel(m, allRange(m), false);
          if (commit(m)) any = true;
        }
      }
      if (any) part().touch();
    }, { sel });
  }
  const runProps = (props) => applyText((m, rng) => applyRunProps(m, rng.from, rng.to, props));
  const paraProps = (fn) => applyText((m, rng, hadSel) => {
    const a = hadSel ? rng.from.p : 0;
    const b = hadSel ? rng.to.p : m.paras.length - 1;
    for (let i = a; i <= b; i++) fn(m.paras[i], m);
  });

  // ---------------------------------------------------------------- 서식 복사(57단계)
  // 한 번 누르면 기억하고, 다음에 누른 개체(또는 글 편집 중에 고른 글자)에 입힌다. 빈 곳이나 Esc 는 그만두기
  let painter = null;
  function setPainter(p) {
    painter = p;
    stage.style.cursor = p ? 'copy' : '';
    sync();
  }
  function copyFormat() {
    // 59단계: 휴대폰은 길게 눌러 글자를 고르므로 떼는 때를 알 수 없다. 고른 뒤 단추를 한 번 더 누르면 입힌다
    const at = edit ? selOffsets() : null;
    const spot = at && !at.collapsed ? { tb: edit.tx.model.tb, at: JSON.stringify([at.from, at.to]) } : null;
    if (painter) { const was = painter.spot; if (spot && !(was && was.tb === spot.tb && was.at === spot.at)) paintText(); else setPainter(null); return; }
    const sp = spanForState();
    const st = state();
    if (!st.has) return;
    const scale = sp ? (edit ? edit.tx.fontScale : (nodeOf(sel[0]) || {})._tx && nodeOf(sel[0])._tx.fontScale) || 1 : 1;
    const run = sp ? { b: st.bold, i: st.italic, u: st.underline, strike: st.strike, sz: Math.round((st.size / scale) * 2) / 2, color: st.color, font: st.font, baseline: st.sup ? 'sup' : st.sub ? 'sub' : null, highlight: /^rgb\(/.test(getComputedStyle(sp).backgroundColor) ? rgbHex(getComputedStyle(sp).backgroundColor) : null } : null;
    const look = !edit && sel.length === 1 ? copyLook(sel[0]) : null;
    if (!run && !look) { if (toast) toast(t('복사할 서식이 없습니다.'), true); return; }
    setPainter({ run, algn: sp && !edit ? st.jc : '', look, spot });
    if (toast) toast(t('서식을 복사했습니다. 서식을 입힐 개체를 누르거나 글자를 선택해 주세요.'));
  }
  // 편집 중인 글에서 고른 글자에 입힌다
  function paintText() {
    if (!painter || !edit) return;
    const r = selOffsets();
    if (!r || r.collapsed) return;
    const { run } = painter;
    setPainter(null);
    if (run) runProps(run);
  }
  // 58단계: 글자 위에서 끌면 고른 글자에만, 그냥 누르면 개체 전체에 입힌다. 누르는 순간 글 편집을 켜 두고 뗄 때 정한다
  function paintAt(e, node) {
    if (edit) { syncModelFromDom(); commitEditModel(); endEdit(true); } // 먼저 반영해 두면 화면을 다시 그리지 않아 누른 곳이 살아 있다
    const el = node._sh;
    const td = e.target.closest && e.target.closest('td');
    const cell = td && td._tx ? td : null;
    const tx = (cell || node)._tx;
    const tb = cell ? tx.model.tb : null;
    if (!painter.run || !tx || !tx.model.editable) { e.preventDefault(); paintShape(el, tb); return; }
    startEdit(node, cell, 'end');
    const touch = e.pointerType === 'touch';
    const done = (ev) => {
      document.removeEventListener('pointerup', done);
      document.removeEventListener('pointercancel', done);
      if (touch && painter && painter.spot) { if (toast) toast(t('글자를 고른 뒤 서식 복사를 한 번 더 눌러 주세요.')); return; } // 글자 일부에서 복사했으면 누른 곳의 글을 열어 두고 글자를 고르게 한다
      if (ev.type === 'pointercancel') { if (edit) endEdit(true); return; }
      setTimeout(() => {
        if (!painter) return;
        const r = edit ? selOffsets() : null;
        if (r && !r.collapsed) paintText(); else paintShape(el, tb);
      }, 0);
    };
    document.addEventListener('pointerup', done);
    document.addEventListener('pointercancel', done);
  }
  // cell: 표에서 누른 칸의 글(txBody)
  function paintShape(el, cell) {
    const p = painter;
    setPainter(null);
    exec(() => {
      let any = pasteLook(el, p.look);
      const apply = (m) => {
        if (!m.editable || !p.run) return;
        const all = allRange(m);
        applyRunProps(m, all.from, all.to, p.run);
        if (p.algn) for (const para of m.paras) setParaProp(para, 'algn', p.algn);
        if (commit(m)) any = true;
      };
      // 표는 누른 칸에만 입힌다
      if (shapeKind(el) === 'tbl') { if (cell) apply(parseTxBody(cell)); } else for (const tb of allTxBodies(el)) apply(parseTxBody(tb));
      if (any) part().touch();
      else if (toast) toast(t('이 개체에는 복사한 서식을 입힐 수 없습니다.'), true);
    }, { sel: [el] });
  }

  // ---------------------------------------------------------------- 상태(리본 표시용)
  function primaryNode() {
    if (edit) return edit.node;
    return sel.length && slideNode() ? nodeOf(sel[0]) : null;
  }
  function spanForState() {
    const node = primaryNode();
    if (!node) return null;
    if (edit) {
      const s = window.getSelection();
      if (s && s.rangeCount) {
        let n = s.getRangeAt(0).startContainer;
        if (n.nodeType === 3) n = n.parentElement;
        const sp = n && n.closest && n.closest('.pp-r');
        if (sp && edit.container.contains(sp)) return sp;
      }
    }
    return node.querySelector('.pp-r:not(.pp-end)') || node.querySelector('.pp-r');
  }
  const rgbHex = (c) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); return m ? '#' + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('') : ''; };
  function state() {
    const out = { has: !!(sel.length || edit), editing: !!edit, count: sel.length, kind: sel.length ? shapeKind(sel[0]) : '', font: '', size: 0, bold: false, italic: false, underline: false, strike: false, sup: false, sub: false, color: '', jc: '', list: '' };
    const sp = spanForState();
    if (sp) {
      const cs = getComputedStyle(sp);
      out.font = (cs.fontFamily.split(',')[0] || '').replace(/["']/g, '').trim();
      out.size = Math.round((parseFloat(cs.fontSize) / PT) * 2) / 2;
      out.bold = Number(cs.fontWeight) >= 600;
      out.italic = cs.fontStyle === 'italic';
      out.underline = cs.textDecorationLine.includes('underline');
      out.strike = cs.textDecorationLine.includes('line-through');
      out.sup = cs.verticalAlign === 'super';
      out.sub = cs.verticalAlign === 'sub';
      out.color = rgbHex(cs.color);
      const p = sp.closest('.pp-p');
      if (p) {
        const ta = p.style.textAlign;
        out.jc = ta === 'center' ? 'ctr' : ta === 'right' ? 'r' : ta === 'justify' ? 'just' : 'l';
        const bu = p.querySelector('.pp-bu');
        out.list = bu ? (/^[\dA-Za-z(]/.test(bu.textContent) ? 'number' : 'bullet') : '';
      }
    }
    return out;
  }
  function shapeStyleState() {
    const el = sel[0];
    const o = { fill: '', line: '', lineW: 0, canFill: false };
    if (!el) return o;
    o.canFill = canFill(el);
    const sc = slideCtx(deck, part());
    const spPr = child(el, 'spPr');
    const f = spPr ? fillOf(spPr, sc) : { type: null };
    if (f.type === 'solid') o.fill = f.color.hex;
    const l = spPr ? lineOf(child(spPr, 'ln'), sc) : null;
    if (l && l.css && !l.none) { o.line = /^#/.test(l.css) ? l.css : ''; o.lineW = l.w ? Math.round((l.w / PT) * 4) / 4 : 0; }
    return o;
  }

  // ---------------------------------------------------------------- 도형 명령
  const slideArea = () => ({ x: 0, y: 0, cx: deck.size.cx, cy: deck.size.cy });
  function alignSel(how) {
    const items = sel.map((el) => ({ el, f: frameOf(el) })).filter((i) => i.f).map((i) => ({ el: i.el, x: i.f.x, y: i.f.y, cx: i.f.cx, cy: i.f.cy }));
    if (!items.length) return;
    const bounds = items.length > 1 && !/^dist/.test(how) ? boundsOf(items) : slideArea();
    const res = alignPositions(items, how, /^dist/.test(how) ? null : bounds);
    if (!res.length) { if (toast) toast(t('가로/세로 간격 동일 맞춤은 도형 3개 이상을 골라야 합니다.'), true); return; }
    exec(() => { for (const r of res) { const it = items.find((x) => x.el === r.el); setXfrm(r.el, { x: r.x, y: r.y, cx: it.cx, cy: it.cy }); } part().touch(); }, { sel });
  }
  function selectedXmlIndex(el) { return topShapes(part()).indexOf(el); }
  async function insertFile() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/png,image/jpeg,image/gif';
    inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      await insertImageFile(f);
    });
    inp.click();
  }
  async function insertImageFile(f) {
    if (f.size > 25 * 1024 * 1024) { fail(userError('큼', t('그림은 25MB 이하만 넣을 수 있습니다.'))); return; }
    const bytes = new Uint8Array(await f.arrayBuffer());
    const ext = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'jpg' : bytes[0] === 0x47 && bytes[1] === 0x49 ? 'gif' : '';
    if (!ext) { fail(userError('형식', t('PNG, JPEG, GIF 그림만 넣을 수 있습니다.'))); return; }
    const size = await new Promise((res) => {
      const u = URL.createObjectURL(new Blob([bytes], { type: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext }));
      const im = new Image();
      im.onload = () => { res({ w: im.naturalWidth, h: im.naturalHeight }); URL.revokeObjectURL(u); };
      im.onerror = () => { res({ w: 0, h: 0 }); URL.revokeObjectURL(u); };
      im.src = u;
    });
    let el = null;
    await exec(() => { el = addPicture(deck, part(), bytes, ext, size.w, size.h); }, { sel: [] });
    if (el) setSel([el]);
  }
  wrap.addEventListener('paste', async (e) => {
    if (edit) return;
    const cd = e.clipboardData;
    if (!cd) return;
    const files = [...(cd.files || [])].filter((f) => /^image\/(png|jpeg|gif)$/.test(f.type));
    if (files.length) { e.preventDefault(); await insertImageFile(files[0]); return; }
    if (clipboard && clipboard.deck === deck) { e.preventDefault(); E.paste(); return; }
    const text = cd.getData('text/plain');
    if (text) { e.preventDefault(); let el = null; await exec(() => { el = addTextBox(deck, part(), text.slice(0, 5000)); }, { sel: [] }); if (el) setSel([el]); }
  });

  // ---------------------------------------------------------------- 키보드
  root.addEventListener('keydown', (e) => {
    if (edit) return;
    const tgt = e.target;
    if (tgt && (tgt.tagName === 'TEXTAREA' || tgt.tagName === 'INPUT')) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    if (mod && !e.altKey) {
      const lk = k.toLowerCase();
      if (lk === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (lk === 'y') { e.preventDefault(); redo(); return; }
      if (lk === 'a') { e.preventDefault(); setSel(topShapes(part())); return; }
      if (lk === 'c') { e.preventDefault(); E.copy(); return; }
      if (lk === 'x') { e.preventDefault(); E.cut(); return; }
      if (lk === 'd') { e.preventDefault(); E.duplicate(); return; }
      if (lk === 'v') return; // paste 이벤트로 처리
      return;
    }
    if (k === 'Delete' || k === 'Backspace') { if (sel.length) { e.preventDefault(); E.deleteShapes(); } return; }
    if (k === 'Escape') { if (painter) setPainter(null); else setSel([]); return; }
    if (k === 'F2' || k === 'Enter') { if (sel.length === 1) { e.preventDefault(); const n = nodeOf(sel[0]); if (n) beginEdit(n, null, 'end'); } return; }
    if (k.startsWith('Arrow') && sel.length) {
      e.preventDefault();
      const step = e.shiftKey ? 9525 * 10 : 9525;
      const dx = k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0;
      const dy = k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0;
      exec(() => { for (const el of sel) { const f = frameOf(el); if (f) setXfrm(el, { x: f.x + dx, y: f.y + dy, cx: f.cx, cy: f.cy }); } part().touch(); }, { sel });
      return;
    }
    if (k === 'PageDown') { e.preventDefault(); go(cur + 1); } else if (k === 'PageUp') { e.preventDefault(); go(cur - 1); } else if (k === 'Home' && !sel.length) { go(0); } else if (k === 'End' && !sel.length) { go(deck.count - 1); }
  });

  // ---------------------------------------------------------------- 공개 명령
  const E = {
    get cur() { return cur; },
    get deck() { return deck; },
    get view() { return view; },
    get editing() { return !!edit; },
    get selCount() { return sel.length; },
    get zoom() { return view.zoom; },
    scale, state, shapeStyleState,
    copyFormat, painting: () => !!painter,
    canUndo: () => si > 0,
    canRedo: () => si < states.length - 1,
    undo, redo,
    go,
    async start() { buildThumbs(); await refresh({ all: true }); },
    focus() { wrap.focus({ preventScroll: true }); },
    fit() {
      // 화면 높이에 맞춰 편집 영역 높이를 정한다(리본과 상태 줄을 뺀 나머지)
      const top = host.getBoundingClientRect().top;
      host.style.height = Math.max(320, Math.floor(window.innerHeight - top - 44)) + 'px';
      layout();
    },
    endEdit() { if (edit) endEdit(true); },
    flushEdit,
    markSaved() { savedSi = si; dirty(); },
    isDirty: () => si !== savedSi,
    // 슬라이드
    newSlide(layoutPath) {
      const lp = layoutPath || (deck.chainOf(deck.slide(cur).path).layout || deck.layouts()[0] || {}).path;
      if (!lp) return false;
      return exec(() => { const idx = deck.addSlide(cur, lp); cur = idx; }, { all: true, sel: [] });
    },
    duplicateSlide() { return exec(() => { cur = deck.duplicateSlide(cur); }, { all: true, sel: [] }); },
    deleteSlide() { return exec(() => { deck.deleteSlide(cur); cur = Math.min(cur, deck.count - 1); }, { all: true, sel: [] }); },
    moveSlide(from, to) { if (to < 0 || to >= deck.count || from === to) return false; return exec(() => { deck.moveSlide(from, to); cur = to; }, { all: true, sel: [] }); },
    toggleHidden() { return exec(() => deck.setHidden(cur, !deck.isHidden(cur)), { all: true }); },
    setLayout(path) { return exec(() => deck.setLayout(cur, path), { all: false, sel: [] }); },
    currentLayout: () => (deck.chainOf(deck.slide(cur).path).layout || {}).path || '',
    // 디자인
    setSize(cx, cy) { return exec(() => deck.setSize(cx, cy), { all: true, sel: [] }); },
    setBackground(color, all) { return exec(() => deck.setBackground(all ? 'all' : cur, color), { all: !!all }); },
    // 35B: 테마 색 묶음 바꾸기(모든 슬라이드), 고른 개체 하나의 나타나기 애니메이션 넣기/빼기
    setThemePalette(key) {
      const pal = paletteOf(key);
      if (!pal) return false;
      return exec(() => { if (!setThemeColors(deck, pal.colors, 'AllDoc ' + pal.key)) throw Object.assign(new Error('no theme'), { userMessage: t('이 파일에는 바꿀 테마 색이 없습니다.') }); }, { all: true, sel });
    },
    animKind() { if (sel.length !== 1) return null; const id = shapeId(sel[0]); return id ? animOf(part(), id) : null; },
    canAnim() { return sel.length === 1 && !!shapeId(sel[0]) && canEditAnim(part()); },
    setAnim(kind) {
      if (sel.length !== 1) { if (toast) toast(t('애니메이션을 줄 개체 하나를 먼저 고르세요.'), true); return false; }
      const id = shapeId(sel[0]);
      if (!id || !canEditAnim(part())) { if (toast) toast(t('이 슬라이드의 애니메이션 구조는 여기서 고칠 수 없습니다.'), true); return false; }
      return exec(() => { setAnim(part(), id, kind); }, { sel });
    },
    // 36B: 끝내기 효과, 애니메이션 창, 테마 색 하나씩
    exitKind() { if (sel.length !== 1) return null; const id = shapeId(sel[0]); return id ? exitOf(part(), id) : null; },
    setExit(kind) {
      if (sel.length !== 1) { if (toast) toast(t('애니메이션을 줄 개체 하나를 먼저 고르세요.'), true); return false; }
      const id = shapeId(sel[0]);
      if (!id || !canEditAnim(part())) { if (toast) toast(t('이 슬라이드의 애니메이션 구조는 여기서 고칠 수 없습니다.'), true); return false; }
      return exec(() => { setExit(part(), id, kind); }, { sel });
    },
    // 37B: 강조 효과와 직선 이동 경로
    emphKind() { if (sel.length !== 1) return null; const id = shapeId(sel[0]); return id ? emphOf(part(), id) : null; },
    setEmph(kind, color) {
      if (sel.length !== 1) { if (toast) toast(t('애니메이션을 줄 개체 하나를 먼저 고르세요.'), true); return false; }
      const id = shapeId(sel[0]);
      if (!id || !canEditAnim(part())) { if (toast) toast(t('이 슬라이드의 애니메이션 구조는 여기서 고칠 수 없습니다.'), true); return false; }
      return exec(() => { setEmph(part(), id, kind, color); }, { sel });
    },
    pathDir() { if (sel.length !== 1) return null; const id = shapeId(sel[0]); return id ? pathOf(part(), id) : null; },
    setPath(dir) {
      if (sel.length !== 1) { if (toast) toast(t('애니메이션을 줄 개체 하나를 먼저 고르세요.'), true); return false; }
      const id = shapeId(sel[0]);
      if (!id || !canEditAnim(part())) { if (toast) toast(t('이 슬라이드의 애니메이션 구조는 여기서 고칠 수 없습니다.'), true); return false; }
      return exec(() => { setPath(part(), id, dir); }, { sel });
    },
    canAnimSlide: () => canEditAnim(part()),
    listEffects: () => listEffects(part()),
    selectedSpid: () => (sel.length === 1 ? shapeId(sel[0]) : null),
    shapeLabel(spid) { const el = topShapes(part()).find((x) => shapeId(x) === String(spid)); return el ? (shapeName(el) || t('개체 {n}', { n: spid })) : t('개체 {n}', { n: spid }); },
    selectShape(spid) { const el = topShapes(part()).find((x) => shapeId(x) === String(spid)); if (el) setSel([el]); },
    moveEffect(i, d) { return exec(() => moveEffect(part(), i, d), { sel }); },
    setEffectProps(i, props) { return exec(() => setEffectProps(part(), i, props), { sel }); },
    removeEffect(i) { return exec(() => removeEffect(part(), i), { sel }); },
    canByPara: (spid) => paraCount(part(), spid) > 1,
    setByPara(i, on) { return exec(() => setByParagraph(part(), i, on), { sel }); },
    animPaneOpen: () => !!animPane && !animPane.el.hidden,
    toggleAnimPane(on) { if (!animPane) return; animPane.el.hidden = on === undefined ? !animPane.el.hidden : !on; animPane.render(); layout(); sync(); },
    async pickThemeColors() {
      const cur = readThemeColors(deck);
      const ch = await askThemeColors(cur);
      if (!ch || !Object.keys(ch).length) return false;
      return exec(() => { if (!setThemeColorSlots(deck, ch)) throw Object.assign(new Error('no theme'), { userMessage: t('이 파일에는 바꿀 테마 색이 없습니다.') }); }, { all: true, sel });
    },
    // 글자
    fontName: (n) => runProps({ font: n }),
    fontSize: (pt) => runProps({ sz: Math.max(1, Math.min(400, pt)) }),
    sizeStep(dir, stepFn) { const s = state(); const base = s.size || 18; return runProps({ sz: stepFn(base, dir) }); },
    bold() { return runProps({ b: !state().bold }); },
    italic() { return runProps({ i: !state().italic }); },
    underline() { return runProps({ u: !state().underline }); },
    strike() { return runProps({ strike: !state().strike }); },
    sup() { return runProps({ baseline: state().sup ? 'none' : 'sup' }); },
    sub() { return runProps({ baseline: state().sub ? 'none' : 'sub' }); },
    textColor: (c) => runProps({ color: c }),
    highlight: (c) => runProps({ highlight: c }),
    clearFormat() {
      return applyText((m, rng) => {
        // 지정한 글자 서식을 모두 지운다(자리 표시자 서식으로 돌아간다)
        for (let pi = rng.from.p; pi <= rng.to.p; pi++) for (const it of m.paras[pi].items) if (it.rPr && it.k === 'r') { it.rPr.attrs = it.rPr.attrs.filter((a) => !['b', 'i', 'u', 'strike', 'sz', 'baseline'].includes(a.name)); it.rPr.children = []; it.rPr.selfClosing = true; }
        void allRange;
      });
    },
    // 43단계: AI 고치기(모든 슬라이드의 글). 한 번에 되돌릴 수 있다
    aiItems() { if (edit) endEdit(true); return collectItems(deck); },
    aiSlides() { if (edit) endEdit(true); return slideInfo(deck); },
    aiApply(res, before, slides) {
      if (edit) endEdit(true);
      const back = deck.snapshot();
      let r;
      try {
        r = applyItems(collectItems(deck), res, before);
        if (slides) { const q = applySlides(deck, res, slides); r = { done: r.done + q.done, skipped: r.skipped + q.skipped }; }
      } catch (e) { deck.restore(back); refresh({ all: true }); throw e; }
      if (r.done) exec(() => {}, { all: true, sel: [], go: cur });
      return r;
    },
    // 문단
    align: (a) => paraProps((p) => setParaProp(p, 'algn', a)),
    bullet(kind) { const cur0 = state().list; return paraProps((p) => { if ((kind === 'number' && cur0 === 'number') || (kind === 'dot' && cur0 === 'bullet')) setParaProp(p, 'bullet', 'none'); else setParaProp(p, 'bullet', kind); }); },
    indent(dir) { return paraProps((p) => { const l = (readPPr(p.pPr).lvl || 0) + dir; setParaProp(p, 'lvl', Math.max(0, Math.min(8, l))); }); },
    lineSpacing: (v) => paraProps((p) => setParaProp(p, 'lnSpc', v)),
    // 도형
    fillColor(c) { if (!sel.length) return false; return exec(() => { let ok = false; for (const el of sel) ok = setFill(el, c === null ? 'none' : c) || ok; if (ok) part().touch(); }, { sel }); },
    lineColor(c) { return exec(() => { for (const el of sel) setLine(el, c ? { color: c } : { none: true }); part().touch(); }, { sel }); },
    lineWidth(pt) { return exec(() => { for (const el of sel) setLine(el, { widthPt: pt }); part().touch(); }, { sel }); },
    lineDash(d) { return exec(() => { for (const el of sel) setLine(el, { dash: d }); part().touch(); }, { sel }); },
    arrange(how) { if (!sel.length) return false; return exec(() => { const els = how === 'front' || how === 'forward' ? [...sel].sort((a, b) => selectedXmlIndex(b) - selectedXmlIndex(a)) : [...sel].sort((a, b) => selectedXmlIndex(a) - selectedXmlIndex(b)); for (const el of els) zOrder(part(), el, how); }, { sel }); },
    align2: alignSel,
    flip(axis) { return exec(() => { for (const el of sel) { const f = frameOf(el); if (f) setXfrm(el, { x: f.x, y: f.y, cx: f.cx, cy: f.cy, ...(axis === 'h' ? { flipH: !f.flipH } : { flipV: !f.flipV }) }); } part().touch(); }, { sel }); },
    rotateLeft90() { return exec(() => { for (const el of sel) { const f = frameOf(el); if (f) setXfrm(el, { x: f.x, y: f.y, cx: f.cx, cy: f.cy, rot: (f.rot + 270) % 360 }); } part().touch(); }, { sel }); },
    // 34C: 대/소문자 바꾸기(글 편집 중이면 고른 글자, 아니면 고른 개체의 모든 글), 글 편집 중 커서 자리에 글 넣기
    changeCase(mode) { return applyText((m, rng) => { changeRunCase(m, rng.from, rng.to, mode); }); },
    insertText(txt) {
      if (!edit || !txt) { if (toast) toast(t('글상자 안을 눌러 글을 고치는 중에만 넣을 수 있습니다.'), true); return false; }
      edit.container.focus();
      try { document.execCommand('insertText', false, String(txt)); } catch { /* 무시 */ }
      edit.changed = true;
      return true;
    },
    editing: () => !!edit,
    rotate90() { return exec(() => { for (const el of sel) { const f = frameOf(el); if (f) setXfrm(el, { x: f.x, y: f.y, cx: f.cx, cy: f.cy, rot: (f.rot + 90) % 360 }); } part().touch(); }, { sel }); },
    deleteShapes() { if (!sel.length) return false; const del = [...sel]; return exec(() => { for (const el of del) removeShape(part(), el); }, { sel: [] }); },
    // 삽입
    async insertTextBox() { let el = null; await exec(() => { el = addTextBox(deck, part()); }, { sel: [] }); if (el) { setSel([el]); const n = nodeOf(el); if (n) beginEdit(n, null, 'all'); } },
    async insertShape(prst) { let el = null; await exec(() => { el = addShape(deck, part(), prst); }, { sel: [] }); if (el) setSel([el]); },
    insertPicture: insertFile,
    async insertTable(r, c) { let el = null; await exec(() => { el = addTable(deck, part(), r, c); }, { sel: [] }); if (el) setSel([el]); },
    // 클립보드
    copy() {
      if (!sel.length) return false;
      try { clipboard = { deck, items: sel.map((el) => exportShape(deck, part(), el)) }; if (toast) toast(t('복사했습니다.')); return true; } catch (e) { fail(e); return false; }
    },
    cut() { if (E.copy()) return E.deleteShapes(); return false; },
    async paste() {
      if (!clipboard || clipboard.deck !== deck) { if (toast) toast(clipboard ? t('다른 파일에서 복사한 개체는 붙여넣지 못합니다.') : t('붙여넣을 개체가 없습니다. 개체를 먼저 복사해 주세요.'), true); return false; }
      const made = [];
      const ok = await exec(() => { for (const it of clipboard.items) made.push(importShape(deck, part(), it)); }, { sel: [] });
      if (ok) setSel(made);
      return ok;
    },
    async duplicate() {
      if (!sel.length) return false;
      let items;
      try { items = sel.map((el) => exportShape(deck, part(), el)); } catch (e) { fail(e); return false; }
      const made = [];
      const ok = await exec(() => { for (const it of items) made.push(importShape(deck, part(), it)); }, { sel: [] });
      if (ok) setSel(made);
      return ok;
    },
    selectAll() { setSel(topShapes(part())); },
    // 보기
    setZoom(z) { view.zoom = clampZoom(z); layout(); sync(); },
    zoomIn() { E.setZoom(nextPreset(view.zoom)); },
    zoomOut() { E.setZoom(prevPreset(view.zoom)); },
    zoomFit() { E.setZoom(1); },
    toggleNotes() { view.notes = !view.notes; notesBox.hidden = !view.notes; layout(); sync(); },
    notesOpen: () => view.notes,
    stats() {
      let words = 0;
      let chars = 0;
      for (let i = 0; i < deck.count; i++) {
        for (const el of topShapes(deck.slide(i).part)) for (const tb of allTxBodies(el)) { const txt = textOf(tb); chars += txt.length; words += (txt.match(/\S+/g) || []).length; }
      }
      return { slides: deck.count, words, chars };
    },
    shapeInfo() { return sel.length === 1 ? { kind: shapeKind(sel[0]), name: shapeName(sel[0]), ph: phOf(sel[0]) } : null; },
    dispose() {
      disposed = true;
      if (io) io.disconnect();
      root.remove();
    },
  };
  new ResizeObserver(() => { if (!disposed) layout(); }).observe(wrap);
  void T;
  void resolvePath;
  void getAttr;
  void paraLen;
  animPane = createAnimPane(E);
  root.appendChild(animPane.el);
  return E;
}
