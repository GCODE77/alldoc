// 57단계: 서식 복사(한글, PPT)와 저장하지 못하는 표·필터 알림
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import init, { HwpDocument } from '@rhwp/core';
import { sample } from './helpers.js';
import { charJson, paintProps } from '../src/hwp/hwptext.js';
import { openDeck } from '../src/pptx/deck.js';
import { addShape, addTextBox, copyLook, pasteLook, setFill, setLine, topShapes } from '../src/pptx/shapes.js';
import { frag } from '../src/pptx/text.js';
import { serializeXml } from '../src/mindmap/xmlmini.js';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { dropFalseFlags } from '../src/xlsx/univer/colwidth.js';
import { planTables, readTables } from '../src/xlsx/univer/tables.js';

globalThis.measureTextWidth = (f, s) => s.length * 7;
await init({ module_or_path: fs.readFileSync('node_modules/@rhwp/core/rhwp_bg.wasm') });
const J = (s) => JSON.parse(s);
test('한글 모양 복사: 글자와 문단 모양이 저장 뒤에도 같다', () => {
  const d = new HwpDocument(new Uint8Array(fs.readFileSync('samples/hwpx/synth_table.hwpx')));
  const n = d.getParagraphLength(0, 0);
  d.splitParagraph(0, 0, Math.floor(n / 2));
  const [a, b] = [d.getParagraphLength(0, 0), d.getParagraphLength(0, 1)];
  d.applyCharFormat(0, 0, 0, a, JSON.stringify({ fontIds: ['맑은 고딕', '굴림', '바탕', '바탕', '바탕', '바탕', '바탕'].map((f, i) => d.findOrCreateFontIdForLang(i, f)), fontSize: 1700, textColor: '#ff0000', shadeColor: '#ffff00', underline: true, bold: true }));
  d.applyParaFormat(0, 0, JSON.stringify({ alignment: 'center', lineSpacing: 200, marginLeft: 2000, indent: 1000, spacingBefore: 300 }));
  const read = (x, p) => paintProps(J(x.getCharPropertiesAt(0, p, 0)), J(x.getParaPropertiesAt(0, p)));
  const src = read(d, 0);
  assert.notDeepEqual({ ...read(d, 1).char, underline: false }, src.char);
  d.applyCharFormat(0, 1, 0, b, charJson(d, src.char));
  d.applyParaFormat(0, 1, JSON.stringify(src.para));
  assert.deepEqual(read(d, 1), src);
  for (const bytes of [d.exportHwpx(), d.exportHwp()]) assert.deepEqual(read(new HwpDocument(bytes), 1), src);
});
test('한글 모양 복사: 음영이 없던 글자에 흰 음영을 만들지 않는다', () => {
  const d = new HwpDocument(new Uint8Array(fs.readFileSync('samples/hwpx/synth_table.hwpx')));
  const c = paintProps(J(d.getCharPropertiesAt(0, 0, 0)), null).char;
  assert.equal(J(charJson(d, c, false)).shadeColor, undefined);
  assert.equal(J(charJson(d, c, true)).shadeColor, '#ffffff');
  assert.equal(J(charJson(d, { ...c, shadeColor: '#ffff00' }, false)).shadeColor, '#ffff00');
});
test('색, 순위, 날짜로 거른 표가 든 엑셀도 열린다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('가');
  ws.addTable({ name: 'T1', ref: 'A1', headerRow: true, columns: [{ name: '이름', filterButton: true }, { name: '값', filterButton: true }], rows: [['a', 1], ['b', 2]] });
  const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer());
  const path = 'xl/tables/table1.xml';
  const xml = await zip.file(path).async('string');
  for (const cond of ['<colorFilter dxfId="0"/>', '<top10 val="1"/>', '<dynamicFilter type="thisMonth"/>', '<iconFilter iconSet="3Arrows"/>', '<filters><dateGroupItem year="2025" dateTimeGrouping="year"/></filters>']) {
    zip.file(path, xml.replace(/<autoFilter[\s\S]*<\/autoFilter>/, `<autoFilter ref="A1:B3"><filterColumn colId="0">${cond}</filterColumn></autoFilter>`));
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    if (!cond.includes('dateGroup')) await assert.rejects(new ExcelJS.Workbook().xlsx.load(bytes), cond);
    const w = new ExcelJS.Workbook();
    await w.xlsx.load(await dropFalseFlags(bytes));
    assert.equal(w.getWorksheet('가').getCell('A2').value, 'a');
    const tb = await readTables(bytes);
    assert.equal(tb.tables.length, 1);
    // 58단계: 색을 찾지 못한 것만 옮기지 못하고, 나머지는 조건 그대로 들고 있다가 저장할 때 적는다
    const lose = cond.includes('dxfId');
    assert.equal(tb.rules, lose ? 1 : 0, cond);
    assert.equal(tb.tables[0].columns[0].meta.fx, lose ? undefined : cond);
  }
});
test('PPT 서식 복사: 채우기와 윤곽선이 옮겨지고 자리와 글은 그대로다', async () => {
  const deck = await openDeck(sample('pptx/text_only.pptx').bytes);
  const part = deck.slide(0).part;
  addShape(deck, part, 'rect'); addShape(deck, part, 'ellipse'); addTextBox(deck, part, '글');
  const [a, b, c] = topShapes(part).slice(-3);
  setFill(a, '#112233'); setLine(a, { color: '#445566', widthPt: 3, dash: 'dash' });
  const xml = (e) => serializeXml({ prolog: '', root: e, epilog: '' });
  a.children.splice(2, 0, frag('<p:style xmlns:p="x"><a:lnRef idx="1"/></p:style>'));
  const look = copyLook(a);
  setFill(a, '#ffffff'); // 복사한 뒤 원본을 바꿔도 영향이 없다
  assert.ok(pasteLook(b, look) && pasteLook(c, look));
  for (const e of [b, c]) { assert.match(xml(e), /112233/); assert.match(xml(e), /<a:ln w="38100">.*445566.*prstDash val="dash"/); assert.doesNotMatch(xml(e), /FFFFFF/); }
  assert.match(xml(b), /prst="ellipse"/);
  assert.match(xml(c), /글/);
  assert.match(xml(c), /<\/p:spPr><p:style>[\s\S]*<\/p:style><p:txBody>/);
  await openDeck(await deck.save());
});
test('저장에 담지 못하는 표와 필터 조건 수를 센다', () => {
  const table = (o) => ({ id: 'a', name: '표', range: { startRow: 0, endRow: 3, startColumn: 0, endColumn: 1 }, columns: [], filters: { tableColumnFilterList: [{ filterType: 'condition', filterInfo: { conditionType: 'date', compareType: 'today' } }, { filterType: 'manual', values: ['x'] }] }, ...o });
  const snap = (mergeData) => ({ sheets: { s: { cellData: {}, rowData: {}, mergeData } }, resources: [{ name: 'SHEET_TABLE_PLUGIN', data: JSON.stringify({ s: { tables: [table()] } }) }, { name: 'SHEET_FILTER_PLUGIN', data: JSON.stringify({ s: { ref: {}, filterColumns: [{ colId: 0, colorFilters: {} }, { colId: 1, filters: { filters: ['a'] } }] } }) }] });
  const a = planTables(snap([]));
  assert.deepEqual([a.list.length, a.dropped, a.rules], [1, 0, 2]);
  const b = planTables(snap([{ startRow: 1, endRow: 1, startColumn: 0, endColumn: 1 }]));
  assert.deepEqual([b.list.length, b.dropped, b.rules], [0, 1, 1]);
});
