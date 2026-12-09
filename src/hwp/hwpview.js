// 한글 뷰어 (3단계). 엔진은 rhwp(@rhwp/core, MIT, Rust+WASM). 이 파일은 한글 파일을 열 때만 동적으로 내려받는다.
// HWP(구형): 보기만. HWPX: 보기 + 본문 문단 글자 수정 + 저장(rhwp exportHwpx).
// 쪽은 rhwp 가 만든 SVG 를 img(blob URL)로 보인다. img 안의 SVG 는 스크립트와 외부 요청이 실행되지 않는다.
import { formatSize } from '../common/fileio.js';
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

const MAX_PARAS = 300;

export async function mountHwp(container, { name, bytes, setSaveEnabled, startedAt }, kind) {
  let mod;
  try {
    mod = await loadEngine();
  } catch {
    const err = new Error('load');
    err.userMessage = '한글 보기 구성요소를 불러오지 못했습니다. 인터넷에 연결한 뒤 한 번 열어 두면 이후에는 연결 없이 열립니다.';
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
    err.userMessage = '이 한글 파일을 열지 못했습니다. 암호가 걸렸거나 배포용 문서이거나 손상된 파일일 수 있습니다.';
    throw err;
  }
  liveDoc = doc;
  const fmt = doc.getSourceFormat(); // 'hwp' | 'hwpx'
  const editable = fmt === 'hwpx' && kind === 'hwpx';
  const pages = doc.pageCount();
  let cur = 0;
  let zoomed = false;
  let sel = null; // { sec, para, text }
  let editing = false;
  let urlOfPage = null;

  const root = el('div', { class: 'hw-root', id: 'hw-root' });
  const info = el('div', { class: 'fileinfo', id: 'hw-info' }, name + ' | ' + (fmt === 'hwpx' ? 'HWPX' : 'HWP') + ' | ' + pages + '쪽 | ' + formatSize(bytes.length));
  const notice = el('div', { class: 'notice', id: 'hw-notice' });
  notice.textContent = editable
    ? '본문 문단의 글자만 고칠 수 있습니다. 표 안의 글자, 그림, 서식은 바꾸지 않습니다. 저장하면 이 앱이 파일을 다시 만들기 때문에 한글에서 열었을 때 모양이 조금 다를 수 있습니다. 미리보기도 한글과 다를 수 있습니다.'
    : '보기만 지원합니다. 고치거나 저장할 수 없습니다. 미리보기는 한글과 다르게 보일 수 있습니다.';
  const nav = el('div', { class: 'pp-nav' });
  const btnPrev = el('button', { type: 'button', id: 'hw-prev', 'aria-label': '이전 쪽' }, '이전');
  const label = el('span', { class: 'pp-label', id: 'hw-label', 'aria-live': 'polite' });
  const btnNext = el('button', { type: 'button', id: 'hw-next', 'aria-label': '다음 쪽' }, '다음');
  const btnZoom = el('button', { type: 'button', id: 'hw-zoom' }, '확대');
  nav.append(btnPrev, label, btnNext, btnZoom);
  const stage = el('div', { class: 'hw-stage', id: 'hw-stage' });
  const img = el('img', { class: 'hw-page', id: 'hw-page', alt: '쪽 미리보기' });
  stage.appendChild(img);
  const warn = el('div', { class: 'notice', id: 'hw-warn', hidden: '' }, '이 쪽을 그리지 못했습니다.');
  const first = el('div', { class: 'fileinfo', id: 'hw-first' }, '한글 파일은 처음 한 번은 인터넷이 필요합니다(약 11MB). 한 번 받으면 이후에는 연결 없이 열립니다.');
  root.append(info, notice, first, nav, stage, warn);

  let list = null;
  let input = null;
  let btnOk = null;
  let btnCancel = null;
  let status = null;
  const paraItems = [];
  if (editable) {
    const title = el('div', { class: 'pp-title' }, '본문 문단 (눌러서 수정)');
    list = el('div', { class: 'pp-list', id: 'hw-list' });
    const fbar = el('div', { class: 'pp-edit' });
    input = el('input', { class: 'pp-input', id: 'hw-input', type: 'text', 'aria-label': '문단 글자', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done' });
    btnOk = el('button', { type: 'button', id: 'hw-ok', class: 'accent' }, '확인');
    btnCancel = el('button', { type: 'button', id: 'hw-cancel' }, '취소');
    fbar.append(input, btnOk, btnCancel);
    status = el('div', { class: 'xl-status', id: 'hw-status', role: 'status' });
    root.append(title, list, fbar, status);
  }
  container.appendChild(root);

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
    btnZoom.textContent = zoomed ? '폭맞춤' : '확대';
  });

  function collectParas() {
    paraItems.length = 0;
    for (let s = 0; s < doc.getSectionCount(); s++) {
      const n = doc.getParagraphCount(s);
      for (let p = 0; p < n; p++) {
        const len = doc.getParagraphLength(s, p);
        if (len <= 0) continue;
        const text = doc.getTextRange(s, p, 0, len);
        if (text.trim()) paraItems.push({ sec: s, para: p, text });
      }
    }
  }
  function buildList() {
    list.replaceChildren();
    paraItems.slice(0, MAX_PARAS).forEach((it, i) => {
      const b = el('button', { type: 'button', class: 'pp-item', 'data-i': String(i), 'aria-pressed': String(sel === it) });
      b.textContent = it.text;
      b.addEventListener('click', () => choose(it));
      list.appendChild(b);
    });
    if (paraItems.length === 0) list.appendChild(el('div', { class: 'fileinfo', id: 'hw-empty' }, '고칠 수 있는 본문 문단이 없습니다. (표 안의 글자는 수정하지 않습니다)'));
    if (paraItems.length > MAX_PARAS) list.appendChild(el('div', { class: 'fileinfo' }, '앞의 ' + MAX_PARAS + '개 문단만 보입니다.'));
  }
  function choose(it) {
    sel = it;
    input.value = it.text;
    editing = false;
    status.textContent = '';
    for (const b of list.children) b.setAttribute('aria-pressed', String(paraItems[Number(b.dataset.i)] === it));
    input.focus();
  }
  if (editable) {
    input.addEventListener('input', () => { editing = true; });
    const commit = () => {
      if (!sel) { status.textContent = '고칠 문단을 먼저 눌러 주세요.'; return; }
      if (input.value === sel.text) { status.textContent = '바뀐 내용이 없습니다.'; return; }
      const r = replaceMiddle(sel.text, input.value);
      try {
        if (r.del > 0) JSON.parse(doc.deleteText(sel.sec, sel.para, r.at, r.del));
        if (r.ins) JSON.parse(doc.insertText(sel.sec, sel.para, r.at, r.ins));
      } catch {
        status.textContent = '이 문단을 고치지 못했습니다.';
        status.classList.add('err');
        return;
      }
      status.classList.remove('err');
      sel.text = doc.getTextRange(sel.sec, sel.para, 0, doc.getParagraphLength(sel.sec, sel.para));
      input.value = sel.text;
      editing = false;
      setSaveEnabled(true);
      status.textContent = '문단을 바꿨습니다.';
      for (const b of list.children) if (paraItems[Number(b.dataset.i)] === sel) b.textContent = sel.text;
      renderPage();
      input.blur();
    };
    btnOk.addEventListener('click', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { input.value = sel ? sel.text : ''; editing = false; input.blur(); }
    });
    btnCancel.addEventListener('click', () => {
      input.value = sel ? sel.text : '';
      editing = false;
      input.blur();
      status.textContent = '편집을 취소했습니다.';
    });
    collectParas();
    buildList();
  }

  renderPage();
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  return {
    canSave: false,
    dynamicSave: editable,
    async getSave() {
      if (!editable) throw new Error('HWP 는 저장하지 않습니다');
      const { stripRhwpExtras } = await import('./hwpzip.js');
      return { bytes: await stripRhwpExtras(doc.exportHwpx(), bytes), mime: 'application/hwp+zip' };
    },
    // 자동 점검용
    getState() {
      return { fmt, pages, cur, paras: paraItems.length, editing, openMs };
    },
  };
}
