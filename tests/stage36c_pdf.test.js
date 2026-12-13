// 36C PDF: 회전된 쪽(/Rotate 90, 180, 270)의 글 고치기, 글자, 형광펜, 밑줄, 메모, 서명 좌표와
// 여러 조각(TJ 배열, 짧게 옮긴 뒤 이어지는 Tj)으로 나뉜 글 지우기. 합성 PDF 는 pdf-lib 으로 만든다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName, PDFArray, PDFNumber, StandardFonts, degrees } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { applyEdits, MEMO_ICON, memoRect, visualCorners } from '../src/pdf/save.js';
import { locateRun, removeRun, pageContentBytes } from '../src/pdf/textremove.js';
import { editableRuns, replaceItem, toDisplay, fromDisplay, displayRect, axisAngle } from '../src/pdf/edit34.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fontBytes = new Uint8Array(readFileSync(path.join(root, 'src/assets/fonts/NanumGothic-Regular.ttf')));
const open = (bytes) => pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, useSystemFonts: false }).promise;
const textOf = async (bytes, n = 1) => (await (await (await open(bytes)).getPage(n)).getTextContent()).items;
const allText = async (bytes) => (await textOf(bytes)).map((x) => x.str).join('|');
const dec = (b) => new TextDecoder('latin1').decode(b);
const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64'));
const VIEW = [0, 0, 600, 800];
const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;

// 회전된 쪽에 화면에서 똑바로 보이도록 글을 쓴 PDF(글 방향 = 쪽 회전)
async function rotatedPdf(rot, lines, { embedded = false } = {}) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = embedded ? await doc.embedFont(fontBytes) : await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  page.setRotation(degrees(rot));
  for (const [text, X, Y, size = 14] of lines) {
    const p = fromDisplay(VIEW, rot, X, Y); // 화면 좌표의 기준점
    page.drawText(text, { x: p.x, y: p.y, size, font: f, rotate: degrees(rot) });
  }
  return doc.save();
}

// 직접 쓴 내용 흐름(Courier, 모든 폭 600)
async function rawPdf(content, { widths = true } = {}) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const font = { Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier', Encoding: 'WinAnsiEncoding' };
  if (widths) Object.assign(font, { FirstChar: 32, LastChar: 126, Widths: new Array(95).fill(600) });
  const fref = doc.context.register(doc.context.obj(font));
  page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F1: fref } }));
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(content)));
  return doc.save();
}

const annots = (doc) => {
  const a = doc.getPages()[0].node.get(PDFName.of('Annots'));
  const arr = a instanceof PDFArray ? a : doc.context.lookup(a);
  return arr.asArray().map((r) => doc.context.lookup(r));
};
const nums = (doc, d, key) => doc.context.lookup(d.get(PDFName.of(key))).asArray().map((x) => doc.context.lookup(x).asNumber());

test('글 행렬 각도 판별: 0, 90, 180, 270 과 기울임, 뒤집기', () => {
  assert.equal(axisAngle(10, 0, 0, 10), 0);
  assert.equal(axisAngle(0, 10, -10, 0), 90);
  assert.equal(axisAngle(-10, 0, 0, -10), 180);
  assert.equal(axisAngle(0, -10, 10, 0), 270);
  assert.equal(axisAngle(10, 0, 0, -10), null); // 뒤집힘
  assert.equal(axisAngle(10, 3, 0, 10), null); // 기울임
});

for (const rot of [90, 180, 270]) {
  test(`회전 ${rot}도 쪽 글 고치기: 똑바로 보이는 글을 고르고, 옛 글을 지우고, 새 글을 같은 방향 같은 자리에 쓴다`, async () => {
    const bytes = await rotatedPdf(rot, [['Old words', 60, 100], ['Stay here', 60, 200]]);
    const items = await textOf(bytes);
    assert.equal(editableRuns(items).length, 0, '회전 없는 쪽 기준으로는 고르지 않는다');
    const runs = editableRuns(items, { rot });
    const run = runs.find((r) => r.str === 'Old words');
    assert.ok(run, JSON.stringify(items.map((x) => [x.str, x.transform])));
    assert.equal(run.rot, rot);
    // 덮을 상자를 화면으로 옮기면 글 기준점(60,100) 둘레의 가로로 긴 상자다
    const d = displayRect(VIEW, rot, run.cover);
    assert.ok(d.w > d.h * 3, JSON.stringify(d));
    assert.ok(d.X < 60 && d.X > 55 && d.Y < 100 - 10 && d.Y + d.h > 100, JSON.stringify(d));
    const report = [];
    const it = replaceItem(0, run, 'New words');
    assert.equal(it.rot, rot);
    const out = await applyEdits(bytes, [it], { fontBytes, report });
    assert.equal(report[0].method, 'removed', JSON.stringify(report));
    const s = await allText(out);
    assert.ok(!s.includes('Old words') && s.includes('New words') && s.includes('Stay here'), s);
    const nw = (await textOf(out)).find((x) => x.str === 'New words');
    assert.equal(axisAngle(...nw.transform.slice(0, 4)), rot, '새 글도 화면에서 똑바로');
    const p = toDisplay(VIEW, rot, nw.transform[4], nw.transform[5]);
    assert.ok(near(p.X, 60, 0.1) && near(p.Y, 100, 0.1), JSON.stringify(p));
    // 흰 상자를 그리지 않았다
    assert.ok(!pageContentBytes(await PDFDocument.load(out), 0).map(dec).join('\n').includes('1 1 1 rg'));
  });
}

test('회전된 쪽 글 고치기(임베딩 한글 글꼴)도 지운다', async () => {
  const bytes = await rotatedPdf(90, [['바꿀 한글', 80, 120, 16]], { embedded: true });
  const run = editableRuns(await textOf(bytes), { rot: 90 }).find((r) => r.str.includes('바꿀'));
  assert.ok(run);
  const report = [];
  const out = await applyEdits(bytes, [replaceItem(0, run, '새 한글')], { fontBytes, report });
  assert.equal(report[0].method, 'removed');
  const s = await allText(out);
  assert.ok(!s.includes('바꿀') && s.includes('새 한글'), s);
});

test('회전된 쪽에서 글 방향이 쪽 회전과 다르면 지우지 않는다(rotated)', async () => {
  const bytes = await rotatedPdf(90, [['Side text', 60, 100]]);
  const run = editableRuns(await textOf(bytes), { rot: 90 }).find((r) => r.str === 'Side text');
  const r = locateRun(await PDFDocument.load(bytes), 0, { ...run, rot: 0 });
  assert.equal(r.ok, false);
  assert.equal(r.why, 'rotated');
});

for (const rot of [90, 180, 270]) {
  test(`회전 ${rot}도 쪽 형광펜, 밑줄, 메모, 서명, 글자: 화면에서 넣은 자리와 방향으로 저장된다`, async () => {
    const bytes = await rotatedPdf(rot, []);
    // 화면 사각형(50,100)-(250,120) 을 사용자 공간으로
    const a = fromDisplay(VIEW, rot, 50, 100), b = fromDisplay(VIEW, rot, 250, 120);
    const rect = [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
    const at = fromDisplay(VIEW, rot, 300, 400);
    const sg = fromDisplay(VIEW, rot, 100, 500);
    const tx = fromDisplay(VIEW, rot, 80, 450);
    const items = [
      { type: 'highlight', page: 0, rect, color: 'yellow', rot },
      { type: 'underline', page: 0, rect, color: 'blue', rot },
      { type: 'memo', page: 0, x: at.x, yTop: at.y, text: '메모', rot },
      { type: 'signature', page: 0, x: sg.x, yTop: sg.y, width: 120, height: 40, png: PNG, rot },
      { type: 'text', page: 0, x: tx.x, yTop: tx.y, size: 14, text: 'Rotated note', rot },
    ];
    const out = await applyEdits(bytes, items, { fontBytes });
    const doc = await PDFDocument.load(out);
    const [hl, ul, memo] = annots(doc);
    // 형광펜: QuadPoints 첫 점이 화면 왼쪽 위, 마지막 점이 화면 오른쪽 아래
    const q = nums(doc, hl, 'QuadPoints');
    const ul0 = toDisplay(VIEW, rot, q[0], q[1]), lr0 = toDisplay(VIEW, rot, q[6], q[7]);
    assert.ok(near(ul0.X, 50) && near(ul0.Y, 100) && near(lr0.X, 250) && near(lr0.Y, 120), JSON.stringify([ul0, lr0]));
    assert.deepEqual(nums(doc, hl, 'Rect').map(Math.round), rect.map(Math.round));
    // 밑줄: 외형 흐름의 선이 화면 아래 가장자리(Y=120) 바로 위, 가로로
    const ap = doc.context.lookup(doc.context.lookup(ul.get(PDFName.of('AP'))).get(PDFName.of('N')));
    const line = dec(ap.getContents ? ap.getContents() : ap.contents).match(/([-\d.]+) ([-\d.]+) m ([-\d.]+) ([-\d.]+) l/);
    const p1 = toDisplay(VIEW, rot, +line[1], +line[2]), p2 = toDisplay(VIEW, rot, +line[3], +line[4]);
    assert.ok(near(p1.Y, 119) && near(p2.Y, 119) && near(Math.min(p1.X, p2.X), 50) && near(Math.max(p1.X, p2.X), 250), JSON.stringify([p1, p2]));
    const uq = nums(doc, ul, 'QuadPoints');
    assert.ok(near(toDisplay(VIEW, rot, uq[4], uq[5]).Y, 120), '밑줄 QuadPoints 셋째 점은 화면 왼쪽 아래');
    // 메모: Rect 가 화면 (300,400) 에서 시작하는 한 변 MEMO_ICON 정사각형, 외형 흐름에 회전 Matrix
    const mr = nums(doc, memo, 'Rect');
    assert.deepEqual(mr, memoRect(at.x, at.y, rot));
    const md = displayRect(VIEW, rot, mr);
    assert.ok(near(md.X, 300) && near(md.Y, 400) && near(md.w, MEMO_ICON) && near(md.h, MEMO_ICON), JSON.stringify(md));
    const map = doc.context.lookup(doc.context.lookup(memo.get(PDFName.of('AP'))).get(PDFName.of('N')));
    const mm = nums(doc, map.dict, 'Matrix');
    const rad = (rot * Math.PI) / 180;
    const z = (v) => Math.round(v) + 0;
    assert.deepEqual(mm.map(z), [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0].map(z));
    // 서명: pdf.js 연산 목록의 그림 행렬이 화면 (100,500)-(220,540) 에 똑바로 놓인다
    const page = await (await open(out)).getPage(1);
    const ol = await page.getOperatorList();
    let m = null;
    for (let k = 0; k < ol.fnArray.length; k++) {
      if (ol.fnArray[k] === pdfjs.OPS.transform) m = ol.argsArray[k];
      if (ol.fnArray[k] === pdfjs.OPS.paintImageXObject) break;
    }
    const apx = (u, v) => toDisplay(VIEW, rot, m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]);
    const tl = apx(0, 1), br = apx(1, 0);
    assert.ok(near(tl.X, 100) && near(tl.Y, 500) && near(br.X, 220) && near(br.Y, 540), JSON.stringify([tl, br, m]));
    // 글자: 화면에서 똑바로, 기준선이 (80, 450) 아래 오른쪽 방향
    const tis = (await page.getTextContent()).items;
    const ti = tis.find((x) => x.str.startsWith('Rotated'));
    assert.ok(ti, JSON.stringify(tis.map((x) => [x.str, x.transform])));
    assert.equal(axisAngle(...ti.transform.slice(0, 4)), rot);
    const tp = toDisplay(VIEW, rot, ti.transform[4], ti.transform[5]);
    assert.ok(near(tp.X, 80, 0.1) && tp.Y > 450 + 8 && tp.Y < 450 + 16, JSON.stringify(tp));
  });
}

test('회전 없는 쪽의 형광펜, 밑줄, 메모 결과는 35단계와 같다(QuadPoints, 선 위치)', async () => {
  const doc0 = await PDFDocument.create();
  doc0.addPage([600, 800]);
  const bytes = await doc0.save();
  const out = await applyEdits(bytes, [
    { type: 'highlight', page: 0, rect: [10, 20, 110, 40] },
    { type: 'underline', page: 0, rect: [10, 20, 110, 40] },
    { type: 'memo', page: 0, x: 50, yTop: 300, text: 'a' },
  ], { fontBytes });
  const doc = await PDFDocument.load(out);
  const [hl, ul, memo] = annots(doc);
  assert.deepEqual(nums(doc, hl, 'QuadPoints'), [10, 40, 110, 40, 10, 20, 110, 20]);
  assert.deepEqual(nums(doc, ul, 'QuadPoints'), [10, 40, 110, 40, 10, 20, 110, 20]);
  const ap = doc.context.lookup(doc.context.lookup(ul.get(PDFName.of('AP'))).get(PDFName.of('N')));
  assert.match(dec(ap.getContents ? ap.getContents() : ap.contents), /10 21 m 110 21 l S/);
  assert.deepEqual(nums(doc, memo, 'Rect'), [50, 280, 70, 300]);
  const vc = visualCorners([10, 20, 110, 40], 0);
  assert.deepEqual([vc.ul, vc.lr], [[10, 40], [110, 20]]);
});

// ---------- 여러 조각으로 나뉜 글 ----------
const COUR = 12 * 0.6; // Courier 12pt 한 글자 폭

test('TJ 배열 뒤쪽 조각만 고치면 그 글자만 지우고 앞 글은 제자리에 남는다', async () => {
  const bytes = await rawPdf('BT /F1 12 Tf 100 700 Td [(Hello) -3000 (World)] TJ (Tail) Tj ET');
  const items = await textOf(bytes);
  const startW = 100 + 5 * COUR + 36;
  const run = { str: 'World', x: startW, y: 700, size: 12 };
  const doc = await PDFDocument.load(bytes);
  const r = removeRun(doc, 0, run);
  assert.equal(r.removed, true, JSON.stringify(r));
  assert.equal(r.partial, 1);
  const out = await doc.save();
  const after = await textOf(out);
  const s = after.map((x) => x.str).join('|');
  assert.ok(!s.includes('World') && s.includes('Hello') && s.includes('Tail'), s);
  const pos = (list, str) => list.find((x) => x.str.includes(str)).transform[4];
  assert.ok(near(pos(after, 'Hello'), pos(items, 'Hello'), 0.01));
  // Tail 은 원래 x(100 + 15글자 + 36)에 그대로 있다
  assert.ok(near(pos(after, 'Tail'), 100 + 10 * COUR + 36, 0.01), JSON.stringify(after.map((x) => [x.str, x.transform[4]])));
});

test('TJ 배열 앞쪽 조각만 고쳐도 뒤 조각 위치가 그대로다(pdf.js 글 조각으로 고르기)', async () => {
  const bytes = await rawPdf('BT /F1 12 Tf 100 700 Td [(Hello) -3000 (World)] TJ ET');
  const items = await textOf(bytes);
  const runs = editableRuns(items);
  // pdf.js 가 큰 간격에서 나누면 'Hello' 조각, 합치면 'Hello World' 조각이다. 나뉜 경우를 시험한다.
  const run = runs.find((r) => r.str === 'Hello') || { str: 'Hello', x: 100, y: 700, size: 12 };
  const report = [];
  const out = await applyEdits(bytes, [replaceItem(0, run, 'Hi')], { fontBytes, report });
  assert.equal(report[0].method, 'removed', JSON.stringify(report));
  const after = await textOf(out);
  const w0 = items.find((x) => x.str.includes('World'));
  const w1 = after.find((x) => x.str.includes('World'));
  assert.ok(w1 && !after.some((x) => x.str.includes('Hello')), after.map((x) => x.str).join('|'));
  // 글 조각이 합쳐진 경우에는 World 의 시작을 따로 계산
  const xW0 = w0.str === 'World' ? w0.transform[4] : 100 + 5 * COUR + 36;
  const xW1 = w1.str === 'World' ? w1.transform[4] : null;
  if (xW1 != null) assert.ok(near(xW1, xW0, 0.01), `${xW1} ${xW0}`);
  const cs = pageContentBytes(await PDFDocument.load(out), 0).map(dec).join('\n');
  assert.match(cs, /\[-600 -600 -600 -600 -600 -3000 <576f726c64>\] TJ/);
});

test('짧게 옮긴 뒤 이어지는 여러 Tj(한 낱말이 세 연산자에 걸침)를 모두 지운다', async () => {
  const content = 'BT /F1 12 Tf 100 700 Td (Hel) Tj 21.6 0 Td (lo wo) Tj (rld) Tj 0 -40 Td (Next line) Tj ET';
  const bytes = await rawPdf(content);
  const items = await textOf(bytes);
  const runs = editableRuns(items);
  const run = runs.find((r) => r.str.replace(/\s/g, '') === 'Helloworld') || { str: 'Hello world', x: 100, y: 700, size: 12 };
  const report = [];
  const out = await applyEdits(bytes, [replaceItem(0, run, 'Changed')], { fontBytes, report });
  assert.equal(report[0].method, 'removed', JSON.stringify({ report, items: items.map((x) => x.str) }));
  const s = await allText(out);
  assert.ok(!/Hel|wo|rld/.test(s.replace('Changed', '')) && s.includes('Next line') && s.includes('Changed'), s);
  const nl0 = items.find((x) => x.str === 'Next line').transform;
  const nl1 = (await textOf(out)).find((x) => x.str === 'Next line').transform;
  assert.ok(near(nl0[4], nl1[4], 0.01) && near(nl0[5], nl1[5], 0.01));
});

test('다음 줄로 넘어간 글은 같은 조각으로 붙이지 않는다', async () => {
  const bytes = await rawPdf('BT /F1 12 Tf 100 700 Td (Ab) Tj 0 -20 Td (cd) Tj ET');
  const r = locateRun(await PDFDocument.load(bytes), 0, { str: 'Abcd', x: 100, y: 700, size: 12 });
  assert.equal(r.ok, false);
});

test('내용 흐름 두 개에 걸친 글도 지운다', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const fref = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier', Encoding: 'WinAnsiEncoding', FirstChar: 32, LastChar: 126, Widths: new Array(95).fill(600) }));
  page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F1: fref } }));
  const s1 = doc.context.register(doc.context.flateStream('BT /F1 12 Tf 100 700 Td (Split) Tj'));
  const s2 = doc.context.register(doc.context.flateStream('(Word) Tj ( after) Tj ET'));
  page.node.set(PDFName.of('Contents'), doc.context.obj([s1, s2]));
  const bytes = await doc.save();
  const d2 = await PDFDocument.load(bytes);
  const r = removeRun(d2, 0, { str: 'SplitWord', x: 100, y: 700, size: 12 });
  assert.equal(r.removed, true, JSON.stringify(r));
  const s = await allText(await d2.save());
  assert.ok(!s.includes('Split') && s.includes('after'), s);
});

test('폭을 모르는 글꼴에서 연산자 일부만 지워야 하면 덮기로 대신한다(advance)', async () => {
  const bytes = await rawPdf('BT /F1 12 Tf 100 700 Td [(Hello) -3000 (World)] TJ ET', { widths: false });
  const r = locateRun(await PDFDocument.load(bytes), 0, { str: 'Hello', x: 100, y: 700, size: 12 });
  assert.equal(r.ok, false);
  assert.equal(r.why, 'advance');
  const report = [];
  await applyEdits(bytes, [{ type: 'replace', page: 0, cover: [99, 695, 140, 712], x: 100, y: 700, size: 12, text: 'X', orig: 'Hello' }], { fontBytes, report });
  assert.equal(report[0].method, 'covered');
});

test('회전된 쪽의 Tm 회전 글(TJ 배열)도 일부만 지운다', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  page.setRotation(degrees(90));
  const fref = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier', Encoding: 'WinAnsiEncoding', FirstChar: 32, LastChar: 126, Widths: new Array(95).fill(600) }));
  page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F1: fref } }));
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream('BT /F1 12 Tf 0 1 -1 0 200 100 Tm [(Keep) -3000 (Gone)] TJ ET')));
  const bytes = await doc.save();
  const d2 = await PDFDocument.load(bytes);
  const r = removeRun(d2, 0, { str: 'Gone', x: 200, y: 100 + 4 * COUR + 36, size: 12, rot: 90 });
  assert.equal(r.removed, true, JSON.stringify(r));
  const after = await textOf(await d2.save());
  const s = after.map((x) => x.str).join('|');
  assert.ok(s.includes('Keep') && !s.includes('Gone'), s);
  assert.ok(PDFNumber);
});
