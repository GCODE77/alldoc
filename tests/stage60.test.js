// 60단계: 배포 전 검토에서 찾은 표와 필터 오류
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { ExcelJS, excelToSnapshot, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';
import { filtersToSnapshot, planTables, readFilters, readTables, showKept, tablesToSnapshot } from '../src/xlsx/univer/tables.js';

const colors = Array(12).fill('#4472C4');
const res = (s, n) => JSON.parse(s.resources.find((r) => r.name === n).data);
const setRes = (s, n, d) => { s.resources.find((r) => r.name === n).data = JSON.stringify(d); };
const part = async (b, p) => (await JSZip.loadAsync(b)).file(p).async('string');
const SHEET = 'xl/worksheets/sheet1.xml';
const TABLE = 'xl/tables/table1.xml';
// 시트 필터가 든 파일을 앱이 여는 순서대로 연다
async function open(at, fx, rows, hidden) {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('S');
  rows.forEach((r, i) => r.forEach((v, j) => { ws.getCell(i + 1, at + j).value = v; }));
  const L = (c) => String.fromCharCode(64 + c);
  ws.autoFilter = L(at) + '1:' + L(at + rows[0].length - 1) + rows.length;
  for (const h of hidden) ws.getRow(h).hidden = true;
  const z = await JSZip.loadAsync(await wb.xlsx.writeBuffer());
  z.file(SHEET, (await z.file(SHEET).async('string')).replace(/<autoFilter\b([^>]*?)\/>/, '<autoFilter$1>' + fx + '</autoFilter>'));
  const bytes = await z.generateAsync({ type: 'uint8array' });
  const ex = new ExcelJS.Workbook(); await ex.xlsx.load(bytes);
  const snap = excelToSnapshot(ex).snapshot; const sid = snap.sheetOrder[0];
  const ft = await readFilters(bytes); filtersToSnapshot(snap, ft.found, () => sid);
  const filters = {}; const ref = () => res(snap, 'SHEET_FILTER_PLUGIN')[sid].ref;
  for (const [, cols] of ft.kept) filters[sid] = { cols, from: ref().startColumn, to: ref().endColumn, view: showKept(snap, sid, cols, (p, v) => String(v)) };
  return { snap, sid, filters, now: () => res(snap, 'SHEET_FILTER_PLUGIN')[sid], set: (f) => setRes(snap, 'SHEET_FILTER_PLUGIN', { [sid]: { ...res(snap, 'SHEET_FILTER_PLUGIN')[sid], ...f } }), af: async () => (/<autoFilter[^>]*?(?:\/>|>[\s\S]*?<\/autoFilter>)/.exec(await part(await snapshotToXlsxBytes(snap, { filters }), SHEET)) || [])[0] };
}
const list = (id, ...v) => '<filterColumn colId="' + id + '"><filters>' + v.map((x) => '<filter val="' + x + '"/>').join('') + '</filters></filterColumn>';
const ROWS = [['h1', 'h2', 'h3'], ['a', 1, 'x'], ['b', 2, 'y'], ['a', 3, 'x']];

test('A열에서 시작하지 않는 필터: 열 번호를 시트 기준으로 바꿨다가 되돌린다', async () => {
  const o = await open(3, list(0, 'a'), ROWS, [3]);
  assert.deepEqual([o.now().filterColumns[0].colId, o.now().cachedFilteredOut], [2, [2]]);
  assert.match(await o.af(), /colId="0"/);
  o.set({ filterColumns: [{ colId: 4, filters: { filters: ['x'] } }, { colId: 2, filters: { filters: ['a'] } }] });
  assert.match(await o.af(), /colId="0".*colId="2"/);
  const q = await open(2, '<filterColumn colId="1"><customFilters><customFilter operator="lessThan" val="2"/></customFilters></filterColumn>', ROWS, [3, 4]);
  assert.equal(q.now().filterColumns[0].colId, 2);
  assert.match(await q.af(), /colId="1"/);
});
test('값 목록의 대소문자가 칸과 달라도 보이던 줄이 숨지 않고, 저장하면 원래 목록이 남는다', async () => {
  const o = await open(1, list(0, 'Apple'), [['n'], ['Apple'], ['apple'], ['pear']], [4]);
  assert.deepEqual([o.now().filterColumns[0].filters.filters, o.now().cachedFilteredOut], [['Apple', 'apple'], [3]]);
  assert.match(await o.af(), /<filters><filter val="Apple"\/><\/filters>/);
  const hand = await open(1, list(0, 'a'), [['n'], ['a'], ['a'], ['b']], [3, 4]); // 손으로 숨긴 줄
  assert.deepEqual([hand.now().filterColumns, hand.snap.sheets[hand.sid].rowData[2].hd], [[], 1]);
  assert.match(await hand.af(), /val="a"/);
});
test('지운 필터는 되살아나지 않고, 왼쪽에 열을 넣어도 조건이 남고, 못 쓰게 되면 알린다', async () => {
  const top = '<filterColumn colId="1"><top10 val="1"/></filterColumn>';
  const o = await open(1, top, ROWS, [2, 3]);
  assert.ok(o.filters[o.sid].view);
  o.set({ filterColumns: [], cachedFilteredOut: [] }); o.snap.sheets[o.sid].rowData[1] = { hd: 1 };
  assert.doesNotMatch(await o.af(), /top10/);
  const same = [['h1', 'h2'], ['a', 5], ['b', 5]];
  const p = await open(1, top, same, [3]);
  assert.equal(p.filters[p.sid].view, null);
  const ref = p.now().ref;
  p.set({ ref: { ...ref, startColumn: 1, endColumn: 2 } });
  assert.match(await p.af(), /colId="1"><top10/);
  assert.equal(planTables(p.snap, undefined, p.filters).rules, 0);
  p.set({ ref: { ...ref, endColumn: 2 } });
  assert.doesNotMatch(await p.af(), /top10/);
  assert.equal(planTables(p.snap, undefined, p.filters).rules, 1);
});
const tableSnap = (rows, tb, merge) => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('S'); ws.addRows(rows); if (merge) ws.mergeCells(merge);
  for (const h of tb.hidden || []) ws.getRow(h).hidden = true;
  const s = excelToSnapshot(wb).snapshot;
  tablesToSnapshot(s, [{ sheet: 'S', name: 'T1', style: 'TableStyleMedium2', range: { startRow: 0, endRow: 3, startColumn: 0, endColumn: 1 }, meta: { totals: false, filter: 'on', opts: {}, ...tb.meta }, columns: tb.columns }], () => s.sheetOrder[0], colors, (p, v) => String(v));
  return s;
};
const plainCol = (name, more) => ({ name, values: null, meta: {}, ...more });
test('표의 값 목록: 소수 끝자리가 다른 칸도 보이던 대로, 저장은 원래 목록으로', async () => {
  const keep = { fx: '<filters><filter val="0.3"/></filters>' };
  const s = tableSnap([['n', 'v'], ['a', 1], ['b', 0.1 + 0.2], ['c', 3]], { hidden: [2, 4], columns: [plainCol('n'), plainCol('v', { values: ['0.3'], keep })] });
  assert.ok(res(s, 'SHEET_TABLE_PLUGIN')[s.sheetOrder[0]].tables[0].filters.tableColumnFilterList[1].values.includes(0.1 + 0.2));
  assert.match(await part(await snapshotToXlsxBytes(s), TABLE), /<filters><filter val="0.3"\/><\/filters>/);
});
test('합계 줄에 병합이 있으면 합계 줄 없는 표로 저장한다', async () => {
  const s = tableSnap([['n', 'v'], ['a', 1], ['b', 2], ['c', 3], ['합계', null]], { meta: { totals: true }, columns: [plainCol('n'), plainCol('v')] }, 'A5:B5');
  assert.match(await part(await snapshotToXlsxBytes(s), TABLE), /ref="A1:B4" totalsRowShown="0"/);
});
test('줄바꿈이 든 머리글: 다시 열어 저장해도 이름과 자동 수식이 남는다', async () => {
  const s = tableSnap([['n', '금액\n(원)'], ['a', 1], ['b', 2], ['c', 3]], { columns: [plainCol('n'), plainCol('금액\n(원)', { meta: { calc: 'ROW()' } })] });
  const out = await snapshotToXlsxBytes(s);
  assert.match(await part(out, TABLE), /name="금액_x000a_\(원\)"/);
  const col = (await readTables(out)).tables[0].columns[1];
  assert.deepEqual([col.name, col.meta.calc], ['금액\n(원)', 'ROW()']);
});
test('칸을 가리키는 자동 수식은 표가 옮겨 가면 첫 줄의 수식을 따른다', async () => {
  const f = (n) => ({ formula: 'LEN(A' + n + ')', result: 1 });
  const s = tableSnap([['n', 'v'], ['a', f(2)], ['b', f(3)], ['c', f(4)]], { columns: [plainCol('n'), plainCol('v', { meta: { calc: 'LEN(A2)' } })] });
  const sid = s.sheetOrder[0]; const cd = s.sheets[sid].cellData;
  const row = (i) => ({ 0: cd[i][0], 1: { f: '=LEN(A' + (i + 6) + ')', v: 1, t: 2 } });
  s.sheets[sid].cellData = { 5: cd[0], 6: row(1), 7: row(2), 8: row(3) };
  const d = res(s, 'SHEET_TABLE_PLUGIN'); d[sid].tables[0].range = { startRow: 5, endRow: 8, startColumn: 0, endColumn: 1 }; setRes(s, 'SHEET_TABLE_PLUGIN', d);
  assert.match(await part(await snapshotToXlsxBytes(s), TABLE), /<calculatedColumnFormula>LEN\(A7\)</);
});
