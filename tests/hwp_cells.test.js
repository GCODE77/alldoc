import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import init, { HwpDocument } from '@rhwp/core';
import { cleanStyle } from '../src/common/sanitize.js';

globalThis.measureTextWidth = (f, t) => t.length * 7;
await init({ module_or_path: fs.readFileSync('node_modules/@rhwp/core/rhwp_bg.wasm') });
const bytes = () => new Uint8Array(fs.readFileSync('samples/hwpx/synth_table.hwpx'));
const tblOf = (d) => JSON.parse(d.getControls()).filter((c) => String(c.ctrlId).trim() === 'tbl');
const cellText = (d, c, i) => { const l = d.getCellParagraphLength(0, c.para, c.controlIndex, i, 0); return l ? d.getTextInCell(0, c.para, c.controlIndex, i, 0, 0, l) : ''; };

test('합성 HWPX: 표 칸 수정, 굵게, 저장 후 재열기', () => {
  const d = new HwpDocument(bytes());
  const [c] = tblOf(d);
  assert.deepEqual(JSON.parse(d.getTableDimensions(0, c.para, c.controlIndex)), { rowCount: 2, colCount: 3, cellCount: 6 });
  const before = [0, 1, 2, 3, 4, 5].map((i) => cellText(d, c, i));
  d.insertTextInCell(0, c.para, c.controlIndex, 4, 0, before[4].length, '!');
  d.applyCharFormatInCell(0, c.para, c.controlIndex, 4, 0, 0, before[4].length + 1, JSON.stringify({ bold: true }));
  const d2 = new HwpDocument(d.exportHwpx());
  const [c2] = tblOf(d2);
  assert.deepEqual(JSON.parse(d2.getTableDimensions(0, c2.para, c2.controlIndex)), { rowCount: 2, colCount: 3, cellCount: 6 });
  const after = [0, 1, 2, 3, 4, 5].map((i) => cellText(d2, c2, i));
  after.forEach((t, i) => assert.equal(t, i === 4 ? before[i] + '!' : before[i]));
  assert.equal(JSON.parse(d2.getCellCharPropertiesAt(0, c2.para, c2.controlIndex, 4, 0, 0)).bold, true);
  assert.equal(JSON.parse(d2.getCellCharPropertiesAt(0, c2.para, c2.controlIndex, 3, 0, 0)).bold, false);
});

test('불량 입력: 없는 칸 번호는 예외, 문서는 그대로', () => {
  const d = new HwpDocument(bytes());
  const [c] = tblOf(d);
  assert.throws(() => d.insertTextInCell(0, c.para, c.controlIndex, 99, 0, 0, 'x'));
  assert.equal(cellText(d, c, 0), 'cell A1');
});

test('흐름 보기 HTML: rhwp 표 내보내기에 행 2, 칸 6, script 없음', () => {
  const d = new HwpDocument(bytes());
  const [c] = tblOf(d);
  const h = d.exportControlHtml(0, c.para, '[]', c.controlIndex);
  assert.equal((h.match(/<tr[ >]/g) || []).length, 2);
  assert.equal((h.match(/<td[ >]/g) || []).length, 6);
  assert.ok(!/<script/i.test(h));
});

test('sanitize style 허용목록', () => {
  assert.equal(cleanStyle('font-weight:bold;color:red;background:url(x);text-align:center'), 'font-weight:bold;text-align:center');
  assert.equal(cleanStyle('text-decoration:underline; position:fixed'), 'text-decoration:underline');
});

