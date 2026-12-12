// 마인드맵 뷰어 (11단계 + 28단계 리본): .xmind / .mm / .opml. SVG 트리 보기(스크롤, 확대·축소, 화면에 맞추기, 가지 접기·펼치기),
// 가지 선택 후 글 고치기, 가지 추가/형제 추가/삭제, 28단계: 서식(굵게, 글자색, 채움색, 크기), 가지 선 모양·색, 메모, 링크,
// 끌어서 부모 바꾸기, 위/아래/들여쓰기/내어쓰기 이동, 레이아웃 방향(오른쪽/왼쪽/양쪽), 개요 패널, 되돌리기(저장 바이트 스냅숏).
// 그리기는 보이는 탭에서만 한다: 숨은 탭에서는 크기가 0 이라 onShow 에서 그리고, onHide 에서 SVG 를 비운다(편집 상태는 모델에 남음).
import { N_, t } from '../common/i18n.js';
import { openMindmap, mimeFor, countNodes } from './mmmodel.js';
import { layoutTree } from './mmlayout.js';
import { buildSvg } from './mmsvg.js';
import { svgEl, safeLink } from '../common/svgsafe.js';
import { fromDataUri } from './mmimg.js';
import { pickImageDataUri } from '../common/pickfile.js';
import { serializeSvgElement } from '../export/svgdom.js';
import { formatSize } from '../common/fileio.js';
import { askConfirm, askText, showToast } from '../common/ui.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
const FORMAT_LABEL = { xmind: 'XMind', mm: 'FreeMind', opml: t('OPML 개요') };
const ZMIN = 0.25;
const ZMAX = 3;
const MAX_HIST = 40;
const DRAG_PX = 6;
const LINE_STYLES = [['', N_('기본')], ['curve', N_('곡선')], ['straight', N_('직선')], ['elbow', N_('꺾은선')]];
const DIRS = [['right', N_('오른쪽으로')], ['left', N_('왼쪽으로')], ['both', N_('양쪽으로')]];
const SIZES = [0, 10, 12, 14, 18, 24, 32, 48];

// 메모 입력 대화상자(여러 줄). 확인하면 글, 취소하면 null.
function askMemo(initial, title) {
  return new Promise((resolve) => {
    document.getElementById('memo-dialog')?.remove();
    const ov = el('div', { id: 'memo-dialog', class: 'overlay', role: 'dialog', 'aria-label': title });
    const sheet = el('section', { class: 'sheet update-sheet' });
    const ta = el('textarea', { id: 'memo-dialog-input', class: 'dlg-input', rows: '6', spellcheck: 'false', 'aria-label': title });
    ta.value = initial;
    const row = el('div', { class: 'update-actions' });
    const done = (v) => { ov.remove(); resolve(v); };
    const ok = el('button', { type: 'button', id: 'memo-dialog-ok', class: 'primary' }, t('확인'));
    const cancel = el('button', { type: 'button', id: 'memo-dialog-cancel' }, t('취소'));
    ok.addEventListener('click', () => done(ta.value));
    cancel.addEventListener('click', () => done(null));
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
    row.append(ok, cancel);
    sheet.append(el('h2', {}, title), ta, row);
    ov.appendChild(sheet);
    document.body.appendChild(ov);
    ta.focus();
  });
}

export async function mountMindmap(container, { name, bytes, setSaveEnabled, startedAt, ribbonChanged }) {
  let model = await openMindmap(bytes, name);
  let sheetIdx = 0;
  let zoom = 1;
  let sel = null; // 선택한 공통 가지
  let layout = null;
  let svg = null;
  let needsDraw = true;
  let savedScroll = null;
  let fitPending = true;
  let disposed = false;
  let dir = 'right';
  let edgeStyle = 'curve';
  let panelOn = false;
  let drag = null;
  let justDragged = false;
  let folded = new Set();
  let relPick = null; // 연결선: 시작 가지를 골라 둔 상태(다음에 누르는 가지가 끝)
  const initFold = (rootNode, total) => {
    // 큰 지도는 둘째 단계부터 접어서 시작한다(보기 상태일 뿐 파일은 바뀌지 않는다)
    const st = [[rootNode, 0]];
    while (st.length) {
      const [n, d] = st.pop();
      if (n.children.length && (n.folded || (total > 700 && d >= 2))) folded.add(n);
      for (const c of n.children) st.push([c, d + 1]);
    }
  };
  model.sheets.forEach((s) => initFold(s.root, s.count));
  const cur = () => model.sheets[sheetIdx];
  const notify = (light) => { if (ribbonChanged) ribbonChanged(light); };

  // ---- 되돌리기: 편집할 때마다 저장 바이트를 쌓고, 되돌리면 그 바이트로 다시 연다 ----
  let hist = [bytes];
  let pos = 0;
  let cleanPos = 0;
  let busy = Promise.resolve();
  const pathOf = (n) => {
    const p = [];
    for (let x = n; x && x.parent; x = x.parent) p.unshift(x.parent.children.indexOf(x));
    return p;
  };
  const nodeAt = (rootNode, path) => {
    let x = rootNode;
    for (const i of path) { x = x.children[i]; if (!x) return null; }
    return x;
  };
  function touched() {
    model.dirty = true;
    setSaveEnabled(true);
    const p = model.save();
    busy = busy.then(() => p).then((b) => {
      hist.length = pos + 1;
      hist.push(b);
      pos++;
      if (hist.length > MAX_HIST) { hist.shift(); pos--; cleanPos--; }
      setSaveEnabled(pos !== cleanPos);
      notify(true);
    }).catch(() => {});
  }
  async function restore(i) {
    await busy;
    if (i < 0 || i >= hist.length) return;
    const selPath = sel ? pathOf(sel) : null;
    const foldPaths = [...folded].map(pathOf);
    const si = sheetIdx;
    let next;
    try { next = await openMindmap(hist[i], name); } catch { say(t('되돌리지 못했습니다.'), true); return; }
    if (disposed) return;
    model = next;
    pos = i;
    sheetIdx = Math.min(si, model.sheets.length - 1);
    folded = new Set();
    for (const fp of foldPaths) { const n = nodeAt(cur().root, fp); if (n && n.children.length) folded.add(n); }
    sel = selPath ? nodeAt(cur().root, selPath) : null;
    model.dirty = pos !== cleanPos;
    setSaveEnabled(pos !== cleanPos);
    input.value = sel ? sel.text : '';
    draw({ keep: 'same' });
    updateButtons();
    notify();
  }
  const canUndo = () => pos > 0;
  const canRedo = () => pos < hist.length - 1;

  const root = el('div', { class: 'mm-root', id: 'mm-root' });
  const info = el('div', { class: 'fileinfo', id: 'mm-info' }, name + ' | ' + FORMAT_LABEL[model.format] + ' | ' + t('가지 {n}개', { n: model.count() }) + (model.sheets.length > 1 ? ' | ' + t('시트 {n}개', { n: model.sheets.length }) : '') + ' | ' + formatSize(bytes.length));
  root.appendChild(info);
  if (model.notice) root.appendChild(el('div', { class: 'notice', id: 'mm-notice' }, model.notice));
  if (model.format === 'opml') root.appendChild(el('div', { class: 'notice', id: 'mm-opml-note' }, t('OPML 은 개요(들여쓰기 목록) 형식이라 가지 모양 그림으로 보여 줍니다.')));
  if (model.extraReason && model.extraReason !== model.notice) root.appendChild(el('div', { class: 'notice', id: 'mm-extra-note' }, model.extraReason));

  const bar = el('div', { class: 'mm-bar', id: 'mm-bar' });
  let sheetSel = null;
  if (model.sheets.length > 1) {
    sheetSel = el('select', { id: 'mm-sheet', 'aria-label': t('시트 선택') });
    model.sheets.forEach((s, i) => {
      const o = el('option', { value: String(i) });
      o.textContent = (i + 1) + '. ' + s.title;
      sheetSel.appendChild(o);
    });
    bar.appendChild(sheetSel);
  }
  const bOut = el('button', { type: 'button', id: 'mm-zoom-out', class: 'mm-dup', 'aria-label': t('축소') }, '−');
  const bIn = el('button', { type: 'button', id: 'mm-zoom-in', class: 'mm-dup', 'aria-label': t('확대') }, '+');
  const bFit = el('button', { type: 'button', id: 'mm-fit', class: 'mm-dup' }, t('화면에 맞추기'));
  const bAll = el('button', { type: 'button', id: 'mm-expand', class: 'mm-dup' }, t('모두 펼치기'));
  const zl = el('span', { class: 'mm-zl', id: 'mm-zl', role: 'status' }, '100%');
  bar.append(bOut, zl, bIn, bFit, bAll);
  const main = el('div', { class: 'mm-main' });
  const side = el('aside', { class: 'mm-outline', id: 'mm-outline', 'aria-label': t('개요') });
  side.hidden = true;
  const scroll = el('div', { class: 'mm-scroll', id: 'mm-scroll', tabindex: '0', 'aria-label': t('마인드맵 화면(스크롤로 이동)') });
  main.append(side, scroll);

  const edit = el('div', { class: 'mm-edit', id: 'mm-edit' });
  const selLabel = el('div', { class: 'mm-sel', id: 'mm-sel' }, t('고칠 가지를 눌러 주세요'));
  const input = el('textarea', { class: 'mm-input', id: 'mm-input', rows: '2', 'aria-label': t('가지 글'), spellcheck: 'false', enterkeyhint: 'done', placeholder: t('가지를 누르면 글이 여기 나옵니다') });
  const row = el('div', { class: 'mm-edit-btns' });
  const bOk = el('button', { type: 'button', id: 'mm-ok', class: 'accent' }, t('글 고치기'));
  const bChild = el('button', { type: 'button', id: 'mm-add-child', class: 'mm-dup' }, t('가지 추가'));
  const bSib = el('button', { type: 'button', id: 'mm-add-sib', class: 'mm-dup' }, t('형제 추가'));
  const bDel = el('button', { type: 'button', id: 'mm-del', class: 'danger mm-dup' }, t('삭제'));
  row.append(bOk, bChild, bSib, bDel);
  edit.append(selLabel, input, row);
  const status = el('div', { class: 'xl-status', id: 'mm-status', role: 'status' });
  root.append(bar, main, edit, status);
  container.appendChild(root);

  const say = (m, err) => {
    status.textContent = m;
    status.classList.toggle('err', !!err);
  };
  function updateButtons() {
    const ro = model.readOnly;
    bOk.disabled = !sel || !model.canEditText(sel);
    bChild.disabled = !sel || !model.canAdd(sel);
    bSib.disabled = !sel || !model.canAddSibling(sel);
    bDel.disabled = !sel || !model.canRemove(sel);
    input.disabled = !sel || !model.canEditText(sel);
    if (ro) say(t('이 파일은 보기만 됩니다.'));
    selLabel.textContent = !sel ? t('고칠 가지를 눌러 주세요') : t('선택한 가지: {text}', { text: sel.text.replace(/\s+/g, ' ').slice(0, 40) || t('(빈 가지)') }) + (sel.ro && !sel.virtual ? t(' (서식 있는 글이라 글자는 고칠 수 없음)') : '');
    bAll.textContent = folded.size ? t('모두 펼치기') : t('모두 접기');
  }
  const gl = () => layoutTree(cur().root, (n) => folded.has(n), { dir });
  // 29단계: 연결선/경계/요약을 그리기 위한 자료(형식이 담을 수 있는 것만)
  function extrasNow() {
    const c = model.caps;
    if (!c || (!c.relations && !c.boundaries && !c.summaries)) return null;
    const sh = cur();
    const boundaries = [];
    const summaries = [];
    const st = [sh.root];
    while (st.length) {
      const n = st.pop();
      if (!n.virtual) {
        for (const b of model.listBoundaries(n)) boundaries.push({ node: n, from: b.from, to: b.to, master: b.master });
        for (const q of model.listSummaries(n)) summaries.push({ node: n, from: q.from, to: q.to, text: q.text });
      }
      for (const k of n.children) st.push(k);
    }
    return { relations: model.listRelations(sh), boundaries, summaries };
  }

  // 개요 패널: 가지 전체를 들여쓴 목록으로. 누르면 선택하고 위쪽 접힘을 펼친다.
  function updateOutline() {
    if (!panelOn) return;
    side.replaceChildren();
    let count = 0;
    const walk = (n, depth) => {
      if (count++ > 2000) return;
      const b = el('button', { type: 'button', class: 'mm-outline-item' + (n === sel ? ' on' : '') }, (n.children.length ? (folded.has(n) ? '▸ ' : '▾ ') : '· ') + (n.text.replace(/\s+/g, ' ').slice(0, 60) || t('(빈 가지)')));
      b.style.paddingLeft = 8 + depth * 14 + 'px';
      b.addEventListener('click', () => { if (n.parent) unfold(n.parent); select(n); });
      side.appendChild(b);
      for (const c of n.children) walk(c, depth + 1);
    };
    walk(cur().root, 0);
  }

  // 화면 목록: 접힌 가지 아래는 그리지 않는다
  function draw({ fit = false, keep = null } = {}) {
    if (disposed) return;
    if (!scroll.clientWidth) {
      needsDraw = true; // 숨겨진 탭: 보일 때(onShow) 다시 그린다
      return;
    }
    needsDraw = false;
    layout = gl();
    if (fit || fitPending) {
      fitPending = false;
      const zx = (scroll.clientWidth - 4) / layout.width;
      const zy = (scroll.clientHeight - 4) / layout.height;
      zoom = Math.max(ZMIN, Math.min(1.5, zx, zy));
    }
    const selIdx = sel && layout.byNode.has(sel) ? layout.byNode.get(sel).idx : -1;
    const sx = scroll.scrollLeft;
    const sy = scroll.scrollTop;
    const cx = (sx + scroll.clientWidth / 2) / Math.max(1, svg ? svg.getAttribute('width') : 1);
    const cy = (sy + scroll.clientHeight / 2) / Math.max(1, svg ? svg.getAttribute('height') : 1);
    const prev = svg;
    svg = buildSvg(layout, { selectedIdx: selIdx, zoom, edgeStyle, extras: extrasNow() });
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
    zl.textContent = Math.round(zoom * 100) + '%';
    updateOutline();
  }
  function ensureVisible(n) {
    const r = layout && layout.byNode.get(n);
    if (!r) return;
    const l = r.x * zoom;
    const tp = r.y * zoom;
    const w = r.w * zoom;
    const h = r.h * zoom;
    if (l < scroll.scrollLeft || l + w > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = Math.max(0, l - 24);
    if (tp < scroll.scrollTop || tp + h > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = Math.max(0, tp - scroll.clientHeight / 3);
  }
  function select(n, { focusInput = false, select: selAll = false } = {}) {
    sel = n;
    input.value = n ? n.text : '';
    draw({ keep: 'same' });
    updateButtons();
    if (n) ensureVisible(n);
    if (focusInput && !input.disabled) {
      input.focus();
      if (selAll) input.select();
    }
    notify(true);
  }
  function unfold(n) {
    for (let p = n; p; p = p.parent) folded.delete(p);
  }

  // ---- 화면 조작 ----
  const setZoom = (z) => {
    zoom = Math.max(ZMIN, Math.min(ZMAX, z));
    draw({ keep: 'center' });
  };
  const fit = () => draw({ fit: true });
  const toggleAll = () => {
    if (folded.size) folded.clear();
    else {
      const st = [cur().root];
      while (st.length) {
        const n = st.pop();
        if (n !== cur().root && n.children.length) folded.add(n);
        for (const c of n.children) st.push(c);
      }
    }
    if (sel && layout && !layout.byNode.has(sel)) sel = null;
    draw({ fit: true });
    updateButtons();
    notify(true);
  };
  bIn.addEventListener('click', () => setZoom(zoom * 1.25));
  bOut.addEventListener('click', () => setZoom(zoom / 1.25));
  bFit.addEventListener('click', fit);
  bAll.addEventListener('click', toggleAll);
  // Ctrl+휠 확대/축소
  scroll.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
  if (sheetSel) {
    sheetSel.addEventListener('change', () => {
      sheetIdx = Number(sheetSel.value) || 0;
      sel = null;
      input.value = '';
      draw({ fit: true });
      updateButtons();
      notify(true);
    });
  }

  function onSvgClick(e) {
    if (justDragged) return;
    const tg = e.target.closest && e.target.closest('[data-kind]');
    if (!tg || !layout) return;
    const r = layout.nodes[Number(tg.getAttribute('data-id'))];
    if (!r) return;
    const kind = tg.getAttribute('data-kind');
    if (kind === 'toggle') {
      if (folded.has(r.node)) folded.delete(r.node);
      else folded.add(r.node);
      if (sel && !layout.byNode.has(sel)) sel = null;
      draw({ keep: 'same' });
      if (sel && !layout.byNode.has(sel)) select(r.node);
      updateButtons();
      return;
    }
    if (kind === 'link') { openLink(r.node.link); return; }
    if (kind === 'memo') { select(r.node); editMemo(); return; }
    if (relPick && kind === 'node') {
      const a = relPick;
      relPick = null;
      notify(true);
      if (r.node !== a) addRelation(a, r.node);
      else say(t('연결선 만들기를 취소했습니다.'));
      return;
    }
    select(r.node);
  }
  scroll.addEventListener('click', onSvgClick);
  scroll.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && relPick) { relPick = null; say(t('연결선 만들기를 취소했습니다.')); notify(true); return; }
    if (e.target !== scroll && !(e.target.closest && e.target.closest('[data-kind]'))) return;
    if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); addSibling(); return; }
    if (e.key === 'Insert') { e.preventDefault(); addChild(); return; }
    if (e.key === 'Delete') { e.preventDefault(); removeSel(); return; }
    if (e.key === 'F2') { e.preventDefault(); if (sel && !input.disabled) { input.focus(); input.select(); } return; }
    if (e.key === 'Enter' || e.key === ' ') {
      const tg = e.target.closest && e.target.closest('[data-kind]');
      if (tg) {
        e.preventDefault();
        onSvgClick(e);
      }
    }
  });
  function openLink(url) {
    const u = safeLink(url);
    if (!u) { say(t('이 링크는 열 수 없습니다.'), true); return; }
    window.open(u, '_blank', 'noopener,noreferrer');
  }

  // ---- 편집 ----
  const fail = (e, dflt) => say((e && e.userMessage) || dflt, true);
  function commit() {
    if (!sel) return say(t('고칠 가지를 먼저 눌러 주세요.'), true);
    try {
      if (!model.setText(sel, input.value)) return say(t('바뀐 내용이 없습니다.'));
    } catch (e) {
      return fail(e, t('이 가지를 고치지 못했습니다.'));
    }
    touched();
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
  function added(c) {
    unfold(c);
    touched();
    select(c, { focusInput: true, select: true });
    say(t('새 가지를 넣었습니다. 글을 입력하고 "글 고치기"를 누르세요.'));
  }
  function addChild() {
    if (!sel || !model.canAdd(sel)) return;
    try {
      unfold(sel);
      added(model.addChild(sel));
    } catch (e) {
      fail(e, t('가지를 추가하지 못했습니다.'));
    }
  }
  function addSibling() {
    if (!sel || !model.canAddSibling(sel)) return;
    try {
      added(model.addSibling(sel));
    } catch (e) {
      fail(e, t('가지를 추가하지 못했습니다.'));
    }
  }
  async function removeSel() {
    if (!sel || !model.canRemove(sel)) return;
    const n = countNodes(sel);
    const ok = await askConfirm(t('"{text}" 가지를 삭제합니다', { text: sel.text.replace(/\s+/g, ' ').slice(0, 30) || t('(빈 가지)') }) + (n > 1 ? t(' (아래 가지 {n}개도 함께 삭제)', { n: n - 1 }) : '') + t('. 저장하기 전에는 원본 파일이 그대로입니다.'), { title: t('가지 삭제'), okLabel: t('삭제'), cancelLabel: t('취소') });
    if (!ok || !sel || disposed) return;
    try {
      const parent = model.remove(sel);
      touched();
      select(parent);
      say(t('가지를 삭제했습니다.'));
    } catch (e) {
      fail(e, t('삭제하지 못했습니다.'));
    }
  }
  bChild.addEventListener('click', addChild);
  bSib.addEventListener('click', addSibling);
  bDel.addEventListener('click', removeSel);

  // 서식 한 건을 모델에 적용하고 화면을 다시 그린다
  function format(patch) {
    if (!sel) return;
    try {
      if (!model.setFormat(sel, patch)) return;
    } catch (e) {
      fail(e, t('서식을 적용하지 못했습니다.'));
      return;
    }
    touched();
    draw({ keep: 'same' });
    updateButtons();
  }
  async function editMemo() {
    if (!sel || !model.canMemo(sel)) return;
    if (sel.memoRich) {
      const ok = await askConfirm(t('이 메모에는 서식이 있습니다. 고치면 글자만 남습니다. 계속할까요?'), { title: t('메모'), okLabel: t('계속') });
      if (!ok || disposed) return;
    }
    const v = await askMemo(sel.memo, t('메모'));
    if (v == null || disposed) return;
    try {
      if (!model.setMemo(sel, v)) return;
    } catch (e) {
      fail(e, t('메모를 달지 못했습니다.'));
      return;
    }
    touched();
    draw({ keep: 'same' });
    say(v ? t('메모를 달았습니다.') : t('메모를 지웠습니다.'));
  }
  async function editLink() {
    if (!sel || !model.canLink(sel)) return;
    const v = await askText(t('링크 주소'), { initial: sel.link || 'https://', hint: t('http, https, mailto 주소만 넣을 수 있습니다. 비우면 링크를 지웁니다.'), validate: (x) => { const s = x.trim(); if (!s) return { ok: true }; const u = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s; return safeLink(u) ? { ok: true } : { ok: false, message: t('이 주소는 넣을 수 없습니다.') }; } });
    if (v == null || disposed) return;
    try {
      if (!model.setLink(sel, v)) return;
    } catch (e) {
      fail(e, t('링크를 달지 못했습니다.'));
      return;
    }
    touched();
    draw({ keep: 'same' });
    say(v.trim() ? t('링크를 달았습니다.') : t('링크를 지웠습니다.'));
  }

  // ---- 29단계: 연결선, 경계, 요약, 그림 ----
  const nodeName = (n) => (n.text.replace(/\s+/g, ' ').slice(0, 14) || t('(빈 가지)'));
  function startRelation() {
    if (!sel || !model.canRelate(sel)) return;
    relPick = sel;
    say(t('연결선: 이어 줄 다른 가지를 누르세요(취소는 Esc).'));
    notify(true);
  }
  async function addRelation(a, b) {
    let title = '';
    if (model.format === 'xmind') {
      const v = await askText(t('연결선 이름'), { initial: '', hint: t('비워 두면 이름 없는 연결선이 됩니다.'), okLabel: t('확인') });
      if (v == null || disposed) return;
      title = v;
    }
    try {
      model.addRelation(cur(), a, b, title);
    } catch (e) {
      return fail(e, t('연결선을 만들지 못했습니다.'));
    }
    touched();
    draw({ keep: 'same' });
    say(t('연결선을 만들었습니다.'));
  }
  function addBoundary(kind) {
    if (!sel || !model.canBound(sel)) return;
    try {
      if (kind === 'children') {
        const cnt = model.attachedCount(sel);
        model.addBoundary(sel, { from: 0, to: cnt - 1 });
      } else model.addBoundary(sel, null);
    } catch (e) {
      return fail(e, t('경계를 만들지 못했습니다.'));
    }
    touched();
    draw({ keep: 'same' });
    say(t('경계를 만들었습니다.'));
  }
  async function addSummary() {
    if (!sel || !model.canSummarize(sel)) return;
    const v = await askText(t('요약 글'), { initial: t('요약'), hint: t('아래 가지 전체를 묶어 설명하는 글'), okLabel: t('확인') });
    if (v == null || disposed) return;
    try {
      model.addSummary(sel, 0, model.attachedCount(sel) - 1, v);
    } catch (e) {
      return fail(e, t('요약을 만들지 못했습니다.'));
    }
    unfold(sel);
    touched();
    draw({ keep: 'same' });
    say(t('요약을 만들었습니다.'));
  }
  async function pickImage() {
    if (!sel || !model.canImage(sel)) return;
    let pick;
    try {
      pick = await pickImageDataUri(3 * 1024 * 1024);
    } catch (e) {
      return fail(e, t('그림을 넣지 못했습니다.'));
    }
    if (!pick || disposed) return;
    const bytes = fromDataUri(pick.dataUri);
    if (!bytes) return say(t('PNG, JPEG, GIF, WebP 그림만 넣을 수 있습니다.'), true);
    try {
      model.setImage(sel, bytes);
    } catch (e) {
      return fail(e, t('그림을 넣지 못했습니다.'));
    }
    touched();
    draw({ keep: 'same' });
    say(t('그림을 넣었습니다.'));
  }
  function dropExtra(fn, msg) {
    try {
      if (!fn()) return;
    } catch (e) {
      return fail(e, t('지우지 못했습니다.'));
    }
    touched();
    draw({ keep: 'same' });
    say(msg);
  }
  // 선택한 가지와 관련된 연결 요소(연결선, 경계, 요약, 그림)를 지우는 메뉴 항목
  function removeExtraItems() {
    if (!sel || model.readOnly) return [{ label: t('(먼저 가지를 선택하세요)'), run: () => {} }];
    const out = [];
    for (const r of model.listRelations(cur())) if (r.a === sel || r.b === sel) out.push({ label: t('연결선 지우기: {a} → {b}', { a: nodeName(r.a), b: nodeName(r.b) }), run: () => dropExtra(() => model.removeRelation(cur(), r), t('연결선을 지웠습니다.')) });
    for (const b of model.listBoundaries(sel)) out.push({ label: b.master ? t('경계 지우기: 이 가지 전체') : t('경계 지우기: 하위 가지 {i}~{j}번', { i: b.from + 1, j: b.to + 1 }), run: () => dropExtra(() => model.removeBoundary(sel, b), t('경계를 지웠습니다.')) });
    for (const q of model.listSummaries(sel)) out.push({ label: t('요약 지우기: {text}', { text: q.text.slice(0, 14) }), run: () => dropExtra(() => model.removeSummary(sel, q), t('요약을 지웠습니다.')) });
    if (sel.image) out.push({ label: t('그림 지우기'), run: () => dropExtra(() => model.removeImage(sel), t('그림을 지웠습니다.')) });
    return out.length ? out : [{ label: t('(지울 연결 요소가 없습니다)'), run: () => {} }];
  }

  // ---- 위치 옮기기(리본 단추: 위/아래/들여쓰기/내어쓰기, 끌어 놓기) ----
  function doMove(n, np, index, okMsg) {
    try {
      if (!model.move(n, np, index)) return false;
    } catch (e) {
      fail(e, t('옮기지 못했습니다.'));
      return false;
    }
    unfold(np);
    touched();
    select(n);
    say(okMsg || t('가지를 옮겼습니다.'));
    return true;
  }
  const sibIndex = () => (sel && sel.parent ? sel.parent.children.indexOf(sel) : -1);
  const canUp = () => !!sel && !model.readOnly && !!sel.parent && sibIndex() > 0 && model.canMove(sel, sel.parent);
  const canDown = () => !!sel && !model.readOnly && !!sel.parent && sibIndex() < sel.parent.children.length - 1 && model.canMove(sel, sel.parent);
  const prevSib = () => (sel && sel.parent && sibIndex() > 0 ? sel.parent.children[sibIndex() - 1] : null);
  const canIndent = () => !!sel && !!prevSib() && model.canMove(sel, prevSib());
  const canOutdent = () => !!sel && !!sel.parent && !!sel.parent.parent && model.canMove(sel, sel.parent.parent);
  const moveUp = () => { if (canUp()) doMove(sel, sel.parent, sibIndex() - 1, t('위로 옮겼습니다.')); };
  const moveDown = () => { if (canDown()) doMove(sel, sel.parent, sibIndex() + 1, t('아래로 옮겼습니다.')); };
  const indent = () => { if (canIndent()) { const np = prevSib(); doMove(sel, np, np.children.length, t('아래 단계로 옮겼습니다.')); } };
  const outdent = () => {
    if (!canOutdent()) return;
    const gp = sel.parent.parent;
    doMove(sel, gp, gp.children.indexOf(sel.parent) + 1, t('위 단계로 옮겼습니다.'));
  };

  // 끌어서 부모 바꾸기(마우스, 펜). 터치는 스크롤과 겹치므로 리본의 이동 단추를 쓴다.
  function dropAt(clientX, clientY) {
    if (!layout || !svg || !drag) return null;
    const rc = svg.getBoundingClientRect();
    const lx = (clientX - rc.left) / zoom;
    const ly = (clientY - rc.top) / zoom;
    for (const r of layout.nodes) {
      if (lx < r.x - 4 || lx > r.x + r.w + 4 || ly < r.y - 4 || ly > r.y + r.h + 4) continue;
      if (r.node === drag.node) return null;
      const frac = (ly - r.y) / r.h;
      let mode = frac < 0.25 && r.node.parent ? 'before' : frac > 0.75 && r.node.parent ? 'after' : 'child';
      let np = mode === 'child' ? r.node : r.node.parent;
      if (!np || !model.canMove(drag.node, np)) { mode = 'child'; np = r.node; if (!model.canMove(drag.node, np)) return null; }
      let index = mode === 'child' ? np.children.length : np.children.indexOf(r.node) + (mode === 'after' ? 1 : 0);
      if (np === drag.node.parent && np.children.indexOf(drag.node) < index) index--; // 자기 자신을 뺀 목록 기준
      if (mode === 'child' && np === drag.node.parent) index = np.children.length - 1;
      return { rec: r, mode, np, index };
    }
    return null;
  }
  function paintDrop(hit) {
    if (!svg) return;
    svg.querySelectorAll('[data-kind="drop"]').forEach((x) => x.remove());
    if (!hit) return;
    const r = hit.rec;
    const attrs = hit.mode === 'child'
      ? { x: r.x - 3, y: r.y - 3, width: r.w + 6, height: r.h + 6, rx: 11, ry: 11, fill: 'rgba(29,78,216,0.12)', stroke: '#1d4ed8', 'stroke-width': 2, 'stroke-dasharray': '5 3' }
      : { x: r.x, y: hit.mode === 'before' ? r.y - 5 : r.y + r.h + 2, width: r.w, height: 3, fill: '#1d4ed8', stroke: 'none' };
    svg.appendChild(svgEl('rect', { ...attrs, 'pointer-events': 'none', 'data-kind': 'drop' }));
  }
  scroll.addEventListener('pointerdown', (e) => {
    if (!svg || drag || e.pointerType === 'touch' || (e.pointerType === 'mouse' && e.button !== 0) || !e.isPrimary || model.readOnly) return;
    const g = e.target.closest && e.target.closest('[data-kind="node"]');
    if (!g || !layout) return;
    const r = layout.nodes[Number(g.getAttribute('data-id'))];
    if (!r || !r.node.parent || !model.canMove(r.node, r.node.parent)) return;
    drag = { id: e.pointerId, node: r.node, sx: e.clientX, sy: e.clientY, moving: false, hit: null };
  });
  scroll.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moving) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < DRAG_PX) return;
      drag.moving = true;
      try { scroll.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 등 */ }
      scroll.classList.add('mm-dragging');
    }
    drag.hit = dropAt(e.clientX, e.clientY);
    paintDrop(drag.hit);
    e.preventDefault();
  });
  function endDrag(e, cancel) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    scroll.classList.remove('mm-dragging');
    try { scroll.releasePointerCapture(e.pointerId); } catch { /* 무시 */ }
    if (!d.moving) return;
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 60);
    paintDrop(null);
    if (cancel || !d.hit) return;
    doMove(d.node, d.hit.np, d.hit.index, t('끌어서 옮겼습니다.'));
  }
  scroll.addEventListener('pointerup', (e) => endDrag(e, false));
  scroll.addEventListener('pointercancel', (e) => endDrag(e, true));

  updateButtons();
  draw({ fit: true });
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  const roFmt = () => !sel || !model.canFormat(sel);
  const sizeOptions = () => SIZES.map((n) => ({ value: String(n), label: n ? String(n) : t('기본') }));
  return {
    canSave: false,
    dynamicSave: true,
    async getSave() {
      await busy;
      const out = await model.save();
      cleanPos = pos;
      model.dirty = false;
      return { bytes: out, mime: mimeFor(model.format) };
    },
    undo: () => { if (canUndo()) return restore(pos - 1); return undefined; },
    redo: () => { if (canRedo()) return restore(pos + 1); return undefined; },
    canUndo,
    canRedo,
    ribbon() {
      const home = t('홈');
      const ins = t('삽입');
      const vw = t('보기');
      const lineStyleOptions = () => LINE_STYLES.map(([v, l]) => ({ value: v, label: t(l) }));
      return [
        { tab: home, group: t('실행 취소'), items: [
          { label: t('실행취소'), icon: '↶', run: () => restore(pos - 1), disabled: () => !canUndo(), small: true },
          { label: t('다시실행'), icon: '↷', run: () => restore(pos + 1), disabled: () => !canRedo(), small: true },
        ] },
        { tab: home, group: t('가지'), items: [
          { label: t('하위 토픽'), icon: '↳', title: t('선택한 가지 아래에 새 가지(Insert)'), run: addChild, disabled: () => !sel || !model.canAdd(sel) },
          { label: t('형제 토픽'), icon: '⇉', title: t('같은 단계에 새 가지(Ctrl+Enter)'), run: addSibling, disabled: () => !sel || !model.canAddSibling(sel) },
          { label: t('삭제'), icon: '🗑', title: t('선택한 가지 삭제(Delete)'), run: removeSel, disabled: () => !sel || !model.canRemove(sel) },
          { label: t('접기/펴기'), icon: '⊟', run: () => { if (sel && sel.children.length) { if (folded.has(sel)) folded.delete(sel); else folded.add(sel); draw({ keep: 'same' }); updateButtons(); notify(true); } }, disabled: () => !sel || !sel.children.length, active: () => !!sel && folded.has(sel) },
        ], row: true },
        { tab: home, group: t('위치'), items: [
          { label: t('위로'), icon: '▲', run: moveUp, disabled: () => !canUp(), small: true, title: t('같은 단계에서 위로') },
          { label: t('아래로'), icon: '▼', run: moveDown, disabled: () => !canDown(), small: true, title: t('같은 단계에서 아래로') },
          { label: t('들여쓰기'), icon: '⇥', run: indent, disabled: () => !canIndent(), small: true, title: t('위 형제의 하위로 옮기기') },
          { label: t('내어쓰기'), icon: '⇤', run: outdent, disabled: () => !canOutdent(), small: true, title: t('한 단계 위로 옮기기') },
        ], row: true },
        { tab: home, group: t('토픽 서식'), items: [
          { label: t('굵게'), icon: 'B', run: () => format({ bold: !(sel && sel.bold) }), active: () => !!sel && sel.bold, disabled: roFmt, small: true },
          { kind: 'select', label: t('글자 크기'), options: sizeOptions, value: () => String(sel ? Math.round(sel.size) : 0), run: (v) => format({ size: Number(v) }), width: 64, disabled: roFmt },
          { kind: 'color', label: t('글자색'), icon: 'A', defaultColor: '#c00000', color: () => (sel ? sel.color : ''), run: (c) => format({ color: c || '' }), noneLabel: t('기본색'), disabled: roFmt },
          { kind: 'color', label: t('채움색'), icon: '▩', defaultColor: '#ffe699', color: () => (sel ? sel.fill : ''), run: (c) => format({ fill: c || '' }), noneLabel: t('기본색'), disabled: roFmt },
        ], row: true },
        { tab: home, group: t('가지 선'), items: [
          { kind: 'select', label: t('선 모양'), options: lineStyleOptions, value: () => (sel ? sel.lineStyle : ''), run: (v) => format({ lineStyle: v }), width: 84, disabled: roFmt, title: t('선택한 가지로 들어오는 선의 모양') },
          { kind: 'color', label: t('선 색'), icon: '〰', defaultColor: '#1d4ed8', color: () => (sel ? sel.lineColor : ''), run: (c) => format({ lineColor: c || '' }), noneLabel: t('기본색'), disabled: roFmt },
        ], row: true },
        { tab: ins, group: t('가지'), items: [
          { label: t('하위 토픽'), icon: '↳', run: addChild, disabled: () => !sel || !model.canAdd(sel) },
          { label: t('형제 토픽'), icon: '⇉', run: addSibling, disabled: () => !sel || !model.canAddSibling(sel) },
        ] },
        { tab: ins, group: t('메모와 링크'), items: [
          { label: t('메모'), icon: '📝', title: t('선택한 가지에 메모 달기/고치기'), run: editMemo, disabled: () => !sel || !model.canMemo(sel), active: () => !!sel && !!sel.memo },
          { label: t('링크'), icon: '🔗', title: t('선택한 가지에 웹 링크 달기/고치기'), run: editLink, disabled: () => !sel || !model.canLink(sel), active: () => !!sel && !!sel.link },
          { label: t('링크 열기'), icon: '↗', run: () => sel && openLink(sel.link), disabled: () => !sel || !sel.link },
        ] },
        { tab: ins, group: t('연결 요소'), items: [
          { label: t('연결선'), icon: '⤳', title: model.caps && model.caps.relations ? t('선택한 가지에서 다른 가지로 잇는 선(다음에 누르는 가지가 끝)') : model.extraReason, run: startRelation, disabled: () => !sel || !model.canRelate(sel), active: () => !!relPick },
          { kind: 'menu', label: t('경계'), icon: '▭', title: model.caps && model.caps.boundaries ? t('가지를 상자로 둘러싸기') : model.extraReason, items: () => (model.format === 'xmind' ? [{ label: t('이 가지 전체 둘러싸기'), run: () => addBoundary('self') }, { label: t('하위 가지 전체 둘러싸기'), run: () => addBoundary('children') }] : [{ label: t('이 가지 전체 둘러싸기(구름)'), run: () => addBoundary('self') }]), disabled: () => !sel || !model.canBound(sel) },
          { label: t('요약'), icon: '}', title: model.caps && model.caps.summaries ? t('하위 가지 전체를 묶어 설명하는 요약 달기') : model.extraReason, run: addSummary, disabled: () => !sel || !model.canSummarize(sel) },
          { label: t('그림'), icon: '🖼', title: model.caps && model.caps.images ? t('선택한 가지에 그림 넣기(PNG, JPEG, GIF, WebP, 3MB 이하)') : model.extraReason, run: pickImage, disabled: () => !sel || !model.canImage(sel), active: () => !!sel && !!sel.image },
          { kind: 'menu', label: t('연결 요소 지우기'), icon: '✖', title: t('선택한 가지의 연결선, 경계, 요약, 그림 지우기'), items: removeExtraItems, disabled: () => !sel || !model.caps || !(model.caps.relations || model.caps.boundaries || model.caps.summaries || model.caps.images) },
        ] },
        { tab: vw, group: t('확대'), items: [
          { label: t('축소'), icon: '➖', run: () => setZoom(zoom / 1.25) },
          { label: t('확대'), icon: '➕', run: () => setZoom(zoom * 1.25) },
          { label: t('화면에 맞추기'), icon: '⛶', run: fit },
          { label: t('100%'), icon: '1:1', run: () => { zoom = 1; draw({ keep: 'center' }); } },
        ] },
        { tab: vw, group: t('배치'), items: [
          { kind: 'menu', label: t('레이아웃 방향'), icon: '⇆', items: () => DIRS.map(([v, l]) => ({ label: t(l), active: () => dir === v, run: () => { dir = v; draw({ fit: true }); notify(true); } })) },
          { kind: 'menu', label: t('전체 선 모양'), icon: '〜', title: t('모든 가지 선의 기본 모양(보기 설정)'), items: () => LINE_STYLES.filter((x) => x[0]).map(([v, l]) => ({ label: t(l), active: () => edgeStyle === v, run: () => { edgeStyle = v; draw({ keep: 'same' }); notify(true); } })) },
          { label: folded.size ? t('모두 펼치기') : t('모두 접기'), icon: '⊞', run: toggleAll },
        ] },
        { tab: vw, group: t('패널'), items: [
          { label: t('개요'), icon: '☰', title: t('가지 목록 패널 열고 닫기'), run: () => { panelOn = !panelOn; side.hidden = !panelOn; main.classList.toggle('with-outline', panelOn); updateOutline(); notify(true); }, active: () => panelOn },
        ] },
      ];
    },
    // 23단계 내보내기: 지금 시트를 보이는 접힘 상태 그대로, 선택 표시 없이 100% 크기로 만든 SVG 문자열
    exportSvg: () => serializeSvgElement(buildSvg(gl(), { zoom: 1, selectedIdx: -1, edgeStyle, extras: extrasNow() })),
    getState() {
      return { format: model.format, count: model.count(), sheets: model.sheets.length, sheet: sheetIdx, zoom, drawn: !!svg && !needsDraw, openMs, dirty: model.dirty, readOnly: model.readOnly, selected: sel ? sel.text : null, dir, histPos: pos, histLen: hist.length };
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
      // 휴면: 그림을 비우고 편집 상태(모델)만 남긴다
      savedScroll = { x: scroll.scrollLeft, y: scroll.scrollTop };
      scroll.replaceChildren();
      svg = null;
      needsDraw = true;
    },
    dispose() {
      disposed = true;
    },
  };
}
