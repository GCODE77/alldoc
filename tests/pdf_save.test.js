import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { applyEdits } from '../src/pdf/save.js';
import { verifyEdits } from './lib/verify_pdf.js';
import { makePng } from './lib/png.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fontBytes = new Uint8Array(readFileSync(path.join(root, 'src/assets/fonts/NanumGothic-Regular.ttf')));
const load = (n) => new Uint8Array(readFileSync(path.join(root, 'samples/pdf', n)));
// 서명 대용 PNG: 투명 배경에 검은 선
const sig = new Uint8Array(makePng(120, 40, (x, y) => (Math.abs(y - (20 + 10 * Math.sin(x / 8))) < 2 ? [0, 0, 0, 255] : [0, 0, 0, 0])));

// 샘플마다 편집 항목 4종 각 1건. 25쪽 샘플은 쪽을 나눠 넣는다.
function itemsFor(name) {
  const multi = name === 'pages25.pdf';
  const p = (n) => (multi ? n : 0);
  const land = name === 'landscape.pdf';
  const top = land ? 560 : 800;
  return [
    { type: 'text', page: p(0), x: 100, yTop: top - 100, size: 14, text: '한글 편집 텍스트 abc 123' },
    { type: 'highlight', page: p(1), rect: [100, top - 200, 300, top - 180] },
    { type: 'memo', page: p(2), x: 400, yTop: top - 300, text: '메모 내용 한글 memo' },
    { type: 'signature', page: p(3), x: 150, yTop: top - 400, width: 120, height: 40, png: sig },
  ];
}

const SAMPLES = ['ko_text.pdf', 'en_text.pdf', 'image_only.pdf', 'pages25.pdf', 'landscape.pdf'];
for (const name of SAMPLES) {
  test('PDF 4종 편집 저장 재열기 대조: ' + name, async () => {
    const orig = load(name);
    const items = itemsFor(name);
    const saved = await applyEdits(orig, items, { fontBytes });
    const r = await verifyEdits(pdfjs, orig, saved, items);
    const bad = r.checks.filter((c) => !c.ok);
    assert.equal(bad.length, 0, JSON.stringify(bad));
    assert.ok(r.checks.length >= 9);
  });
}

// 한글 글자 추출 일치와 저장 크기 증가량(임시 상한 파일당 5MB)
for (const name of ['ko_text.pdf', 'en_text.pdf', 'pages25.pdf']) {
  test('한글 텍스트 추출 일치와 크기 증가 5MB 이하: ' + name, async () => {
    const orig = load(name);
    const items = [{ type: 'text', page: 0, x: 80, yTop: 500, size: 16, text: '가나다라 한글 저장 확인' }];
    const saved = await applyEdits(orig, items, { fontBytes });
    const r = await verifyEdits(pdfjs, orig, saved, items);
    assert.equal(r.ok, true, JSON.stringify(r.checks));
    assert.ok(saved.length - orig.length < 5 * 1024 * 1024, 'increase ' + (saved.length - orig.length));
    console.log('  크기 증가 ' + name + ': ' + (saved.length - orig.length) + ' B');
  });
}

// 검증 독립성(규칙 5.4): 편집하지 않은 원본, 위치가 틀린 기대값, 내용이 틀린 기대값은 점검이 실패로 잡아야 한다.
test('불량 입력 1: 편집 없이 저장한 파일은 4종 편집 기대와 불일치해야 한다', async () => {
  const orig = load('ko_text.pdf');
  const r = await verifyEdits(pdfjs, orig, orig, itemsFor('ko_text.pdf'));
  assert.equal(r.ok, false);
});
test('불량 입력 2: 위치를 100pt 어긋나게 기록하면 위치 점검이 실패해야 한다', async () => {
  const orig = load('ko_text.pdf');
  const items = itemsFor('ko_text.pdf');
  const saved = await applyEdits(orig, items, { fontBytes });
  const wrong = items.map((i) => (i.type === 'highlight' ? { ...i, rect: i.rect.map((v) => v + 100) } : i.type === 'signature' ? { ...i, x: i.x + 100 } : { ...i, x: (i.x || 0) + 100 }));
  const r = await verifyEdits(pdfjs, orig, saved, wrong);
  assert.equal(r.checks.filter((c) => !c.ok && /위치/.test(c.name)).length >= 4, true);
});
test('불량 입력 3: 글자 내용이 틀리면 내용 점검이 실패해야 한다', async () => {
  const orig = load('ko_text.pdf');
  const items = itemsFor('ko_text.pdf');
  const saved = await applyEdits(orig, items, { fontBytes });
  const wrong = items.map((i) => (i.type === 'text' || i.type === 'memo' ? { ...i, text: i.text + ' 다름' } : i));
  const r = await verifyEdits(pdfjs, orig, saved, wrong);
  assert.equal(r.checks.filter((c) => !c.ok && /내용/.test(c.name)).length >= 2, true);
});
