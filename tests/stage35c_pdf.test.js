// 35C PDF: 글 고치기에서 옛 글을 내용 흐름에서 실제로 지우기, 회전된 쪽의 그림 넣기와 글자 인식 숨은 글 층, pdf2hwpx 안내 문구.
// 합성 PDF 는 pdf-lib 으로 만든다(표준 글꼴, 임베딩 글꼴, 직접 쓴 내용 흐름).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { applyEdits } from '../src/pdf/save.js';
import { removeRun, locateRun, pageContentBytes, parseToUnicode } from '../src/pdf/textremove.js';
import { editableRuns, replaceItem, ocrWords, wordsAsTextItems, toDisplay, fromDisplay, imageMatrix, displaySize } from '../src/pdf/edit34.js';
import { convertPdfToHwpx, NO_TEXT_MESSAGE, sectionText } from '../src/pdf/pdf2hwpx.js';
import JSZip from 'jszip';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fontBytes = new Uint8Array(readFileSync(path.join(root, 'src/assets/fonts/NanumGothic-Regular.ttf')));
const open = (bytes) => pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, useSystemFonts: false }).promise;
const textOf = async (bytes, n = 1) => (await (await (await open(bytes)).getPage(n)).getTextContent()).items;
const allText = async (bytes) => (await textOf(bytes)).map((x) => x.str).join('|');
const dec = (b) => new TextDecoder('latin1').decode(b);
// 1x1 PNG
const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64'));

async function makePdf(lines, { embedded = false, rotate = 0 } = {}) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = embedded ? await doc.embedFont(fontBytes) : await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  for (const [text, x, y, size = 12] of lines) page.drawText(text, { x, y, size, font: f });
  if (rotate) page.setRotation(degrees(rotate));
  return doc.save();
}

// 직접 쓴 내용 흐름(Courier, 모든 폭 600)
async function rawPdf(content, { widths = true, xobject = null } = {}) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const font = { Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier', Encoding: 'WinAnsiEncoding' };
  if (widths) Object.assign(font, { FirstChar: 32, LastChar: 126, Widths: new Array(95).fill(600) });
  const fref = doc.context.register(doc.context.obj(font));
  const res = { Font: { F1: fref } };
  if (xobject) {
    const fx = doc.context.flateStream(xobject, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 800], Resources: { Font: { F1: fref } } });
    res.XObject = { X1: doc.context.register(fx) };
  }
  page.node.set(PDFName.of('Resources'), doc.context.obj(res));
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(content)));
  return doc.save();
}

async function editRun(bytes, str, text, report) {
  const run = editableRuns(await textOf(bytes)).find((r) => r.str === str);
  assert.ok(run, '글 조각: ' + str);
  return applyEdits(bytes, [replaceItem(0, run, text)], { fontBytes, report });
}

test('표준 글꼴(Helvetica): 고친 글이 내용 흐름에서 지워지고 새 글만 남는다', async () => {
  const bytes = await makePdf([['Old text', 100, 700, 18], ['Keep me', 100, 600]]);
  const report = [];
  const out = await editRun(bytes, 'Old text', 'New text', report);
  const s = await allText(out);
  assert.ok(!s.includes('Old text'), '옛 글이 추출되지 않는다: ' + s);
  assert.ok(s.includes('New text') && s.includes('Keep me'));
  assert.equal(report.length, 1);
  assert.equal(report[0].method, 'removed');
  // 흰 상자를 그리지 않았다(1 1 1 rg 없음)
  const doc = await PDFDocument.load(out);
  assert.ok(!pageContentBytes(doc, 0).map(dec).join('\n').includes('1 1 1 rg'));
});

test('임베딩 글꼴(나눔고딕, Type0 Identity-H, ToUnicode): 한글 글이 지워진다', async () => {
  const bytes = await makePdf([['옛 글 바꿀 내용', 100, 700, 16], ['남는 글', 100, 600, 12]], { embedded: true });
  const report = [];
  const out = await editRun(bytes, '옛 글 바꿀 내용', '새 내용', report);
  const s = await allText(out);
  assert.ok(!s.includes('옛 글'), s);
  assert.ok(s.includes('새 내용') && s.includes('남는 글'));
  assert.equal(report[0].method, 'removed');
});

test('지운 연산자 말고는 내용 흐름 바이트가 그대로다', async () => {
  const content = 'q 0.5 g 10 10 50 50 re f Q\nBT /F1 12 Tf 100 700 Td (Remove me) Tj ET\n% comment\nBT /F1 12 Tf 100 650 Td (Stay) Tj ET\n';
  const bytes = await rawPdf(content);
  const doc = await PDFDocument.load(bytes);
  const r = removeRun(doc, 0, { str: 'Remove me', x: 100, y: 700, size: 12 });
  assert.equal(r.removed, true);
  const after = dec(pageContentBytes(doc, 0)[0]);
  const i = content.indexOf('(Remove me) Tj');
  assert.equal(after.slice(0, i), content.slice(0, i), '앞부분 동일');
  const tail = content.slice(i + '(Remove me) Tj'.length);
  assert.ok(after.endsWith(tail), '뒷부분 동일');
  assert.ok(!after.includes('Remove me'));
});

test('같은 BT 안에서 뒤 글이 이어지면 같은 만큼 옮겨 뒤 글 위치가 그대로다(폭을 아는 글꼴)', async () => {
  const content = 'BT /F1 10 Tf 100 700 Td (AAAA) Tj [-4000] TJ (BBBB) Tj ET\n';
  const bytes = await rawPdf(content);
  const before = (await textOf(bytes)).filter((x) => x.str.trim());
  const b0 = before.find((x) => x.str.includes('BBBB'));
  assert.ok(b0, JSON.stringify(before.map((x) => x.str)));
  const doc = await PDFDocument.load(bytes);
  const runA = before.find((x) => x.str.startsWith('AAAA'));
  // pdf.js 가 두 글을 한 조각으로 합쳤으면 이 시험의 전제가 깨진다
  assert.equal(runA.str.trim(), 'AAAA');
  const r = removeRun(doc, 0, { str: 'AAAA', x: 100, y: 700, size: 10 });
  assert.equal(r.removed, true);
  const after = (await textOf(await doc.save())).filter((x) => x.str.trim());
  assert.ok(!after.some((x) => x.str.includes('AAAA')));
  const b1 = after.find((x) => x.str.includes('BBBB'));
  assert.ok(Math.abs(b1.transform[4] - b0.transform[4]) < 0.01, `${b0.transform[4]} -> ${b1.transform[4]}`);
});

test("' 와 \" 연산자도 줄 바꿈을 남기고 글만 지운다", async () => {
  const content = "BT /F1 10 Tf 14 TL 100 700 Td (Line1) Tj (Line2) ' 2 1 (Line3) \" (Line4) ' ET\n";
  const bytes = await rawPdf(content);
  const doc = await PDFDocument.load(bytes);
  assert.equal(removeRun(doc, 0, { str: 'Line2', x: 100, y: 686, size: 10 }).removed, true);
  assert.equal(removeRun(doc, 0, { str: 'Line3', x: 100, y: 672, size: 10 }).removed, true);
  const items = (await textOf(await doc.save())).filter((x) => x.str.trim());
  assert.deepEqual(items.map((x) => x.str), ['Line1', 'Line4']);
  assert.ok(Math.abs(items[1].transform[5] - 658) < 0.01, '네 번째 줄 위치 유지');
});

test('묶음 그림(Form XObject) 안 글은 찾지 못해 흰 상자로 덮는다(바꾸지 않음)', async () => {
  const bytes = await rawPdf('q /X1 Do Q\n', { xobject: 'BT /F1 12 Tf 100 700 Td (Inside form) Tj ET' });
  const report = [];
  const out = await editRun(bytes, 'Inside form', 'Changed', report);
  assert.equal(report[0].method, 'covered');
  const doc = await PDFDocument.load(out);
  assert.ok(pageContentBytes(doc, 0).map(dec).join('\n').includes('1 1 1 rg'), '흰 상자');
  assert.ok((await allText(out)).includes('Inside form'), '옛 글은 남는다(덮기 방식)');
});

test('ToUnicode 없는 Type0 글꼴은 글을 풀 수 없어 덮기로 대신한다', async () => {
  const bytes = await makePdf([['Hidden map', 100, 700, 14]], { embedded: true });
  const doc = await PDFDocument.load(bytes);
  const fonts = doc.getPages()[0].node.Resources().lookup(PDFName.of('Font'));
  for (const k of fonts.keys()) fonts.lookup(k).delete(PDFName.of('ToUnicode'));
  const stripped = await doc.save();
  const d2 = await PDFDocument.load(stripped);
  const r = locateRun(d2, 0, { str: 'Hidden map', x: 100, y: 700, size: 14 });
  assert.equal(r.ok, false);
  const before = pageContentBytes(d2, 0).map(dec).join('');
  assert.equal(removeRun(d2, 0, { str: 'Hidden map', x: 100, y: 700, size: 14 }).removed, false);
  assert.equal(pageContentBytes(d2, 0).map(dec).join(''), before, '실패하면 아무것도 바꾸지 않는다');
});

test('폭을 모르는 글꼴에서 뒤 글이 이어지면 지우지 않는다(뒤 글이 밀리는 것을 막음)', async () => {
  const content = 'BT /F1 10 Tf 100 700 Td (AAAA) Tj [-4000] TJ (BBBB) Tj ET\n';
  const doc = await PDFDocument.load(await rawPdf(content, { widths: false }));
  const r = removeRun(doc, 0, { str: 'AAAA', x: 100, y: 700, size: 10 });
  assert.equal(r.removed, false);
  assert.equal(r.why, 'advance');
});

test('덮기 방식을 고르면(mode cover) 34B 와 같이 흰 상자로 덮는다', async () => {
  const bytes = await makePdf([['Old text', 100, 700, 18]]);
  const run = editableRuns(await textOf(bytes))[0];
  const report = [];
  const out = await applyEdits(bytes, [{ ...replaceItem(0, run, 'X'), mode: 'cover' }], { fontBytes, report });
  assert.equal(report[0].method, 'covered');
  assert.ok((await allText(out)).includes('Old text'));
});

test('ToUnicode 읽기: bfchar, bfrange(배열, 연속)', () => {
  const cm = parseToUnicode('1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfchar <0003> <0020> endbfchar 2 beginbfrange <0010> <0012> <0041> <0020> <0021> [<AC00> <B098>] endbfrange');
  assert.equal(cm.len, 2);
  assert.equal(cm.map.get(3), ' ');
  assert.equal(cm.map.get(0x12), 'C');
  assert.equal(cm.map.get(0x21), '나');
});

test('회전 좌표: pdf.js PageViewport 와 같은 변환이고 왕복된다', async () => {
  for (const rot of [0, 90, 180, 270]) {
    const bytes = await makePdf([], { rotate: rot });
    const page = await (await open(bytes)).getPage(1);
    const vp = page.getViewport({ scale: 1 });
    const ds = displaySize(page.view, rot);
    assert.ok(Math.abs(ds.width - vp.width) < 0.01 && Math.abs(ds.height - vp.height) < 0.01);
    for (const [x, y] of [[0, 0], [100, 700], [600, 800], [250, 30]]) {
      const [X, Y] = vp.convertToViewportPoint(x, y);
      const d = toDisplay(page.view, rot, x, y);
      assert.ok(Math.abs(d.X - X) < 0.01 && Math.abs(d.Y - Y) < 0.01, `rot ${rot} (${x},${y}) -> ${X},${Y} / ${d.X},${d.Y}`);
      const b = fromDisplay(page.view, rot, X, Y);
      assert.ok(Math.abs(b.x - x) < 0.01 && Math.abs(b.y - y) < 0.01);
    }
  }
});

test('회전된 쪽 그림 넣기: 저장한 그림이 화면에서 넣은 자리와 크기, 똑바른 방향으로 놓인다', async () => {
  for (const rot of [90, 180, 270]) {
    const bytes = await makePdf([], { rotate: rot });
    const view = [0, 0, 600, 800];
    const disp = { X: 50, Y: 80, w: 120, h: 60 };
    const m = imageMatrix(view, rot, disp);
    const out = await applyEdits(bytes, [{ type: 'image', page: 0, matrix: m, bytes: PNG, format: 'png' }], { fontBytes });
    const doc = await PDFDocument.load(out);
    const cs = pageContentBytes(doc, 0).map(dec).join('\n');
    assert.match(cs, / cm\s*\/\S+ Do/);
    // 그림 공간의 왼쪽 위(0,1), 오른쪽 아래(1,0)를 화면 좌표로 보내 본다
    const ap = (u, v) => toDisplay(view, rot, m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]);
    const tl = ap(0, 1), br = ap(1, 0);
    assert.ok(Math.abs(tl.X - 50) < 0.01 && Math.abs(tl.Y - 80) < 0.01, `rot ${rot} 왼쪽 위 ${JSON.stringify(tl)}`);
    assert.ok(Math.abs(br.X - 170) < 0.01 && Math.abs(br.Y - 140) < 0.01, `rot ${rot} 오른쪽 아래 ${JSON.stringify(br)}`);
    // pdf.js 로 그림 그리기 연산의 변환 행렬이 같은지 본다
    const page = await (await open(out)).getPage(1);
    const ol = await page.getOperatorList();
    const OPS = pdfjs.OPS;
    let found = false;
    let cur = null;
    for (let k = 0; k < ol.fnArray.length; k++) {
      if (ol.fnArray[k] === OPS.transform) cur = ol.argsArray[k];
      if (ol.fnArray[k] === OPS.paintImageXObject || ol.fnArray[k] === OPS.paintInlineImageXObject || ol.fnArray[k] === OPS.paintImageMaskXObject) {
        found = true;
        assert.ok(cur && cur.every((v, j) => Math.abs(v - m[j]) < 0.01), JSON.stringify(cur));
      }
    }
    assert.ok(found, '그림이 그려진다');
  }
});

test('회전된 쪽 글자 인식: 숨은 글 층이 화면 방향으로 놓이고 추출된다', async () => {
  for (const rot of [90, 180, 270]) {
    const bytes = await makePdf([], { rotate: rot });
    const view = [0, 0, 600, 800];
    const scale = 2;
    // 회전을 적용해 그린 그림(화면 방향) 위의 단어 상자(px)
    const blocks = [{ paragraphs: [{ lines: [{ bbox: { x0: 100, y0: 200, x1: 400, y1: 240 }, words: [{ text: 'Rotated', confidence: 90, bbox: { x0: 100, y0: 200, x1: 300, y1: 240 } }] }] }] }];
    const { words } = ocrWords(blocks, { scale, view, rotate: rot });
    assert.equal(words[0].rot, rot);
    // 기준점이 화면에서 단어 상자 왼쪽 아래 근처
    const d = toDisplay(view, rot, words[0].x, words[0].y);
    assert.ok(Math.abs(d.X - 50) < 0.01 && d.Y > 100 && d.Y <= 120, JSON.stringify(d));
    const out = await applyEdits(bytes, [{ type: 'ocrtext', page: 0, words }], { fontBytes });
    const items = (await textOf(out)).filter((x) => x.str.trim());
    assert.equal(items.length, 1);
    assert.equal(items[0].str, 'Rotated');
    const tr = items[0].transform;
    // 사용자 공간 글 방향이 rot 만큼 반시계로 돌아가 있으면 화면에서는 똑바로 보인다
    const ang = ((Math.round((Math.atan2(tr[1], tr[0]) * 180) / Math.PI) % 360) + 360) % 360;
    assert.equal(ang, rot);
    assert.ok(Math.abs(tr[4] - words[0].x) < 0.5 && Math.abs(tr[5] - words[0].y) < 0.5);
    // 보이는 시작점과 끝점이 화면에서 같은 줄(Y 같음)이고 오른쪽으로 간다
    const page = await (await open(out)).getPage(1);
    const vp = page.getViewport({ scale: 1 });
    const [sx, sy] = vp.convertToViewportPoint(tr[4], tr[5]);
    const [ex, ey] = vp.convertToViewportPoint(tr[4] + tr[0] / Math.hypot(tr[0], tr[1]) * 10, tr[5] + tr[1] / Math.hypot(tr[0], tr[1]) * 10);
    assert.ok(Math.abs(ey - sy) < 0.01 && ex > sx, `rot ${rot}`);
    // 찾기용 조각도 같은 방향
    assert.equal(Math.round(wordsAsTextItems(words)[0].transform[1] / words[0].size * 1000) / 1000, Math.round(Math.sin((rot * Math.PI) / 180)));
  }
});

test('회전 없는 쪽의 글자 인식 결과는 34B 와 같다', () => {
  const blocks = [{ paragraphs: [{ lines: [{ bbox: { x0: 0, y0: 0, x1: 100, y1: 20 }, words: [{ text: 'A', confidence: 90, bbox: { x0: 10, y0: 0, x1: 50, y1: 20 } }] }] }] }];
  const { words } = ocrWords(blocks, { scale: 2, view: [0, 0, 600, 800] });
  assert.deepEqual(words, [{ text: 'A', x: 5, y: 791.5, size: 9, width: 20 }]);
});

test('pdf2hwpx: 낡은 "OCR 지원 안 함" 문구 대신 글자 인식으로 안내하고, 인식 글이 있으면 변환한다', async () => {
  assert.doesNotMatch(NO_TEXT_MESSAGE, /지원하지 않/);
  assert.match(NO_TEXT_MESSAGE, /글자 인식/);
  const src = readFileSync(path.join(root, 'src/pdf/pdf2hwpx.js'), 'utf8');
  assert.doesNotMatch(src, /OCR\)은 없음|OCR\)을 지원하지/);
  const blank = await PDFDocument.create();
  blank.addPage([600, 800]);
  const pdf = await open(await blank.save());
  await assert.rejects(convertPdfToHwpx(pdf, 'scan.pdf'), (e) => e.noText === true);
  const extra = new Map([[0, wordsAsTextItems([{ text: '인식한', x: 50, y: 700, size: 12, width: 40 }, { text: '글', x: 95, y: 700, size: 12, width: 12 }])]]);
  const r = await convertPdfToHwpx(pdf, 'scan.pdf', null, extra);
  const zip = await JSZip.loadAsync(r.bytes);
  const xml = await zip.file('Contents/section0.xml').async('string');
  assert.ok(sectionText(xml).join(' ').includes('인식한'));
});
