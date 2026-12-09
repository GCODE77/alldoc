// PDF 뷰어와 편집 도구 (1단계). 보기는 pdf.js, 저장은 pdf-lib(src/pdf/save.js).
// 편집 항목은 PDF 좌표(포인트)로 보관하고, 화면에는 쪽마다 겹쳐 놓은 DOM 층(overlay)으로 보여 준다.
import * as pdfjsLib from 'pdfjs-dist/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import fontUrl from '../assets/fonts/NanumGothic-Regular.ttf?url';
import { applyEdits, MEMO_ICON, TEXT_LINE_HEIGHT } from './save.js';
import { openSignaturePad } from './signpad.js';
import { formatSize } from '../common/fileio.js';
import { convertPdfToHwpx, NOTICE_MESSAGE } from './pdf2hwpx.js';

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
      row.appendChild(el('label', { for: 'pdf-dialog-size' }, '글자 크기'));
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
    const cancel = el('button', { type: 'button', id: 'pdf-dialog-cancel' }, readOnly ? '닫기' : '취소');
    const ok = el('button', { type: 'button', id: 'pdf-dialog-ok', class: 'primary' }, '확인');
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

export async function mountPdf(container, { name, bytes, setSaveEnabled, startedAt, exportFile, remount, toast, openAsTab }) {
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
        ? '암호가 걸린 PDF는 아직 지원하지 않습니다. 열 수 없습니다.'
        : '이 PDF를 읽지 못했습니다. 파일이 손상되었거나 지원하지 않는 형태일 수 있습니다.';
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

  // ----- DOM -----
  const wrap = el('div', { id: 'pdf-viewer' });
  const toolbar = el('div', { id: 'pdf-toolbar', class: 'pdf-toolbar' });
  const toolDefs = [
    ['text', '텍스트'],
    ['highlight', '형광펜'],
    ['memo', '메모'],
    ['signature', '서명'],
    ['delete', '삭제'],
  ];
  const toolButtons = {};
  // 한 줄 가로 스크롤 도구 막대: 편집 도구가 앞, 보기 도구가 뒤. 도구를 고르면 아래 한 줄 안내가 바뀐다.
  const HINTS = {
    text: '글자를 넣을 곳을 터치하세요',
    highlight: '강조할 부분을 손가락으로 끌어 칠하세요',
    memo: '메모를 달 곳을 터치하세요',
    signature: '서명할 곳을 터치하세요',
    delete: '지울 항목을 터치하세요',
  };
  for (const [key, label] of toolDefs) {
    const b = el('button', { type: 'button', id: 'tool-' + key, 'aria-pressed': 'false' }, label);
    b.addEventListener('click', () => setTool(tool === key ? null : key));
    toolbar.appendChild(b);
    toolButtons[key] = b;
  }
  const bZoomOut = el('button', { type: 'button', id: 'zoom-out', 'aria-label': '축소' }, '축소');
  const bZoomIn = el('button', { type: 'button', id: 'zoom-in', 'aria-label': '확대' }, '확대');
  const bFit = el('button', { type: 'button', id: 'zoom-fit' }, '폭맞춤');
  const bPrev = el('button', { type: 'button', id: 'page-prev', 'aria-label': '이전 쪽' }, '이전');
  const bNext = el('button', { type: 'button', id: 'page-next', 'aria-label': '다음 쪽' }, '다음');
  const pageLabel = el('span', { id: 'page-label', class: 'page-label' }, '1 / ' + pdf.numPages);
  const bPages = el('button', { type: 'button', id: 'pdf-pages-btn' }, '쪽 관리');
  const bConv = el('button', { type: 'button', id: 'pdf-to-hwpx-btn' }, '한글로 변환');
  toolbar.append(bZoomOut, bZoomIn, bFit, bPrev, pageLabel, bNext, bPages, bConv);
  wrap.appendChild(toolbar);
  const hint = el('div', { id: 'pdf-hint', class: 'pdf-hint', 'aria-live': 'polite' }, '도구를 고르면 사용법이 여기에 나옵니다');
  wrap.appendChild(hint);

  const info = el('div', { class: 'fileinfo', id: 'pdf-info' }, name + ' | ' + pdf.numPages + '쪽 | ' + formatSize(bytes.length));
  wrap.appendChild(info);
  const rotated = pageInfos.filter((p) => p.rotate !== 0).length;
  if (rotated > 0) wrap.appendChild(el('div', { class: 'notice', id: 'pdf-rotate-note' }, '회전된 쪽이 ' + rotated + '개 있습니다. 회전된 쪽은 보기만 되고 편집할 수 없습니다.'));
  // PDF -> 한글(HWPX) 변환: 글자만 옮긴다. 결과는 새 탭으로 열고, 저장 단추를 보여 준다.
  const convBox = el('div', { id: 'pdf-conv-box', class: 'notice', role: 'status', 'aria-live': 'polite' });
  convBox.hidden = true;
  wrap.appendChild(convBox);
  bConv.addEventListener('click', async () => {
    if (bConv.disabled) return;
    bConv.disabled = true;
    convBox.hidden = false;
    convBox.classList.remove('err');
    convBox.replaceChildren(document.createTextNode('변환하는 중입니다... ' + NOTICE_MESSAGE + '.'));
    try {
      const r = await convertPdfToHwpx(pdf, name, (i, n) => {
        convBox.textContent = '변환하는 중입니다... ' + i + ' / ' + n + '쪽';
      });
      convBox.replaceChildren(document.createTextNode(r.name + ' 을(를) 새 탭에서 열었습니다. ' + NOTICE_MESSAGE + '. '));
      const save = el('button', { type: 'button', id: 'pdf-conv-save' }, '변환 파일 저장');
      save.addEventListener('click', () => exportFile(r.name, r.bytes, 'application/hwp+zip'));
      convBox.appendChild(save);
      if (openAsTab) await openAsTab(r.name, r.bytes, 'application/hwp+zip');
    } catch (e) {
      convBox.classList.add('err');
      convBox.textContent = (e && e.userMessage) || '변환하지 못했습니다. 다시 시도해 주세요.';
    } finally {
      bConv.disabled = false;
    }
  });
  const pagesEl = el('div', { id: 'pdf-pages', class: 'pdf-pages' });
  wrap.appendChild(pagesEl);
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
    pageLabel.textContent = currentPage() + 1 + ' / ' + pdf.numPages;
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
  function setTool(t) {
    tool = t;
    for (const [k, b] of Object.entries(toolButtons)) b.setAttribute('aria-pressed', k === t ? 'true' : 'false');
    wrap.className = t ? 'tool-' + t : '';
    hint.textContent = t ? HINTS[t] : '도구를 고르면 사용법이 여기에 나옵니다';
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
    if (items.length > 0) {
      hint.textContent = '글자나 형광펜 등 편집한 내용이 있습니다. 먼저 저장한 뒤 쪽 관리를 쓰세요.';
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
          err.userMessage = e && e.name === 'PasswordException' ? '암호가 걸린 PDF는 붙일 수 없습니다.' : '이 PDF를 읽지 못했습니다.';
          throw err;
        }
      },
      askText,
      exportFile,
      fail: (m) => toast && toast(m, true),
      onChange: () => changed(),
      onApply: (out, unsaved) => {
        mgr = null;
        remount(out, unsaved);
      },
      onClose: () => {
        mgr = null;
        wrap.style.display = '';
        changed();
      },
    });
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
      } else if (it.type === 'memo') {
        node = el('div', { class: 'pdf-item item-memo' }, '메');
        const p = toPx(i, it.x, it.yTop);
        node.style.cssText = `left:${p.left}px;top:${p.top}px;width:${MEMO_ICON * s}px;height:${MEMO_ICON * s}px;font-size:${MEMO_ICON * s * 0.6}px`;
      } else if (it.type === 'signature') {
        node = el('img', { class: 'pdf-item item-signature', alt: '서명' });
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
    ov.addEventListener('pointerdown', (e) => {
      if (!tool || tool === 'delete') return;
      if (pageInfos[i].rotate !== 0) return;
      const p = local(e);
      down = { ...p, t: performance.now(), moved: false };
      if (tool === 'highlight') {
        try { ov.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 등 */ }
        live = el('div', { class: 'pdf-item item-highlight live' });
        live.style.cssText = `left:${p.px}px;top:${p.py}px;width:0;height:0`;
        ov.appendChild(live);
      }
    });
    ov.addEventListener('pointermove', (e) => {
      if (!down) return;
      const p = local(e);
      if (Math.hypot(p.px - down.px, p.py - down.py) > 8) down.moved = true;
      if (tool === 'highlight' && live) {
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
      if (tool === 'highlight') {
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
        addItem({ type: 'highlight', page: i, rect: [a.x, b.yTop, b.x, a.yTop] });
        return;
      }
      if (d.moved) return; // 스크롤이나 끌기는 배치로 보지 않는다
      const at = toPdf(i, d.px, d.py);
      if (tool === 'text') {
        const r = await askText({ title: '텍스트 추가', withSize: true });
        if (r) addItem({ type: 'text', page: i, x: at.x, yTop: at.yTop, size: r.size, text: r.text });
      } else if (tool === 'memo') {
        const r = await askText({ title: '메모 추가' });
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
        await askText({ title: '메모', initial: items[idx].text, readOnly: true });
      }
    });
  }

  let fontBytesCache = null;
  async function getFontBytes() {
    if (!fontBytesCache) {
      const r = await fetch(fontUrl);
      if (!r.ok) throw new Error('폰트를 불러오지 못했습니다');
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
    // 시험과 점검용 읽기 전용 정보
    info() {
      return { pages: pdf.numPages, items: items.length, zoom };
    },
  };
}
