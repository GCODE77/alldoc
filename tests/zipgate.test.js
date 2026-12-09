import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { assertZipSafe, ZIP_LIMITS } from '../src/common/zipgate.js';
import { sample } from './helpers.js';

const gen = (z) => z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });

test('정상 xlsx, pptx, docx 는 통과', async () => {
  for (const rel of ['xlsx/formulas.xlsx', 'pptx/text_only.pptx', 'docx/ko_text.docx', 'docx/image.docx']) {
    const r = await assertZipSafe(sample(rel).bytes);
    assert.ok(r.parts > 0 && r.total > 0);
  }
});
test('항목 수 한도 초과 거절', async () => {
  const z = new JSZip();
  for (let i = 0; i < 20; i++) z.file('a' + i, 'x');
  await assert.rejects(assertZipSafe(await gen(z), { ...ZIP_LIMITS, maxParts: 10 }), /zip rejected: 20개/);
});
test('항목 크기와 합계 한도 거절', async () => {
  const z = new JSZip();
  z.file('big', 'a'.repeat(5000));
  const b = await gen(z);
  await assert.rejects(assertZipSafe(b, { ...ZIP_LIMITS, maxPartBytes: 1000 }), /zip rejected/);
  await assert.rejects(assertZipSafe(b, { ...ZIP_LIMITS, maxTotalBytes: 1000 }), /zip rejected/);
});
test('압축비 한도 거절(큰 항목)', async () => {
  const z = new JSZip();
  z.file('zeros', Buffer.alloc(8 * 1024 * 1024));
  await assert.rejects(assertZipSafe(await gen(z), { ...ZIP_LIMITS, maxRatio: 50 }), /압축비/);
});
test('거짓 선언(선언 크기를 줄여 씀)은 실제로 풀다가 거절', async () => {
  const z = new JSZip();
  z.file('lie', Buffer.alloc(2 * 1024 * 1024));
  const buf = Buffer.from(await gen(z));
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.length);
  const real = 2 * 1024 * 1024;
  for (let i = 0; i < buf.length - 30; i++) {
    if (dv.getUint32(i, true) === 0x02014b50 && dv.getUint32(i + 24, true) === real) dv.setUint32(i + 24, 1000, true);
    if (dv.getUint32(i, true) === 0x04034b50 && dv.getUint32(i + 22, true) === real) dv.setUint32(i + 22, 1000, true);
  }
  await assert.rejects(assertZipSafe(new Uint8Array(buf)), /거짓 선언/);
});
test('zip 이 아니거나 잘린 파일은 구조 오류', async () => {
  await assert.rejects(assertZipSafe(new Uint8Array([1, 2, 3, 4, 5])), /zip:/);
  const good = sample('xlsx/formulas.xlsx').bytes;
  await assert.rejects(assertZipSafe(good.subarray(0, good.length - 100)), /zip/);
});
test('기본 한도 값 고정', () => {
  assert.deepEqual(ZIP_LIMITS, { maxParts: 3000, maxPartBytes: 134217728, maxTotalBytes: 419430400, maxRatio: 300 });
});
