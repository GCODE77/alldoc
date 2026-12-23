// 59단계: 엑셀에 걸려 있던 색, 날짜, 순위 필터를 화면에도 보여 준다
import test from 'node:test';
import assert from 'node:assert/strict';
import { showKept, tablesToSnapshot, planTables, writeFilters } from '../src/xlsx/univer/tables.js';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';

const fmt = (p, v, lang) => lang + ':' + v;
const snapOf = (cells, hidden) => ({
  styles: { red: { bg: { rgb: '#FF0000' } }, day: { n: { pattern: 'yyyy-mm-dd' } } },
  sheets: { s: { cellData: Object.fromEntries([['이름', '값'], ...cells].map((r, i) => [i, Object.fromEntries(r.map((c, k) => [k, c && typeof c === 'object' ? c : { v: c }]))])), rowData: Object.fromEntries(hidden.map((r) => [r, { hd: 1 }])) } },
  resources: [{ name: 'SHEET_FILTER_PLUGIN', data: JSON.stringify({ s: { ref: { startRow: 0, endRow: cells.length, startColumn: 0, endColumn: 1 } } }) }],
});
const filter = (snap) => JSON.parse(snap.resources[0].data).s;
const rule = (colId, fx) => ({ colId, rule: { fx } });

test('색 조건은 색으로, 순위와 날짜는 남은 값 목록으로 보여 준다', () => {
  const a = snapOf([[{ v: 'a', s: 'red' }, 1], ['b', 2], [{ v: 'c', s: 'red' }, 3]], [2]);
  assert.deepEqual(showKept(a, 's', [rule(0, '<colorFilter dxfId="0"/>')], fmt), [{ colId: 0, colorFilters: { cellFillColors: ['rgb(255,0,0)'] } }]);
  assert.deepEqual([filter(a).cachedFilteredOut, a.sheets.s.rowData[2].hd], [[2], 0]);
  const b = snapOf([['a', { v: 46000, s: 'day' }], ['b', { v: 46100, s: 'day' }]], [1]);
  assert.deepEqual(showKept(b, 's', [rule(1, '<filters><dateGroupItem year="2026"/></filters>')], fmt), [{ colId: 1, filters: { filters: ['ko:46100', 'en:46100'] } }]);
});
test('채우기 없음 조건도 보여 준다', () => {
  assert.deepEqual(showKept(snapOf([[{ v: 'a', s: 'red' }, 1], ['b', 2]], [1]), 's', [rule(0, '<colorFilter dxfId="0"/>')], fmt), [{ colId: 0, colorFilters: { cellFillColors: [null] } }]);
});
test('다시 걸렀을 때 숨은 줄이 달라질 조건은 보여 주지 않고 줄만 숨긴 채 둔다', () => {
  const same = snapOf([['a', 5], ['b', 5]], [2]);
  assert.equal(showKept(same, 's', [rule(1, '<top10 val="1"/>')], fmt), null);
  assert.equal(same.sheets.s.rowData[2].hd, 1);
  assert.equal(showKept(snapOf([['a', { v: 9, f: '=1+8' }], ['b', 5]], [2]), 's', [rule(1, '<top10 val="1"/>')], fmt), null);
});
test('보여 준 조건을 바꾸지 않았으면 원래 조건으로, 바꾸면 새 조건으로 저장한다', async () => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('가'); ws.addRows([['이름', '값'], ['a', 9], ['b', 5]]); ws.autoFilter = 'A1:B3';
  const base = new Uint8Array(await wb.xlsx.writeBuffer());
  const snap = snapOf([['a', 9], ['b', 5]], [2]);
  const cols = [rule(1, '<top10 val="1"/>')];
  const view = showKept(snap, 's', cols, fmt);
  const kept = { s: { cols, from: 0, to: 1, view } };
  const save = async () => (await JSZip.loadAsync(await writeFilters(base, planTables(snap).snap, () => '가', kept))).file('xl/worksheets/sheet1.xml').async('string');
  assert.match(await save(), /<filterColumn colId="1"><top10 val="1"\/>/);
  const d = JSON.parse(snap.resources[0].data); d.s.filterColumns = [{ filters: { filters: ['5'] }, colId: 1 }]; snap.resources[0].data = JSON.stringify(d);
  assert.match(await save(), /<filter val="5"\/>/);
});
test('표의 순위 조건도 값 목록으로 보여 준다', () => {
  const snap = snapOf([['a', 9], ['b', 5]], [2]);
  tablesToSnapshot(snap, [{ sheet: '가', name: 'T', style: '', range: { startRow: 0, endRow: 2, startColumn: 0, endColumn: 1 }, meta: { opts: {} }, columns: [{ name: '이름', values: null, meta: {} }, { name: '값', values: null, meta: { fx: '<top10 val="1"/>' } }] }], () => 's', Array(12).fill('#4472C4'), fmt);
  const tb = JSON.parse(snap.resources[1].data).s.tables[0];
  assert.deepEqual(tb.filters.tableColumnFilterList, [null, { filterType: 'manual', values: [9], isAllSelected: false }]);
  assert.equal(tb.columns[1].meta.view, '[9]');
  assert.equal(snap.sheets.s.rowData[2].hd, 0);
});
test('표의 값 목록 조건: 서식 없는 수는 수로, 글자는 글자로 넣는다', () => {
  const snap = snapOf([['9', 9], ['b', 5]], [2]);
  tablesToSnapshot(snap, [{ sheet: '가', name: 'T', style: '', range: { startRow: 0, endRow: 2, startColumn: 0, endColumn: 1 }, meta: { opts: {} }, columns: [{ name: '이름', values: ['9'], meta: {} }, { name: '값', values: ['9'], meta: {} }] }], () => 's', Array(12).fill('#4472C4'), fmt);
  assert.deepEqual(JSON.parse(snap.resources[1].data).s.tables[0].filters.tableColumnFilterList.map((f) => f.values), [['9'], [9]]);
});
