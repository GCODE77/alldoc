// 한글 뷰어 (3단계, 3차 묶음). 엔진은 rhwp(@rhwp/core, MIT, Rust+WASM). 이 파일은 한글 파일을 열 때만 동적으로 내려받는다.
// HWP(구형)와 HWPX 모두: 보기 + 본문 문단과 표 칸의 글자 수정 + 서식 + 머리말/꼬리말, 각주, 메모 + 저장(HWP 는 rhwp exportHwp, HWPX 는 exportHwpx).
// 쪽은 rhwp 가 만든 SVG 를 img(blob URL)로 보인다. img 안의 SVG 는 스크립트와 외부 요청이 실행되지 않는다.
// 흐름 보기는 rhwp 가 내보낸 HTML(문단, 표)을 sanitize 해서 폰 폭에 맞춰 다시 흘려 보인다.
import { t } from '../common/i18n.js';
import { askText, askConfirm } from '../common/ui.js';
import { fmtRange, cpIndex, charJson, paintProps } from './hwptext.js';
import { textHunks } from '../ai/paraedit.js';
import { formatSize } from '../common/fileio.js';
import { sanitizeHtml } from '../common/sanitize.js';
import { replaceMiddle } from './hwptext.js';
import { buildHwpRibbon, pageDefWith, matchPaper } from './hwpribbon.js';
import { textStats } from '../docx/wordcount.js';
import { FONT_SIZES, stepFontSize } from '../docx/fontsizes.js';
import { changeCase } from '../ribbon/textops.js';
void FONT_SIZES;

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
  pprops: (doc, it) => JSON.parse(it.kind === 'body' ? doc.getParaPropertiesAt(it.sec, it.para) : doc.getCellParaPropertiesAt(it.sec, it.para, it.ctrl, it.cell, it.cellPara)),
  pformat: (doc, it, json) => (it.kind === 'body' ? doc.applyParaFormat(it.sec, it.para, json) : doc.applyParaFormatInCell(it.sec, it.para, it.ctrl, it.cell, it.cellPara, json)),
  split: (doc, it, at) => (it.kind === 'body' ? doc.splitParagraph(it.sec, it.para, at) : doc.splitParagraphInCell(it.sec, it.para, it.ctrl, it.cell, it.cellPara, at)),
  merge: (doc, it) => (it.kind === 'body' ? doc.mergeParagraph(it.sec, it.para) : doc.mergeParagraphInCell(it.sec, it.para, it.ctrl, it.cell, it.cellPara)),
};

const IMG_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif' };
const MAX_PIC = 25 * 1024 * 1024;
const ZOOMS = [50, 75, 100, 125, 150, 200, 300];

export async function mountHwp(container, { name, bytes, setSaveEnabled, startedAt, ribbonChanged, toast }, kind) {
  let mod;
  try {
    mod = await loadEngine();
  } catch {
    const err = new Error('load');
    err.userMessage = t('한글 보기 구성요소를 불러오지 못했습니다. 인터넷에 연결한 뒤 한 번 열어 두면 이후에는 연결 없이 열립니다.');
    throw err;
  }
  let doc;
  try {
    doc = new mod.HwpDocument(bytes);
  } catch {
    const err = new Error('parse');
    err.userMessage = t('이 한글 파일을 열지 못했습니다. 암호가 걸렸거나 배포용 문서이거나 손상된 파일일 수 있습니다.');
    throw err;
  }
  // 배포용(읽기 전용) 문서는 rhwp 가 편집 가능한 일반 문서로 바꿔 준다. 일반 문서는 converted:false 로 그대로.
  let wasDistribution = false;
  try { wasDistribution = JSON.parse(doc.convertToEditable()).converted === true; } catch { /* 지원 안 하면 그대로 */ }
  const fmt = doc.getSourceFormat(); // 'hwp' | 'hwpx'
  const editable = (fmt === 'hwpx' || fmt === 'hwp') && fmt === kind;
  let pages = doc.pageCount();
  let tables = findTables(doc);
  let cur = 0;
  let zoomPct = 0; // 0 = 폭 맞춤
  let sel = null; // 선택한 항목 { kind, sec, para, ctrl?, cell?, cellPara?, text }
  let urlOfPage = null;
  let view = 'page'; // 'page' | 'flow'
  let editTab = 'body'; // 'body' | 'table'
  let curTable = 0;

  const root = el('div', { class: 'hw-root', id: 'hw-root' });
  const info = el('div', { class: 'fileinfo', id: 'hw-info' }, name + ' | ' + (fmt === 'hwpx' ? 'HWPX' : 'HWP') + ' | ' + t('{n}쪽 | {size}', { n: pages, size: formatSize(bytes.length) }));
  const notice = el('div', { class: 'notice', id: 'hw-notice' });
  notice.textContent = (wasDistribution ? t('배포용(읽기 전용) 문서라 편집할 수 있는 일반 문서로 바꿔 열었습니다. 저장하면 배포용 보호가 없는 파일이 됩니다.') + ' ' : '') + (editable
    ? t('본문 문단과 표 칸의 글자와 서식을 고칠 수 있습니다. 입력칸에서 글자 일부를 고른 뒤 서식 단추를 누르면 고른 글자에만 적용됩니다. 저장 단추는 원래 형식으로 저장하고, 파일 탭의 내보내기에서 HWPX 와 HWP 중 골라 저장할 수 있습니다. 저장하면 이 앱이 파일을 다시 만들기 때문에 한글에서 열었을 때 모양이 조금 다를 수 있습니다. 미리보기도 한글과 다를 수 있습니다.')
    : t('보기만 지원합니다. 고치거나 저장할 수 없습니다. 미리보기는 한글과 다르게 보일 수 있습니다.'));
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
  const count = el('div', { class: 'fileinfo hw-count', id: 'hw-count', role: 'status' });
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
  let findBar = null;
  let fq = null;
  let fr = null;
  let fcase = null;
  let fcount = null;
  let matches = null;
  let mi = -1;
  let docVer = 0;
  let stVer = 0;
  let stCache = null;
  let pageDef = null;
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
    findBar = el('div', { class: 'hw-find', id: 'hw-find', hidden: '' });
    fq = el('input', { class: 'pp-input', id: 'hw-fq', type: 'text', 'aria-label': t('찾을 글자'), placeholder: t('찾을 글자'), autocomplete: 'off', spellcheck: 'false' });
    fr = el('input', { class: 'pp-input', id: 'hw-fr', type: 'text', 'aria-label': t('바꿀 글자'), placeholder: t('바꿀 글자'), autocomplete: 'off', spellcheck: 'false' });
    fcase = el('input', { type: 'checkbox', id: 'hw-fcase' });
    const fcl = el('label', { class: 'hw-fcase' });
    fcl.append(fcase, document.createTextNode(' ' + t('대소문자 구분')));
    const bPrev = el('button', { type: 'button', id: 'hw-fprev' }, t('이전 찾기'));
    const bNext = el('button', { type: 'button', id: 'hw-fnext' }, t('다음 찾기'));
    const bRep = el('button', { type: 'button', id: 'hw-frep' }, t('바꾸기'));
    const bAll = el('button', { type: 'button', id: 'hw-fall' }, t('모두 바꾸기'));
    const bClose = el('button', { type: 'button', id: 'hw-fclose' }, t('닫기'));
    fcount = el('span', { class: 'fileinfo', id: 'hw-fcount', 'aria-live': 'polite' });
    findBar.append(fq, fr, fcl, bPrev, bNext, bRep, bAll, bClose, fcount);
    root.append(title, tabs, tblBar, findBar, list, fbar, fmtBar, status);
    bNext.addEventListener('click', () => findStep(1));
    bPrev.addEventListener('click', () => findStep(-1));
    bRep.addEventListener('click', () => replaceCurrent());
    bAll.addEventListener('click', () => replaceEvery());
    bClose.addEventListener('click', () => toggleFind(false));
    fq.addEventListener('input', () => { matches = null; fcount.textContent = ''; });
    fcase.addEventListener('change', () => { matches = null; });
    fq.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') toggleFind(false); });
  }
  root.appendChild(count);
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
  function applyZoom() {
    stage.classList.toggle('zoomed', zoomPct > 0);
    img.style.width = zoomPct > 0 ? zoomPct + '%' : '';
    img.style.maxWidth = zoomPct > 0 ? 'none' : '';
    btnZoom.textContent = zoomPct > 0 ? t('폭맞춤') : t('확대');
    if (ribbonChanged) ribbonChanged(true);
  }
  btnZoom.addEventListener('click', () => {
    zoomPct = zoomPct > 0 ? 0 : 200;
    applyZoom();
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
        out.push({ ...it, text, row: cinfo.row, col: cinfo.col, rs: cinfo.rowSpan || 1, cs: cinfo.colSpan || 1, label: t('{r}행 {c}열: {text}', { r: cinfo.row + 1, c: cinfo.col + 1, text: text || t('(빈 칸)') }) });
      }
    }
    return out;
  }
  const aiItems = () => [...collectBody(), ...tables.flatMap((_, i) => collectTable(i)).filter((x) => x.text.trim())];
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
    touchState();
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
  function choose(it, quiet) {
    sel = it;
    input.value = it.text;
    status.textContent = '';
    for (const b of list.children) if (b.dataset.i !== undefined) b.setAttribute('aria-pressed', String(items[Number(b.dataset.i)] === it));
    if (painter && !painter.part && !quiet) paintShape(); // 찾기로 옮겨 온 곳에는 입히지 않는다
    syncFmt();
    touchState();
    input.focus();
  }
  function afterEdit(msg) {
    setSaveEnabled(true);
    status.classList.remove('err');
    status.textContent = msg;
    refreshViews();
    docVer++;
    updateCount();
    touchState();
  }
  function commit() {
    if (!sel) { status.textContent = t('고칠 곳을 먼저 눌러 주세요.'); return; }
    if (input.value === sel.text) { status.textContent = t('바뀐 내용이 없습니다.'); return; }
    const r = replaceMiddle(sel.text, input.value);
    // 입력칸 위치(UTF-16)를 엔진 위치(코드 포인트)로 바꾼다
    const at = cpIndex(sel.text, r.at);
    const del = cpIndex(sel.text, r.at + r.del) - at;
    const sid = takeSnap();
    try {
      if (del > 0) JSON.parse(acc.del(doc, sel, at, del));
      if (r.ins) JSON.parse(acc.ins(doc, sel, at, r.ins));
    } catch {
      dropSnap(sid, true);
      status.textContent = t('이 글자를 고치지 못했습니다.');
      status.classList.add('err');
      return;
    }
    keepSnap(sid);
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
  // 아래쪽 굵게/기울임 단추도 리본과 같이 고른 글자(없으면 문단 전체)에 적용한다
  function toggle(prop, btnEl) {
    if (!sel || !sel.text) return;
    toggleChar(prop);
    syncFmt();
    btnEl.focus();
  }
  if (editable) {
    tabBody.addEventListener('click', () => setTab('body'));
    tabTable.addEventListener('click', () => setTab('table'));
    btnOk.addEventListener('click', commit);
    input.addEventListener('pointerdown', () => { if (painter) document.addEventListener('pointerup', () => setTimeout(paintPicked, 0), { once: true }); });
    input.addEventListener('keyup', (e) => { if (painter && e.key === 'Shift') paintPicked(); });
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


  // ----- 글자 수 -----
  function allTexts() {
    const out = [];
    for (let sI = 0; sI < doc.getSectionCount(); sI++) {
      const n = doc.getParagraphCount(sI);
      for (let p = 0; p < n; p++) out.push(acc.text(doc, { kind: 'body', sec: sI, para: p }));
    }
    for (const tb of tables) {
      for (let ci = 0; ci < tb.cells; ci++) {
        const pc = doc.getCellParagraphCount(tb.sec, tb.para, tb.ctrl, ci);
        for (let cp = 0; cp < pc; cp++) out.push(acc.text(doc, { kind: 'cell', sec: tb.sec, para: tb.para, ctrl: tb.ctrl, cell: ci, cellPara: cp }));
      }
    }
    return out;
  }
  function updateCount() {
    try {
      const st = textStats(allTexts());
      count.textContent = t('글자 {chars}자(공백 빼고 {nosp}자) | 단어 {words}개 | 문단 {paras}개 | {pages}쪽', { chars: st.charsWithSpaces, nosp: st.charsNoSpaces, words: st.words, paras: st.paragraphs, pages });
    } catch {
      count.textContent = '';
    }
  }
  function touchState() {
    stVer++;
    if (ribbonChanged) ribbonChanged(true);
  }

  // ----- 되돌리기(rhwp 문서 스냅숏) -----
  const undoS = [];
  const redoS = [];
  const SNAP_MAX = 30;
  const drop = (id) => { try { doc.discardSnapshot(id); } catch { /* 이미 없음 */ } };
  function takeSnap() {
    try { return doc.saveSnapshot(); } catch { return null; }
  }
  function keepSnap(id) {
    if (id === null) return;
    undoS.push(id);
    while (undoS.length > SNAP_MAX) drop(undoS.shift());
    for (const x of redoS.splice(0)) drop(x);
  }
  function dropSnap(id, restore) {
    if (id === null) return;
    if (restore) { try { doc.restoreSnapshot(id); } catch { /* 복원 실패는 무시 */ } }
    drop(id);
  }
  function say(msg, isErr) {
    if (!status) return;
    status.classList.toggle('err', !!isErr);
    status.textContent = msg;
  }
  function readPageDef() {
    try { pageDef = JSON.parse(doc.getPageDef(0)); } catch { pageDef = null; }
  }
  // 문서 짜임(문단, 표, 쪽 수)이 바뀐 뒤 화면 정보를 다시 읽는다
  function reload() {
    pages = doc.pageCount();
    if (cur > pages - 1) cur = Math.max(0, pages - 1);
    tables = findTables(doc);
    if (curTable >= tables.length) curTable = Math.max(0, tables.length - 1);
    if (editable) {
      tabTable.textContent = t('표 칸 ({n})', { n: tables.length });
      if (editTab === 'table' && !tables.length) editTab = 'body';
      setTab(editTab);
    }
    readPageDef();
    matches = null;
    docVer++;
    refreshViews();
    updateCount();
    touchState();
  }
  // 엔진 명령 하나를 실행한다. 실패하면 문서를 되돌리고 알린다. keep 이면 고른 문단을 그대로 둔다.
  function mutate(fn, msg, keep) {
    const id = takeSnap();
    try {
      const r = fn();
      const j = typeof r === 'string' && r ? JSON.parse(r) : null;
      if (j && j.ok === false) throw new Error('no');
    } catch {
      dropSnap(id, true);
      say(t('이 작업을 하지 못했습니다. 문서는 그대로입니다.'), true);
      return false;
    }
    keepSnap(id);
    setSaveEnabled(true);
    if (keep && sel) {
      sel.text = acc.text(doc, sel);
      afterEdit(msg);
    } else {
      sel = null;
      input.value = '';
      reload();
      say(msg, false);
    }
    return true;
  }
  function undo() {
    if (!undoS.length) return;
    const id = undoS.pop();
    try {
      redoS.push(doc.saveSnapshot());
      doc.restoreSnapshot(id);
    } catch {
      say(t('되돌리지 못했습니다.'), true);
      return;
    }
    drop(id);
    sel = null;
    input.value = '';
    setSaveEnabled(true);
    reload();
  }
  function redo() {
    if (!redoS.length) return;
    const id = redoS.pop();
    try {
      undoS.push(doc.saveSnapshot());
      doc.restoreSnapshot(id);
    } catch {
      say(t('다시 실행하지 못했습니다.'), true);
      return;
    }
    drop(id);
    sel = null;
    input.value = '';
    setSaveEnabled(true);
    reload();
  }

  // ----- 글자, 문단 서식(고른 문단 전체) -----
  // 입력칸에서 고른 범위(고친 글이 문서와 같을 때만). 없으면 문단 전체.
  function curRange() {
    const len = acc.len(doc, sel);
    if (!input || input.value !== sel.text) return { from: 0, to: len, part: false };
    return fmtRange(sel.text, input.selectionStart, input.selectionEnd, len);
  }
  function charFmt(props) {
    if (!sel || !sel.text) { say(t('글자가 있는 문단을 먼저 눌러 주세요.'), true); return; }
    const r = curRange();
    const a = input ? input.selectionStart : null;
    const b = input ? input.selectionEnd : null;
    const ok = mutate(() => acc.format(doc, sel, r.from, r.to, JSON.stringify(props)), r.part ? t('고른 글자의 서식을 바꿨습니다.') : t('서식을 바꿨습니다(이 문단 전체).'), true);
    if (ok && r.part && input) { input.value = sel.text; try { input.setSelectionRange(a, b); } catch { /* 표시만 못 함 */ } }
  }
  // 모양 복사(57단계): 한 번 누르면 글자·문단 모양을 기억하고, 다음에 누른 문단에 입힌다. 다시 누르면 그만둔다
  let painter = null;
  function copyShape() {
    // 휴대폰은 길게 눌러 고르므로 떼는 때를 알 수 없다. 글자를 고른 뒤 단추를 한 번 더 누르면 입힌다
    const spot = sel ? [sel, input.selectionStart, input.selectionEnd] : [];
    if (painter && sel && spot[1] !== spot[2] && !spot.every((x, i) => x === painter.src[i])) { paintPicked(); return; }
    if (painter) { painter = null; say(t('모양 복사를 그만두었습니다.'), false); touchState(); return; }
    if (!sel || !sel.text) { say(t('글자가 있는 문단을 먼저 눌러 주세요.'), true); return; }
    const r = curRange();
    try { painter = { ...paintProps(acc.props(doc, sel, r.from), acc.pprops(doc, sel)), part: r.part, src: spot }; } catch { say(t('이 문단의 모양을 읽지 못했습니다.'), true); return; }
    say(r.part ? t('고른 글자의 모양을 복사했습니다. 바꿀 문단을 누르고 입력칸에서 글자를 골라 주세요(휴대폰은 고른 뒤 모양 복사를 한 번 더).') : t('모양을 복사했습니다. 같은 모양으로 바꿀 문단을 누르거나, 입력칸에서 글자를 골라 주세요.'), false);
    touchState();
  }
  function paintChars(char, from, to) {
    let shaded = false;
    for (let i = from; i < to && !shaded; i++) shaded = !/^#ffffff$/i.test(acc.props(doc, sel, i).shadeColor || '#ffffff');
    return to > from ? acc.format(doc, sel, from, to, charJson(doc, char, shaded)) : '';
  }
  // 58단계: 입력칸에서 고른 글자에만 입힌다(글자 모양만)
  function paintPicked() {
    if (!painter || !sel || !sel.text) return;
    const a = input.selectionStart;
    const b = input.selectionEnd;
    if (a === b) return;
    if (input.value !== sel.text) { commit(); if (input.value !== sel.text) return; }
    const p = painter;
    painter = null;
    const from = cpIndex(sel.text, a);
    const to = cpIndex(sel.text, b);
    const ok = mutate(() => paintChars(p.char, from, to), t('복사한 모양을 입혔습니다.'), true);
    if (ok) { input.value = sel.text; try { input.setSelectionRange(a, b); } catch { /* 표시만 못 함 */ } }
    syncFmt();
  }
  function paintShape() {
    const p = painter;
    painter = null;
    mutate(() => {
      paintChars(p.char, 0, acc.len(doc, sel));
      return acc.pformat(doc, sel, JSON.stringify(p.para));
    }, t('복사한 모양을 입혔습니다.'), true);
    syncFmt();
  }
  function toggleChar(prop) {
    if (!sel || !sel.text) { say(t('글자가 있는 문단을 먼저 눌러 주세요.'), true); return; }
    let now = false;
    try { now = !!acc.props(doc, sel, curRange().from)[prop]; } catch { /* 모르면 꺼짐 */ }
    charFmt({ [prop]: !now });
  }
  function paraFmt(props) {
    if (!sel) { say(t('고칠 곳을 먼저 눌러 주세요.'), true); return; }
    mutate(() => acc.pformat(doc, sel, JSON.stringify(props)), t('문단 모양을 바꿨습니다.'), true);
  }
  function indent(dir) {
    if (!sel) return;
    let raw = 0;
    try { raw = acc.pprops(doc, sel).marginLeftRaw || 0; } catch { /* 0 */ }
    paraFmt({ marginLeft: Math.max(0, raw + dir * 1000) });
  }
  function caret() {
    const n = input.selectionStart;
    return Number.isInteger(n) ? Math.min(n, sel.text.length) : sel.text.length;
  }
  function splitPara() {
    if (!sel) return;
    const at = caret();
    if (input.value !== sel.text) commit();
    mutate(() => acc.split(doc, sel, Math.min(at, acc.len(doc, sel))), t('문단을 나눴습니다.'));
  }
  function mergePara() {
    if (!sel) return;
    if (input.value !== sel.text) commit();
    mutate(() => acc.merge(doc, sel), t('앞 문단과 합쳤습니다.'));
  }

  // ----- 입력 -----
  const bodyEnd = () => acc.len(doc, sel);
  function insertTable(r, c) {
    if (!sel || sel.kind !== 'body') return;
    mutate(() => doc.createTable(sel.sec, sel.para, bodyEnd(), r, c), t('표를 넣었습니다.'));
  }
  function pageBreak() {
    if (!sel || sel.kind !== 'body') return;
    mutate(() => doc.insertPageBreak(sel.sec, sel.para, bodyEnd()), t('쪽을 나눴습니다.'));
  }
  function pageNumber(pos, dash) {
    mutate(() => {
      let r = '';
      for (let sI = 0; sI < doc.getSectionCount(); sI++) r = doc.setPageNumberPosition(sI, pos, 0, !!dash);
      return r;
    }, pos === 0 ? t('쪽 번호를 뺐습니다.') : t('쪽 번호를 넣었습니다.'));
  }
  function insertPicture() {
    if (!sel) return;
    const target = { ...sel };
    const fi = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif', hidden: '' });
    fi.addEventListener('change', async () => {
      const f = fi.files && fi.files[0];
      fi.remove();
      if (!f) return;
      const ext = IMG_EXT[f.type];
      if (!ext) { say(t('PNG, JPEG, GIF 그림만 넣을 수 있습니다.'), true); return; }
      if (f.size > MAX_PIC) { say(t('그림은 25MB 이하만 넣을 수 있습니다.'), true); return; }
      let nw = 0;
      let nh = 0;
      try {
        const bmp = await createImageBitmap(f);
        nw = bmp.width;
        nh = bmp.height;
        bmp.close();
      } catch { say(t('그림을 읽지 못했습니다.'), true); return; }
      if (!nw || !nh) { say(t('그림을 읽지 못했습니다.'), true); return; }
      const data = new Uint8Array(await f.arrayBuffer());
      const wHu = Math.min(nw * 75, 36000); // 96dpi 한 점 = 75 HWPUNIT, 가로는 12.7cm 까지
      const hHu = Math.round((wHu * nh) / nw);
      sel = target;
      const desc = f.name.slice(0, 60);
      if (target.kind === 'cell') {
        const path = JSON.stringify([{ controlIndex: target.ctrl, cellIndex: target.cell, cellParaIndex: target.cellPara }]);
        const w = Math.min(wHu, 14000);
        mutate(() => doc.insertPictureInCell(target.sec, target.para, acc.len(doc, target), path, data, w, Math.round((w * nh) / nw), nw, nh, ext, desc), t('표 칸에 그림을 넣었습니다.'));
      } else {
        mutate(() => doc.insertPicture(target.sec, target.para, acc.len(doc, target), '[]', data, wHu, hHu, nw, nh, ext, desc), t('그림을 넣었습니다.'));
      }
    });
    document.body.appendChild(fi);
    fi.click();
  }

  // ----- 표 -----
  function tableOp(op) {
    if (!sel || sel.kind !== 'cell') return;
    const tb = tables.find((x) => x.para === sel.para && x.ctrl === sel.ctrl);
    if (!tb) return;
    const a = [sel.sec, sel.para, sel.ctrl];
    const r = sel.row;
    const c = sel.col;
    const run = {
      rowAbove: () => doc.insertTableRow(...a, r, false),
      rowBelow: () => doc.insertTableRow(...a, r + (sel.rs || 1) - 1, true),
      colLeft: () => doc.insertTableColumn(...a, c, false),
      colRight: () => doc.insertTableColumn(...a, c + (sel.cs || 1) - 1, true),
      delRow: () => doc.deleteTableRow(...a, r),
      delCol: () => doc.deleteTableColumn(...a, c),
      mergeRight: () => doc.mergeTableCells(...a, r, c, r, c + (sel.cs || 1)),
      mergeDown: () => doc.mergeTableCells(...a, r, c, r + (sel.rs || 1), c),
      split: () => doc.splitTableCell(...a, r, c),
    }[op];
    if (!run) return;
    if ((op === 'mergeRight' && c + (sel.cs || 1) >= tb.cols) || (op === 'mergeDown' && r + (sel.rs || 1) >= tb.rows)) { say(t('합칠 칸이 없습니다.'), true); return; }
    const msg = { split: t('칸을 나눴습니다.'), mergeRight: t('칸을 합쳤습니다.'), mergeDown: t('칸을 합쳤습니다.'), delRow: t('행을 지웠습니다.'), delCol: t('열을 지웠습니다.') }[op] || t('표를 고쳤습니다.');
    mutate(run, msg);
  }

  // ----- 머리말, 꼬리말, 각주, 메모 -----
  function hfList() {
    try { return JSON.parse(doc.getHeaderFooterList(0, true, 0)).items || []; } catch { return []; }
  }
  // applyTo: 0 = 모든 쪽, 1 = 짝수 쪽, 2 = 홀수 쪽 (rhwp 확인값). 생략하면 아무 범위나.
  const hasHf = (isHeader, applyTo) => hfList().some((x) => x.sectionIdx === 0 && x.isHeader === isHeader && (applyTo === undefined || x.applyTo === applyTo));
  const hfScope = (a) => [t('모든 쪽'), t('짝수 쪽'), t('홀수 쪽')][a] || t('모든 쪽');
  async function setHeaderFooter(isHeader, applyTo = 0) {
    const what = isHeader ? t('머리말') : t('꼬리말');
    const scope = hfScope(applyTo);
    const text = await askText(t('{what} 글자', { what }), { hint: hasHf(isHeader, applyTo) ? t('지금 {what}을 지우고 새 글로 바꿉니다({scope}).', { what, scope }) : t('{scope} {what}에 넣을 글입니다.', { what, scope }) });
    if (text === null || !text.trim()) return;
    mutate(() => {
      for (let sI = 0; sI < doc.getSectionCount(); sI++) {
        if (hfList().some((x) => x.sectionIdx === sI && x.isHeader === isHeader && x.applyTo === applyTo)) {
          const d = JSON.parse(doc.deleteHeaderFooter(sI, isHeader, applyTo));
          if (d.ok === false) return JSON.stringify(d);
        }
        const c = JSON.parse(doc.createHeaderFooter(sI, isHeader, applyTo));
        if (c.ok === false) return JSON.stringify(c);
        const r = JSON.parse(doc.insertTextInHeaderFooter(sI, isHeader, applyTo, 0, 0, text.trim()));
        if (r.ok === false) return JSON.stringify(r);
      }
      return '{"ok":true}';
    }, t('{what}을 넣었습니다.', { what }));
  }
  function removeHeaderFooter(isHeader) {
    const what = isHeader ? t('머리말') : t('꼬리말');
    mutate(() => {
      let r = '{"ok":false}';
      for (const x of hfList()) if (x.isHeader === isHeader) r = doc.deleteHeaderFooter(x.sectionIdx, isHeader, x.applyTo);
      return r;
    }, t('{what}을 지웠습니다.', { what }));
  }
  async function insertFootnote() {
    if (!sel || sel.kind !== 'body' || !sel.text) { say(t('글자가 있는 본문 문단을 먼저 눌러 주세요.'), true); return; }
    const at = input && input.value === sel.text && Number.isInteger(input.selectionEnd) ? Math.min(cpIndex(sel.text, input.selectionEnd), acc.len(doc, sel)) : acc.len(doc, sel);
    const target = { ...sel };
    const text = await askText(t('각주 내용'), { hint: t('고른 자리(커서가 없으면 문단 끝)에 각주 번호를 넣고 쪽 아래에 이 글을 적습니다.') });
    if (text === null || !text.trim()) return;
    sel = target;
    mutate(() => {
      const r = JSON.parse(doc.insertFootnote(target.sec, target.para, at));
      if (r.ok === false) return JSON.stringify(r);
      return doc.insertTextInFootnote(target.sec, r.paraIdx, r.controlIdx, 0, 0, text.trim());
    }, t('각주를 넣었습니다.'));
  }
  function memoList() {
    try { return JSON.parse(doc.getMemoList()) || []; } catch { return []; }
  }
  async function insertMemo() {
    if (!sel || sel.kind !== 'body' || !sel.text) { say(t('글자가 있는 본문 문단을 먼저 눌러 주세요.'), true); return; }
    const r = curRange();
    const target = { ...sel };
    const text = await askText(t('메모 내용'), { hint: r.part ? t('고른 글자에 메모를 답니다.') : t('이 문단 전체에 메모를 답니다.') });
    if (text === null || !text.trim()) return;
    sel = target;
    mutate(() => doc.insertMemo(target.sec, target.para, r.from, r.to, JSON.stringify({ author: t('모두문서'), text: text.trim() })), t('메모를 넣었습니다.'), true);
  }
  async function removeMemo(m) {
    if (!(await askConfirm(t('이 메모를 지울까요? "{text}"', { text: String(m.text || '').slice(0, 40) })))) return;
    mutate(() => doc.removeMemo(m.id), t('메모를 지웠습니다.'));
  }
  async function editMemo(m) {
    const text = await askText(t('메모 고치기'), { initial: m.text || '' });
    if (text === null || !text.trim()) return;
    mutate(() => doc.setMemoText(m.id, text.trim()), t('메모를 고쳤습니다.'));
  }

  // ----- 쪽 설정 -----
  function setPage(opts) {
    mutate(() => {
      let r = '{"ok":true}';
      for (let sI = 0; sI < doc.getSectionCount(); sI++) r = doc.setPageDef(sI, JSON.stringify(pageDefWith(JSON.parse(doc.getPageDef(sI)), opts)));
      return r;
    }, t('쪽 설정을 바꿨습니다.'));
  }

  // ----- 찾기, 바꾸기 -----
  const findOpen = () => !!findBar && !findBar.hidden;
  function toggleFind(on) {
    if (!findBar) return;
    findBar.hidden = on === undefined ? !findBar.hidden : !on;
    if (!findBar.hidden) { fq.focus(); fq.select(); }
    touchState();
  }
  function buildMatches() {
    const q = fq.value;
    if (!q) { matches = []; return; }
    try { matches = JSON.parse(doc.searchAllText(q, !!fcase.checked, true)); } catch { matches = []; }
    mi = -1;
  }
  function gotoMatch(m) {
    const cc = m.cellContext;
    if (cc) {
      const ti = tables.findIndex((x) => x.para === cc.parentPara && x.ctrl === cc.ctrlIdx);
      if (ti < 0) return false;
      curTable = ti;
      setTab('table');
    } else {
      setTab('body');
    }
    const it = items.find((x) => (cc ? x.kind === 'cell' && x.para === cc.parentPara && x.ctrl === cc.ctrlIdx && x.cell === cc.cellIdx && x.cellPara === cc.cellPara : x.kind === 'body' && x.sec === m.sec && x.para === m.para));
    if (!it) return false;
    choose(it, true);
    const btn = list.querySelector('[data-i="' + items.indexOf(it) + '"]');
    if (btn && btn.scrollIntoView) btn.scrollIntoView({ block: 'nearest' });
    try { input.setSelectionRange(m.charOffset, m.charOffset + m.length); } catch { /* 선택 표시만 못 함 */ }
    return true;
  }
  function findStep(dir) {
    if (!fq.value) { fcount.textContent = t('찾을 글자를 적어 주세요.'); return; }
    if (!matches) buildMatches();
    if (!matches.length) { fcount.textContent = t('찾지 못했습니다.'); return; }
    mi = (mi + dir + matches.length) % matches.length;
    const ok = gotoMatch(matches[mi]);
    fcount.textContent = t('{n} / {total}', { n: mi + 1, total: matches.length }) + (ok ? '' : ' ' + t('(목록 밖)'));
  }
  function replaceCurrent() {
    if (!fq.value) return;
    if (!matches || mi < 0) { findStep(1); return; }
    const m = matches[mi];
    if (!sel || input.value !== sel.text) { findStep(1); return; }
    const sid = takeSnap();
    try {
      JSON.parse(acc.del(doc, sel, m.charOffset, m.length));
      if (fr.value) JSON.parse(acc.ins(doc, sel, m.charOffset, fr.value));
    } catch {
      dropSnap(sid, true);
      say(t('이 글자를 고치지 못했습니다.'), true);
      return;
    }
    keepSnap(sid);
    sel.text = acc.text(doc, sel);
    input.value = sel.text;
    matches = null;
    afterEdit(t('글자를 바꿨습니다.'));
    mi = -1;
    findStep(1);
  }
  function replaceEvery() {
    if (!fq.value) return;
    let n = 0;
    const ok = mutate(() => {
      const r = doc.replaceAll(fq.value, fr.value, !!fcase.checked);
      try { n = JSON.parse(r).count || 0; } catch { n = 0; }
      return r;
    }, '');
    if (ok) { say(t('{n}곳을 바꿨습니다.', { n }), false); fcount.textContent = t('{n}곳을 바꿨습니다.', { n }); }
  }

  // ----- 복사, 붙이기(입력칸 기준) -----
  let lastCopy = null; // 마지막으로 문서 안 복사한 글(서식 그대로 붙이기용)
  async function copy(cut) {
    if (!sel) return;
    const a = input.selectionStart;
    const b = input.selectionEnd;
    const part = a !== b ? input.value.slice(a, b) : input.value;
    lastCopy = null;
    if (sel.kind === 'body' && input.value === sel.text && part) {
      try {
        const from = a !== b ? cpIndex(sel.text, a) : 0;
        const to = a !== b ? cpIndex(sel.text, b) : acc.len(doc, sel);
        const r = JSON.parse(doc.copySelection(sel.sec, sel.para, from, sel.para, to));
        if (r.ok) lastCopy = part;
      } catch { /* 글자만 복사 */ }
    }
    try {
      await navigator.clipboard.writeText(part);
    } catch {
      input.focus();
      if (a === b) input.select();
      try { document.execCommand('copy'); } catch { say(t('클립보드를 쓸 수 없습니다.'), true); return; }
    }
    if (cut) {
      input.value = a !== b ? input.value.slice(0, a) + input.value.slice(b) : '';
      commit();
    } else {
      say(t('복사했습니다.'), false);
    }
  }
  async function paste() {
    if (!sel) return;
    let text = '';
    let readOk = true;
    try { text = await navigator.clipboard.readText(); } catch { readOk = false; }
    // 문서 안에서 복사한 글이면 서식까지 그대로 붙인다
    if (lastCopy && sel.kind === 'body' && input.value === sel.text && (!readOk || text === lastCopy)) {
      let hasClip = false;
      try { hasClip = doc.hasInternalClipboard(); } catch { /* 없음 */ }
      if (hasClip) {
        const at = input.selectionStart ?? input.value.length;
        mutate(() => doc.pasteInternal(sel.sec, sel.para, Math.min(cpIndex(sel.text, at), acc.len(doc, sel))), t('서식과 함께 붙였습니다.'), true);
        if (input) input.value = sel.text;
        return;
      }
    }
    if (!readOk) { say(t('클립보드를 읽을 수 없습니다. 입력칸에서 Ctrl+V 로 붙여 주세요.'), true); return; }
    text = String(text).replace(/\r?\n/g, ' ');
    if (!text) return;
    const a = input.selectionStart ?? input.value.length;
    const b = input.selectionEnd ?? a;
    input.value = input.value.slice(0, a) + text + input.value.slice(b);
    commit();
  }
  // 34C: 입력칸의 커서 자리에 글 넣기(날짜, 기호), 고른 글자의 대/소문자 바꾸기, 글자 크기 한 단계
  function insertString(text) {
    if (!sel || !input) { say(t('고칠 곳을 먼저 눌러 주세요.'), true); return; }
    const a = input.selectionStart ?? input.value.length;
    const b = input.selectionEnd ?? a;
    input.value = input.value.slice(0, a) + String(text) + input.value.slice(b);
    commit();
  }
  function changeCaseSel(mode) {
    if (!sel || !input) { say(t('고칠 곳을 먼저 눌러 주세요.'), true); return; }
    const a = input.selectionStart ?? 0;
    const b = input.selectionEnd ?? a;
    if (b <= a) { say(t('바꿀 글자를 먼저 고르세요.'), true); return; }
    const mid = changeCase(input.value.slice(a, b), mode, a > 0 ? input.value[a - 1] : '');
    if (mid === input.value.slice(a, b)) return;
    input.value = input.value.slice(0, a) + mid + input.value.slice(b);
    commit();
  }
  function sizeStep(dir) {
    const cur = ribbonState().size || 10;
    charFmt({ fontSize: Math.round(stepFontSize(cur, dir) * 100) });
  }

  // ----- 보기 -----
  function setZoom(dir) {
    if (dir === 0) zoomPct = 0;
    else {
      const base = zoomPct || 100;
      const i = ZOOMS.findIndex((z) => z >= base);
      const at = i < 0 ? ZOOMS.length - 1 : i;
      zoomPct = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, dir > 0 ? (ZOOMS[at] > base ? at : at + 1) : at - 1))];
      if (zoomPct === 100) zoomPct = 0;
    }
    applyZoom();
  }

  // 리본이 읽는 현재 상태. 같은 상태에서는 다시 계산하지 않는다.
  function ribbonState() {
    if (stCache && stCache.v === stVer) return stCache.o;
    const o = { sel: false, body: false, cell: false, landscape: !!(pageDef && pageDef.landscape), paper: pageDef ? matchPaper(pageDef) : '' };
    if (sel) {
      o.sel = true;
      o.body = sel.kind === 'body';
      o.cell = sel.kind === 'cell';
      try {
        const cp = acc.props(doc, sel, 0);
        o.font = cp.fontFamily;
        o.size = Math.round((cp.fontSize || 0) / 10) / 10;
        o.bold = !!cp.bold;
        o.italic = !!cp.italic;
        o.underline = !!cp.underline;
        o.color = cp.textColor;
        o.strike = !!cp.strikethrough;
        o.sup = !!cp.superscript;
        o.sub = !!cp.subscript;
        o.shade = cp.shadeColor && cp.shadeColor.toLowerCase() !== '#ffffff' ? cp.shadeColor : '';
        const pp = acc.pprops(doc, sel);
        o.align = pp.alignment;
        o.spacing = Math.round(pp.lineSpacing);
      } catch { /* 모르는 값은 비워 둔다 */ }
      if (o.cell) {
        const tb = tables.find((x) => x.para === sel.para && x.ctrl === sel.ctrl);
        o.canDelRow = !!tb && tb.rows > 1;
        o.canDelCol = !!tb && tb.cols > 1;
        o.merged = (sel.rs || 1) > 1 || (sel.cs || 1) > 1;
      }
    }
    stCache = { v: stVer, o };
    return o;
  }
  const H = {
    state: ribbonState, undo, redo, canUndo: () => undoS.length > 0, canRedo: () => redoS.length > 0,
    copyShape, painting: () => !!painter,
    charFmt, toggleChar, paraFmt, align: (v) => paraFmt({ alignment: v }), indent, splitPara, mergePara,
    insertTable, insertPicture, pageBreak, pageNumber, tableOp, setPage,
    setHeaderFooter, removeHeaderFooter, hasHf, insertFootnote, insertMemo, removeMemo, editMemo, memoList,
    insertString, changeCase: changeCaseSel, sizeStep,
    openFind: () => toggleFind(), findOpen, copy: () => copy(false), cut: () => copy(true), paste,
    setView, view: () => view, zoom: setZoom, go: (d) => { const n = Math.max(0, Math.min(pages - 1, cur + d)); if (n !== cur) { cur = n; renderPage(); touchState(); } }, page: () => cur, pages: () => pages,
  };
  // 저장 바이트 만들기: 다시 읽어 확인한 것만 돌려준다. losses 는 이 형식으로 담지 못한 내용 수(엔진 보고)
  async function saveAs(to) {
    if (!editable) throw new Error(t('이 문서는 저장할 수 없습니다'));
    const { writeHwp } = await import('./hwpsave.js');
    return writeHwp(mod, doc, to, bytes);
  }
  const okToLose = async (n) => !n || askConfirm(t('이 형식에 담지 못하는 내용이 {n}개 있어 저장한 파일에서 빠집니다. 그래도 저장할까요?', { n }));
  const fullSpec = buildHwpRibbon(H);
  const viewTabs = new Set([t('보기')]);
  readPageDef();
  updateCount();

  renderPage();
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  return {
    canSave: false,
    dynamicSave: editable,
    ribbon: () => (editable ? fullSpec : fullSpec.filter((g) => viewTabs.has(g.tab))),
    undo: editable ? undo : undefined,
    redo: editable ? redo : undefined,
    canUndo: () => undoS.length > 0,
    canRedo: () => redoS.length > 0,
    onShow() { touchState(); },
    // 42단계: 문서 메모리는 이 탭을 닫을 때 돌려준다(예전에는 다른 한글 파일을 열 때 돌려줘서 먼저 연 문서를 저장할 수 없었다)
    dispose() {
      if (urlOfPage) URL.revokeObjectURL(urlOfPage);
      urlOfPage = null;
      try { doc.free(); } catch { /* 무시 */ }
    },
    getSave: () => saveAs(fmt),
    // 41단계: AI 글쓰기의 자료로 쓸 글(읽기 전용). 본문 다음에 표를 줄마다 칸을 | 로 이어 붙인다
    readText() {
      const out = collectBody().map((x) => x.text);
      for (let i = 0; i < tables.length; i++) {
        const rows = new Map();
        for (const c of collectTable(i)) { if (!rows.has(c.row)) rows.set(c.row, []); rows.get(c.row).push(c.text); }
        out.push('', ...[...rows.values()].map((r) => r.join(' | ')));
      }
      return out.join('\n');
    },
    // 42D: AI 고치기. 본문 문단 다음에 표 칸 문단을 내주고, 달라진 글자만 바꾼다. 한 번에 되돌릴 수 있다.
    aiParas: editable ? () => aiItems().map((x) => x.text) : undefined,
    aiFront: editable,
    aiApply: editable ? ({ edits, adds, dels }, before) => {
      const its = aiItems();
      let done = 0;
      let skipped = 0;
      // 뒤에서부터 고쳐야 앞 문단의 번호가 밀리지 않는다(표 칸이 본문보다 뒤에 있어 먼저 처리된다)
      const todo = [];
      for (const i of [...new Set([...edits.keys(), ...adds.keys(), ...dels])].sort((a, b) => b - a)) {
        const more = adds.get(i) || [];
        if (i === -1) { // 맨 앞: 글이 있는 첫 본문 문단 앞. 표나 그림이 붙은 문단은 나누면 어긋날 수 있어 넣지 않는다
          const f = its[0];
          if (!f || f.kind !== 'body' || f.text !== before[0] || dels.has(0) || JSON.parse(doc.getControlTextPositions(f.sec, f.para)).length > (f.para === 0 ? 2 : 0)) { skipped += more.length; continue; }
          todo.push({ it: f, add: [], front: more });
          done += more.length;
          continue;
        }
        const it = its[i];
        if (!it || it.text !== before[i]) { skipped += more.length + (edits.has(i) || dels.has(i) ? 1 : 0); continue; }
        const ctrls = it.kind === 'body' ? JSON.parse(doc.getControlTextPositions(it.sec, it.para)) : [];
        const job = { it, add: more, text: edits.get(i), del: dels.has(i) };
        // 문단 끝에 각주나 표가 붙어 있으면 나눌 때 새 문단으로 딸려 가므로 넣지 않는다
        if (more.length && ctrls.some((p) => p >= acc.len(doc, it))) { skipped += more.length; job.add = []; }
        // 표, 그림, 각주, 구역 정보가 든 문단과 칸의 첫 문단은 지우지 않는다
        if (job.del && (it.kind === 'body' ? ctrls.length > 0 || doc.getParagraphCount(it.sec) < 2 : it.cellPara < 1)) { skipped++; job.del = false; }
        const n = job.add.length + (job.del || job.text !== undefined ? 1 : 0);
        if (n) { todo.push(job); done += n; }
      }
      if (!todo.length) return { done: 0, skipped };
      const run = (r) => { if (JSON.parse(r).ok === false) throw new Error('no'); };
      const ok = mutate(() => {
        for (const { it, add, text, del, front } of todo) {
          if (front) {
            const own = acc.text(doc, it);
            for (const x of [...front].reverse()) {
              run(acc.split(doc, it, 0));
              run(acc.ins(doc, it, 0, x));
              if (acc.text(doc, it) !== x) throw new Error('mismatch');
            }
            if (acc.text(doc, { ...it, para: it.para + front.length }) !== own) throw new Error('mismatch');
            continue;
          }
          const next = it.kind === 'body' ? { ...it, para: it.para + 1 } : { ...it, cellPara: it.cellPara + 1 };
          for (const x of [...add].reverse()) {
            run(acc.split(doc, it, acc.len(doc, it)));
            run(acc.ins(doc, next, 0, x));
            if (acc.text(doc, it) !== it.text || acc.text(doc, next) !== x) throw new Error('mismatch');
          }
          if (del) {
            if (it.kind === 'body') run(doc.deleteParagraph(it.sec, it.para));
            else { run(acc.del(doc, it, 0, acc.len(doc, it))); run(acc.merge(doc, it)); }
          } else if (text !== undefined) {
            for (const k of textHunks(it.text, text)) {
              const at = cpIndex(it.text, k.at);
              const n = cpIndex(it.text, k.at + k.del) - at;
              // 넣기를 먼저 해야 바꾸는 글자의 서식을 이어받는다
              if (k.ins) run(acc.ins(doc, it, at + n, k.ins));
              if (n > 0) run(acc.del(doc, it, at, n));
            }
            if (acc.text(doc, it) !== text) throw new Error('mismatch');
          }
        }
        return '';
      }, t('AI가 고친 글을 적용했습니다.'));
      return ok ? { done, skipped } : { done: 0, skipped: done + skipped };
    } : undefined,
    confirmSave: async () => !editable || okToLose((await saveAs(fmt)).losses),
    // 40A: 원래 형식과 상관없이 'hwp' 또는 'hwpx' 바이트를 만든다(내보내기 그룹). 문서 상태는 바꾸지 않는다.
    // 잃는 내용이 있으면 먼저 묻고, 취소하면 null.
    exportAs: editable ? async (to) => { const r = await saveAs(to); return (await okToLose(r.losses)) ? r : null; } : undefined,
    // 자동 점검용
    getState() {
      return { fmt, pages, cur, view, tables: tables.length, items: items.length, openMs };
    },
  };
}
