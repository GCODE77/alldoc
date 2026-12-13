// 22단계 PDF 도구: 범위 해석, 병합/분할/추출/회전/역순/삭제, 빈 쪽 판정, 그림 -> PDF, 암호 PDF 거절, 주석 저장, 표시 문구.
// 시험용 PDF 는 모두 이 파일에서 pdf-lib 로 만든다(외부 파일 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument, StandardFonts, PDFName, PDFArray, PDFDict, decodePDFRawStream } from 'pdf-lib';
import { extractAll } from './lib/verify_pdf.js';
import { makePng } from './lib/png.js';
import { parseRanges } from '../src/pdf/pages.js';
import {
  TOTAL_LIMIT, checkTotal, deletePageSet, deletePages, extractPages, imagesToPdf, isBlankPixels, jpegOrientation, loadPlain, mergePdfs,
  pageCount, pagesFromText, reversePages, rotatePages, sniffImage, splitByRanges, splitEvery,
} from '../src/pdf/pdftools.js';
import { applyEdits, HL_COLORS, UL_COLORS } from '../src/pdf/save.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// n쪽짜리 PDF: 쪽마다 "<label>-<번호>" 글자
async function makePdf(n, label = 'P', { rotate = null } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= n; i++) {
    const p = doc.addPage([300, 400]);
    p.drawText(`${label}-${i}`, { x: 50, y: 200, size: 24, font });
    if (rotate != null) p.setRotation({ type: 'degrees', angle: rotate });
  }
  return new Uint8Array(await doc.save());
}
const textsOf = async (bytes) => (await extractAll(pdfjs, bytes)).pages.map((p) => p.strs.map((s) => s.str).join(''));
const rotOf = async (bytes) => (await PDFDocument.load(bytes)).getPages().map((p) => p.getRotation().angle);

test('범위 해석: 정상 입력과 오류 입력', () => {
  assert.deepEqual(parseRanges('1-3, 5', 9).ranges, [[1, 3], [5, 5]]);
  assert.deepEqual(parseRanges('1-3,5', 9).ranges, [[1, 3], [5, 5]]);
  assert.deepEqual(parseRanges(' 2 ', 9).ranges, [[2, 2]]);
  for (const bad of ['', '   ', '0', '5-3', '10', '1-10', 'a', '1-', '-3', '1--3', '1.5']) {
    const r = parseRanges(bad, 9);
    assert.equal(r.ok, false, bad);
    assert.ok(r.message.length > 0);
  }
  assert.deepEqual(pagesFromText('3, 1-2', 5), [2, 0, 1]);
  assert.throws(() => pagesFromText('6', 5), (e) => !!e.userMessage);
});

test('병합: 순서대로 이어 붙고 2개 미만은 거절', async () => {
  const a = await makePdf(2, 'A');
  const b = await makePdf(3, 'B');
  const out = await mergePdfs([a, b]);
  assert.deepEqual(await textsOf(out), ['A-1', 'A-2', 'B-1', 'B-2', 'B-3']);
  const swapped = await mergePdfs([b, a]);
  assert.deepEqual(await textsOf(swapped), ['B-1', 'B-2', 'B-3', 'A-1', 'A-2']);
  await assert.rejects(mergePdfs([a]), (e) => !!e.userMessage);
});

test('분할: 범위마다 파일, N쪽마다 파일', async () => {
  const a = await makePdf(5);
  const parts = await splitByRanges(a, '1-3, 5');
  assert.deepEqual(parts.map((p) => p.label), ['1-3', '5']);
  assert.deepEqual(await textsOf(parts[0].bytes), ['P-1', 'P-2', 'P-3']);
  assert.deepEqual(await textsOf(parts[1].bytes), ['P-5']);
  const every = await splitEvery(a, 2);
  assert.deepEqual(every.map((p) => p.label), ['1-2', '3-4', '5']);
  assert.deepEqual(await Promise.all(every.map((p) => pageCount(p.bytes))), [2, 2, 1]);
  const one = await splitEvery(a, 10);
  assert.equal(one.length, 1);
  assert.equal(await pageCount(one[0].bytes), 5);
  await assert.rejects(splitEvery(a, 0), (e) => !!e.userMessage);
  await assert.rejects(splitByRanges(a, '9'), (e) => !!e.userMessage);
});

test('추출: 쓴 순서대로, 중복 허용', async () => {
  const a = await makePdf(5);
  assert.deepEqual(await textsOf(await extractPages(a, '3, 1-2')), ['P-3', 'P-1', 'P-2']);
  assert.deepEqual(await textsOf(await extractPages(a, '2,2')), ['P-2', 'P-2']);
});

test('회전: 선택 쪽만, 비우면 전부, 원래 회전과 합산, 잘못된 각도 거절', async () => {
  const a = await makePdf(3);
  assert.deepEqual(await rotOf(await rotatePages(a, '2', 90)), [0, 90, 0]);
  assert.deepEqual(await rotOf(await rotatePages(a, '', 180)), [180, 180, 180]);
  assert.deepEqual(await rotOf(await rotatePages(a, '1,3', 270)), [270, 0, 270]);
  const pre = await makePdf(2, 'R', { rotate: 90 });
  assert.deepEqual(await rotOf(await rotatePages(pre, '1', 270)), [0, 90]);
  await assert.rejects(rotatePages(a, '1', 45), (e) => !!e.userMessage);
  await assert.rejects(rotatePages(a, '7', 90), (e) => !!e.userMessage);
});

test('역순과 쪽 삭제', async () => {
  const a = await makePdf(4);
  assert.deepEqual(await textsOf(await reversePages(a)), ['P-4', 'P-3', 'P-2', 'P-1']);
  assert.deepEqual(await textsOf(await deletePages(a, '2-3')), ['P-1', 'P-4']);
  assert.deepEqual(await textsOf(await deletePageSet(a, new Set([0]))), ['P-2', 'P-3', 'P-4']);
  await assert.rejects(deletePages(a, '1-4'), (e) => !!e.userMessage, '모두 지우기는 거절');
  await assert.rejects(deletePageSet(a, new Set()), (e) => !!e.userMessage, '지울 쪽 없음');
});

test('빈 쪽 판정: 흰 쪽은 빈 쪽, 글자 있는 쪽은 아님, 투명은 흰색으로', () => {
  const w = 100, h = 140;
  const white = new Uint8ClampedArray(w * h * 4).fill(255);
  assert.equal(isBlankPixels(white, w, h), true);
  const almost = white.slice();
  for (let i = 0; i < w * h; i++) { almost[i * 4] = 250; almost[i * 4 + 1] = 250; almost[i * 4 + 2] = 250; }
  assert.equal(isBlankPixels(almost, w, h), true, '아주 옅은 회색(스캔 잡음)은 빈 쪽');
  const inked = white.slice();
  for (let y = 60; y < 70; y++) for (let x = 10; x < 60; x++) { const o = (y * w + x) * 4; inked[o] = 0; inked[o + 1] = 0; inked[o + 2] = 0; }
  assert.equal(isBlankPixels(inked, w, h), false);
  const transparent = new Uint8ClampedArray(w * h * 4); // 모두 0 (투명한 검정)
  assert.equal(isBlankPixels(transparent, w, h), true);
});

test('암호 PDF 는 안내 문구와 함께 거절, 손상 파일도 안내', async () => {
  // 암호 사전(Encrypt)이 있는 PDF 를 만든다(pdf-lib 는 읽을 때 이것을 보고 거절한다)
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  const enc = doc.context.register(doc.context.obj({ Filter: 'Standard', V: 1, R: 2, O: 'x'.repeat(32), U: 'y'.repeat(32), P: -4 }));
  doc.context.trailerInfo.Encrypt = enc;
  const bytes = new Uint8Array(await doc.save());
  await assert.rejects(loadPlain(bytes), (e) => /암호|password/i.test(e.userMessage));
  await assert.rejects(pageCount(bytes), (e) => !!e.userMessage);
  await assert.rejects(loadPlain(new Uint8Array([1, 2, 3, 4])), (e) => !!e.userMessage);
});

test('입력 합계 200MB 상한', () => {
  assert.equal(TOTAL_LIMIT, 200 * 1024 * 1024);
  assert.equal(checkTotal([100 * 1048576, 99 * 1048576]).ok, true);
  const r = checkTotal([150 * 1048576, 51 * 1048576]);
  assert.equal(r.ok, false);
  assert.ok(/200/.test(r.message));
  assert.equal(checkTotal([]).ok, true);
});

// 가짜 JPEG(구조만 맞춤): 열기는 SOF 에서 크기를 읽는다. orientation 이 있으면 APP1(Exif)을 넣는다.
function fakeJpeg(w, h, orientation) {
  const out = [0xff, 0xd8];
  if (orientation) {
    const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
    const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    const len = body.length + 2;
    out.push(0xff, 0xe1, len >> 8, len & 255, ...body);
  }
  out.push(0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1);
  out.push(0xff, 0xd9);
  return new Uint8Array(out);
}

test('그림 -> PDF: PNG/JPG 구분, 크기 맞춤, EXIF 방향, 지원 밖 형식 거절', async () => {
  const png = new Uint8Array(makePng(40, 20, () => [10, 120, 200, 255]));
  assert.equal(sniffImage(png), 'png');
  assert.equal(sniffImage(fakeJpeg(8, 8)), 'jpg');
  assert.equal(sniffImage(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0])), null, 'GIF 거절');
  assert.equal(jpegOrientation(fakeJpeg(8, 8)), 1);
  assert.equal(jpegOrientation(fakeJpeg(8, 4, 6)), 6);
  // 원본 크기: 쪽 = 그림 크기
  const out = await imagesToPdf([png, fakeJpeg(30, 10)]);
  const d = await PDFDocument.load(out);
  assert.equal(d.getPageCount(), 2);
  assert.deepEqual([d.getPage(0).getWidth(), d.getPage(0).getHeight()], [40, 20]);
  assert.deepEqual([d.getPage(1).getWidth(), d.getPage(1).getHeight()], [30, 10]);
  // A4: 가로 그림은 가로 A4, 세로 그림은 세로 A4
  const a4 = await PDFDocument.load(await imagesToPdf([png, new Uint8Array(makePng(20, 40, () => [0, 0, 0, 255]))], { size: 'a4' }));
  assert.ok(a4.getPage(0).getWidth() > a4.getPage(0).getHeight());
  assert.ok(a4.getPage(1).getWidth() < a4.getPage(1).getHeight());
  // EXIF 6(시계 방향 90도로 보기): 8x4 그림은 4x8 로 보인다 = 쪽 회전 90 + 안쪽 크기 8x4
  const ex = await PDFDocument.load(await imagesToPdf([fakeJpeg(8, 4, 6)]));
  assert.equal(ex.getPage(0).getRotation().angle, 90);
  assert.deepEqual([ex.getPage(0).getWidth(), ex.getPage(0).getHeight()], [8, 4]);
  await assert.rejects(imagesToPdf([new Uint8Array([71, 73, 70, 56, 57, 97, 0, 0, 0])]), (e) => !!e.userMessage);
  await assert.rejects(imagesToPdf([]), (e) => !!e.userMessage);
});

test('주석 저장: 형광펜 3색, 밑줄, 메모가 진짜 PDF 주석으로 남고 pdf.js 가 다시 읽는다', async () => {
  const src = await makePdf(1);
  const items = [
    { type: 'highlight', page: 0, rect: [40, 190, 200, 215], color: 'yellow' },
    { type: 'highlight', page: 0, rect: [40, 150, 200, 175], color: 'green' },
    { type: 'highlight', page: 0, rect: [40, 110, 200, 135], color: 'sky' },
    { type: 'highlight', page: 0, rect: [40, 70, 200, 95] }, // 색 생략 = 노랑
    { type: 'underline', page: 0, rect: [40, 30, 200, 50] },
    { type: 'memo', page: 0, x: 250, yTop: 380, text: '메모 내용 note' },
  ];
  const out = await applyEdits(src, items, { fontBytes: new Uint8Array(0) });
  const d = await PDFDocument.load(out);
  const annots = d.getPage(0).node.Annots();
  assert.equal(annots.size(), 6);
  const info = [];
  for (let i = 0; i < annots.size(); i++) {
    const a = annots.lookup(i, PDFDict);
    const sub = a.get(PDFName.of('Subtype')).toString();
    const c = a.lookup(PDFName.of('C'), PDFArray).asArray().map((n) => Number(n.toString()));
    assert.ok(a.get(PDFName.of('AP')), '외형 스트림이 있어야 다른 뷰어에서도 보인다');
    info.push([sub, c]);
  }
  assert.deepEqual(info.map((x) => x[0]), ['/Highlight', '/Highlight', '/Highlight', '/Highlight', '/Underline', '/Text']);
  assert.deepEqual(info[0][1], HL_COLORS.yellow);
  assert.deepEqual(info[1][1], HL_COLORS.green);
  assert.deepEqual(info[2][1], HL_COLORS.sky);
  assert.deepEqual(info[3][1], HL_COLORS.yellow);
  assert.notDeepEqual(HL_COLORS.green, HL_COLORS.sky);
  // pdf.js 가 주석을 읽는다
  const task = pdfjs.getDocument({ data: out.slice(), verbosity: 0 });
  const pdf = await task.promise;
  const page = await pdf.getPage(1);
  const subs = (await page.getAnnotations()).map((a) => a.subtype).sort();
  assert.deepEqual(subs, ['Highlight', 'Highlight', 'Highlight', 'Highlight', 'Text', 'Underline']);
  await task.destroy();
});

test('라이선스 표시: HTML5 로고 저작자 표시와 Markdown mark CC0 가 고지 파일과 앱 안 화면 데이터에 있다', () => {
  const notices = readFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  assert.ok(notices.includes('HTML5 Logo by W3C, CC BY 3.0'));
  assert.ok(/Markdown mark/.test(notices) && /CC0/.test(notices));
  const idx = readFileSync(path.join(root, 'src/common/licenses/index.js'), 'utf8');
  assert.ok(idx.includes('HTML5 Logo by W3C, CC BY 3.0'));
  assert.ok(/CC0 1\.0/.test(idx) && idx.includes('dcurtis/markdown-mark'));
  const lic = readFileSync(path.join(root, 'src/assets/licenses/format-icons.LICENSE'), 'utf8');
  assert.ok(lic.includes('HTML5 Logo by W3C, CC BY 3.0') && /CC0/.test(lic));
});

test('코드 규칙: PDF 도구와 아이콘은 innerHTML 을 쓰지 않고 네트워크를 부르지 않는다', () => {
  for (const f of ['src/pdf/toolsui.js', 'src/pdf/pdftools.js', 'src/shell/icons.js']) {
    const s = readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(s), f + ' 에 innerHTML');
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(s), f + ' 에 네트워크 호출');
  }
  const home = readFileSync(path.join(root, 'src/shell/home.js'), 'utf8');
  assert.ok(/id: 'pdftools'/.test(home), '홈에 PDF 도구 카드');
});

// 첫 쪽 내용 스트림(압축 풀기)을 글로
function pageOps(d) {
  const c = d.getPage(0).node.Contents();
  const list = c instanceof PDFArray ? c.asArray().map((r) => d.context.lookup(r)) : [c];
  return list.map((st) => new TextDecoder('latin1').decode(st.dict && st.dict.get(PDFName.of('Filter')) ? decodePDFRawStream(st).decode() : st.contents)).join('\n');
}
test('그림→PDF: 좌우 반전이 섞인 EXIF 방향(2, 4, 5, 7)은 뒤집어 그린 뒤 맞게 돌린다', async () => {
  const want = { 2: 0, 4: 180, 5: 270, 7: 90 };
  for (const [ori, deg] of Object.entries(want)) {
    const bytes = await imagesToPdf([fakeJpeg(8, 4, Number(ori))]);
    const d = await PDFDocument.load(bytes);
    assert.equal(d.getPage(0).getRotation().angle, deg, '방향 ' + ori);
    assert.deepEqual([d.getPage(0).getWidth(), d.getPage(0).getHeight()], [8, 4]);
    // 그림 배치 행렬의 가로 배율이 음수(좌우 반전)
    const raw = pageOps(d);
    assert.match(raw, /1 0 0 1 8 0 cm[\s\S]*-8 0 0 4 0 0 cm/, '방향 ' + ori + ': ' + raw.slice(0, 120));
  }
  // 반전 없는 방향은 그대로
  const n = await PDFDocument.load(await imagesToPdf([fakeJpeg(8, 4, 3)]));
  const raw = pageOps(n);
  assert.doesNotMatch(raw, /-8 0 0 4/);
});

test('주석 저장: 밑줄 색(빨강, 파랑, 검정, 생략=빨강)이 주석 색으로 남는다', async () => {
  const src = await makePdf(1);
  const items = ['red', 'blue', 'black', undefined].map((color, i) => ({ type: 'underline', page: 0, rect: [40, 30 + i * 30, 200, 50 + i * 30], color }));
  const d = await PDFDocument.load(await applyEdits(src, items, { fontBytes: new Uint8Array(0) }));
  const annots = d.getPage(0).node.Annots();
  const cs = [];
  for (let i = 0; i < annots.size(); i++) cs.push(annots.lookup(i, PDFDict).lookup(PDFName.of('C'), PDFArray).asArray().map((n) => Number(n.toString())));
  assert.deepEqual(cs, [UL_COLORS.red, UL_COLORS.blue, UL_COLORS.black, UL_COLORS.red]);
});
