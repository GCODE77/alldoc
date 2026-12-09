// 1단계 PDF 브라우저 점검. 앱(iframe 360x800)을 합성 포인터 이벤트로 조작해 편집, 저장, 재열기 대조까지 한다.
// 실행: window.runStage1() 의 결과 JSON. 개발 서버(vite)에서만 동작한다.
import * as pdfjs from 'pdfjs-dist/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { verifyEdits } from '../lib/verify_pdf.js';
import { applyEdits } from '../../src/pdf/save.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const frame = document.getElementById('app');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = () => frame.contentWindow;
const D = () => frame.contentDocument;
const $ = (sel) => D().querySelector(sel);

async function waitFor(fn, ms = 8000, step = 50) {
  const t = performance.now();
  while (performance.now() - t < ms) {
    const v = fn();
    if (v) return v;
    await sleep(step);
  }
  return null;
}

function ptr(target, type, x, y, id = 7) {
  const ev = new (W().PointerEvent)(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: id, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
  target.dispatchEvent(ev);
}
async function tap(target, x, y) {
  ptr(target, 'pointerdown', x, y);
  await sleep(20);
  ptr(target, 'pointerup', x, y);
  await sleep(20);
  target.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true, clientX: x, clientY: y }));
}
async function drag(target, pts) {
  ptr(target, 'pointerdown', pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) {
    await sleep(15);
    ptr(target, 'pointermove', x, y);
  }
  await sleep(15);
  const [lx, ly] = pts[pts.length - 1];
  ptr(target, 'pointerup', lx, ly);
}

async function openFileBytes(name, bytes) {
  const dt = new (W().DataTransfer)();
  dt.items.add(new (W().File)([bytes], name));
  const inp = D().getElementById('file-input');
  inp.files = dt.files;
  inp.dispatchEvent(new (W().Event)('change'));
}

async function loadSample(name) {
  const r = await fetch('/samples/pdf/' + name);
  return new Uint8Array(await r.arrayBuffer());
}

async function reloadApp() {
  frame.src = '/?t=' + Math.random();
  await new Promise((r) => (frame.onload = r));
  await sleep(200);
}

// 측정: U1 가로 스크롤, U2 잘림, U3 44px 미만
function measure(screen, res) {
  const doc = D();
  const win = W();
  if (doc.documentElement.scrollWidth > doc.documentElement.clientWidth) res.u1.push(screen);
  const els = [...doc.querySelectorAll('button,a[href],select,input:not([type=hidden]),[role=button]')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && win.getComputedStyle(e).visibility !== 'hidden';
  });
  for (const e of els) {
    const r = e.getBoundingClientRect();
    const lab = screen + ':' + (e.id || e.textContent.trim().slice(0, 8));
    if (r.right > win.innerWidth + 0.5 || r.left < -0.5) res.u2.push(lab);
    if (r.width < 43.99 || r.height < 43.99) res.u3.push(lab);
  }
}

async function pageInfo(bytes) {
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    out.push({ w: p.view[2] - p.view[0], h: p.view[3] - p.view[1], x0: p.view[0], y1: p.view[3] });
  }
  await task.destroy();
  return out;
}

// 쪽 요소를 화면에 가져오고 그 영역 좌표를 돌려준다
async function pageRect(i) {
  const pe = D().querySelectorAll('.pdf-page')[i];
  pe.scrollIntoView({ block: 'start' });
  await sleep(150);
  return { pe, ov: pe.querySelector('.pdf-overlay'), r: pe.getBoundingClientRect() };
}

async function setText(sel, value) {
  const ta = await waitFor(() => $(sel));
  ta.value = value;
  ta.dispatchEvent(new (W().Event)('input', { bubbles: true }));
}

// 편집 4종 수행. 같은 동작을 사람이 하는 순서 그대로 한다. 기대값은 화면 비율과 PDF 쪽 크기에서 따로 계산한다.
async function doEdits(plan, infos, res, sampleName) {
  const expected = [];
  for (const step of plan) {
    const pi = infos[step.page];
    const { ov, r } = await pageRect(step.page);
    const X = (fx) => r.left + fx * r.width;
    const Y = (fy) => r.top + fy * r.height;
    if (step.type === 'text') {
      $('#tool-text').click();
      await tap(ov, X(step.fx), Y(step.fy));
      await setText('#pdf-dialog-text', step.text);
      $('#pdf-dialog-size').value = String(step.size);
      if (step.measureDialog) measure('text-dialog', res);
      $('#pdf-dialog-ok').click();
      await sleep(120);
      expected.push({ type: 'text', page: step.page, x: pi.x0 + step.fx * pi.w, yTop: pi.y1 - step.fy * pi.h, size: step.size, text: step.text });
    } else if (step.type === 'highlight') {
      $('#tool-highlight').click();
      const ta = W().getComputedStyle(ov).touchAction;
      const sy = W().scrollY;
      res.u5.push({ sample: sampleName, touchAction: ta });
      await drag(ov, [[X(step.fx1), Y(step.fy1)], [X((step.fx1 + step.fx2) / 2), Y(step.fy2)], [X(step.fx2), Y(step.fy2)]]);
      await sleep(80);
      res.u5[res.u5.length - 1].scrollDelta = W().scrollY - sy;
      expected.push({ type: 'highlight', page: step.page, rect: [pi.x0 + step.fx1 * pi.w, pi.y1 - step.fy2 * pi.h, pi.x0 + step.fx2 * pi.w, pi.y1 - step.fy1 * pi.h] });
    } else if (step.type === 'memo') {
      $('#tool-memo').click();
      await tap(ov, X(step.fx), Y(step.fy));
      await setText('#pdf-dialog-text', step.text);
      $('#pdf-dialog-ok').click();
      await sleep(120);
      expected.push({ type: 'memo', page: step.page, x: pi.x0 + step.fx * pi.w, yTop: pi.y1 - step.fy * pi.h, text: step.text });
    } else if (step.type === 'signature') {
      $('#tool-signature').click();
      await tap(ov, X(step.fx), Y(step.fy));
      const cv = await waitFor(() => $('#sig-canvas'));
      if (step.measureDialog) measure('sign-dialog', res);
      const cr = cv.getBoundingClientRect();
      const px = (x, y) => [cr.left + (x / 320) * cr.width, cr.top + (y / 160) * cr.height];
      await drag(cv, [px(40, 60), px(80, 40), px(120, 100), px(160, 60), px(200, 90)]);
      $('#sig-ok').click();
      await waitFor(() => !$('#sig-dialog'));
      await sleep(150);
      // 그린 점의 외곽(40..200, 40..100)에 여백 4를 더한 크기를 0.5pt/px 로 환산
      const w = (200 - 40 + 8) * 0.5, h = (100 - 40 + 8) * 0.5;
      expected.push({ type: 'signature', page: step.page, x: pi.x0 + step.fx * pi.w, yTop: pi.y1 - step.fy * pi.h, width: w, height: h });
    }
  }
  const active = D().querySelector('.pdf-toolbar [aria-pressed="true"]');
  if (active) active.click(); // 도구 해제
  return expected;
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
  await waitFor(() => saved.length, 20000);
  proto.click = orig;
  if (!saved.length) return null;
  const bytes = new Uint8Array(await (await fetch(saved[0].href)).arrayBuffer());
  return { name: saved[0].name, bytes };
}

// 렌더링 캡처 대조: 편집 전후 같은 쪽을 그려 글자 영역에 새로 생긴 어두운 점 수를 센다. 같은 글자를 나눔고딕 캔버스 글자로 그린 기준과 비교한다.
async function renderPage(bytes, pageNo, scale) {
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  const page = await doc.getPage(pageNo + 1);
  const vp = page.getViewport({ scale });
  const cv = document.createElement('canvas');
  cv.width = Math.floor(vp.width);
  cv.height = Math.floor(vp.height);
  await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
  await task.destroy();
  return cv;
}
const dark = (ctx, x, y, w, h) => {
  const d = ctx.getImageData(Math.max(0, Math.floor(x)), Math.max(0, Math.floor(y)), Math.ceil(w), Math.ceil(h)).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] + d[i + 1] + d[i + 2] < 384) n++;
  return n;
};

// 보정 기준: pdf.js 로 그린 "정상 한글" 밀도. 원본 ko_text.pdf 첫 본문 줄(나눔고딕 13pt, 이미 정상 표시되는 원본 글자)에서 글자당 어두운 점 밀도를 잰다.
// (처음에는 나눔고딕을 캔버스에 그린 기준과 비교했으나 pdf.js 글자 농도가 달라 0.56~0.59 로 실패했고, 같은 렌더러의 정상 글자와 비교하도록 바꿨다. stage1 보고서에 기록)
const KNOWN_LINE = '가나다라마바사 아자차카타파하 1번째 줄입니다.';
const nonSpace = (t) => t.replace(/\s/g, '').length;
async function knownDensity(origKo, pi) {
  const S = 2;
  const cv = await renderPage(origKo, 0, S);
  const x = (60 - pi.x0) * S - 2, y = (pi.y1 - 752) * S - 2;
  const n = dark(cv.getContext('2d'), x, y, (pi.w - 60) * S, 13 * 1.5 * S);
  return n / (nonSpace(KNOWN_LINE) * 13 * 13 * S * S);
}

async function captureCheck(orig, saved, item, pi, label, known) {
  const S = 2;
  const a = await renderPage(orig, item.page, S);
  const b = await renderPage(saved, item.page, S);
  const x = (item.x - pi.x0) * S - 2, y = (pi.y1 - item.yTop) * S - 2;
  const w = Math.min(a.width - x, item.text.length * item.size * 1.2 * S), h = item.size * 1.5 * S;
  const before = dark(a.getContext('2d'), x, y, w, h);
  const after = dark(b.getContext('2d'), x, y, w, h);
  const added = after - before;
  const density = added / (nonSpace(item.text) * item.size * item.size * S * S);
  const ratio = known ? density / known : 0;
  const view = document.createElement('canvas');
  view.width = Math.ceil(w) + 4;
  view.height = Math.ceil(h) + 4;
  view.getContext('2d').drawImage(b, x - 2, y - 2, view.width, view.height, 0, 0, view.width, view.height);
  view.title = label;
  document.getElementById('caps').appendChild(view);
  // 음성 대조: 글자를 넣지 않은 원본 영역은 added 가 0 이라 같은 판정식에서 실패해야 한다
  const noText = (dark(a.getContext('2d'), x, y, w, h) - before) / (nonSpace(item.text) * item.size * item.size * S * S) / known;
  return { label, before, after, added, density: Number(density.toFixed(4)), knownDensity: Number(known.toFixed(4)), ratio: Number(ratio.toFixed(2)), ok: added > 50 && ratio >= 0.7 && ratio <= 1.3, negativeControlRatio: Number(noText.toFixed(2)), negativeControlFails: !(noText >= 0.7 && noText <= 1.3) };
}

const KO_TEXT = '한글 편집 텍스트 가나다 abc 123';
function planFor(name) {
  const multi = name === 'pages25.pdf';
  const p = (n) => (multi ? n : 0);
  return [
    { type: 'text', page: p(0), fx: 0.15, fy: 0.8, size: 14, text: KO_TEXT, measureDialog: name === 'ko_text.pdf' },
    { type: 'highlight', page: p(1), fx1: 0.15, fy1: 0.3, fx2: 0.7, fy2: 0.34 },
    { type: 'memo', page: p(2), fx: 0.75, fy: 0.5, text: '메모 내용 한글 memo' },
    { type: 'signature', page: p(3), fx: 0.2, fy: 0.7, measureDialog: name === 'ko_text.pdf' },
  ];
}

window.runStage1 = async function runStage1(only) {
  const out = document.getElementById('out');
  const res = { edits: [], u1: [], u2: [], u3: [], u4: [], u5: [], captures: [], bad: {}, large: {}, corrupt: [], console: [] };
  const font = new FontFace('NanumRef', 'url(/src/assets/fonts/NanumGothic-Regular.ttf)');
  await font.load();
  document.fonts.add(font);

  const samples = only || ['ko_text.pdf', 'en_text.pdf', 'image_only.pdf', 'pages25.pdf', 'landscape.pdf'];
  for (const name of samples) {
    await reloadApp();
    const orig = await loadSample(name);
    const infos = await pageInfo(orig);
    await openFileBytes(name, orig);
    const ok = await waitFor(() => $('#pdf-pages') && $('#pdf-pages').dataset.firstPageMs, 15000);
    if (!ok) {
      res.edits.push({ name, opened: false });
      continue;
    }
    if (name === 'ko_text.pdf') measure('pdf-view', res);
    const plan = planFor(name);
    const expected = await doEdits(plan, infos, res, name);
    // 화면의 편집 항목 수 확인(종류별)
    const onScreen = [...D().querySelectorAll('.pdf-item')].filter((n) => !n.classList.contains('live')).length;
    const saveEnabled = !$('#btn-save').disabled;
    const s = await captureSave();
    if (!s) {
      res.edits.push({ name, opened: true, saved: false, onScreen });
      continue;
    }
    const v = await verifyEdits(pdfjs, orig, s.bytes, expected);
    res.edits.push({
      name, opened: true, onScreen, saveEnabled, savedName: s.name, savedBytes: s.bytes.length, increase: s.bytes.length - orig.length,
      nameOk: /_edited_\d{8}_\d{4}\.pdf$/.test(s.name), verifyOk: v.ok, failed: v.checks.filter((c) => !c.ok), checks: v.checks.length,
    });
    // 재열기: 저장 파일을 앱에서 다시 열어 쪽 수 확인
    await reloadApp();
    await openFileBytes(s.name, s.bytes);
    const again = await waitFor(() => $('#pdf-pages') && $('#pdf-pages').dataset.firstPageMs, 15000);
    res.edits[res.edits.length - 1].reopened = !!again;
    res.edits[res.edits.length - 1].reopenPages = again ? $('#pdf-info').textContent : null;
    // 렌더링 캡처 대조 (한글 텍스트 항목 3개 샘플)
    if (['ko_text.pdf', 'pages25.pdf', 'image_only.pdf'].includes(name)) {
      const t = expected.find((e) => e.type === 'text');
      if (!window.__known) {
        const ko = await loadSample('ko_text.pdf');
        window.__known = await knownDensity(ko, (await pageInfo(ko))[0]);
      }
      res.captures.push(await captureCheck(orig, s.bytes, t, infos[t.page], name, window.__known));
    }
    // 불량 입력(첫 샘플에서만): 저장하지 않은 원본으로 같은 기대값을 대조하면 실패해야 한다
    if (name === 'ko_text.pdf') {
      const bad = await verifyEdits(pdfjs, orig, orig, expected);
      res.bad.unedited = { ok: bad.ok, failed: bad.checks.filter((c) => !c.ok).length };
      const shifted = expected.map((e) => (e.rect ? { ...e, rect: e.rect.map((x) => x + 100) } : { ...e, x: e.x + 100 }));
      const bad2 = await verifyEdits(pdfjs, orig, s.bytes, shifted);
      res.bad.shifted = { ok: bad2.ok, failed: bad2.checks.filter((c) => !c.ok).length };
      // 음성 대조 3: 글꼴 서브셋(실제로 글자 모양이 빠지는 것을 확인한 옵션)으로 저장한 파일은 글자 추출 점검은 통과해도 렌더링 점검에서 실패해야 한다
      const fontBytes = new Uint8Array(await (await fetch('/src/assets/fonts/NanumGothic-Regular.ttf')).arrayBuffer());
      const t = expected.find((e) => e.type === 'text');
      const broken = await applyEdits(orig, [{ type: 'text', page: 0, x: t.x, yTop: t.yTop, size: t.size, text: t.text }], { fontBytes, subset: true });
      const ext = await verifyEdits(pdfjs, orig, broken, [t]);
      const cap = await captureCheck(orig, broken, t, infos[0], 'subset-control', window.__known);
      res.bad.subsetControl = { extractionOk: ext.ok, renderRatio: cap.ratio, renderOk: cap.ok };
    }
  }

  // 대용량 20MB (P1, P3)
  if (!only) {
    await reloadApp();
    const big = await loadSample('large_20mb.pdf');
    const t0 = performance.now();
    await openFileBytes('large_20mb.pdf', big);
    const ok = await waitFor(() => $('#pdf-pages') && $('#pdf-pages').dataset.firstPageMs, 40000);
    res.large = { bytes: big.length, opened: !!ok, firstPageMs: ok ? Number($('#pdf-pages').dataset.firstPageMs) : null, wallMs: Math.round(performance.now() - t0), p1ok: !!ok && Number($('#pdf-pages').dataset.firstPageMs) <= 10000 };
    // 깨진 PDF 3종: 오류 화면이 떠야 한다(멈춤이나 빈 화면은 실패)
    const ko = await loadSample('ko_text.pdf');
    const enc = new TextEncoder();
    const rnd = new Uint8Array(3000);
    for (let i = 0; i < rnd.length; i++) rnd[i] = (i * 73 + 11) % 256;
    const cases = [
      ['header_only.pdf', enc.encode('%PDF-1.4\n')],
      ['truncated.pdf', ko.slice(0, 600)],
      ['garbage.pdf', new Uint8Array([...enc.encode('%PDF-1.4\n'), ...rnd])],
    ];
    for (const [nm, b] of cases) {
      await reloadApp();
      await openFileBytes(nm, b);
      const shown = await waitFor(() => $('#error-screen'), 15000);
      res.corrupt.push({ nm, ok: !!shown && !$('#pdf-pages'), text: shown ? shown.textContent.slice(0, 60) : null });
    }
  }
  out.textContent = JSON.stringify(res, null, 1);
  return JSON.stringify(res);
};
window.__dbg = { renderPage, dark, loadSample, pageInfo };

// 확대 축소, 쪽 이동, 두 손가락 확대, 삭제 도구 점검 (25쪽 샘플)
window.runExtras = async function runExtras() {
  const res = { zoom: {}, nav: {}, pinch: {}, del: {}, u1AfterZoom: null };
  await reloadApp();
  const bytes = await loadSample('pages25.pdf');
  await openFileBytes('pages25.pdf', bytes);
  await waitFor(() => $('#pdf-pages') && $('#pdf-pages').dataset.firstPageMs, 15000);
  const w0 = D().querySelector('.pdf-page').getBoundingClientRect().width;
  $('#zoom-in').click();
  $('#zoom-in').click();
  await sleep(300);
  const w1 = D().querySelector('.pdf-page').getBoundingClientRect().width;
  res.zoom = { w0: Math.round(w0), w1: Math.round(w1), ratio: Number((w1 / w0).toFixed(3)), ok: Math.abs(w1 / w0 - 1.5625) < 0.02 };
  res.u1AfterZoom = D().documentElement.scrollWidth <= D().documentElement.clientWidth;
  $('#zoom-fit').click();
  await sleep(300);
  const w2 = D().querySelector('.pdf-page').getBoundingClientRect().width;
  res.zoom.fitBack = Math.abs(w2 - w0) < 1;
  $('#page-next').click();
  await sleep(300);
  res.nav.afterNext = $('#page-label').textContent;
  $('#page-next').click();
  await sleep(300);
  res.nav.afterNext2 = $('#page-label').textContent;
  $('#page-prev').click();
  await sleep(300);
  res.nav.afterPrev = $('#page-label').textContent;
  res.nav.ok = res.nav.afterNext === '2 / 25' && res.nav.afterNext2 === '3 / 25' && res.nav.afterPrev === '2 / 25';
  // 두 손가락 확대: 거리 100 -> 200 이면 약 2배(폭맞춤 기준 1 -> 2)
  const pagesEl = $('#pdf-pages');
  const pr = pagesEl.getBoundingClientRect();
  const cx = pr.left + 100, cy = pr.top + 100;
  ptr(pagesEl, 'pointerdown', cx, cy, 1);
  ptr(pagesEl, 'pointerdown', cx + 100, cy, 2);
  ptr(pagesEl, 'pointermove', cx - 50, cy, 1);
  ptr(pagesEl, 'pointermove', cx + 150, cy, 2);
  ptr(pagesEl, 'pointerup', cx + 150, cy, 2);
  ptr(pagesEl, 'pointerup', cx - 50, cy, 1);
  await sleep(400);
  const w3 = D().querySelector('.pdf-page').getBoundingClientRect().width;
  res.pinch = { w2: Math.round(w2), w3: Math.round(w3), ratio: Number((w3 / w2).toFixed(2)), ok: Math.abs(w3 / w2 - 2) < 0.1 };
  $('#zoom-fit').click();
  await sleep(300);
  // 삭제 도구: 형광펜 1개를 만들고 지운다
  const { ov, r } = await pageRect(0);
  $('#tool-highlight').click();
  await drag(ov, [[r.left + 40, r.top + 100], [r.left + 100, r.top + 110], [r.left + 150, r.top + 120]]);
  await sleep(100);
  const n1 = D().querySelectorAll('.pdf-item').length;
  $('#tool-highlight').click();
  $('#tool-delete').click();
  const item = D().querySelector('.pdf-item');
  const ir = item.getBoundingClientRect();
  await tap(item, ir.left + 5, ir.top + 5);
  await sleep(100);
  const n2 = D().querySelectorAll('.pdf-item').length;
  res.del = { before: n1, after: n2, saveDisabledAfter: $('#btn-save').disabled, ok: n1 === 1 && n2 === 0 && $('#btn-save').disabled };
  return JSON.stringify(res);
};
