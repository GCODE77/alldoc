import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { stripRhwpExtras } from '../src/hwp/hwpzip.js';

async function make(names) {
  const z = new JSZip();
  z.file('mimetype', 'application/hwp+zip', { compression: 'STORE' });
  for (const n of names) z.file(n, '<a/>');
  return z.generateAsync({ type: 'uint8array' });
}
const list = async (b) => Object.keys((await JSZip.loadAsync(b)).files);

test('rhwp 가 덧붙인 항목만 빼고 나머지는 그대로', async () => {
  const orig = await make(['Contents/section0.xml']);
  const saved = await make(['Contents/section0.xml', 'META-INF/rhwp-byte-alpha']);
  const out = await stripRhwpExtras(saved, orig);
  assert.deepEqual((await list(out)).sort(), (await list(orig)).sort());
  assert.equal(await (await JSZip.loadAsync(out)).file('mimetype').async('string'), 'application/hwp+zip');
});
test('원본에 이미 있던 항목은 지우지 않는다', async () => {
  const orig = await make(['META-INF/rhwp-byte-alpha']);
  const saved = await make(['META-INF/rhwp-byte-alpha']);
  assert.equal(await stripRhwpExtras(saved, orig), saved);
});
