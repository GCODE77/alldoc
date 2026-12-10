// 화이트보드 뷰어 (13단계): 도형을 눌러 선택 -> 글 고치기, 끌어서 이동, 펜으로 그리기, 삭제(확인), 되돌리기(100단계), 확대·축소·화면에 맞추기.
// 마인드맵·drawio 뷰어와 같은 계약: 보이는 탭에서만 그리고(onShow), 숨기면 SVG 를 비운다(onHide, 편집 상태는 모델에 남음).
// 입력은 pointer events 하나로 마우스·터치·펜을 다룬다. 요소 위에서는 touch-action:none(끌기), 빈 곳에서는 스크롤, 펜 모드에서는 어디서나 none.
import { t } from '../common/i18n.js';
import { openWhiteboard, WB_MIME } from './wbmodel.js';
import { layoutScene, buildWhiteboardSvg } from './wbsvg.js';
import { svgEl } from '../common/svgsafe.js';
import { serializeSvgElement } from '../export/svgdom.js';
import { formatSize } from '../common/fileio.js';
import { askConfirm } from '../common/ui.js';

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

export async function mountWhiteboard(container, { name, bytes, setSaveEnabled, startedAt }) {
  const model = openWhiteboard(bytes, name);
  let zoom = 1;
  let selIdx = -1; // 선택한 요소의 배열 번호
  let layout = null;
  let origin = null;
  let svg = null;
  let needsDraw = true;
  let savedScroll = null;
  let fitPending = true;
  let disposed = false;
  let mode = 'select';
  let gesture = null;

  const root = el('div', { class: 'mm-root wb-root', id: 'wb-root' });
  const types = model.countByType();
  const info = el('div', { class: 'fileinfo', id: 'wb-info' });
  const setInfo = () => {
    info.textContent = name + ' | ' + t('화이트보드') + ' | ' + t('요소 {n}개', { n: model.count() }) + ' | ' + formatSize(bytes.length);
  };
  setInfo();
  root.appendChild(info);
  root.appendChild(el('div', { class: 'notice', id: 'wb-note' }, t('사각형, 타원, 마름모, 선, 화살표, 글, 손그림을 그립니다. 그림, 틀 등 그 밖의 요소는 회색 상자로 보이며 저장해도 그대로입니다. 도형을 누르면 글을 고치고, 끌면 옮기며(안의 글과 화살표 끝이 따라옴), 펜으로 그릴 수 있습니다. 손그림 느낌과 원본 글꼴은 쓰지 않아 모양이 조금 다를 수 있습니다.')));

  const bar = el('div', { class: 'mm-bar', id: 'wb-bar' });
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

  const say = (m, err) => {
    status.textContent = m;
    status.classList.toggle('err', !!err);
  };
  const selEl = () => (selIdx >= 0 ? model.elements[selIdx] : null);
  function updateButtons() {
    const s = selEl();
    const live = !!s && s.isDeleted !== true;
    if (!live) selIdx = -1;
    const canText = live && model.canEditText(s);
    bOk.disabled = !canText;
    input.disabled = !canText;
    bDel.disabled = !live;
    bUndo.disabled = !model.canUndo;
    bUndo.textContent = t('되돌리기');
    bSel.setAttribute('aria-pressed', String(mode === 'select'));
    bPen.setAttribute('aria-pressed', String(mode === 'pen'));
    bSel.classList.toggle('accent', mode === 'select');
    bPen.classList.toggle('accent', mode === 'pen');
    scroll.classList.toggle('wb-pen', mode === 'pen');
    selLabel.textContent = !live ? t('고칠 도형이나 글을 눌러 주세요') : t('선택: {kind}', { kind: KIND[s.type] || t('요소({type})', { type: String(s.type).slice(0, 20) }) }) + (canText ? ' "' + model.getText(s).replace(/\s+/g, ' ').slice(0, 30) + '"' : t(' (글 없음)'));
  }
  function afterChange() {
    setSaveEnabled(model.dirty);
    setInfo();
  }

  function draw({ fit = false, keep = null } = {}) {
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
    svg = buildWhiteboardSvg(model, layout, { zoom, selectedIdx: selIdx, origin });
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
  }
  function select(idx) {
    selIdx = idx;
    const s = selEl();
    input.value = s && model.canEditText(s) ? model.getText(s) : '';
    draw({ keep: 'same' });
    updateButtons();
  }

  const setZoom = (z) => {
    zoom = Math.max(ZMIN, Math.min(ZMAX, z));
    draw({ keep: 'center' });
  };
  bIn.addEventListener('click', () => setZoom(zoom * 1.25));
  bOut.addEventListener('click', () => setZoom(zoom / 1.25));
  bFit.addEventListener('click', () => draw({ fit: true }));
  function setMode(m) {
    mode = m;
    updateButtons();
    say(m === 'pen' ? t('펜 모드: 화면을 손가락이나 마우스로 그으면 선이 추가됩니다. 스크롤은 선택 모드에서 하세요.') : '');
  }
  bSel.addEventListener('click', () => setMode('select'));
  bPen.addEventListener('click', () => setMode('pen'));
  bUndo.addEventListener('click', () => {
    if (!model.undo()) return say(t('되돌릴 내용이 없습니다.'));
    input.value = '';
    const s = selEl();
    if (s && s.isDeleted !== true && model.canEditText(s)) input.value = model.getText(s);
    afterChange();
    draw({ keep: 'same' });
    updateButtons();
    say(t('되돌렸습니다.'));
  });

  // ---- 포인터(마우스·터치·펜) ----
  const toScene = (cx, cy) => {
    const r = svg.getBoundingClientRect();
    return [origin.x + (cx - r.left) / zoom, origin.y + (cy - r.top) / zoom];
  };
  function groupsOf(idx) {
    // 이동 미리보기로 같이 움직일 그림 조각들(data-id 가 같이 움직일 요소의 선택 번호인 것)
    const set = model.moveSet(model.elements[idx]);
    const targets = new Set();
    for (const e of set) {
      const it = layout.items.find((i) => i.el === e);
      if (it) targets.add(String(it.target));
    }
    return [...svg.querySelectorAll('[data-kind="el"]')].filter((g) => targets.has(g.getAttribute('data-id')));
  }
  scroll.addEventListener('pointerdown', (e) => {
    if (!svg || gesture || (e.pointerType === 'mouse' && e.button !== 0) || !e.isPrimary) return;
    if (mode === 'pen') {
      const p = toScene(e.clientX, e.clientY);
      const path = svgEl('path', { d: 'M' + p[0] + ' ' + p[1], fill: 'none', stroke: '#1e1e1e', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'pointer-events': 'none' });
      svg.appendChild(path);
      gesture = { kind: 'pen', id: e.pointerId, pts: [p], path };
    } else {
      const g = e.target.closest && e.target.closest('[data-kind="el"]');
      gesture = { kind: g ? 'maybe-move' : 'bg', id: e.pointerId, idx: g ? Number(g.getAttribute('data-id')) : -1, sx: e.clientX, sy: e.clientY, moving: false, nodes: [] };
    }
    try {
      scroll.setPointerCapture(e.pointerId);
    } catch {
      /* 합성 이벤트 등 */
    }
    if (mode === 'pen') e.preventDefault();
  });
  scroll.addEventListener('pointermove', (e) => {
    if (!gesture || e.pointerId !== gesture.id) return;
    if (gesture.kind === 'pen') {
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const ev of evs.length ? evs : [e]) {
        const p = toScene(ev.clientX, ev.clientY);
        gesture.pts.push(p);
        gesture.path.setAttribute('d', gesture.path.getAttribute('d') + ' L' + Math.round(p[0] * 10) / 10 + ' ' + Math.round(p[1] * 10) / 10);
      }
      e.preventDefault();
    } else if (gesture.kind === 'maybe-move') {
      const dx = e.clientX - gesture.sx;
      const dy = e.clientY - gesture.sy;
      if (!gesture.moving && Math.hypot(dx, dy) < DRAG_PX) return;
      if (!gesture.moving) {
        gesture.moving = true;
        gesture.nodes = groupsOf(gesture.idx);
      }
      for (const n of gesture.nodes) n.setAttribute('transform', 'translate(' + dx / zoom + ' ' + dy / zoom + ')');
      e.preventDefault();
    }
  });
  function endGesture(e, cancel) {
    if (!gesture || e.pointerId !== gesture.id) return;
    const g = gesture;
    gesture = null;
    try {
      scroll.releasePointerCapture(e.pointerId);
    } catch {
      /* 무시 */
    }
    if (g.kind === 'pen') {
      g.path.remove();
      if (cancel) return;
      const made = model.addStroke(g.pts);
      if (made) {
        afterChange();
        draw({ keep: 'same' });
        updateButtons();
        say(t('선을 추가했습니다.'));
      }
    } else if (g.kind === 'maybe-move') {
      if (cancel) {
        for (const n of g.nodes) n.removeAttribute('transform');
        return;
      }
      if (g.moving) {
        const dx = (e.clientX - g.sx) / zoom;
        const dy = (e.clientY - g.sy) / zoom;
        const target = model.elements[g.idx];
        if (model.move(target, dx, dy)) {
          afterChange();
          say(t('옮겼습니다.'));
        }
        selIdx = g.idx;
        input.value = model.canEditText(target) ? model.getText(target) : '';
        draw({ keep: 'same' });
        updateButtons();
      } else select(g.idx);
    } else if (g.kind === 'bg' && !cancel) {
      if (selIdx >= 0) {
        input.value = '';
        select(-1);
      }
    }
  }
  scroll.addEventListener('pointerup', (e) => endGesture(e, false));
  scroll.addEventListener('pointercancel', (e) => endGesture(e, true));
  scroll.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selIdx >= 0) select(-1);
  });

  function commit() {
    const s = selEl();
    if (!s) return say(t('고칠 도형이나 글을 먼저 눌러 주세요.'), true);
    let changed;
    try {
      changed = model.setText(s, input.value);
    } catch (err) {
      return say((err && err.userMessage) || t('이 요소를 고치지 못했습니다.'), true);
    }
    if (!changed) return say(t('바뀐 내용이 없습니다.'));
    afterChange();
    draw({ keep: 'same' });
    updateButtons();
    say(t('글을 바꿨습니다.'));
    input.blur();
  }
  bOk.addEventListener('click', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') input.blur();
  });
  bDel.addEventListener('click', async () => {
    const s = selEl();
    if (!s) return say(t('지울 요소를 먼저 눌러 주세요.'), true);
    const ok = await askConfirm(t('선택한 {kind}을(를) 지울까요? 안에 든 글도 함께 지워지며, "되돌리기"로 복구할 수 있습니다.', { kind: KIND[s.type] || t('요소') }), { okLabel: t('지우기'), title: t('요소 삭제') });
    if (!ok || disposed) return;
    if (model.remove(s)) {
      afterChange();
      selIdx = -1;
      input.value = '';
      draw({ keep: 'same' });
      updateButtons();
      say(t('지웠습니다.'));
    }
  });

  updateButtons();
  draw({ fit: true });
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  return {
    canSave: false,
    dynamicSave: true,
    async getSave() {
      const out = model.save();
      return { bytes: out, mime: WB_MIME };
    },
    // 23단계 내보내기: 전체 장면을 선택 표시 없이 100% 크기로 다시 만든 SVG 문자열
    exportSvg() {
      const lay = layoutScene(model);
      return serializeSvgElement(buildWhiteboardSvg(model, lay, { zoom: 1, selectedIdx: -1, origin: { x: lay.minX, y: lay.minY } }));
    },
    getState() {
      return { format: 'whiteboard', count: model.count(), types, zoom, mode, drawn: !!svg && !needsDraw, openMs, dirty: model.dirty, undoDepth: model.undoStack.length, selected: selIdx >= 0 ? model.getText(selEl()) || String(selEl().type) : null };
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
      gesture = null;
      scroll.replaceChildren();
      svg = null;
      needsDraw = true;
    },
    dispose() {
      disposed = true;
    },
  };
}
