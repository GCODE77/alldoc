import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument } from 'pdf-lib';
import { extractAll } from './lib/verify_pdf.js';
import { buildPdf, identityList, parseRanges, rotateItems, deleteItems, moveItems, sliceRange, isIdentity } from '../src/pdf/pages.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (n) => new Uint8Array(readFileSync(path.join(root, 'samples/pdf', n)));
const textsOf = async (bytes) => (await extractAll(pdfjs, bytes)).pages.map((p) => p.strs.map((s) => s.str).join('|'));

test('병합: 두 PDF 를 이어 붙이면 쪽 수 합과 쪽별 글자가 같다', async () => {
  const a = load('en_text.pdf');
  const b = load('pages25.pdf');
  const ta = await textsOf(a);
  const tb = await textsOf(b);
  const out = await buildPdf([a, b], [...identityList(0, ta.length), ...identityList(1, tb.length)]);
  const to = await textsOf(out);
  assert.equal(to.length, ta.length + tb.length);
  assert.deepEqual(to, [...ta, ...tb]);
});

test('순서 바꾸기: 25쪽을 거꾸로 하면 쪽별 글자가 뒤집힌다', async () => {
  const a = load('pages25.pdf');
  const t = await textsOf(a);
  const list = identityList(0, t.length).reverse();
  const to = await textsOf(await buildPdf([a], list));
  assert.deepEqual(to, t.slice().reverse());
});

test('삭제와 추출과 분할 범위', async () => {
  const a = load('pages25.pdf');
  const t = await textsOf(a);
  const list = identityList(0, 25);
  const del = deleteItems(list, new Set([0, 24]));
  assert.equal(del.length, 23);
  assert.deepEqual(await textsOf(await buildPdf([a], del)), t.slice(1, 24));
  assert.equal(deleteItems(identityList(0, 2), new Set([0, 1])), null, '모든 쪽 삭제 불가');
  const r = parseRanges('1-3, 5, 25', 25);
  assert.deepEqual(r.ranges, [[1, 3], [5, 5], [25, 25]]);
  const parts = [];
  for (const rg of r.ranges) parts.push(await textsOf(await buildPdf([a], sliceRange(list, rg))));
  assert.deepEqual(parts, [t.slice(0, 3), [t[4]], [t[24]]]);
});

test('회전: 선택 쪽만 90도, 원래 회전이 있으면 더한다', async () => {
  const a = load('landscape.pdf');
  const list = rotateItems(identityList(0, 1), new Set([0]), 90);
  const out = await PDFDocument.load(await buildPdf([a], list));
  const orig = (await PDFDocument.load(a)).getPage(0).getRotation().angle;
  assert.equal(out.getPage(0).getRotation().angle, (orig + 90) % 360);
  const back = rotateItems(rotateItems(list, new Set([0]), -90), new Set([0]), -90);
  assert.equal(back[0].rot, 270);
});

test('이동: 위로 아래로, 끝에서는 그대로', () => {
  const l = identityList(0, 4);
  const up = moveItems(l, new Set([2]), -1);
  assert.deepEqual(up.list.map((p) => p.idx), [0, 2, 1, 3]);
  assert.deepEqual([...up.picked], [1]);
  const top = moveItems(l, new Set([0]), -1);
  assert.deepEqual(top.list.map((p) => p.idx), [0, 1, 2, 3]);
  const down = moveItems(l, new Set([1, 2]), 1);
  assert.deepEqual(down.list.map((p) => p.idx), [0, 3, 1, 2]);
  assert.ok(isIdentity(l, 4) && !isIdentity(up.list, 4));
});

test('범위 입력 오류는 사용자 문구로 거절', () => {
  for (const s of ['', 'a', '0', '30', '3-1', '1-']) assert.equal(parseRanges(s, 25).ok, false, s);
  assert.match(parseRanges('30', 25).message, /1부터 25/);
});

test('결과 PDF 는 pdf.js 로 다시 열린다(25쪽 전체 복사 크기 확인)', async () => {
  const a = load('pages25.pdf');
  const out = await buildPdf([a], identityList(0, 25));
  assert.equal((await extractAll(pdfjs, out)).numPages, 25);
});

test('크기: 25쪽 전체 복사와 2쪽 추출이 원본보다 크게 불어나지 않는다', async () => {
  const a = load('pages25.pdf');
  const full = await buildPdf([a], identityList(0, 25));
  assert.ok(full.length < a.length * 1.2, '전체 ' + full.length + ' / 원본 ' + a.length);
  const two = await buildPdf([a], identityList(0, 2));
  assert.ok(two.length < a.length * 1.2, '2쪽 ' + two.length);
});
