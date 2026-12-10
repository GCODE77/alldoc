// 마인드맵 뷰어 (11단계): .xmind / .mm / .opml. SVG 트리 보기(스크롤로 이동, 확대·축소, 화면에 맞추기, 가지 접기·펼치기)와
// 가지 선택 후 글 고치기, 가지 추가(아래 단계), 형제 추가, 삭제. 이 파일을 열 때만 내려받는다.
// 그리기는 보이는 탭에서만 한다: 숨은 탭에서는 크기가 0 이라 onShow 에서 그리고, onHide 에서 SVG 를 비운다(편집 상태는 모델에 남음).
import { t } from '../common/i18n.js';
import { openMindmap, mimeFor, countNodes } from './mmmodel.js';
import { layoutTree } from './mmlayout.js';
import { buildSvg } from './mmsvg.js';
import { serializeSvgElement } from '../export/svgdom.js';
import { formatSize } from '../common/fileio.js';
import { askConfirm } from '../common/ui.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
const FORMAT_LABEL = { xmind: 'XMind', mm: 'FreeMind', opml: t('OPML 개요') };
const ZMIN = 0.25;
const ZMAX = 3;

export async function mountMindmap(container, { name, bytes, setSaveEnabled, startedAt }) {
  const model = await openMindmap(bytes, name);
  let sheetIdx = 0;
  let zoom = 1;
  let sel = null; // 선택한 공통 가지
  let layout = null;
  let svg = null;
  let needsDraw = true;
  let savedScroll = null;
  let fitPending = true;
  let disposed = false;
  const folded = new Set();
  const initFold = (root, total) => {
    // 큰 지도는 둘째 단계부터 접어서 시작한다(보기 상태일 뿐 파일은 바뀌지 않는다)
    const st = [[root, 0]];
    while (st.length) {
      const [n, d] = st.pop();
      if (n.children.length && (n.folded || (total > 700 && d >= 2))) folded.add(n);
      for (const c of n.children) st.push([c, d + 1]);
    }
  };
  model.sheets.forEach((s) => initFold(s.root, s.count));
  const cur = () => model.sheets[sheetIdx];

  const root = el('div', { class: 'mm-root', id: 'mm-root' });
  const info = el('div', { class: 'fileinfo', id: 'mm-info' }, name + ' | ' + FORMAT_LABEL[model.format] + ' | ' + t('가지 {n}개', { n: model.count() }) + (model.sheets.length > 1 ? ' | ' + t('시트 {n}개', { n: model.sheets.length }) : '') + ' | ' + formatSize(bytes.length));
  root.appendChild(info);
  if (model.notice) root.appendChild(el('div', { class: 'notice', id: 'mm-notice' }, model.notice));
  if (model.format === 'opml') root.appendChild(el('div', { class: 'notice', id: 'mm-opml-note' }, t('OPML 은 개요(들여쓰기 목록) 형식이라 가지 모양 그림으로 보여 줍니다.')));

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
  const bOut = el('button', { type: 'button', id: 'mm-zoom-out', 'aria-label': t('축소') }, '−');
  const bIn = el('button', { type: 'button', id: 'mm-zoom-in', 'aria-label': t('확대') }, '+');
  const bFit = el('button', { type: 'button', id: 'mm-fit' }, t('화면에 맞추기'));
  const bAll = el('button', { type: 'button', id: 'mm-expand' }, t('모두 펼치기'));
  const zl = el('span', { class: 'mm-zl', id: 'mm-zl', role: 'status' }, '100%');
  bar.append(bOut, zl, bIn, bFit, bAll);
  const scroll = el('div', { class: 'mm-scroll', id: 'mm-scroll', tabindex: '0', 'aria-label': t('마인드맵 화면(스크롤로 이동)') });

  const edit = el('div', { class: 'mm-edit', id: 'mm-edit' });
  const selLabel = el('div', { class: 'mm-sel', id: 'mm-sel' }, t('고칠 가지를 눌러 주세요'));
  const input = el('textarea', { class: 'mm-input', id: 'mm-input', rows: '2', 'aria-label': t('가지 글'), spellcheck: 'false', enterkeyhint: 'done', placeholder: t('가지를 누르면 글이 여기 나옵니다') });
  const row = el('div', { class: 'mm-edit-btns' });
  const bOk = el('button', { type: 'button', id: 'mm-ok', class: 'accent' }, t('글 고치기'));
  const bChild = el('button', { type: 'button', id: 'mm-add-child' }, t('가지 추가'));
  const bSib = el('button', { type: 'button', id: 'mm-add-sib' }, t('형제 추가'));
  const bDel = el('button', { type: 'button', id: 'mm-del', class: 'danger' }, t('삭제'));
  row.append(bOk, bChild, bSib, bDel);
  edit.append(selLabel, input, row);
  const status = el('div', { class: 'xl-status', id: 'mm-status', role: 'status' });
  root.append(bar, scroll, edit, status);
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

  // 화면 목록: 접힌 가지 아래는 그리지 않는다
  function draw({ fit = false, keep = null } = {}) {
    if (disposed) return;
    if (!scroll.clientWidth) {
      needsDraw = true; // 숨겨진 탭: 보일 때(onShow) 다시 그린다
      return;
    }
    needsDraw = false;
    layout = layoutTree(cur().root, (n) => folded.has(n));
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
    svg = buildSvg(layout, { selectedIdx: selIdx, zoom });
    if (prev) scroll.replaceChild(svg, prev);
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
  }
  function ensureVisible(n) {
    const r = layout && layout.byNode.get(n);
    if (!r) return;
    const l = r.x * zoom;
    const t = r.y * zoom;
    const w = r.w * zoom;
    const h = r.h * zoom;
    if (l < scroll.scrollLeft || l + w > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = Math.max(0, l - 24);
    if (t < scroll.scrollTop || t + h > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = Math.max(0, t - scroll.clientHeight / 3);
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
  }
  function unfold(n) {
    for (let p = n; p; p = p.parent) folded.delete(p);
  }

  // ---- 화면 조작 ----
  const setZoom = (z) => {
    zoom = Math.max(ZMIN, Math.min(ZMAX, z));
    draw({ keep: 'center' });
  };
  // draw 가 zoom 을 건드리지 않도록 fitPending 은 false 로 둔 채 값만 바꿔 다시 그린다
  bIn.addEventListener('click', () => setZoom(zoom * 1.25));
  bOut.addEventListener('click', () => setZoom(zoom / 1.25));
  bFit.addEventListener('click', () => draw({ fit: true }));
  bAll.addEventListener('click', () => {
    if (folded.size) folded.clear();
    else {
      const st = [cur().root];
      while (st.length) {
        const n = st.pop();
        if (n !== cur().root && n.children.length) folded.add(n);
        for (const c of n.children) st.push(c);
      }
    }
    if (sel && !layout.byNode.has(sel)) sel = null;
    draw({ fit: true });
    updateButtons();
  });
  if (sheetSel) {
    sheetSel.addEventListener('change', () => {
      sheetIdx = Number(sheetSel.value) || 0;
      sel = null;
      input.value = '';
      draw({ fit: true });
      updateButtons();
    });
  }

  function onSvgClick(e) {
    const t = e.target.closest && e.target.closest('[data-kind]');
    if (!t || !layout) return;
    const r = layout.nodes[Number(t.getAttribute('data-id'))];
    if (!r) return;
    if (t.getAttribute('data-kind') === 'toggle') {
      if (folded.has(r.node)) folded.delete(r.node);
      else folded.add(r.node);
      if (sel && !layout.byNode.has(sel)) sel = null;
      draw({ keep: 'same' });
      if (sel && !layout.byNode.has(sel)) select(r.node);
      updateButtons();
      return;
    }
    select(r.node);
  }
  scroll.addEventListener('click', onSvgClick);
  scroll.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const t = e.target.closest && e.target.closest('[data-kind]');
      if (t) {
        e.preventDefault();
        onSvgClick(e);
      }
    }
  });

  // ---- 편집 ----
  function commit() {
    if (!sel) return say(t('고칠 가지를 먼저 눌러 주세요.'), true);
    try {
      if (!model.setText(sel, input.value)) return say(t('바뀐 내용이 없습니다.'));
    } catch (e) {
      return say((e && e.userMessage) || t('이 가지를 고치지 못했습니다.'), true);
    }
    setSaveEnabled(true);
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
    setSaveEnabled(true);
    select(c, { focusInput: true, select: true });
    say(t('새 가지를 넣었습니다. 글을 입력하고 "글 고치기"를 누르세요.'));
  }
  bChild.addEventListener('click', () => {
    if (!sel) return;
    try {
      unfold(sel);
      added(model.addChild(sel));
    } catch (e) {
      say((e && e.userMessage) || t('가지를 추가하지 못했습니다.'), true);
    }
  });
  bSib.addEventListener('click', () => {
    if (!sel) return;
    try {
      added(model.addSibling(sel));
    } catch (e) {
      say((e && e.userMessage) || t('가지를 추가하지 못했습니다.'), true);
    }
  });
  bDel.addEventListener('click', async () => {
    if (!sel || !model.canRemove(sel)) return;
    const n = countNodes(sel);
    const ok = await askConfirm(t('"{text}" 가지를 삭제합니다', { text: sel.text.replace(/\s+/g, ' ').slice(0, 30) || t('(빈 가지)') }) + (n > 1 ? t(' (아래 가지 {n}개도 함께 삭제)', { n: n - 1 }) : '') + t('. 저장하기 전에는 원본 파일이 그대로입니다.'), { title: t('가지 삭제'), okLabel: t('삭제'), cancelLabel: t('취소') });
    if (!ok || !sel) return;
    try {
      const parent = model.remove(sel);
      setSaveEnabled(true);
      select(parent);
      say(t('가지를 삭제했습니다.'));
    } catch (e) {
      say((e && e.userMessage) || t('삭제하지 못했습니다.'), true);
    }
  });

  updateButtons();
  draw({ fit: true });
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  return {
    canSave: false,
    dynamicSave: true,
    async getSave() {
      return { bytes: await model.save(), mime: mimeFor(model.format) };
    },
    // 23단계 내보내기: 지금 시트를 보이는 접힘 상태 그대로, 선택 표시 없이 100% 크기로 만든 SVG 문자열
    exportSvg: () => serializeSvgElement(buildSvg(layoutTree(cur().root, (n) => folded.has(n)), { zoom: 1, selectedIdx: -1 })),
    getState() {
      return { format: model.format, count: model.count(), sheets: model.sheets.length, sheet: sheetIdx, zoom, drawn: !!svg && !needsDraw, openMs, dirty: model.dirty, readOnly: model.readOnly, selected: sel ? sel.text : null };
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
