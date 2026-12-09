// 4단계 pptx 브라우저 점검. 앱(iframe 360x800)을 터치 포인터 이벤트와 클릭으로 조작해 열기, 글자 수정, 저장, 재열기 대조까지 한다.
// 실행: window.runStage4() 후 window.__r 폴링. 개발 서버(vite)에서만 동작한다.
import JSZip from 'jszip';
import { readPptx, compareTexts } from '../lib/verify_pptx.js';

const frame = document.getElementById('app');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = () => frame.contentWindow;
const D = () => frame.contentDocument;
const $ = (sel) => D().querySelector(sel);

async function waitFor(fn, ms = 8000, step = 30) {
  const t = performance.now();
  while (performance.now() - t < ms) {
    const v = fn();
    if (v) return v;
    await sleep(step);
  }
  return null;
}
function ptr(target, type, x, y) {
  target.dispatchEvent(new (W().PointerEvent)(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
}
async function tap(target) {
  target.scrollIntoView({ block: 'center' });
  await sleep(30);
  const r = target.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  ptr(target, 'pointerdown', x, y);
  await sleep(15);
  ptr(target, 'pointerup', x, y);
  target.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true, clientX: x, clientY: y }));
  await sleep(60);
}
async function openFileBytes(name, bytes) {
  const dt = new (W().DataTransfer)();
  dt.items.add(new (W().File)([bytes], name));
  const inp = D().getElementById('file-input');
  inp.files = dt.files;
  inp.dispatchEvent(new (W().Event)('change'));
}
async function reloadApp() {
  frame.src = '/?t=' + Math.random();
  await new Promise((r) => (frame.onload = r));
  await sleep(150);
}
const fetchBytes = async (p) => new Uint8Array(await (await fetch(p)).arrayBuffer());

function measure(screen, res) {
  const doc = D(), win = W();
  if (doc.documentElement.scrollWidth > doc.documentElement.clientWidth) res.u1.push(screen);
  const els = [...doc.querySelectorAll('button,a[href],select,input:not([type=hidden]),[role=button]')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && win.getComputedStyle(e).visibility !== 'hidden';
  });
  res.checked += els.length;
  for (const e of els) {
    const r = e.getBoundingClientRect();
    const lab = screen + ':' + (e.id || e.textContent.trim().slice(0, 8));
    // 슬라이드 번호 줄(.pp-strip)은 안에서 가로로 넘기는 영역이라 잘림 검사에서 뺀다(크기 검사는 한다)
    if (!e.closest('.pp-strip') && (r.right > win.innerWidth + 0.5 || r.left < -0.5)) res.u2.push(lab);
    if (r.width < 43.99 || r.height < 43.99) res.u3.push(lab);
  }
}

// 캔버스에 흰색이 아닌 점이 얼마나 있는지(빈 화면이 아닌지)
function inkRatio() {
  const c = $('#pp-canvas');
  if (!c || !c.width) return 0;
  const g = c.getContext('2d');
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && (d[i] < 240 || d[i + 1] < 240 || d[i + 2] < 240)) n++;
  return n / (d.length / 4);
}
function capture(label) {
  const c = $('#pp-canvas');
  const img = new Image();
  img.src = c.toDataURL('image/png');
  img.title = label;
  const cap = document.getElementById('caps');
  const p = document.createElement('div');
  p.textContent = label;
  cap.append(p, img);
  return c.toDataURL('image/png').length;
}

async function captureSave() {
  const saved = [];
  const proto = W().HTMLAnchorElement.prototype;
  const orig = proto.click;
  proto.click = function () {
    if (this.download) {
      saved.push({ name: this.download, href: this.href });
      return;
    }
    return orig.call(this);
  };
  $('#btn-save').click();
  await waitFor(() => saved.length, 30000);
  proto.click = orig;
  if (!saved.length) return null;
  return { name: saved[0].name, bytes: new Uint8Array(await (await fetch(saved[0].href)).arrayBuffer()) };
}

async function openApp(name, bytes) {
  await reloadApp();
  const t0 = performance.now();
  await openFileBytes(name, bytes);
  await waitFor(() => $('#pp-root') || $('#error-screen'), 60000, 20);
  // 첫 슬라이드가 그려질 때까지(잉크가 생기거나 경고가 뜰 때까지)
  await waitFor(() => (!$('#pp-warn')?.hidden) || inkRatio() > 0, 20000, 50);
  return { ok: !!$('#pp-root'), error: !!$('#error-screen'), ms: Math.round(performance.now() - t0) };
}

async function editPara(slide, para, text) {
  while (Number($('.pp-thumb[aria-selected="true"]').dataset.i) !== slide) {
    await tap($('.pp-thumb[data-i="' + slide + '"]'));
    await sleep(150);
  }
  const item = D().querySelectorAll('.pp-item')[para];
  if (!item) return false;
  await tap(item);
  const inp = $('#pp-input');
  if (D().activeElement !== inp) return false;
  inp.value = text;
  inp.dispatchEvent(new (W().Event)('input', { bubbles: true }));
  await tap($('#pp-ok'));
  await waitFor(() => $('#pp-status').textContent.includes('수정됨'), 8000);
  await sleep(200);
  return true;
}

window.runStage4 = async function runStage4() {
  window.__r = null;
  document.getElementById('caps').replaceChildren();
  const res = { u1: [], u2: [], u3: [], checked: 0, files: [], extras: {} };
  const exp = await (await fetch('/samples/pptx/expected.json')).json();
  let openOk = 0, editOk = 0, countOk = 0;
  for (const f of Object.keys(exp)) {
    const bytes = await fetchBytes('/samples/pptx/' + f);
    const o = await openApp(f, bytes);
    const e = exp[f];
    const row = { f, open: o.ok && !o.error, openMs: o.ms, ink: Number(inkRatio().toFixed(4)), renderWarn: !$('#pp-warn')?.hidden, slideLabel: $('#pp-label')?.textContent };
    if (row.open) openOk++;
    measure(f, res);
    await sleep(150);
    if (f !== 'slides12.pptx') row.capBefore = capture(f + ' (열었을 때, 1장)');
    // 슬라이드 이동: 마지막 장까지 다음 버튼으로 이동, 되돌아오기
    let moved = 0;
    while (!$('#pp-next').disabled && moved < 30) {
      await tap($('#pp-next'));
      moved++;
      await waitFor(() => inkRatio() >= 0, 100);
    }
    row.movedTo = $('#pp-label').textContent;
    await tap($('#pp-prev'));
    row.afterPrev = $('#pp-label').textContent;
    let editedAll = true;
    for (const ed of e.edits) editedAll = (await editPara(ed.slide, ed.para, ed.text)) && editedAll;
    row.editedAll = editedAll;
    measure(f + '(편집 후)', res);
    // 수정이 화면 목록에 반영됐는가
    const s = await captureSave();
    row.saved = !!s;
    if (s) {
      row.savedName = s.name;
      const r = await readPptx(s.bytes);
      row.mismatches = compareTexts(r.texts, e.after);
      row.slidesSame = r.slides === e.slides;
      row.mediaSame = r.media === e.media;
      const o2 = await openApp(s.name, s.bytes);
      row.reopen = o2.ok && !o2.error;
      row.reopenInk = Number(inkRatio().toFixed(4));
      // 재열기 화면의 글자 목록이 수정 텍스트와 같은지(수정한 슬라이드 중 첫 편집 슬라이드)
      const first = e.edits[0];
      const beforeUrl = $('#pp-canvas').toDataURL();
      await tap($('.pp-thumb[data-i="' + first.slide + '"]'));
      await waitFor(() => $('#pp-label').textContent.startsWith(first.slide + 1 + ' /'), 5000, 30);
      if (first.slide !== 0) row.slideChanged = !!(await waitFor(() => $('#pp-canvas').toDataURL() !== beforeUrl, 8000, 50));
      await sleep(500); // 새 슬라이드가 그려질 시간
      row.reopenList = [...D().querySelectorAll('.pp-item')].map((x) => x.textContent);
      row.reopenListOk = JSON.stringify(row.reopenList) === JSON.stringify(e.after[first.slide]);
      row.capAfter = capture(f + ' (수정 저장 후 다시 열기, ' + (first.slide + 1) + '장)');
      if (row.mismatches.length === 0 && row.slidesSame && row.mediaSame && row.reopen && row.reopenListOk && editedAll) editOk++;
      if (row.slidesSame && row.mediaSame) countOk++;
      if (f === 'text_only.pptx') {
        const wrong = JSON.parse(JSON.stringify(e.after));
        wrong[0][1] = 'wrong';
        res.extras.badExpectedCaught = compareTexts(r.texts, wrong).length === 1;
      }
    }
    res.files.push(row);
    window.__r = { progress: f };
  }
  res.openOk = openOk;
  res.editOk = editOk;
  res.countOk = countOk;
  window.__r = { done: true, res };
  return res;
};

window.runExtras4 = async function runExtras4() {
  window.__r = null;
  const out = {};
  const base = await fetchBytes('/samples/pptx/text_only.pptx');
  await openApp('text_only.pptx', base);
  out.pdfOrXlsxLoaded = W().performance.getEntriesByType('resource').filter((e) => /pdfview|pdfjs-dist|pdf-lib|xlsxview|exceljs|fast-formula/i.test(e.name)).map((e) => e.name);
  out.pptxLoaded = W().performance.getEntriesByType('resource').filter((e) => /pptxview|pptxviewjs/i.test(e.name)).length;
  const z1 = new JSZip();
  z1.file('hello.txt', 'x');
  const noStruct = await z1.generateAsync({ type: 'uint8array' });
  const z2 = new JSZip();
  z2.file('ppt/presentation.xml', '<p:presentation xmlns:p="x"/>');
  z2.file('ppt/_rels/presentation.xml.rels', '<Relationships/>');
  z2.file('[Content_Types].xml', 'x');
  const noSlides = await z2.generateAsync({ type: 'uint8array' });
  out.errors = [];
  for (const [nm, b] of [['truncated.pptx', base.slice(0, 300)], ['noise.pptx', new Uint8Array(2000).map((_, i) => (i * 31 + 7) & 255)], ['no_slides.pptx', noSlides], ['no_structure.pptx', noStruct]]) {
    await reloadApp();
    await openFileBytes(nm, b);
    await waitFor(() => $('#error-screen') || $('#pp-root'), 10000);
    out.errors.push({ nm, errorScreen: !!$('#error-screen'), text: $('#error-screen')?.textContent.slice(0, 90), noViewer: !$('#pp-root') });
  }
  window.__r = { done: true, out };
  return out;
};
