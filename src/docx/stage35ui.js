// 35A 워드 화면 기능(브라우저 전용): 다단 표시, 워터마크 표시, 도형 넣기·고르기·옮기기·크기·색·지우기, 분할 보기.
// 저장 형식은 pkg.js(setCols, setWatermark)와 shapes.js 가 맡는다. 여기서는 DOM 과 명령만 다룬다.
import { newShapeAttrs, shapeAttrs, shapeCss, scaleKids } from './shapes.js';
import { dialog } from './commands.js';
import { t } from '../common/i18n.js';

const TWIPS_PX = 15;
const hex6 = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.slice(1).toUpperCase() : null);

export function installStage35(ed, C, ctx) {
  const { pkg, body, page, scroller, host } = ed;
  const toast = ctx.toast;
  const listeners = [];
  const on = (tg, ty, fn, o) => { tg.addEventListener(ty, fn, o); listeners.push([tg, ty, fn, o]); };

  // ------------------------------------------------------------ 다단, 워터마크 표시
  const wm = document.createElement('div');
  wm.className = 'dx-wm';
  wm.setAttribute('aria-hidden', 'true');
  page.appendChild(wm);
  ed.wmText = null;
  function applySect() {
    const c = pkg.getCols();
    if (c.num > 1) { body.style.columnCount = String(c.num); body.style.columnGap = c.space / TWIPS_PX + 'px'; body.style.columnRule = '1px dashed rgba(0,0,0,.08)'; }
    else { body.style.columnCount = ''; body.style.columnGap = ''; body.style.columnRule = ''; }
    wm.textContent = ed.wmText || '';
    wm.hidden = !ed.wmText;
    if (ed.afterSect) ed.afterSect();
    mirrorSoon();
  }
  ed.applySect = applySect;
  pkg.getWatermark().then((x) => { ed.wmText = x; applySect(); }).catch(() => { /* 읽기 실패면 표시만 안 함 */ });
  applySect();

  C.colsNum = () => pkg.getCols().num;
  C.setCols = (n) => {
    if (pkg.sectCount() > 1) toast(t('구역이 여러 개인 문서입니다. 마지막 구역의 단만 바꿉니다.'));
    pkg.setCols(n);
    applySect();
    ctx.dirty();
    ctx.sync();
  };
  C.watermarkText = () => ed.wmText;
  C.setWatermark = async (text) => {
    try { await pkg.setWatermark(text || null); } catch (e) { toast((e && e.userMessage) || t('워터마크를 바꾸지 못했습니다.'), true); return; }
    ed.wmText = text || null;
    applySect();
    ctx.dirty();
    ctx.sync();
  };
  C.customWatermark = async () => {
    const v = await dialog(t('워터마크'), [{ id: 'text', label: t('워터마크 글'), type: 'text', value: ed.wmText || '' }]);
    if (!v) return;
    const s = String(v.text || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40);
    if (!s) { toast(t('워터마크 글을 입력해 주세요.'), true); return; }
    await C.setWatermark(s);
  };

  // ------------------------------------------------------------ 도형
  ed.selShape = null;
  const setAttrs = (sp, a) => { for (const [k, v] of Object.entries(a)) sp.setAttribute(k, v); sp.setAttribute('style', shapeCss(attrsOf(sp))); };
  function attrsOf(sp) { const a = {}; for (const x of sp.attributes) a[x.name] = x.value; return a; }
  function selectShape(sp) {
    if (ed.selShape === sp) return;
    for (const s of body.querySelectorAll('.dx-shape[data-ui-sel]')) s.removeAttribute('data-ui-sel');
    ed.selShape = sp && body.contains(sp) ? sp : null;
    if (ed.selShape) ed.selShape.setAttribute('data-ui-sel', '1');
    ctx.sync();
  }
  ed.selectShape = selectShape;
  C.hasShape = () => !!(ed.selShape && body.contains(ed.selShape));

  C.insertShape = (kind) => {
    const r = ed.curRange();
    let p = r ? ed.closestP(r.startContainer) : null;
    if (!p) p = body.querySelector(':scope > p');
    if (!p) { toast(t('본문을 먼저 눌러 위치를 정해 주세요.'), true); return; }
    ed.checkpoint();
    const a = newShapeAttrs(kind, 20, 0);
    if (kind === 'textbox') a['data-txt'] = t('글을 입력하세요');
    const sa = shapeAttrs(a);
    const sp = document.createElement('span');
    for (const [k, v] of Object.entries(sa)) sp.setAttribute(k, v);
    if (a['data-txt']) sp.textContent = a['data-txt'];
    p.insertBefore(sp, p.firstChild);
    ed.changed();
    selectShape(sp);
  };
  const withShape = (fn) => { if (!C.hasShape()) { toast(t('도형을 먼저 눌러 고르세요.'), true); return; } ed.checkpoint(); fn(ed.selShape); ed.changed(); ctx.sync(); };
  C.shapeFill = (c) => withShape((sp) => setAttrs(sp, { 'data-fill': hex6(c) || 'none' }));
  C.shapeLine = (c) => withShape((sp) => setAttrs(sp, { 'data-line': hex6(c) || 'none' }));
  C.shapeDelete = () => withShape((sp) => { sp.remove(); ed.selShape = null; });
  C.shapeText = async () => {
    if (!C.hasShape()) { toast(t('도형을 먼저 눌러 고르세요.'), true); return; }
    const sp = ed.selShape;
    const v = await dialog(t('도형 글'), [{ id: 'txt', label: t('도형 안 글(여러 줄 가능)'), type: 'textarea', value: sp.getAttribute('data-txt') || '' }]);
    if (!v) return;
    const s = String(v.txt || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').slice(0, 2000);
    ed.checkpoint();
    setAttrs(sp, { 'data-txt': s });
    sp.textContent = s;
    ed.changed();
  };
  C.shapeSize = async () => {
    if (!C.hasShape()) return;
    const sp = ed.selShape;
    const v = await dialog(t('도형 크기'), [
      { id: 'w', label: t('너비(px)'), type: 'number', value: sp.getAttribute('data-w'), min: 4, max: 2000, step: 1 },
      { id: 'h', label: t('높이(px)'), type: 'number', value: sp.getAttribute('data-h'), min: 4, max: 2000, step: 1 },
    ]);
    if (!v) return;
    const w = Math.round(Number(v.w));
    const hh = Math.round(Number(v.h));
    if (!(w >= 4 && w <= 2000 && hh >= 4 && hh <= 2000)) { toast(t('크기 값이 올바르지 않습니다.'), true); return; }
    withShape((s) => setAttrs(s, { 'data-w': String(w), 'data-h': String(hh) }));
  };

  // 끌어 옮기기, 오른쪽 아래 모서리로 크기 바꾸기
  let drag = null;
  on(body, 'pointerdown', (e) => {
    const sp = e.target.closest && e.target.closest('.dx-shape');
    if (!sp || !body.contains(sp)) { if (ed.selShape) selectShape(null); return; }
    e.preventDefault();
    if (document.activeElement !== body) body.focus({ preventScroll: true });
    selectShape(sp);
    const rc = sp.getBoundingClientRect();
    const resize = e.clientX > rc.right - 14 && e.clientY > rc.bottom - 14;
    const anchored = sp.getAttribute('data-mode') !== 'i';
    if (!anchored && !resize) return;
    drag = { sp, id: e.pointerId, x0: e.clientX, y0: e.clientY, resize, moved: false,
      a: ['data-x', 'data-y', 'data-w', 'data-h'].map((k) => Number(sp.getAttribute(k)) || 0),
      // 37A: 그룹 크기를 바꾸면 안 도형도 같은 비율로
      kids: resize && sp.getAttribute('data-shp') === 'group' ? [...sp.children].filter((c) => c.hasAttribute('data-shp')).map((c) => [c, attrsOf(c)]) : null };
    ed.checkpoint();
    try { sp.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
  });
  on(body, 'pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const z = ed.zoom || 1;
    const dx = Math.round((e.clientX - drag.x0) / z);
    const dy = Math.round((e.clientY - drag.y0) / z);
    if (!dx && !dy) return;
    drag.moved = true;
    const [x, y, w, hh] = drag.a;
    if (drag.resize) {
      const nw = Math.max(8, w + dx);
      const nh = Math.max(8, hh + dy);
      setAttrs(drag.sp, { 'data-w': String(nw), 'data-h': String(nh) });
      if (drag.kids && w > 0 && hh > 0) {
        const scaled = scaleKids(drag.kids.map((x) => x[1]), nw / w, nh / hh);
        drag.kids.forEach(([c], i) => setAttrs(c, { 'data-x': scaled[i]['data-x'], 'data-y': scaled[i]['data-y'], 'data-w': scaled[i]['data-w'], 'data-h': scaled[i]['data-h'] }));
      }
    }
    else setAttrs(drag.sp, { 'data-x': String(x + dx), 'data-y': String(y + dy) });
  });
  const endDrag = (e) => { if (!drag || e.pointerId !== drag.id) return; const moved = drag.moved; drag = null; if (moved) ed.changed(); };
  on(body, 'pointerup', endDrag);
  on(body, 'pointercancel', endDrag);
  on(body, 'dblclick', (e) => { const sp = e.target.closest && e.target.closest('.dx-shape'); if (sp && body.contains(sp)) { e.preventDefault(); selectShape(sp); C.shapeText(); } });
  on(body, 'keydown', (e) => {
    if (!C.hasShape()) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); C.shapeDelete(); return; }
    if (e.key === 'Escape') { selectShape(null); return; }
    const step = e.shiftKey ? 10 : 1;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv && ed.selShape.getAttribute('data-mode') !== 'i') {
      e.preventDefault();
      const sp = ed.selShape;
      ed.checkpoint();
      setAttrs(sp, { 'data-x': String((Number(sp.getAttribute('data-x')) || 0) + mv[0]), 'data-y': String((Number(sp.getAttribute('data-y')) || 0) + mv[1]) });
      ed.changed();
      return;
    }
    if (!mv && e.key.length === 1) selectShape(null);
  }, true);

  // ------------------------------------------------------------ 분할 보기
  // 36A: 두 창 가운데 한쪽에만 실제 편집 본문(page)이 있고, 다른 쪽은 읽기 전용 복사본이다. 복사본 창을 누르면
  // 실제 본문과 복사본 자리를 맞바꾼다. 그래서 어느 창에서든 서식 명령, 붙여넣기, 도형 끌기가 실제 본문에 그대로 적용된다.
  const pane2 = document.createElement('div');
  pane2.className = 'dx-scroll dx-split2';
  pane2.hidden = true;
  const zoom2 = document.createElement('div');
  zoom2.className = 'dx-zoom';
  pane2.appendChild(zoom2);
  host.appendChild(pane2);
  ed.split = false;
  ed.splitPane = () => (ed.split && zoom2.contains(page) ? 'bottom' : 'top');
  let mirror = null;
  let mTimer = 0;
  const zoomTop = page.parentElement;
  function buildMirror() {
    if (!ed.split) return;
    const other = zoom2.contains(page) ? scroller : pane2;
    const st = other.scrollTop;
    const cp = page.cloneNode(true);
    for (const x of cp.querySelectorAll('[id]')) x.removeAttribute('id');
    for (const x of cp.querySelectorAll('[data-ui-sel]')) x.removeAttribute('data-ui-sel');
    for (const x of cp.querySelectorAll('.dx-rot')) x.remove();
    cp.classList.add('dx-mirror');
    const mb = cp.querySelector('.dx-body');
    mb.removeAttribute('contenteditable');
    mb.setAttribute('aria-label', t('분할 보기 아래 창'));
    mb.setAttribute('title', t('누르면 이 창에서 고칠 수 있습니다'));
    if (mirror && mirror.isConnected) mirror.replaceWith(cp);
    else (other === scroller ? zoomTop : zoom2).appendChild(cp);
    mirror = cp;
    zoom2.style.zoom = String(ed.zoom || 1);
    other.scrollTop = st;
  }
  function mirrorSoon() { if (!ed.split) return; clearTimeout(mTimer); mTimer = setTimeout(buildMirror, 200); }
  ed.mirrorSoon = mirrorSoon;
  // 복사본 쪽 경로(자식 번호 목록)
  const pathIn = (root, node) => { const out = []; let n = node; while (n && n !== root) { const par = n.parentNode; if (!par) return null; out.unshift(Array.prototype.indexOf.call(par.childNodes, n)); n = par; } return n === root ? out : null; };
  const nodeIn = (root, path) => { let n = root; for (const i of path) { n = n && n.childNodes[i]; } return n || null; };
  function swapPanes() {
    const s1 = scroller.scrollTop;
    const s2 = pane2.scrollTop;
    const ph = document.createComment('');
    page.replaceWith(ph);
    mirror.replaceWith(page);
    ph.replaceWith(mirror);
    scroller.scrollTop = s1;
    pane2.scrollTop = s2;
  }
  ed.activatePane = (which) => {
    if (!ed.split || !mirror || ed.splitPane() === which) return;
    swapPanes();
    ctx.sync();
  };
  on(host, 'pointerdown', (e) => {
    if (!ed.split || !mirror || !mirror.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    const mb = mirror.querySelector('.dx-body');
    let caret = null;
    if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(e.clientX, e.clientY); if (c) caret = { n: c.offsetNode, o: c.offset }; }
    else if (document.caretRangeFromPoint) { const c = document.caretRangeFromPoint(e.clientX, e.clientY); if (c) caret = { n: c.startContainer, o: c.startOffset }; }
    const shp = e.target.closest && e.target.closest('.dx-shape');
    const shPath = shp && mb.contains(shp) ? pathIn(mb, shp) : null;
    const cPath = caret && mb.contains(caret.n) ? pathIn(mb, caret.n) : null;
    swapPanes();
    body.focus({ preventScroll: true });
    if (shPath) { const sp = nodeIn(body, shPath); if (sp && sp.classList && sp.classList.contains('dx-shape')) ed.selectShape(sp); }
    else if (cPath) {
      const n = nodeIn(body, cPath);
      if (n) {
        try {
          const max = n.nodeType === 3 ? n.nodeValue.length : n.childNodes.length;
          const sel = document.getSelection();
          const o = Math.min(caret.o, max);
          sel.setBaseAndExtent(n, o, n, o);
        } catch { /* 커서를 못 옮기면 그대로 */ }
      }
    }
    ctx.sync();
  }, true);
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(() => mirrorSoon()) : null;
  const origFit = ed.fit;
  ed.fit = () => {
    origFit();
    if (!ed.split) return;
    const hh = parseFloat(scroller.style.height) || 400;
    const half = Math.max(140, Math.floor((hh - 8) / 2));
    scroller.style.height = half + 'px';
    pane2.style.height = half + 'px';
    zoom2.style.zoom = String(ed.zoom || 1);
  };
  C.splitOn = () => ed.split;
  C.toggleSplit = () => {
    ed.split = !ed.split;
    pane2.hidden = !ed.split;
    host.classList.toggle('dx-split', ed.split);
    if (ed.split) {
      if (mo) mo.observe(page, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style', 'class', 'dxsl', 'data-x', 'data-y', 'data-w', 'data-h', 'data-fill', 'data-line', 'data-txt', 'data-jc', 'data-sid', 'data-rot', 'data-sx'] });
      buildMirror();
      pane2.scrollTop = scroller.scrollTop;
    } else {
      if (mo) mo.disconnect();
      clearTimeout(mTimer);
      if (zoom2.contains(page)) swapPanes();
      if (mirror) mirror.remove();
      mirror = null;
      zoom2.replaceChildren();
    }
    ed.fit();
    ctx.sync();
  };
  const origZoom = ed.setZoom;
  ed.setZoom = (z) => { origZoom(z); zoom2.style.zoom = String(ed.zoom || 1); };
  const origApplyPage = ed.applyPage;
  ed.applyPage = () => { origApplyPage(); mirrorSoon(); };

  return () => {
    clearTimeout(mTimer);
    if (mo) mo.disconnect();
    for (const [tg, ty, fn, o] of listeners) tg.removeEventListener(ty, fn, o);
  };
}
