// 한글 뷰어 (3단계, 3차 묶음). 엔진은 rhwp(@rhwp/core, MIT, Rust+WASM). 이 파일은 한글 파일을 열 때만 동적으로 내려받는다.
// HWP(구형): 보기만(쪽 보기, 흐름 보기). HWPX: 보기 + 본문 문단과 표 칸의 글자 수정 + 굵게, 기울임 + 저장(rhwp exportHwpx).
// 쪽은 rhwp 가 만든 SVG 를 img(blob URL)로 보인다. img 안의 SVG 는 스크립트와 외부 요청이 실행되지 않는다.
// 흐름 보기는 rhwp 가 내보낸 HTML(문단, 표)을 sanitize 해서 폰 폭에 맞춰 다시 흘려 보인다.
import { t } from '../common/i18n.js';
import { formatSize } from '../common/fileio.js';
import { sanitizeHtml } from '../common/sanitize.js';
import { replaceMiddle } from './hwptext.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

let engine = null;
async function loadEngine() {
  if (!engine) {
    engine = (async () => {
      const [mod, wasm] = await Promise.all([import('@rhwp/core'), import('@rhwp/core/rhwp_bg.wasm?url')]);
      // rhwp 는 글자 폭을 이 전역 함수로 묻는다(필수)
      let ctx = null;
      let lastFont = '';
      globalThis.measureTextWidth = (font, text) => {
        if (!ctx) ctx = document.createElement('canvas').getContext('2d');
        if (font !== lastFont) {
          ctx.font = font;
          lastFont = font;
        }
        return ctx.measureText(text).width;
      };
      await mod.default({ module_or_path: wasm.default });
      return mod;
    })().catch((e) => {
      engine = null; // 다음 열기에서 다시 시도
      throw e;
    });
  }
  return engine;
}

let liveDoc = null; // 이전에 연 문서의 wasm 메모리를 새로 열 때 돌려준다

const MAX_ITEMS = 300;

// 문서 안 표(본문 문단에 붙은 표, 0번 구역)를 찾는다. 중첩 표와 다른 구역의 표는 다루지 않는다.
export function findTables(doc) {
  const out = [];
  let chain = [];
  try {
    chain = JSON.parse(doc.getControls());
  } catch {
    return out;
  }
  for (const c of chain) {
    if (String(c.ctrlId).trim() !== 'tbl' || c.list !== 0) continue;
    try {
      const d = JSON.parse(doc.getTableDimensions(0, c.para, c.controlIndex));
      out.push({ sec: 0, para: c.para, ctrl: c.controlIndex, rows: d.rowCount, cols: d.colCount, cells: d.cellCount });
    } catch {
      /* 읽지 못한 표는 건너뛴다 */
    }
  }
  return out;
}

// 항목(본문 문단 또는 표 칸 문단) 읽기와 쓰기. kind: 'body' | 'cell'
const acc = {
  len: (doc, it) => (it.kind === 'body' ? doc.getParagraphLength(it.sec, it.para) : doc.getCellParagraphLength(it.sec, it.para, it.ctrl, it.cell, it.cellPara)),
  text: (doc, it) => {
    const l = acc.len(doc, it);
    if (l <= 0) return '';
    return it.kind === 'body' ? doc.getTextRange(it.sec, it.para, 0, l) : doc.getTextInCell(it.sec, it.para, it.ctrl, it.cell, it.cellPara, 0, l);
  },
  del: (doc, it, at, n) => (it.kind === 'body' ? doc.deleteText(it.sec, it.para, at, n) : doc.deleteTextInCell(it.sec, it.para, it.ctrl, it.cell, it.cellPara, at, n)),
  ins: (doc, it, at, s) => (it.kind === 'body' ? doc.insertText(it.sec, it.para, at, s) : doc.insertTextInCell(it.sec, it.para, it.ctrl, it.cell, it.cellPara, at, s)),
  props: (doc, it, off) => JSON.parse(it.kind === 'body' ? doc.getCharPropertiesAt(it.sec, it.para, off) : doc.getCellCharPropertiesAt(it.sec, it.para, it.ctrl, it.cell, it.cellPara, off)),
  format: (doc, it, from, to, json) =>
    it.kind === 'body' ? doc.applyCharFormat(it.sec, it.para, from, to, json) : doc.applyCharFormatInCell(it.sec, it.para, it.ctrl, it.cell, it.cellPara, from, to, json),
};

export async function mountHwp(container, { name, bytes, setSaveEnabled, startedAt }, kind) {
  let mod;
  try {
    mod = await loadEngine();
  } catch {
    const err = new Error('load');
    err.userMessage = t('한글 보기 구성요소를 불러오지 못했습니다. 인터넷에 연결한 뒤 한 번 열어 두면 이후에는 연결 없이 열립니다.');
    throw err;
  }
  if (liveDoc) {
    try { liveDoc.free(); } catch { /* 무시 */ }
    liveDoc = null;
  }
  let doc;
  try {
    doc = new mod.HwpDocument(bytes);
  } catch {
    const err = new Error('parse');
    err.userMessage = t('이 한글 파일을 열지 못했습니다. 암호가 걸렸거나 배포용 문서이거나 손상된 파일일 수 있습니다.');
    throw err;
  }
  liveDoc = doc;
  const fmt = doc.getSourceFormat(); // 'hwp' | 'hwpx'
  const editable = fmt === 'hwpx' && kind === 'hwpx';
  const pages = doc.pageCount();
  const tables = findTables(doc);
  let cur = 0;
  let zoomed = false;
  let sel = null; // 선택한 항목 { kind, sec, para, ctrl?, cell?, cellPara?, text }
  let urlOfPage = null;
  let view = 'page'; // 'page' | 'flow'
  let editTab = 'body'; // 'body' | 'table'
  let curTable = 0;

  const root = el('div', { class: 'hw-root', id: 'hw-root' });
  const info = el('div', { class: 'fileinfo', id: 'hw-info' }, name + ' | ' + (fmt === 'hwpx' ? 'HWPX' : 'HWP') + ' | ' + t('{n}쪽 | {size}', { n: pages, size: formatSize(bytes.length) }));
  const notice = el('div', { class: 'notice', id: 'hw-notice' });
  notice.textContent = editable
    ? t('본문 문단과 표 칸의 글자를 고치고 굵게, 기울임을 바꿀 수 있습니다. 그림과 그 밖의 서식은 바꾸지 않습니다. 저장하면 이 앱이 파일을 다시 만들기 때문에 한글에서 열었을 때 모양이 조금 다를 수 있습니다. 미리보기도 한글과 다를 수 있습니다.')
    : t('보기만 지원합니다. 고치거나 저장할 수 없습니다. 미리보기는 한글과 다르게 보일 수 있습니다.');
  const first = el('div', { class: 'fileinfo', id: 'hw-first' }, t('한글 파일은 처음 한 번은 인터넷이 필요합니다(약 11MB). 한 번 받으면 이후에는 연결 없이 열립니다.'));
  // 보기 전환: 쪽 보기(원본 배치) / 흐름 보기(폰 폭에 맞춰 다시 흘림)
  const modes = el('div', { class: 'hw-modes', role: 'group', 'aria-label': t('보기 방식') });
  const bPage = el('button', { type: 'button', id: 'hw-mode-page', 'aria-pressed': 'true' }, t('쪽 보기'));
  const bFlow = el('button', { type: 'button', id: 'hw-mode-flow', 'aria-pressed': 'false' }, t('흐름 보기'));
  modes.append(bPage, bFlow);
  const nav = el('div', { class: 'pp-nav', id: 'hw-nav' });
  const btnPrev = el('button', { type: 'button', id: 'hw-prev', 'aria-label': t('이전 쪽') }, t('이전'));
  const label = el('span', { class: 'pp-label', id: 'hw-label', 'aria-live': 'polite' });
  const btnNext = el('button', { type: 'button', id: 'hw-next', 'aria-label': t('다음 쪽') }, t('다음'));
  const btnZoom = el('button', { type: 'button', id: 'hw-zoom' }, t('확대'));
  nav.append(btnPrev, label, btnNext, btnZoom);
  const stage = el('div', { class: 'hw-stage', id: 'hw-stage' });
  const img = el('img', { class: 'hw-page', id: 'hw-page', alt: t('쪽 미리보기') });
  stage.appendChild(img);
  const flow = el('div', { class: 'hw-flow', id: 'hw-flow', 'aria-label': t('흐름 보기'), hidden: '' });
  const warn = el('div', { class: 'notice', id: 'hw-warn', hidden: '' }, t('이 쪽을 그리지 못했습니다.'));
  root.append(info, notice, first, modes, nav, stage, flow, warn);

  let list = null;
  let input = null;
  let btnOk = null;
  let btnCancel = null;
  let status = null;
  let tabBody = null;
  let tabTable = null;
  let tblBar = null;
  let bBold = null;
  let bItalic = null;
  let items = []; // 지금 목록에 보이는 항목
  if (editable) {
    const title = el('div', { class: 'pp-title' }, t('고칠 곳 (눌러서 수정)'));
    const tabs = el('div', { class: 'hw-tabs', role: 'tablist', 'aria-label': t('고칠 곳 종류') });
    tabBody = el('button', { type: 'button', id: 'hw-tab-body', role: 'tab', class: 'hw-tab', 'aria-selected': 'true' }, t('본문 문단'));
    tabTable = el('button', { type: 'button', id: 'hw-tab-table', role: 'tab', class: 'hw-tab', 'aria-selected': 'false' }, t('표 칸 ({n})', { n: tables.length }));
    tabs.append(tabBody, tabTable);
    tblBar = el('div', { class: 'hw-tblbar', id: 'hw-tblbar', hidden: '' });
    list = el('div', { class: 'pp-list', id: 'hw-list' });
    const fbar = el('div', { class: 'pp-edit' });
    input = el('input', { class: 'pp-input', id: 'hw-input', type: 'text', 'aria-label': t('문단 글자'), autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done' });
    btnOk = el('button', { type: 'button', id: 'hw-ok', class: 'accent' }, t('확인'));
    btnCancel = el('button', { type: 'button', id: 'hw-cancel' }, t('취소'));
    fbar.append(input, btnOk, btnCancel);
    const fmtBar = el('div', { class: 'hw-fmtbar' });
    bBold = el('button', { type: 'button', id: 'hw-bold', 'aria-pressed': 'false' }, t('굵게'));
    bItalic = el('button', { type: 'button', id: 'hw-italic', 'aria-pressed': 'false' }, t('기울임'));
    fmtBar.append(bBold, bItalic);
    status = el('div', { class: 'xl-status', id: 'hw-status', role: 'status' });
    root.append(title, tabs, tblBar, list, fbar, fmtBar, status);
  }
  container.appendChild(root);

  // ----- 쪽 보기 -----
  function renderPage() {
    warn.hidden = true;
    try {
      const svg = doc.renderPageSvg(cur);
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      if (urlOfPage) URL.revokeObjectURL(urlOfPage);
      urlOfPage = url;
      img.src = url;
    } catch {
      warn.hidden = false;
    }
    label.textContent = cur + 1 + ' / ' + pages;
    btnPrev.disabled = cur <= 0;
    btnNext.disabled = cur >= pages - 1;
  }
  btnPrev.addEventListener('click', () => { if (cur > 0) { cur--; renderPage(); } });
  btnNext.addEventListener('click', () => { if (cur < pages - 1) { cur++; renderPage(); } });
  btnZoom.addEventListener('click', () => {
    zoomed = !zoomed;
    stage.classList.toggle('zoomed', zoomed);
    btnZoom.textContent = zoomed ? t('폭맞춤') : t('확대');
  });

  // ----- 흐름 보기 -----
  const bodyOf = (h) => {
    const m = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(h);
    return m ? m[1] : h;
  };
  function buildFlow() {
    const parts = [];
    const tblByPara = new Map();
    for (const t of tables) {
      if (!tblByPara.has(t.para)) tblByPara.set(t.para, []);
      tblByPara.get(t.para).push(t);
    }
    for (let s = 0; s < doc.getSectionCount(); s++) {
      const n = doc.getParagraphCount(s);
      for (let p = 0; p < n; p++) {
        const len = doc.getParagraphLength(s, p);
        if (len > 0) {
          try { parts.push(bodyOf(doc.exportSelectionHtml(s, p, 0, p, len))); } catch { /* 이 문단은 건너뛴다 */ }
        }
        if (s === 0) {
          for (const t of tblByPara.get(p) || []) {
            try { parts.push(bodyOf(doc.exportControlHtml(0, p, '[]', t.ctrl))); } catch { /* 이 표는 건너뛴다 */ }
          }
        }
      }
    }
    flow.replaceChildren(sanitizeHtml(parts.join('\n'), { style: true }));
    if (!flow.textContent.trim() && !flow.querySelector('table')) flow.appendChild(el('p', { class: 'fileinfo' }, t('흐름 보기로 보여 줄 글자가 없습니다. 쪽 보기를 이용해 주세요.')));
  }
  function setView(v) {
    view = v;
    bPage.setAttribute('aria-pressed', String(v === 'page'));
    bFlow.setAttribute('aria-pressed', String(v === 'flow'));
    stage.hidden = v !== 'page';
    nav.hidden = v !== 'page';
    flow.hidden = v !== 'flow';
    if (v === 'flow') {
      try {
        buildFlow();
        warn.hidden = true;
      } catch {
        warn.hidden = false;
        warn.textContent = t('흐름 보기를 만들지 못했습니다. 쪽 보기를 이용해 주세요.');
      }
    } else {
      warn.textContent = t('이 쪽을 그리지 못했습니다.');
      renderPage();
    }
  }
  bPage.addEventListener('click', () => setView('page'));
  bFlow.addEventListener('click', () => setView('flow'));
  const refreshViews = () => {
    renderPage();
    if (view === 'flow') {
      try { buildFlow(); } catch { /* 이전 화면 유지 */ }
    }
  };

  // ----- 수정 (HWPX) -----
  function collectBody() {
    const out = [];
    for (let s = 0; s < doc.getSectionCount(); s++) {
      const n = doc.getParagraphCount(s);
      for (let p = 0; p < n; p++) {
        const it = { kind: 'body', sec: s, para: p };
        const text = acc.text(doc, it);
        if (text.trim()) out.push({ ...it, text, label: text });
      }
    }
    return out;
  }
  function collectTable(ti) {
    const tb = tables[ti];
    const out = [];
    for (let ci = 0; ci < tb.cells; ci++) {
      let cinfo = { row: 0, col: 0 };
      try { cinfo = JSON.parse(doc.getCellInfo(tb.sec, tb.para, tb.ctrl, ci)); } catch { /* 위치를 모르면 0 */ }
      const pc = doc.getCellParagraphCount(tb.sec, tb.para, tb.ctrl, ci);
      for (let cp = 0; cp < pc; cp++) {
        const it = { kind: 'cell', sec: tb.sec, para: tb.para, ctrl: tb.ctrl, cell: ci, cellPara: cp };
        const text = acc.text(doc, it);
        out.push({ ...it, text, row: cinfo.row, col: cinfo.col, label: t('{r}행 {c}열: {text}', { r: cinfo.row + 1, c: cinfo.col + 1, text: text || t('(빈 칸)') }) });
      }
    }
    return out;
  }
  function buildList() {
    items = editTab === 'body' ? collectBody() : collectTable(curTable);
    list.replaceChildren();
    items.slice(0, MAX_ITEMS).forEach((it, i) => {
      const b = el('button', { type: 'button', class: 'pp-item', 'data-i': String(i), 'aria-pressed': 'false' });
      b.textContent = it.label;
      b.addEventListener('click', () => choose(it));
      list.appendChild(b);
    });
    if (items.length === 0) list.appendChild(el('div', { class: 'fileinfo', id: 'hw-empty' }, editTab === 'body' ? t('고칠 수 있는 본문 문단이 없습니다. 표 칸 탭을 확인해 보세요.') : t('이 문서에는 고칠 수 있는 표가 없습니다.')));
    if (items.length > MAX_ITEMS) list.appendChild(el('div', { class: 'fileinfo' }, t('앞의 {n}개만 보입니다.', { n: MAX_ITEMS })));
    sel = null;
    input.value = '';
    syncFmt();
  }
  function buildTblBar() {
    tblBar.replaceChildren();
    tables.forEach((tb, i) => {
      const b = el('button', { type: 'button', class: 'hw-tbl', 'data-t': String(i), 'aria-pressed': String(i === curTable) }, t('표 {n} ({rows}행 {cols}열)', { n: i + 1, rows: tb.rows, cols: tb.cols }));
      b.addEventListener('click', () => {
        curTable = i;
        buildTblBar();
        buildList();
      });
      tblBar.appendChild(b);
    });
  }
  function setTab(t) {
    editTab = t;
    tabBody.setAttribute('aria-selected', String(t === 'body'));
    tabTable.setAttribute('aria-selected', String(t === 'table'));
    tblBar.hidden = t !== 'table' || tables.length === 0;
    if (t === 'table') buildTblBar();
    buildList();
  }
  function syncFmt() {
    let b = false;
    let i = false;
    if (sel) {
      try {
        const p = acc.props(doc, sel, 0);
        b = !!p.bold;
        i = !!p.italic;
      } catch { /* 모르면 꺼짐으로 보인다 */ }
    }
    bBold.setAttribute('aria-pressed', String(b));
    bItalic.setAttribute('aria-pressed', String(i));
    bBold.disabled = !sel || !sel.text;
    bItalic.disabled = !sel || !sel.text;
  }
  function choose(it) {
    sel = it;
    input.value = it.text;
    status.textContent = '';
    for (const b of list.children) if (b.dataset.i !== undefined) b.setAttribute('aria-pressed', String(items[Number(b.dataset.i)] === it));
    syncFmt();
    input.focus();
  }
  function afterEdit(msg) {
    setSaveEnabled(true);
    status.classList.remove('err');
    status.textContent = msg;
    refreshViews();
  }
  function commit() {
    if (!sel) { status.textContent = t('고칠 곳을 먼저 눌러 주세요.'); return; }
    if (input.value === sel.text) { status.textContent = t('바뀐 내용이 없습니다.'); return; }
    const r = replaceMiddle(sel.text, input.value);
    try {
      if (r.del > 0) JSON.parse(acc.del(doc, sel, r.at, r.del));
      if (r.ins) JSON.parse(acc.ins(doc, sel, r.at, r.ins));
    } catch {
      status.textContent = t('이 글자를 고치지 못했습니다.');
      status.classList.add('err');
      return;
    }
    sel.text = acc.text(doc, sel);
    input.value = sel.text;
    if (sel.kind === 'body') sel.label = sel.text;
    else sel.label = t('{r}행 {c}열: {text}', { r: sel.row + 1, c: sel.col + 1, text: sel.text || t('(빈 칸)') });
    const b = list.querySelector('[data-i="' + items.indexOf(sel) + '"]');
    if (b) b.textContent = sel.label;
    syncFmt();
    afterEdit(t('글자를 바꿨습니다.'));
    input.blur();
  }
  function toggle(prop, btnEl) {
    if (!sel || !sel.text) return;
    const len = acc.len(doc, sel);
    try {
      const now = !!acc.props(doc, sel, 0)[prop];
      JSON.parse(acc.format(doc, sel, 0, len, JSON.stringify({ [prop]: !now })));
    } catch {
      status.textContent = t('서식을 바꾸지 못했습니다.');
      status.classList.add('err');
      return;
    }
    syncFmt();
    afterEdit(t('{what} 설정을 바꿨습니다(이 문단 전체).', { what: prop === 'bold' ? t('굵게') : t('기울임') }));
    btnEl.focus();
  }
  if (editable) {
    tabBody.addEventListener('click', () => setTab('body'));
    tabTable.addEventListener('click', () => setTab('table'));
    btnOk.addEventListener('click', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { input.value = sel ? sel.text : ''; input.blur(); }
    });
    btnCancel.addEventListener('click', () => {
      input.value = sel ? sel.text : '';
      input.blur();
      status.textContent = t('편집을 취소했습니다.');
    });
    bBold.addEventListener('click', () => toggle('bold', bBold));
    bItalic.addEventListener('click', () => toggle('italic', bItalic));
    setTab('body');
  }

  renderPage();
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  return {
    canSave: false,
    dynamicSave: editable,
    async getSave() {
      if (!editable) throw new Error(t('HWP 는 저장하지 않습니다'));
      const { stripRhwpExtras } = await import('./hwpzip.js');
      return { bytes: await stripRhwpExtras(doc.exportHwpx(), bytes), mime: 'application/hwp+zip' };
    },
    // 자동 점검용
    getState() {
      return { fmt, pages, cur, view, tables: tables.length, items: items.length, openMs };
    },
  };
}
