// PDF 뷰어와 편집 도구 (1단계). 보기는 pdf.js, 저장은 pdf-lib(src/pdf/save.js).
// 편집 항목은 PDF 좌표(포인트)로 보관하고, 화면에는 쪽마다 겹쳐 놓은 DOM 층(overlay)으로 보여 준다.
import { t } from '../common/i18n.js';
import * as pdfjsLib from 'pdfjs-dist/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import fontUrl from '../assets/fonts/NanumGothic-Regular.ttf?url';
import { applyEdits, MEMO_ICON, TEXT_LINE_HEIGHT, HL_COLORS, UL_COLORS, UNDERLINE_COLOR, cssColor } from './save.js';
import { openSignaturePad } from './signpad.js';
import { formatSize } from '../common/fileio.js';
import { convertPdfToHwpx, NOTICE_MESSAGE } from './pdf2hwpx.js';
import { pageText, findAll, boxesOf, parsePageNo, MAX_HITS } from './pdffind.js';
import { askText as askLine } from '../common/ui.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const SIG_PT_PER_PX = 0.5; // 서명판 1px 이 쪽에서 차지하는 포인트

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

// 글자, 메모 입력 대화상자. 확인하면 문자열(또는 {text,size})을 돌려주고 취소하면 null
function askText({ title, initial = '', withSize = false, readOnly = false }) {
  return new Promise((resolve) => {
    const overlay = el('div', { class: 'overlay', id: 'pdf-dialog' });
    const sheet = el('section', { class: 'sheet', role: 'dialog', 'aria-label': title });
    const head = el('header');
    head.appendChild(el('h2', {}, title));
    sheet.appendChild(head);
    const ta = el('textarea', { id: 'pdf-dialog-text', class: 'dialog-text', 'aria-label': title });
    ta.value = initial;
    if (readOnly) ta.readOnly = true;
    sheet.appendChild(ta);
    let sizeSel = null;
    if (withSize) {
      const row = el('div', { class: 'dialog-row' });
      row.appendChild(el('label', { for: 'pdf-dialog-size' }, t('글자 크기')));
      sizeSel = el('select', { id: 'pdf-dialog-size' });
      for (const s of [12, 14, 18, 24]) {
        const o = el('option', { value: String(s) }, s + 'pt');
        if (s === 14) o.selected = true;
        sizeSel.appendChild(o);
      }
      row.appendChild(sizeSel);
      sheet.appendChild(row);
    }
    const row2 = el('div', { class: 'dialog-row' });
    const cancel = el('button', { type: 'button', id: 'pdf-dialog-cancel' }, readOnly ? t('닫기') : t('취소'));
    const ok = el('button', { type: 'button', id: 'pdf-dialog-ok', class: 'primary' }, t('확인'));
    row2.appendChild(cancel);
    if (!readOnly) row2.appendChild(ok);
    sheet.appendChild(row2);
    overlay.appendChild(sheet);
    document.body.appendChild(overlay);
    const done = (v) => {
      overlay.remove();
      resolve(v);
    };
    cancel.addEventListener('click', () => done(null));
    ok.addEventListener('click', () => {
      const text = ta.value;
      if (!text.trim()) return done(null);
      done(withSize ? { text, size: Number(sizeSel.value) } : text);
    });
    if (!readOnly) ta.focus();
  });
}

export async function mountPdf(container, { name, bytes, setSaveEnabled, startedAt, exportFile, remount, toast, openAsTab, ribbonChanged }) {
  const t0 = startedAt || performance.now();
  // 글꼴 자산(CMap, 표준 글꼴, wasm)은 같은 출처의 public/pdfjs 에서 읽는다(오프라인 동작, 외부 요청 0건)
  const assetBase = new URL(import.meta.env.BASE_URL + 'pdfjs/', document.baseURI).href;
  const openTask = (data) =>
    pdfjsLib.getDocument({
      data: data.slice(),
      verbosity: 0,
      cMapUrl: assetBase + 'cmaps/',
      cMapPacked: true,
      standardFontDataUrl: assetBase + 'standard_fonts/',
      wasmUrl: assetBase + 'wasm/',
    });
  const task = openTask(bytes);
  let pdf;
  try {
    pdf = await task.promise;
  } catch (e) {
    const err = new Error(String(e && e.message));
    err.userMessage =
      e && e.name === 'PasswordException'
        ? t('암호가 걸린 PDF는 아직 지원하지 않습니다. 열 수 없습니다.')
        : t('이 PDF를 읽지 못했습니다. 파일이 손상되었거나 지원하지 않는 형태일 수 있습니다.');
    throw err;
  }

  // 쪽 정보: 1배율 크기와 회전
  const pageInfos = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const p = await pdf.getPage(i);
    pageInfos.push({ page: p, view: p.view, rotate: p.rotate || 0 });
  }

  const items = [];
  let nextId = 1;
  let tool = null;
  let zoom = 1;
  let hlColor = 'yellow'; // 형광펜 색: yellow | green | sky
  let ulColor = 'red'; // 밑줄 색: red | blue | black
  const ribbonRefresh = () => { if (ribbonChanged) ribbonChanged(); };

  // ----- DOM -----
  const wrap = el('div', { id: 'pdf-viewer' });
  const toolbar = el('div', { id: 'pdf-toolbar', class: 'pdf-toolbar' });
  const toolDefs = [
    ['text', t('텍스트')],
    ['highlight', t('형광펜')],
    ['underline', t('밑줄')],
    ['memo', t('메모')],
    ['signature', t('서명')],
    ['delete', t('삭제')],
  ];
  const toolButtons = {};
  // 한 줄 가로 스크롤 도구 막대: 편집 도구가 앞, 보기 도구가 뒤. 도구를 고르면 아래 한 줄 안내가 바뀐다.
  // 리본이 있으면(.has-ribbon) pdf-toolbar-dup 단추는 숨기고 리본의 같은 명령을 쓴다.
  const HINTS = {
    text: t('글자를 넣을 곳을 터치하세요'),
    highlight: t('강조할 부분을 손가락으로 끌어 칠하세요'),
    underline: t('밑줄을 그을 글줄을 따라 손가락으로 끄세요'),
    memo: t('메모를 달 곳을 터치하세요'),
    signature: t('서명할 곳을 터치하세요'),
    delete: t('지울 항목을 터치하세요'),
  };
  for (const [key, label] of toolDefs) {
    const b = el('button', { type: 'button', id: 'tool-' + key, class: 'pdf-toolbar-dup', 'aria-pressed': 'false' }, label);
    b.addEventListener('click', () => setTool(tool === key ? null : key));
    toolbar.appendChild(b);
    toolButtons[key] = b;
  }
  const bZoomOut = el('button', { type: 'button', id: 'zoom-out', class: 'pdf-toolbar-dup', 'aria-label': t('축소') }, t('축소'));
  const bZoomIn = el('button', { type: 'button', id: 'zoom-in', class: 'pdf-toolbar-dup', 'aria-label': t('확대') }, t('확대'));
  const bFit = el('button', { type: 'button', id: 'zoom-fit', class: 'pdf-toolbar-dup' }, t('폭맞춤'));
  const bPrev = el('button', { type: 'button', id: 'page-prev', 'aria-label': t('이전 쪽') }, t('이전'));
  const bNext = el('button', { type: 'button', id: 'page-next', 'aria-label': t('다음 쪽') }, t('다음'));
  const pageLabel = el('span', { id: 'page-label', class: 'page-label' }, '1 / ' + pdf.numPages);
  const bPages = el('button', { type: 'button', id: 'pdf-pages-btn', class: 'pdf-toolbar-dup' }, t('쪽 관리'));
  const bConv = el('button', { type: 'button', id: 'pdf-to-hwpx-btn', class: 'pdf-toolbar-dup' }, t('한글로 변환'));
  toolbar.append(bZoomOut, bZoomIn, bFit, bPrev, pageLabel, bNext, bPages, bConv);
  wrap.appendChild(toolbar);
  const hint = el('div', { id: 'pdf-hint', class: 'pdf-hint', 'aria-live': 'polite' }, t('도구를 고르면 사용법이 여기에 나옵니다'));
  wrap.appendChild(hint);
  // 28단계: 글자 찾기 줄(보기 탭의 검색 단추나 Ctrl+F 로 열기)
  const findBar = el('div', { id: 'pdf-find', class: 'pdf-find', role: 'search' });
  findBar.hidden = true;
  const findIn = el('input', { type: 'search', id: 'pdf-find-input', class: 'pdf-find-in', 'aria-label': t('PDF 안에서 찾기'), placeholder: t('찾을 글자'), autocomplete: 'off' });
  const fPrev = el('button', { type: 'button', id: 'pdf-find-prev', 'aria-label': t('이전 결과') }, '▲');
  const fNext = el('button', { type: 'button', id: 'pdf-find-next', 'aria-label': t('다음 결과') }, '▼');
  const fCount = el('span', { id: 'pdf-find-count', class: 'pdf-find-count', role: 'status' });
  const fClose = el('button', { type: 'button', id: 'pdf-find-close', 'aria-label': t('찾기 닫기') }, '✕');
  findBar.append(findIn, fPrev, fNext, fCount, fClose);
  wrap.appendChild(findBar);

  const info = el('div', { class: 'fileinfo', id: 'pdf-info' }, name + ' | ' + t('{n}쪽 | {size}', { n: pdf.numPages, size: formatSize(bytes.length) }));
  wrap.appendChild(info);
  const rotated = pageInfos.filter((p) => p.rotate !== 0).length;
  if (rotated > 0) wrap.appendChild(el('div', { class: 'notice', id: 'pdf-rotate-note' }, t('회전된 쪽이 {n}개 있습니다. 회전된 쪽은 보기만 되고 편집할 수 없습니다.', { n: rotated })));
  // PDF -> 한글(HWPX) 변환: 글자만 옮긴다. 결과는 새 탭으로 열고, 저장 단추를 보여 준다.
  const convBox = el('div', { id: 'pdf-conv-box', class: 'notice', role: 'status', 'aria-live': 'polite' });
  convBox.hidden = true;
  wrap.appendChild(convBox);
  bConv.addEventListener('click', async () => {
    if (bConv.disabled) return;
    bConv.disabled = true;
    convBox.hidden = false;
    convBox.classList.remove('err');
    convBox.replaceChildren(document.createTextNode(t('변환하는 중입니다... {notice}.', { notice: NOTICE_MESSAGE })));
    try {
      const r = await convertPdfToHwpx(pdf, name, (i, n) => {
        convBox.textContent = t('변환하는 중입니다... {i} / {n}쪽', { i, n });
      });
      convBox.replaceChildren(document.createTextNode(t('{name} 을(를) 새 탭에서 열었습니다. {notice}. ', { name: r.name, notice: NOTICE_MESSAGE })));
      const save = el('button', { type: 'button', id: 'pdf-conv-save' }, t('변환 파일 저장'));
      save.addEventListener('click', () => exportFile(r.name, r.bytes, 'application/hwp+zip'));
      convBox.appendChild(save);
      if (openAsTab) await openAsTab(r.name, r.bytes, 'application/hwp+zip');
    } catch (e) {
      convBox.classList.add('err');
      convBox.textContent = (e && e.userMessage) || t('변환하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      bConv.disabled = false;
    }
  });
  const pagesEl = el('div', { id: 'pdf-pages', class: 'pdf-pages' });
  const thumbs = el('aside', { id: 'pdf-thumbs', class: 'pdf-thumbs', 'aria-label': t('쪽 미리보기') });
  thumbs.hidden = true;
  const pdfBody = el('div', { class: 'pdf-body', id: 'pdf-body' });
  pdfBody.append(thumbs, pagesEl);
  wrap.appendChild(pdfBody);
  container.appendChild(wrap);

  // ----- 배치 -----
  const availWidth = () => Math.max(200, pagesEl.clientWidth || container.clientWidth || 340);
  const fitScale = () => (availWidth() - 4) / (pageInfos[0].view[2] - pageInfos[0].view[0]);
  const scaleOf = () => fitScale() * zoom;
  const pageEls = [];
  const rendered = new Map(); // index -> {renderTask, scale}

  function layoutPages() {
    const s = scaleOf();
    pageInfos.forEach((pi, i) => {
      const w = (pi.view[2] - pi.view[0]) * s;
      const h = (pi.view[3] - pi.view[1]) * s;
      const pe = pageEls[i];
      pe.style.width = w + 'px';
      pe.style.height = h + 'px';
      renderItems(i);
    });
  }
  for (let i = 0; i < pageInfos.length; i++) {
    const pe = el('div', { class: 'pdf-page', 'data-page': String(i) });
    const canvas = el('canvas', { class: 'pdf-canvas' });
    const ov = el('div', { class: 'pdf-overlay', 'data-page': String(i) });
    pe.append(canvas, ov);
    pagesEl.appendChild(pe);
    pageEls.push(pe);
    attachOverlay(ov, i);
  }

  async function renderPage(i) {
    const pi = pageInfos[i];
    const s = scaleOf();
    const prev = rendered.get(i);
    if (prev && prev.scale === s) return;
    if (prev && prev.task) prev.task.cancel();
    const canvas = pageEls[i].querySelector('canvas');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = pi.page.getViewport({ scale: s * dpr });
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.floor(vp.width));
    off.height = Math.max(1, Math.floor(vp.height));
    const task = pi.page.render({ canvasContext: off.getContext('2d'), viewport: vp });
    rendered.set(i, { task, scale: s });
    try {
      await task.promise;
    } catch (e) {
      if (e && e.name === 'RenderingCancelledException') return;
      throw e;
    }
    canvas.width = off.width;
    canvas.height = off.height;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.getContext('2d').drawImage(off, 0, 0);
    rendered.set(i, { task: null, scale: s });
    if (i === 0 && !pagesEl.dataset.firstPageMs) pagesEl.dataset.firstPageMs = String(Math.round(performance.now() - t0));
  }
  function releasePage(i) {
    const prev = rendered.get(i);
    if (prev && prev.task) prev.task.cancel();
    rendered.delete(i);
    const canvas = pageEls[i].querySelector('canvas');
    canvas.width = 0;
    canvas.height = 0;
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        const i = Number(en.target.dataset.page);
        if (en.isIntersecting) renderPage(i).catch(() => {});
        else releasePage(i);
      }
    },
    { rootMargin: '800px 0px' },
  );
  layoutPages();
  pageEls.forEach((pe) => io.observe(pe));
  // 첫 쪽은 관찰 결과를 기다리지 않고 바로 그린다
  renderPage(0).catch(() => {});

  function relayout() {
    layoutPages();
    rendered.forEach((_, i) => {
      rendered.delete(i);
    });
    pageEls.forEach((pe, i) => {
      const r = pe.getBoundingClientRect();
      if (r.bottom > -800 && r.top < window.innerHeight + 800) renderPage(i).catch(() => {});
    });
  }

  // ----- 확대 축소, 쪽 이동 -----
  function setZoom(z) {
    zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
    relayout();
  }
  bZoomIn.addEventListener('click', () => setZoom(zoom * 1.25));
  bZoomOut.addEventListener('click', () => setZoom(zoom / 1.25));
  bFit.addEventListener('click', () => setZoom(1));
  const currentPage = () => {
    let best = 0, bestVis = -1;
    pageEls.forEach((pe, i) => {
      const r = pe.getBoundingClientRect();
      const vis = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
      if (vis > bestVis) { bestVis = vis; best = i; }
    });
    return best;
  };
  const updateLabel = () => {
    const cp = currentPage();
    pageLabel.textContent = cp + 1 + ' / ' + pdf.numPages;
    if (thumbsOn) markThumb(cp);
  };
  window.addEventListener('scroll', updateLabel, { passive: true });
  bPrev.addEventListener('click', () => {
    const i = Math.max(0, currentPage() - 1);
    pageEls[i].scrollIntoView({ block: 'start' });
    updateLabel();
  });
  bNext.addEventListener('click', () => {
    const i = Math.min(pdf.numPages - 1, currentPage() + 1);
    pageEls[i].scrollIntoView({ block: 'start' });
    updateLabel();
  });

  // 두 손가락 확대 축소 (도구를 고르지 않은 상태에서만)
  const pointers = new Map();
  let pinchStart = null;
  pagesEl.addEventListener('pointerdown', (e) => {
    if (tool) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchStart = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  });
  pagesEl.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  const endPointer = (e) => {
    if (pointers.size === 2 && pinchStart) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchStart.d > 0) setZoom(pinchStart.zoom * (d / pinchStart.d));
      pinchStart = null;
    }
    pointers.delete(e.pointerId);
  };
  pagesEl.addEventListener('pointerup', endPointer);
  pagesEl.addEventListener('pointercancel', (e) => {
    pinchStart = null;
    pointers.delete(e.pointerId);
  });

  // ----- 도구 -----
  function setTool(tl) {
    tool = tl;
    for (const [k, b] of Object.entries(toolButtons)) b.setAttribute('aria-pressed', k === tl ? 'true' : 'false');
    wrap.className = tl ? 'tool-' + tl : '';
    hint.textContent = tl ? HINTS[tl] : t('도구를 고르면 사용법이 여기에 나옵니다');
    ribbonRefresh();
  }

  const toPdf = (i, px, py) => {
    const s = scaleOf();
    const v = pageInfos[i].view;
    return { x: px / s + v[0], yTop: v[3] - py / s };
  };
  const toPx = (i, x, yTop) => {
    const s = scaleOf();
    const v = pageInfos[i].view;
    return { left: (x - v[0]) * s, top: (v[3] - yTop) * s };
  };

  function changed() {
    setSaveEnabled(items.length > 0 || !!(mgr && mgr.changed()));
  }

  // ----- 쪽 관리(병합, 분할, 추출, 회전, 삭제, 순서) -----
  let mgr = null;
  bPages.addEventListener('click', async () => {
    if (mgr) return;
    if (items.length > 0) {
      hint.textContent = t('글자나 형광펜 등 편집한 내용이 있습니다. 먼저 저장한 뒤 쪽 관리를 쓰세요.');
      if (toast) toast(hint.textContent, true);
      return;
    }
    const { openPageManager } = await import('./pagemgr.js');
    wrap.style.display = 'none';
    mgr = openPageManager(container, {
      name,
      bytes,
      pdfDoc: pdf,
      openPdfjs: async (b) => {
        try {
          return await openTask(b).promise;
        } catch (e) {
          const err = new Error('open');
          err.userMessage = e && e.name === 'PasswordException' ? t('암호가 걸린 PDF는 붙일 수 없습니다.') : t('이 PDF를 읽지 못했습니다.');
          throw err;
        }
      },
      askText,
      exportFile,
      fail: (m) => toast && toast(m, true),
      onChange: () => { changed(); ribbonRefresh(); },
      onSelect: () => ribbonRefresh(),
      onApply: (out, unsaved) => {
        mgr = null;
        remount(out, unsaved);
      },
      onClose: () => {
        mgr = null;
        wrap.style.display = '';
        changed();
        ribbonRefresh();
      },
    });
    ribbonRefresh();
  });

  function renderItems(i) {
    const ov = pageEls[i].querySelector('.pdf-overlay');
    ov.querySelectorAll('.pdf-item').forEach((n) => n.remove());
    const s = scaleOf();
    for (const it of items.filter((x) => x.page === i)) {
      let node;
      if (it.type === 'text') {
        node = el('div', { class: 'pdf-item item-text' });
        node.textContent = it.text;
        const p = toPx(i, it.x, it.yTop);
        node.style.cssText = `left:${p.left}px;top:${p.top}px;font-size:${it.size * s}px;line-height:${TEXT_LINE_HEIGHT}`;
      } else if (it.type === 'highlight') {
        node = el('div', { class: 'pdf-item item-highlight' });
        const a = toPx(i, Math.min(it.rect[0], it.rect[2]), Math.max(it.rect[1], it.rect[3]));
        node.style.cssText = `left:${a.left}px;top:${a.top}px;width:${Math.abs(it.rect[2] - it.rect[0]) * s}px;height:${Math.abs(it.rect[3] - it.rect[1]) * s}px`;
        node.style.background = cssColor(HL_COLORS[it.color] || HL_COLORS.yellow);
        node.style.opacity = '0.4';
      } else if (it.type === 'underline') {
        node = el('div', { class: 'pdf-item item-underline' });
        const a = toPx(i, Math.min(it.rect[0], it.rect[2]), Math.max(it.rect[1], it.rect[3]));
        node.style.cssText = `left:${a.left}px;top:${a.top}px;width:${Math.abs(it.rect[2] - it.rect[0]) * s}px;height:${Math.abs(it.rect[3] - it.rect[1]) * s}px;border-bottom:2px solid ${cssColor(UL_COLORS[it.color] || UNDERLINE_COLOR)}`;
      } else if (it.type === 'memo') {
        node = el('div', { class: 'pdf-item item-memo' }, t('메'));
        const p = toPx(i, it.x, it.yTop);
        node.style.cssText = `left:${p.left}px;top:${p.top}px;width:${MEMO_ICON * s}px;height:${MEMO_ICON * s}px;font-size:${MEMO_ICON * s * 0.6}px`;
      } else if (it.type === 'signature') {
        node = el('img', { class: 'pdf-item item-signature', alt: t('서명') });
        node.src = it.dataUrl;
        const p = toPx(i, it.x, it.yTop);
        node.style.cssText = `left:${p.left}px;top:${p.top}px;width:${it.width * s}px;height:${it.height * s}px`;
      }
      node.dataset.id = String(it.id);
      ov.appendChild(node);
    }
  }

  function addItem(it) {
    it.id = nextId++;
    items.push(it);
    renderItems(it.page);
    changed();
  }

  function attachOverlay(ov, i) {
    let down = null;
    let live = null;
    const local = (e) => {
      const r = ov.getBoundingClientRect();
      return { px: e.clientX - r.left, py: e.clientY - r.top };
    };
    const dragTool = () => tool === 'highlight' || tool === 'underline';
    ov.addEventListener('pointerdown', (e) => {
      if (!tool || tool === 'delete') return;
      if (pageInfos[i].rotate !== 0) return;
      const p = local(e);
      down = { ...p, t: performance.now(), moved: false };
      if (dragTool()) {
        try { ov.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 등 */ }
        live = el('div', { class: 'pdf-item live ' + (tool === 'underline' ? 'item-underline' : 'item-highlight') });
        live.style.cssText = `left:${p.px}px;top:${p.py}px;width:0;height:0`;
        ov.appendChild(live);
      }
    });
    ov.addEventListener('pointermove', (e) => {
      if (!down) return;
      const p = local(e);
      if (Math.hypot(p.px - down.px, p.py - down.py) > 8) down.moved = true;
      if (dragTool() && live) {
        live.style.left = Math.min(down.px, p.px) + 'px';
        live.style.top = Math.min(down.py, p.py) + 'px';
        live.style.width = Math.abs(p.px - down.px) + 'px';
        const hh = Math.abs(p.py - down.py);
        live.style.height = Math.max(hh, 14) + 'px';
        if (hh < 14) live.style.top = (Math.min(down.py, p.py) + hh / 2 - 7) + 'px';
      }
    });
    ov.addEventListener('pointercancel', () => {
      if (live) live.remove();
      live = null;
      down = null;
    });
    ov.addEventListener('pointerup', async (e) => {
      if (!down) return;
      const p = local(e);
      const d = down;
      down = null;
      if (dragTool()) {
        if (live) live.remove();
        live = null;
        if (Math.abs(p.px - d.px) < 4) return; // 너비 4px 미만(세로 끌기, 단순 터치)은 만들지 않는다
        // 글줄을 따라 수평으로 끌면 높이가 거의 0이므로 최소 높이(화면 14px)를 준다
        const MIN_H = 14;
        let y0 = Math.min(d.py, p.py), y1 = Math.max(d.py, p.py);
        if (y1 - y0 < MIN_H) {
          const mid = (y0 + y1) / 2;
          y0 = mid - MIN_H / 2;
          y1 = mid + MIN_H / 2;
        }
        const a = toPdf(i, Math.min(d.px, p.px), y0);
        const b = toPdf(i, Math.max(d.px, p.px), y1);
        const rect = [a.x, b.yTop, b.x, a.yTop];
        addItem(tool === 'underline' ? { type: 'underline', page: i, rect, color: ulColor } : { type: 'highlight', page: i, rect, color: hlColor });
        return;
      }
      if (d.moved) return; // 스크롤이나 끌기는 배치로 보지 않는다
      const at = toPdf(i, d.px, d.py);
      if (tool === 'text') {
        const r = await askText({ title: t('텍스트 추가'), withSize: true });
        if (r) addItem({ type: 'text', page: i, x: at.x, yTop: at.yTop, size: r.size, text: r.text });
      } else if (tool === 'memo') {
        const r = await askText({ title: t('메모 추가') });
        if (r) addItem({ type: 'memo', page: i, x: at.x, yTop: at.yTop, text: r });
      } else if (tool === 'signature') {
        const sig = await openSignaturePad();
        if (sig) {
          addItem({ type: 'signature', page: i, x: at.x, yTop: at.yTop, width: sig.width * SIG_PT_PER_PX, height: sig.height * SIG_PT_PER_PX, png: sig.png, dataUrl: sig.dataUrl });
        }
      }
    });
    // 삭제 도구와 메모 읽기
    ov.addEventListener('click', async (e) => {
      const node = e.target.closest && e.target.closest('.pdf-item');
      if (!node || node.classList.contains('live')) return;
      const id = Number(node.dataset.id);
      const idx = items.findIndex((x) => x.id === id);
      if (idx < 0) return;
      if (tool === 'delete') {
        const pg = items[idx].page;
        items.splice(idx, 1);
        renderItems(pg);
        changed();
      } else if (!tool && items[idx].type === 'memo') {
        await askText({ title: t('메모'), initial: items[idx].text, readOnly: true });
      }
    });
  }

  // ----- 쪽 이동, 글자 찾기, 썸네일 패널 (28단계) -----
  function goPage(i) {
    const n = Math.max(0, Math.min(pdf.numPages - 1, i));
    pageEls[n].scrollIntoView({ block: 'start' });
    updateLabel();
  }
  async function askGoto() {
    const v = await askLine(t('쪽 이동'), { initial: String(currentPage() + 1), hint: t('1부터 {n} 사이의 쪽 번호', { n: pdf.numPages }), okLabel: t('이동'), validate: (x) => (parsePageNo(x, pdf.numPages) == null ? t('1부터 {n} 사이의 숫자를 넣어 주세요.', { n: pdf.numPages }) : '') });
    const i = v == null ? null : parsePageNo(v, pdf.numPages);
    if (i != null) goPage(i);
  }
  const textCache = new Map();
  let hits = [];
  let hitPos = -1;
  let searchSeq = 0;
  async function pageTextOf(i) {
    if (!textCache.has(i)) {
      const tc = await pageInfos[i].page.getTextContent();
      textCache.set(i, pageText(tc.items));
    }
    return textCache.get(i);
  }
  function clearHitLayers() {
    for (const pe of pageEls) for (const l of pe.querySelectorAll('.pdf-find-layer')) l.remove();
  }
  function paintHits() {
    clearHitLayers();
    const byPage = new Map();
    hits.forEach((h, k) => {
      if (!byPage.has(h.page)) byPage.set(h.page, []);
      byPage.get(h.page).push([h, k]);
    });
    for (const [pi, list] of byPage) {
      const layer = el('div', { class: 'pdf-find-layer', 'aria-hidden': 'true' });
      for (const [h, k] of list) {
        for (const b of h.boxes) {
          const d = el('div', { class: 'pdf-find-box' + (k === hitPos ? ' on' : ''), 'data-hit': String(k) });
          d.style.left = (b.l * 100).toFixed(3) + '%';
          d.style.top = (b.t * 100).toFixed(3) + '%';
          d.style.width = (b.w * 100).toFixed(3) + '%';
          d.style.height = (b.h * 100).toFixed(3) + '%';
          layer.appendChild(d);
        }
      }
      pageEls[pi].insertBefore(layer, pageEls[pi].querySelector('.pdf-overlay'));
    }
  }
  function gotoHit(k) {
    if (!hits.length) return;
    hitPos = ((k % hits.length) + hits.length) % hits.length;
    paintHits();
    fCount.textContent = hitPos + 1 + ' / ' + hits.length + (hits.length >= MAX_HITS ? '+' : '');
    const box = pagesEl.querySelector('.pdf-find-box.on');
    if (box) box.scrollIntoView({ block: 'center', inline: 'nearest' });
    else pageEls[hits[hitPos].page].scrollIntoView({ block: 'start' });
    updateLabel();
  }
  async function runFind(q) {
    const seq = ++searchSeq;
    hits = [];
    hitPos = -1;
    clearHitLayers();
    q = String(q || '').trim();
    if (!q) {
      fCount.textContent = '';
      return;
    }
    fCount.textContent = t('찾는 중...');
    const from = currentPage();
    for (let i = 0; i < pdf.numPages && hits.length < MAX_HITS; i++) {
      let pt = null;
      try {
        pt = await pageTextOf(i);
      } catch {
        pt = null;
      }
      if (seq !== searchSeq) return;
      if (!pt) continue;
      for (const m of findAll(pt.text, q, MAX_HITS - hits.length)) hits.push({ page: i, boxes: pageInfos[i].rotate === 0 ? boxesOf(pt.spans, m.start, m.end, pageInfos[i].view) : [] });
    }
    if (seq !== searchSeq) return;
    if (!hits.length) {
      fCount.textContent = t('찾지 못했습니다');
      return;
    }
    const k = hits.findIndex((h) => h.page >= from);
    gotoHit(k < 0 ? 0 : k);
  }
  function openFind() {
    findBar.hidden = false;
    findIn.focus();
    findIn.select();
    ribbonRefresh();
  }
  function closeFind() {
    findBar.hidden = true;
    searchSeq++;
    hits = [];
    hitPos = -1;
    clearHitLayers();
    fCount.textContent = '';
    ribbonRefresh();
  }
  let findTimer = 0;
  findIn.addEventListener('input', () => {
    clearTimeout(findTimer);
    findTimer = setTimeout(() => runFind(findIn.value), 250);
  });
  findIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(findTimer);
      if (hits.length && findIn.value.trim()) gotoHit(hitPos + (e.shiftKey ? -1 : 1));
      else runFind(findIn.value);
    } else if (e.key === 'Escape') closeFind();
  });
  fNext.addEventListener('click', () => gotoHit(hitPos + 1));
  fPrev.addEventListener('click', () => gotoHit(hitPos - 1));
  fClose.addEventListener('click', closeFind);
  wrap.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      openFind();
    }
  });
  let thumbsOn = false;
  let thumbBuilt = false;
  function markThumb(cp) {
    for (const b of thumbs.children) b.classList.toggle('cur', Number(b.dataset.page) === cp);
  }
  async function drawThumb(i, b) {
    const pi = pageInfos[i];
    const c = b.querySelector('canvas');
    const vp0 = pi.page.getViewport({ scale: 1 });
    const vp = pi.page.getViewport({ scale: 110 / Math.max(1, vp0.width) });
    c.width = Math.max(1, Math.floor(vp.width));
    c.height = Math.max(1, Math.floor(vp.height));
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    try {
      await pi.page.render({ canvasContext: g, viewport: vp }).promise;
    } catch {
      /* 그리지 못한 썸네일은 흰 칸으로 둔다 */
    }
  }
  function buildThumbs() {
    if (thumbBuilt) return;
    thumbBuilt = true;
    const tio = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          tio.unobserve(en.target);
          drawThumb(Number(en.target.dataset.page), en.target);
        }
      },
      { root: thumbs, rootMargin: '300px' },
    );
    pageInfos.forEach((pi, i) => {
      const b = el('button', { type: 'button', class: 'pdf-thumb', 'data-page': String(i), 'aria-label': t('{n}쪽으로 이동', { n: i + 1 }) });
      b.append(el('canvas', { width: '110', height: '142' }), el('span', {}, String(i + 1)));
      b.addEventListener('click', () => goPage(i));
      thumbs.appendChild(b);
      tio.observe(b);
    });
  }
  function toggleThumbs() {
    thumbsOn = !thumbsOn;
    thumbs.hidden = !thumbsOn;
    pdfBody.classList.toggle('with-thumbs', thumbsOn);
    if (thumbsOn) {
      buildThumbs();
      markThumb(currentPage());
    }
    relayout();
    ribbonRefresh();
  }

  let fontBytesCache = null;
  async function getFontBytes() {
    if (!fontBytesCache) {
      const r = await fetch(fontUrl);
      if (!r.ok) throw new Error(t('폰트를 불러오지 못했습니다'));
      fontBytesCache = new Uint8Array(await r.arrayBuffer());
    }
    return fontBytesCache;
  }

  return {
    canSave: false,
    dynamicSave: true,
    async getSave() {
      if (mgr && mgr.changed()) return { bytes: await mgr.build(), mime: 'application/pdf' };
      const fontBytes = await getFontBytes();
      const model = items.map((it) => {
        const { id, dataUrl, ...rest } = it;
        return rest;
      });
      const out = await applyEdits(bytes, model, { fontBytes });
      return { bytes: out, mime: 'application/pdf' };
    },
    // 21단계 리본(계약 선택 항목): 주석 / 쪽 / 보기. 쪽 관리 화면이 열려 있는 동안에는 주석 도구를 끈다.
    ribbon() {
      const noEdit = () => !!mgr;
      const hl = (key, label) => ({
        label,
        icon: '■',
        color: cssColor(HL_COLORS[key]),
        title: t('형광펜: {color}', { color: label }),
        active: () => tool === 'highlight' && hlColor === key,
        disabled: noEdit,
        run: () => {
          const off = tool === 'highlight' && hlColor === key;
          hlColor = key;
          setTool(off ? null : 'highlight');
        },
      });
      const ul = (key, label) => ({
        label,
        icon: 'U̲',
        color: cssColor(UL_COLORS[key]),
        title: t('밑줄: {color}', { color: label }),
        active: () => tool === 'underline' && ulColor === key,
        disabled: noEdit,
        run: () => {
          const off = tool === 'underline' && ulColor === key;
          ulColor = key;
          setTool(off ? null : 'underline');
        },
      });
      const tl = (key, label, icon) => ({ label, icon, active: () => tool === key, disabled: noEdit, run: () => setTool(tool === key ? null : key) });
      const sel = () => (mgr ? mgr.selCount() : 0);
      const pg = (label, icon, fn, title) => ({ label, icon, title, disabled: () => !mgr || sel() === 0, run: () => fn() });
      return [
        { tab: t('주석'), group: t('형광펜'), items: [hl('yellow', t('노랑')), hl('green', t('초록')), hl('sky', t('하늘'))] },
        { tab: t('주석'), group: t('밑줄'), items: [ul('red', t('빨강')), ul('blue', t('파랑')), ul('black', t('검정'))] },
        { tab: t('주석'), group: t('표시'), items: [ tl('memo', t('메모'), '📝'), tl('text', t('텍스트'), 'T'), tl('signature', t('서명'), '✍'), tl('delete', t('지우기'), '✕')] },
        { tab: t('쪽'), group: t('썸네일'), items: [{ label: mgr ? t('쪽 닫기') : t('썸네일'), icon: '▦', title: t('쪽 썸네일을 열고 쪽을 골라 회전, 삭제, 추출'), run: () => (mgr ? mgr.closeUi() : bPages.click()) }] },
        { tab: t('쪽'), group: t('선택한 쪽'), items: [
          pg(t('오른쪽 회전'), '↻', () => mgr.rotate(90)),
          pg(t('왼쪽 회전'), '↺', () => mgr.rotate(-90)),
          pg(t('삭제'), '✕', () => mgr.remove()),
          pg(t('추출'), '⎙', () => mgr.extract(), t('고른 쪽만 새 PDF 로 내려받기')),
        ] },
        { tab: t('보기'), group: t('확대'), items: [
          { label: t('축소'), icon: '➖', disabled: noEdit, run: () => setZoom(zoom / 1.25) },
          { label: t('확대'), icon: '➕', disabled: noEdit, run: () => setZoom(zoom * 1.25) },
          { label: t('폭맞춤'), icon: '↔', disabled: noEdit, run: () => setZoom(1) },
        ] },
        { tab: t('보기'), group: t('찾기'), items: [
          { label: t('찾기'), icon: '🔍', title: t('PDF 안의 글자 찾기(Ctrl+F)'), active: () => !findBar.hidden, run: () => (findBar.hidden ? openFind() : closeFind()) },
          { label: t('이전 결과'), icon: '▲', small: true, disabled: () => !hits.length, run: () => gotoHit(hitPos - 1) },
          { label: t('다음 결과'), icon: '▼', small: true, disabled: () => !hits.length, run: () => gotoHit(hitPos + 1) },
        ] },
        { tab: t('보기'), group: t('쪽 이동'), items: [
          { label: t('처음'), icon: '⏮', small: true, run: () => goPage(0) },
          { label: t('이전 쪽'), icon: '◀', small: true, run: () => goPage(currentPage() - 1) },
          { label: t('다음 쪽'), icon: '▶', small: true, run: () => goPage(currentPage() + 1) },
          { label: t('마지막'), icon: '⏭', small: true, run: () => goPage(pdf.numPages - 1) },
          { label: t('쪽 번호로'), icon: '#', title: t('쪽 번호를 넣어 이동'), run: askGoto },
        ], row: true },
        { tab: t('보기'), group: t('패널'), items: [{ label: t('쪽 미리보기'), icon: '▤', title: t('왼쪽에 쪽 썸네일 목록 열고 닫기'), active: () => thumbsOn, run: toggleThumbs }] },
        { tab: t('보기'), group: t('변환'), items: [{ label: t('한글로 변환'), icon: '한', disabled: noEdit, run: () => bConv.click() }] },
      ];
    },
    // 23단계 인쇄: 쪽을 그림(JPEG)으로 만들어 돌려준다(원본 PDF 쪽 기준, 아직 저장하지 않은 주석은 들어가지 않는다). 최대 200쪽.
    async printPages({ maxPages = 200, scale = 1.5 } = {}) {
      const out = [];
      const n = Math.min(pdf.numPages, maxPages);
      for (let i = 0; i < n; i++) {
        const vp = pageInfos[i].page.getViewport({ scale });
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.floor(vp.width));
        c.height = Math.max(1, Math.floor(vp.height));
        const g = c.getContext('2d');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, c.width, c.height);
        await pageInfos[i].page.render({ canvasContext: g, viewport: vp }).promise;
        const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.88));
        c.width = 0;
        c.height = 0;
        if (blob) out.push({ blob, w: vp.width, h: vp.height });
      }
      return out;
    },
    // 시험과 점검용 읽기 전용 정보
    info() {
      return { pages: pdf.numPages, items: items.length, zoom };
    },
  };
}
