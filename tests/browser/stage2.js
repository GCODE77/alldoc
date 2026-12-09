// 2단계 엑셀 브라우저 점검. 앱(iframe 360x800)을 터치 포인터 이벤트와 클릭으로 조작해 열기, 편집, 저장, 재열기 대조까지 한다.
// 실행: window.runStage2() 후 window.__r 폴링. 개발 서버(vite)에서만 동작한다.
import JSZip from 'jszip';
import { readXlsx, compareCells } from '../lib/verify_xlsx.js';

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
  const r = target.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  ptr(target, 'pointerdown', x, y);
  await sleep(15);
  ptr(target, 'pointerup', x, y);
  target.dispatchEvent(new (W().MouseEvent)('click', { bubbles: true, clientX: x, clientY: y }));
  await sleep(40);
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
const colNum = (s) => [...s].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);
const parseRef = (ref) => {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  return { r: Number(m[2]), c: colNum(m[1]) };
};
const cellEl = (r, c) => D().querySelector('.xl-cell[data-r="' + r + '"][data-c="' + c + '"]');

function measure(screen, res) {
  const doc = D(), win = W();
  if (doc.documentElement.scrollWidth > doc.documentElement.clientWidth) res.u1.push(screen);
  const els = [...doc.querySelectorAll('button,a[href],select,input:not([type=hidden]),[role=button],.xl-cell')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && win.getComputedStyle(e).visibility !== 'hidden';
  });
  res.checked += els.length;
  for (const e of els) {
    const r = e.getBoundingClientRect();
    const inGrid = !!e.closest('.xl-grid');
    const lab = screen + ':' + (e.id || e.textContent.trim().slice(0, 8));
    // 표 안 셀은 스크롤 영역 안에서 일부가 가려지는 것이 정상이므로 잘림 검사에서 제외하고 크기만 본다
    if (!inGrid && (r.right > win.innerWidth + 0.5 || r.left < -0.5)) res.u2.push(lab);
    if (r.width < 43.99 || r.height < 43.99) res.u3.push(lab);
  }
}

// 셀을 화면 안으로 가져온다(손가락 스크롤 대신 표 스크롤 위치를 직접 움직임)
async function revealCell(ref) {
  const { r, c } = parseRef(ref);
  const grid = $('#xl-grid');
  grid.scrollTop = Math.max(0, (r - 1) * 44 - 100);
  grid.scrollLeft = Math.max(0, (c - 1) * 88 - 100);
  for (let i = 0; i < 30; i++) {
    await sleep(30);
    const el = cellEl(r, c);
    if (el) {
      const gr = grid.getBoundingClientRect(), er = el.getBoundingClientRect();
      if (er.left >= gr.left + 44 && er.right <= gr.right + 1) return el;
      grid.scrollLeft = Math.max(0, grid.scrollLeft + er.left - gr.left - 60);
    }
  }
  return cellEl(r, c);
}

async function editCell(sheetName, ref, input) {
  const tab = [...D().querySelectorAll('.xl-tab')].find((t) => t.textContent === sheetName);
  if (tab && tab.getAttribute('aria-selected') !== 'true') {
    await tap(tab);
    await sleep(60);
  }
  let el = await revealCell(ref);
  if (!el) return false;
  await tap(el); // 선택
  el = await revealCell(ref);
  await tap(el); // 한 번 더 눌러 편집 시작
  const inp = $('#xl-input');
  if (D().activeElement !== inp) return false;
  inp.value = input;
  inp.dispatchEvent(new (W().Event)('input', { bubbles: true }));
  await tap($('#xl-ok'));
  await sleep(40);
  return true;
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
  await waitFor(() => $('#xl-root') || $('#error-screen'), 60000, 20);
  const grid = await waitFor(() => $('.xl-cell'), 60000, 20);
  return { ok: !!$('#xl-root'), error: !!$('#error-screen'), ms: Math.round(performance.now() - t0), gridReady: !!grid };
}

const SIX = ['simple_table', 'korean_sheet', 'formulas', 'multi_sheet', 'merged', 'numfmt_date'];

window.runStage2 = async function runStage2() {
  window.__r = null;
  const res = { u1: [], u2: [], u3: [], checked: 0, files: [], extras: {} };
  const exp = await (await fetch('/samples/xlsx/expected.json')).json();
  let openOk = 0, editOk = 0;
  for (const f of SIX) {
    const bytes = await fetchBytes('/samples/xlsx/' + f + '.xlsx');
    const o = await openApp(f + '.xlsx', bytes);
    const row = { f, open: o.ok && !o.error, openMs: o.ms };
    if (row.open) openOk++;
    measure(f, res);
    row.sheetTabs = [...D().querySelectorAll('.xl-tab')].map((t) => t.textContent);
    const e = exp[f + '.xlsx'];
    let editedAll = true;
    for (const ed of e.edits) editedAll = (await editCell(ed.sheet, ed.ref, ed.input)) && editedAll;
    row.editedAll = editedAll;
    measure(f + '(편집 후)', res);
    const s = await captureSave();
    row.saved = !!s;
    if (s) {
      row.savedName = s.name;
      const r = await readXlsx(s.bytes);
      const c = compareCells(r, e.after);
      row.cellsChecked = c.checked;
      row.mismatches = c.mismatches;
      const o2 = await openApp(s.name, s.bytes);
      row.reopen = o2.ok && !o2.error;
      if (c.mismatches.length === 0 && row.reopen && editedAll) editOk++;
      if (f === 'simple_table') {
        // 일부러 틀린 기대값은 반드시 불일치로 잡혀야 한다
        const wrong = JSON.parse(JSON.stringify(e.after));
        wrong['표'].B3.v = 78;
        res.extras.badExpectedCaught = compareCells(r, wrong).mismatches.length === 1;
      }
    }
    res.files.push(row);
    window.__r = { progress: f };
  }
  res.openOk = openOk;
  res.editOk = editOk;
  window.__r = { done: true, res };
  return res;
};

// 추가 점검: 목록 밖 함수와 순환 참조 화면 표시, PDF 코드 미적재, 오류 화면, 차트 안내
window.runExtras2 = async function runExtras2() {
  window.__r = null;
  const out = {};
  const base = await fetchBytes('/samples/xlsx/simple_table.xlsx');
  await openApp('simple_table.xlsx', base);
  out.pdfLoaded = W().performance.getEntriesByType('resource').filter((e) => /pdf/i.test(e.name)).map((e) => e.name);
  out.chartNotice = !!$('#xl-notice');
  await editCell('표', 'D2', '=LEN(A2)');
  out.unsupportedText = cellEl(2, 4)?.textContent;
  out.unsupportedStatus = $('#xl-status').textContent;
  await editCell('표', 'D3', '=SUM(B2:B3');
  out.badSyntax = { text: cellEl(3, 4)?.textContent, status: $('#xl-status').textContent };
  await editCell('표', 'E2', '=F2');
  await editCell('표', 'F2', '=E2');
  out.circular = [cellEl(2, 5)?.textContent, cellEl(2, 6)?.textContent];
  await editCell('표', 'B2', '5');
  await editCell('표', 'C2', '=B2*2');
  out.chain = cellEl(2, 3)?.textContent;
  const noise = new Uint8Array(2000).map((_, i) => (i * 31 + 7) & 255);
  noise[0] = 0x50; noise[1] = 0x4b; noise[2] = 3; noise[3] = 4;
  // 형식 판별은 통과하지만 내용이 깨진 xlsx(ExcelJS 읽기 실패 경로)
  const z1 = new JSZip();
  z1.file('[Content_Types].xml', 'garbage');
  z1.file('xl/workbook.xml', '<<<not xml');
  z1.file('xl/_rels/workbook.xml.rels', 'x');
  const brokenInner = await z1.generateAsync({ type: 'uint8array' });
  const z2 = new JSZip();
  z2.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  z2.file('xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets/></workbook>');
  z2.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>');
  const noSheets = await z2.generateAsync({ type: 'uint8array' });
  out.errors = [];
  for (const [nm, b] of [['truncated.xlsx', base.slice(0, 300)], ['noise.xlsx', noise], ['broken_inner.xlsx', brokenInner], ['no_sheets.xlsx', noSheets]]) {
    await reloadApp();
    await openFileBytes(nm, b);
    await waitFor(() => $('#error-screen') || $('#xl-root'), 10000);
    out.errors.push({ nm, errorScreen: !!$('#error-screen'), text: $('#error-screen')?.textContent.slice(0, 80), noViewer: !$('#xl-root') });
  }
  window.__r = { done: true, out };
  return out;
};

window.runLarge = async function runLarge() {
  window.__r = null;
  const bytes = await fetchBytes('/samples/xlsx/large_5mb.xlsx');
  const o = await openApp('large_5mb.xlsx', bytes);
  const out = { bytes: bytes.length, open: o, a1: cellEl(1, 1)?.textContent };
  const grid = $('#xl-grid');
  grid.scrollTop = (30501 - 4) * 44;
  await sleep(500);
  out.lastRows = [...D().querySelectorAll('.xl-cell[data-c="1"]')].map((e) => e.dataset.r + '=' + e.textContent).slice(-8);
  // 마지막 데이터 행의 셀을 손가락으로 눌러 선택과 편집이 되는지(대용량에서도 U4)
  out.largeEdit = await editCell('대용량', 'C30501', '1');
  out.largeSelAfter = $('#xl-addr').textContent;
  out.cellsInDom = D().querySelectorAll('.xl-cell').length;
  window.__r = { done: true, out };
  return out;
};
