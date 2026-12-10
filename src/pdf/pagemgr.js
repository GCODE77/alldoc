// PDF 쪽 관리 화면: 쪽 썸네일 목록에서 회전, 삭제, 순서 바꾸기, 추출, 분할, 다른 PDF 붙이기(병합).
// 계산은 pages.js(순수 로직)가 한다. 이 파일은 화면과 파일 선택만 맡는다.
import { t } from '../common/i18n.js';
import { buildPdf, identityList, isIdentity, parseRanges, rotateItems, deleteItems, moveItems, sliceRange } from './pages.js';
import { askUnsaved } from '../common/ui.js';
import { validateFile } from '../common/detect.js';
import { readFileBytes, formatSize, DEFAULT_MAX_BYTES } from '../common/fileio.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

const THUMB_W = 96;

// ctx: { name, bytes, pdfDoc(첫 문서의 pdf.js 문서), openPdfjs(bytes)->pdf.js 문서, askText, exportFile(name, bytes, mime), onApply(bytes, unsaved), onChange(changed), onClose() }
export function openPageManager(host, ctx) {
  const sources = [ctx.bytes];
  const docs = [ctx.pdfDoc];
  let list = identityList(0, ctx.pdfDoc.numPages);
  let picked = new Set();
  let ver = 0;
  let savedVer = 0;
  let closed = false;
  const baseName = String(ctx.name || 'document').replace(/\.pdf$/i, '');

  const root = el('div', { class: 'pm-root', id: 'pm-root' });
  const head = el('div', { class: 'pm-head' });
  const title = el('h2', { class: 'pm-title' }, t('쪽 관리'));
  const count = el('span', { class: 'pm-count', id: 'pm-count', 'aria-live': 'polite' });
  head.append(title, count);
  const hint = el('div', { class: 'pdf-hint', id: 'pm-hint', 'aria-live': 'polite' });
  const bar = el('div', { class: 'pm-tools', id: 'pm-tools' });
  const grid = el('div', { class: 'pm-grid', id: 'pm-grid' });
  const note = el('div', { class: 'fileinfo' }, t('쪽 안의 글자와 그림은 그대로 복사됩니다. 책갈피와 입력 양식은 유지되지 않을 수 있습니다.'));
  const foot = el('div', { class: 'pm-foot' });
  const btn = (id, label, fn, cls) => {
    const b = el('button', { type: 'button', id, class: cls || '' }, label);
    b.addEventListener('click', fn);
    return b;
  };
  const bAll = btn('pm-all', t('모두 선택'), () => {
    picked = picked.size === list.length ? new Set() : new Set(list.map((_, i) => i));
    refresh();
  });
  const bRot = btn('pm-rot', t('회전'), () => act(() => { list = rotateItems(list, picked, 90); touched(); }));
  const bDel = btn('pm-del', t('삭제'), () => act(() => {
    const out = deleteItems(list, picked);
    if (!out) { say(t('모든 쪽을 지울 수는 없습니다. 한 쪽 이상 남겨 주세요.')); return; }
    list = out;
    picked = new Set();
    touched();
  }));
  const bUp = btn('pm-up', t('위로'), () => act(() => { const r = moveItems(list, picked, -1); list = r.list; picked = r.picked; touched(); }));
  const bDown = btn('pm-down', t('아래로'), () => act(() => { const r = moveItems(list, picked, 1); list = r.list; picked = r.picked; touched(); }));
  const bExtract = btn('pm-extract', t('추출'), () => doExtract());
  const bSplit = btn('pm-split', t('분할'), () => doSplit());
  const bMerge = btn('pm-merge', t('PDF 붙이기'), () => input.click());
  const input = el('input', { type: 'file', id: 'pm-file', accept: '.pdf,application/pdf', hidden: '' });
  input.addEventListener('change', () => {
    const f = input.files && input.files[0];
    input.value = '';
    if (f) doMerge(f);
  });
  bar.append(bAll, bRot, bDel, bUp, bDown, bExtract, bSplit, bMerge, input);
  const bApply = btn('pm-apply', t('적용'), () => doApply(), 'primary');
  const bClose = btn('pm-close', t('닫기'), () => doClose());
  foot.append(bApply, bClose);
  root.append(head, hint, bar, grid, note, foot);
  host.appendChild(root);

  const say = (msg) => { hint.textContent = msg; };
  const touched = () => { ver++; ctx.onChange(changed()); };
  const differs = () => !isIdentity(list, ctx.pdfDoc.numPages);
  const changed = () => ver !== savedVer && differs();
  const act = (fn) => {
    if (picked.size === 0) { say(t('먼저 쪽을 눌러 고르세요.')); return; }
    fn();
    refresh();
  };

  // ----- 썸네일 -----
  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); drawThumb(e.target); } }, { rootMargin: '300px' })
    : null;
  const thumbCache = new Map(); // "src:idx" -> canvas
  async function drawThumb(box) {
    const key = box.dataset.key;
    const [s, i] = key.split(':').map(Number);
    try {
      let c = thumbCache.get(key);
      if (!c) {
        const page = await docs[s].getPage(i + 1);
        const vp0 = page.getViewport({ scale: 1 });
        const scale = (THUMB_W * 2) / vp0.width; // 선명하게 2배로 그리고 화면에서는 줄여 보인다
        const vp = page.getViewport({ scale });
        c = el('canvas', { class: 'pm-canvas' });
        c.width = Math.ceil(vp.width);
        c.height = Math.ceil(vp.height);
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        thumbCache.set(key, c);
      }
      if (closed || !box.isConnected) return;
      const clone = c.cloneNode();
      clone.getContext('2d').drawImage(c, 0, 0);
      box.replaceChildren(clone);
      box.dataset.done = '1';
    } catch {
      box.textContent = t('그리지 못함');
    }
  }

  function refresh() {
    grid.replaceChildren();
    list.forEach((p, i) => {
      const card = el('button', { type: 'button', class: 'pm-card', 'data-i': String(i), 'aria-pressed': String(picked.has(i)), 'aria-label': t('{n}쪽', { n: i + 1 }) + (p.src > 0 ? t(', 붙인 파일') : '') });
      const box = el('div', { class: 'pm-thumb', 'data-key': p.src + ':' + p.idx });
      box.style.setProperty('--rot', p.rot + 'deg');
      card.appendChild(box);
      const lb = el('span', { class: 'pm-label' }, t('{n}쪽', { n: i + 1 }) + (p.rot ? t(' ({deg}도)', { deg: p.rot }) : '') + (p.src > 0 ? t(' 붙임') : ''));
      card.appendChild(lb);
      card.addEventListener('click', () => {
        if (picked.has(i)) picked.delete(i); else picked.add(i);
        card.setAttribute('aria-pressed', String(picked.has(i)));
        updateTools();
      });
      grid.appendChild(card);
      if (io) io.observe(box); else drawThumb(box);
    });
    updateTools();
  }
  function updateTools() {
    const none = picked.size === 0;
    for (const b of [bRot, bDel, bUp, bDown, bExtract]) b.disabled = none;
    bAll.textContent = picked.size === list.length ? t('선택 해제') : t('모두 선택');
    bApply.disabled = !differs();
    count.textContent = t('{total}쪽 중 {sel}쪽 선택', { total: list.length, sel: picked.size });
    if (!hint.dataset.sticky) say(none ? t('쪽을 눌러 고른 뒤 위 작업을 누르세요') : t('{n}쪽 선택됨. 회전, 삭제, 이동, 추출을 쓸 수 있습니다', { n: picked.size }));
    delete hint.dataset.sticky;
    if (ctx.onSelect) ctx.onSelect();
  }
  const sayKeep = (msg) => { say(msg); hint.dataset.sticky = '1'; };

  // ----- 작업 -----
  async function doExtract() {
    if (picked.size === 0) { say(t('먼저 쪽을 눌러 고르세요.')); return; }
    try {
      const sel = list.filter((_, i) => picked.has(i));
      const out = await buildPdf(sources, sel);
      await ctx.exportFile(baseName + t('_추출_{n}쪽.pdf', { n: sel.length }), out, 'application/pdf');
    } catch (e) {
      ctx.fail(t('추출하지 못했습니다: {msg}', { msg: (e && e.message) || t('오류') }));
    }
  }
  async function doSplit() {
    const text = await ctx.askText({ title: t('나눌 쪽 범위 (예: 1-3, 4-6, 8)') });
    if (text == null) return;
    const r = parseRanges(text, list.length);
    if (!r.ok) { ctx.fail(r.message); return; }
    try {
      const files = [];
      for (const rg of r.ranges) {
        const out = await buildPdf(sources, sliceRange(list, rg));
        files.push({ name: baseName + t('_{range}쪽.pdf', { range: rg[0] === rg[1] ? rg[0] : rg[0] + '-' + rg[1] }), bytes: out });
      }
      if (files.length === 1) {
        await ctx.exportFile(files[0].name, files[0].bytes, 'application/pdf');
      } else {
        const { default: JSZip } = await import('jszip');
        const z = new JSZip();
        for (const f of files) z.file(f.name, f.bytes);
        const zip = await z.generateAsync({ type: 'uint8array', compression: 'STORE' });
        await ctx.exportFile(baseName + t('_분할_{n}개.zip', { n: files.length }), zip, 'application/zip');
      }
    } catch (e) {
      ctx.fail(t('나누지 못했습니다: {msg}', { msg: (e && e.message) || t('오류') }));
    }
  }
  async function doMerge(file) {
    try {
      if (file.size > DEFAULT_MAX_BYTES) { ctx.fail(t('파일이 너무 큽니다({size}).', { size: formatSize(file.size) })); return; }
      const bytes = await readFileBytes(file);
      const v = validateFile({ name: file.name, size: file.size, bytes }, { maxBytes: DEFAULT_MAX_BYTES });
      if (!v.ok || v.format !== 'pdf') { ctx.fail(t('PDF 파일만 붙일 수 있습니다.')); return; }
      const doc = await ctx.openPdfjs(bytes); // 암호 PDF 는 여기서 거절된다
      sources.push(bytes);
      docs.push(doc);
      const s = sources.length - 1;
      list = [...list, ...identityList(s, doc.numPages)];
      touched();
      refresh();
      sayKeep(t('{name} 의 {n}쪽을 맨 뒤에 붙였습니다.', { name: file.name, n: doc.numPages }));
    } catch (e) {
      ctx.fail((e && e.userMessage) || t('이 PDF 를 붙이지 못했습니다(암호가 걸렸거나 손상된 파일일 수 있습니다).'));
    }
  }
  async function doApply() {
    if (!differs()) return;
    try {
      const out = await buildPdf(sources, list);
      const unsaved = ver !== savedVer;
      destroy();
      ctx.onApply(out, unsaved);
    } catch (e) {
      ctx.fail(t('적용하지 못했습니다: {msg}', { msg: (e && e.message) || t('오류') }));
    }
  }
  async function doClose() {
    if (changed()) {
      const a = await askUnsaved(t('쪽 관리에서 바꾼 내용이 아직 적용되지 않았습니다.'), { saveLabel: t('적용'), discardLabel: t('버리기') });
      if (a === 'cancel') return;
      if (a === 'save') return doApply();
    }
    destroy();
    ctx.onClose();
    ctx.onChange(false);
  }
  function destroy() {
    closed = true;
    if (io) io.disconnect();
    root.remove();
  }

  refresh();
  return {
    changed,
    // 리본에서 쓰는 명령(선택한 쪽이 없으면 아무 일도 하지 않고 안내만 한다)
    selCount: () => picked.size,
    rotate: (delta) => act(() => { list = rotateItems(list, picked, delta); touched(); }),
    remove: () => bDel.click(),
    extract: () => doExtract(),
    closeUi: () => doClose(),
    // 저장 버튼이 눌렸을 때 현재 배열로 PDF 를 만든다. 저장 뒤에는 "저장 안 됨" 이 아니게 표시한다.
    async build() {
      const out = await buildPdf(sources, list);
      savedVer = ver;
      return out;
    },
    close: destroy,
  };
}
