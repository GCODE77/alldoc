// 34B PDF 편집 보강: 글 고치기(덮고 새 글), 그림 넣기, 글자 인식 결과의 보이지 않는 글자 층, 워드/엑셀/PPT 변환.
// 합성 PDF 는 pdf-lib 으로 만든다. 글자 인식 엔진(tesseract) 자체는 브라우저 전용이라 여기서는 결과 변환과 자산 구성만 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { applyEdits } from '../src/pdf/save.js';
import { editableRuns, replaceItem, sniffImage, fitImage, ocrWords, wordsAsTextItems } from '../src/pdf/edit34.js';
import { convertPdfToOffice, pageTable, officeName, NO_TEXT_OFFICE } from '../src/pdf/pdf2office.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fontBytes = new Uint8Array(readFileSync(path.join(root, 'src/assets/fonts/NanumGothic-Regular.ttf')));
const open = (bytes) => pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, useSystemFonts: false }).promise;
const textOf = async (bytes, n = 1) => (await (await (await open(bytes)).getPage(n)).getTextContent()).items;

async function makePdf(lines, { pages = 1 } = {}) {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  for (let p = 0; p < pages; p++) {
    const page = doc.addPage([600, 800]);
    for (const [text, x, y, size = 12] of lines) page.drawText(text, { x, y, size, font: f });
  }
  return doc.save();
}
async function blankPdf() {
  const doc = await PDFDocument.create();
  doc.addPage([600, 800]);
  return doc.save();
}
// 1x1 PNG (빨강)
const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64'));

test('글 조각: 가로 글만 고를 수 있고 덮을 사각형이 글을 감싼다', async () => {
  const bytes = await makePdf([['Hello World', 100, 700, 20], ['Second', 100, 650, 12]]);
  const runs = editableRuns(await textOf(bytes));
  assert.equal(runs.length, 2);
  const r = runs[0];
  assert.equal(r.str, 'Hello World');
  assert.ok(Math.abs(r.x - 100) < 0.01 && Math.abs(r.y - 700) < 0.01);
  assert.ok(Math.abs(r.size - 20) < 0.01);
  assert.ok(r.cover[0] < 100 && r.cover[1] < 700 && r.cover[2] > 100 + r.width - 0.01 && r.cover[3] > 700 + 14);
  // 회전 글은 빠진다
  assert.equal(editableRuns([{ str: 'x', transform: [0, 1, -1, 0, 10, 10], width: 5 }]).length, 0);
});

test('글 고치기 저장: 옛 글 위에 흰 사각형, 새 한글 글이 같은 기준선에 들어간다', async () => {
  const bytes = await makePdf([['Old text', 100, 700, 18]]);
  const run = editableRuns(await textOf(bytes))[0];
  const item = replaceItem(0, run, '새 글 New');
  const out = await applyEdits(bytes, [item], { fontBytes });
  const items = await textOf(out);
  const nw = items.find((x) => x.str.includes('새 글'));
  assert.ok(nw, '새 글이 추출된다');
  assert.ok(Math.abs(nw.transform[5] - 700) < 0.5, '기준선 유지');
  assert.ok(Math.abs(nw.transform[3] - 18) < 0.5, '글자 크기 유지');
  // 흰 사각형(1 1 1 rg ... re f)이 내용 스트림에 들어갔다
  const doc = await PDFDocument.load(out);
  const contents = doc.getPages()[0].node.Contents();
  const arr = contents.asArray ? contents.asArray() : [contents];
  let ops = '';
  for (const ref of arr) {
    const st = doc.context.lookup(ref);
    const raw = st.getContents();
    let s;
    try { s = zlib.inflateSync(Buffer.from(raw)).toString('latin1'); } catch { s = Buffer.from(raw).toString('latin1'); }
    ops += s;
  }
  assert.match(ops, /1 1 1 rg[\s\S]*\nh\nf\n/);
  // 덮어쓰기 방식이므로 옛 글은 PDF 안에 남는다(정직하게 알림 대상)
  assert.ok(items.some((x) => x.str === 'Old text'));
});

test('그림 형식 판별과 크기 맞춤', () => {
  assert.equal(sniffImage(PNG), 'png');
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'jpg');
  assert.equal(sniffImage(new Uint8Array([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')])), 'webp');
  assert.equal(sniffImage(new Uint8Array([...Buffer.from('GIF89a'), 0, 0, 0, 0, 0, 0])), 'gif');
  assert.equal(sniffImage(new Uint8Array([...Buffer.from('BM'), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), 'bmp');
  assert.equal(sniffImage(new Uint8Array([...Buffer.from('<svg xmlns="x">')])), null);
  const s = fitImage(4000, 2000, 600, 800);
  assert.ok(s.width <= 360.01 && Math.abs(s.width / s.height - 2) < 0.01);
  assert.deepEqual(fitImage(100, 100, 600, 800), { width: 75, height: 75 });
});

test('그림 넣기 저장: PNG 가 지정한 자리와 크기로 들어간다', async () => {
  const bytes = await blankPdf();
  const out = await applyEdits(bytes, [{ type: 'image', page: 0, x: 50, yTop: 750, width: 120, height: 60, bytes: PNG, format: 'png' }], { fontBytes });
  const pdf = await open(out);
  const ops = await (await pdf.getPage(1)).getOperatorList();
  const k = ops.fnArray.indexOf(pdfjs.OPS.paintImageXObject);
  assert.ok(k >= 0, '그림 그리기 명령');
  const trs = ops.argsArray.slice(0, k).filter((_, j) => ops.fnArray[j] === pdfjs.OPS.transform).map((a) => [...a].map((v) => Math.round(v)).join(','));
  assert.ok(trs.includes('120,0,0,60,50,690') || trs.includes('120,0,0,60,0,0'), trs.join(' | '));
  assert.ok(trs.includes('1,0,0,1,50,690') || trs.includes('120,0,0,60,50,690'), '자리');
  const s = Buffer.from(out).toString('latin1');
  assert.match(s, /\/Subtype \/Image/);
  assert.match(s, /\/Width 1/);
});

test('글자 인식 결과 -> 단어 좌표 -> 보이지 않는 글자 층: 추출, 찾기 가능', async () => {
  // 그림 2배 배율(scale=2), 쪽 600x800. "안녕 Hello" 한 줄, "둘째" 한 줄(낮은 신뢰도 단어는 빠짐)
  const blocks = [{ paragraphs: [{ lines: [
    { bbox: { x0: 200, y0: 200, x1: 600, y1: 240 }, words: [
      { text: '안녕', confidence: 90, bbox: { x0: 200, y0: 200, x1: 300, y1: 240 } },
      { text: 'Hello', confidence: 88, bbox: { x0: 320, y0: 200, x1: 480, y1: 240 } },
      { text: '@@', confidence: 5, bbox: { x0: 500, y0: 200, x1: 540, y1: 240 } },
    ] },
    { bbox: { x0: 200, y0: 300, x1: 300, y1: 340 }, words: [{ text: '둘째', confidence: 70, bbox: { x0: 200, y0: 300, x1: 300, y1: 340 } }] },
  ] }] }];
  const r = ocrWords(blocks, { scale: 2, view: [0, 0, 600, 800] });
  assert.equal(r.text, '안녕 Hello\n둘째');
  assert.equal(r.words.length, 3);
  assert.equal(r.words[0].x, 100);
  assert.ok(r.words[0].y < 700 && r.words[0].y > 680);
  assert.equal(r.words[1].width, 80);
  const out = await applyEdits(await blankPdf(), [{ type: 'ocrtext', page: 0, words: r.words }], { fontBytes });
  const items = await textOf(out);
  const all = items.map((x) => x.str).join(' ');
  assert.match(all, /안녕/);
  assert.match(all, /Hello/);
  assert.match(all, /둘째/);
  // pdf.js 는 같은 줄 단어를 한 조각으로 합친다: 시작 x 100, 폭은 첫 단어 시작부터 끝 단어 끝까지(240 - 100)
  const line = items.find((x) => x.str.includes('Hello'));
  assert.ok(Math.abs(line.transform[4] - 100) < 0.5, 'x 위치');
  assert.ok(Math.abs(line.width - 140) < 3, '폭이 인식 상자와 맞음(Tz): ' + line.width);
  // 보이지 않는 글자(3 Tr)
  const doc = await PDFDocument.load(out);
  const arr = doc.getPages()[0].node.Contents().asArray();
  const ops = arr.map((ref) => { const raw = doc.context.lookup(ref).getContents(); try { return zlib.inflateSync(Buffer.from(raw)).toString('latin1'); } catch { return Buffer.from(raw).toString('latin1'); } }).join('');
  assert.match(ops, /3 Tr/);
  // 변환기용 글 조각 모양
  const ti = wordsAsTextItems(r.words);
  assert.equal(ti[0].str, '안녕');
  assert.equal(ti[0].transform[4], 100);
});

test('워드 변환: 문단과 쪽 나눔, 글자 누락 없음', async () => {
  const bytes = await makePdf([['First line of paragraph', 72, 700], ['continues here', 72, 686], ['New paragraph', 72, 600]], { pages: 2 });
  const pdf = await open(bytes);
  const r = await convertPdfToOffice(pdf, 'a.pdf', 'docx');
  assert.equal(r.name, 'a_converted.docx');
  const z = await JSZip.loadAsync(r.bytes);
  const xml = await z.file('word/document.xml').async('string');
  const paras = [...xml.matchAll(/<w:p>([\s\S]*?)<\/w:p>/g)].map((m) => [...m[1].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((x) => x[1]).join(''));
  assert.deepEqual(paras, ['First line of paragraph continues here', 'New paragraph', 'First line of paragraph continues here', 'New paragraph']);
  assert.equal((xml.match(/w:type="page"/g) || []).length, 1);
  assert.ok(z.file('[Content_Types].xml') && z.file('_rels/.rels'));
});

test('엑셀 변환: 글 위치로 행과 열을 나눈다, 쪽마다 시트', async () => {
  const bytes = await makePdf([
    ['Name', 72, 700], ['Qty', 250, 700], ['Price', 400, 700],
    ['Apple', 72, 680], ['3', 250, 680], ['1,200', 400, 680],
    ['Banana', 72, 660], ['12', 252, 660],
  ], { pages: 2 });
  const pdf = await open(bytes);
  const rows = pageTable((await (await pdf.getPage(1)).getTextContent()).items);
  assert.deepEqual(rows.map((r) => [...r]), [['Name', 'Qty', 'Price'], ['Apple', '3', '1,200'], ['Banana', '12']]);
  const r = await convertPdfToOffice(pdf, 'b.PDF', 'xlsx');
  assert.equal(r.name, 'b_converted.xlsx');
  const z = await JSZip.loadAsync(r.bytes);
  assert.ok(z.file('xl/worksheets/sheet2.xml'));
  const s1 = await z.file('xl/worksheets/sheet1.xml').async('string');
  assert.match(s1, /<c r="C2" t="inlineStr"><is><t xml:space="preserve">1,200<\/t>/);
  assert.match(s1, /<c r="B3"[^>]*><is><t xml:space="preserve">12</);
  // exceljs 로 다시 읽힌다
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(r.bytes));
  assert.equal(wb.worksheets.length, 2);
  assert.equal(wb.worksheets[0].getCell('A2').value, 'Apple');
});

test('PPT 변환: 쪽마다 슬라이드, 배경 그림과 글 상자', async () => {
  const bytes = await makePdf([['Slide title', 72, 700, 24], ['body', 72, 650]], { pages: 3 });
  const pdf = await open(bytes);
  const r = await convertPdfToOffice(pdf, 'c.pdf', 'pptx', { renderPage: async (i) => (i === 0 ? new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) : null) });
  const z = await JSZip.loadAsync(r.bytes);
  for (let i = 1; i <= 3; i++) assert.ok(z.file('ppt/slides/slide' + i + '.xml'));
  assert.ok(z.file('ppt/media/page1.jpeg'));
  assert.ok(!z.file('ppt/media/page2.jpeg'));
  const pres = await z.file('ppt/presentation.xml').async('string');
  assert.match(pres, /<p:sldSz cx="7620000" cy="10160000"\/>/);
  const s1 = await z.file('ppt/slides/slide1.xml').async('string');
  assert.match(s1, /<p:pic>/);
  assert.match(s1, /<a:t>Slide title<\/a:t>/);
  assert.match(s1, /sz="2400"/);
  const s2 = await z.file('ppt/slides/slide2.xml').async('string');
  assert.ok(!/<p:pic>/.test(s2));
  const rels1 = await z.file('ppt/slides/_rels/slide1.xml.rels').async('string');
  assert.match(rels1, /media\/page1\.jpeg/);
  assert.equal(officeName('x.pdf', 'pptx'), 'x_converted.pptx');
});

test('글자 없는 PDF 변환은 OCR 안내, 인식 결과(extra)가 있으면 변환된다', async () => {
  const bytes = await blankPdf();
  const pdf = await open(bytes);
  await assert.rejects(convertPdfToOffice(pdf, 'd.pdf', 'docx'), (e) => e.userMessage === NO_TEXT_OFFICE);
  const extra = new Map([[0, wordsAsTextItems([{ text: '스캔글', x: 72, y: 700, size: 12, width: 40 }])]]);
  const r = await convertPdfToOffice(pdf, 'd.pdf', 'docx', { extra });
  const xml = await (await JSZip.loadAsync(r.bytes)).file('word/document.xml').async('string');
  assert.match(xml, /스캔글/);
});

test('글자 인식 자산: 같은 출처 경로, CDN 없음, 미리 캐시 제외, 라이선스 허용', () => {
  const ocr = readFileSync(path.join(root, 'src/pdf/ocr.js'), 'utf8');
  assert.ok(!/https?:\/\//.test(ocr.replace(/\/\/.*$/gm, '')), 'ocr.js 에 외부 주소 없음');
  for (const k of ['workerPath', 'corePath', 'langPath']) assert.match(ocr, new RegExp(k + ':'));
  const prep = readFileSync(path.join(root, 'scripts/prepare_assets.mjs'), 'utf8');
  assert.match(prep, /kor\.traineddata\.gz/);
  assert.match(prep, /eng\.traineddata\.gz/);
  const vc = readFileSync(path.join(root, 'vite.config.js'), 'utf8');
  assert.match(vc, /startsWith\('tesseract\/'\)/);
  for (const p of ['tesseract.js', 'tesseract.js-core', '@tesseract.js-data/kor', '@tesseract.js-data/eng']) {
    const pj = JSON.parse(readFileSync(path.join(root, 'node_modules', p, 'package.json'), 'utf8'));
    assert.ok(['Apache-2.0', 'MIT'].includes(pj.license), p + ' ' + pj.license);
  }
  if (existsSync(path.join(root, 'public/tesseract/kor.traineddata.gz'))) assert.ok(statSync(path.join(root, 'public/tesseract/kor.traineddata.gz')).size > 1e6);
});
