// 56단계: 엑셀 표를 읽고 다시 쓴다
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { ExcelJS, excelToSnapshot, parseThemeColors, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';
import { filtersToSnapshot, filterXml, readFilters, planTables, readTables, tableRefs, tablesToSnapshot, themeStyle } from '../src/xlsx/univer/tables.js';

const COLS = [{ name: '품목', values: ['가', '다'], meta: {} }, { name: '수 "&" <b>', values: null, meta: {} }, { name: '금액', values: null, meta: { fn: 'sum', calc: '판매표[[#This Row],[수 "&" <b>]]*2' } }];
const TABLE = { sheet: '표', name: '판매표', style: 'TableStyleMedium4', range: { startRow: 2, startColumn: 1, endRow: 5, endColumn: 3 }, columns: COLS, meta: { totals: true, filter: 'on', opts: { showFirstColumn: 0, showLastColumn: 1, showRowStripes: 1, showColumnStripes: 0 } } };
function start() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('표');
  ws.getRow(3).values = [null, '품목', '수 "&" <b>', '금액'];
  ['가', '나', '다'].forEach((v, i) => { ws.getRow(4 + i).values = [null, v, i, { formula: '판매표[[#This Row],[수 "&" <b>]]*2', result: i * 2 }]; });
  ws.getRow(7).values = [null, '요약', null, { formula: 'SUBTOTAL(109,판매표[금액])', result: 6 }];
  ws.getRow(5).hidden = true; ws.getRow(5).height = 15;
  const { snapshot } = excelToSnapshot(wb);
  tablesToSnapshot(snapshot, [TABLE], () => snapshot.sheetOrder[0], parseThemeColors(null));
  return { snapshot, sid: snapshot.sheetOrder[0], data: () => JSON.parse(snapshot.resources.find((r) => r.name === 'SHEET_TABLE_PLUGIN').data) };
}
test('표의 범위, 열, 거르기, 합계 행, 모양이 저장해도 남는다', async () => {
  const { snapshot, sid, data } = start();
  assert.ok(!(snapshot.sheets[sid].rowData[4] || {}).hd); // 거르기가 다시 숨긴다
  const d = data(); d[sid].tableFilteredOutRows = [4];
  snapshot.resources.find((r) => r.name === 'SHEET_TABLE_PLUGIN').data = JSON.stringify(d);
  const out = await snapshotToXlsxBytes(snapshot);
  const { tables, lost } = await readTables(out);
  assert.equal(lost, 0);
  // 60단계부터 읽을 때 원래 조건(keep)을, 화면에 띄울 때 견줄 값(view)을 덧붙인다
  const bare = (tb) => ({ ...tb, columns: tb.columns.map(({ keep, meta: { fx, view, ...meta }, ...c }) => ({ ...c, meta })) });
  assert.deepEqual(tables.map(bare), [bare(TABLE)]);
  const zip = await JSZip.loadAsync(out);
  const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
  assert.match(xml, /<row r="5"[^>]*hidden="1"/);
  assert.match(xml, /<tableParts count="1"><tablePart [^>]*\/><\/tableParts>(<extLst>|<\/worksheet>)/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(out);
  assert.equal(wb.worksheets[0].getCell('D4').formula, '판매표[[#This Row],[수 "&" <b>]]*2');
});
test('머리글을 고치면 열 이름과 수식이 따라가고, 빈 머리글과 같은 머리글은 이름을 받는다', async () => {
  const { snapshot, sid } = start();
  const row = snapshot.sheets[sid].cellData[2];
  row[1] = { v: '값', t: 1 }; row[2] = { v: 2026, t: 2 }; delete row[3];
  const { snap, list } = planTables(snapshot);
  assert.deepEqual(list[0].cols.map((c) => c.name), ['값', '2026', '금액']);
  assert.equal(snap.sheets[sid].cellData[2][2].v, '2026');
  assert.equal(snapshot.sheets[sid].cellData[2][2].v, 2026); // 원본은 그대로
  assert.equal(tableRefs('SUM(판매표[품목])', list), 'SUM(판매표[값])');
  row[2] = { v: '값', t: 1 };
  assert.deepEqual(planTables(snapshot).list[0].cols.map((c) => c.name), ['값', '값2', '금액']);
  assert.ok(!(await readTables(await snapshotToXlsxBytes(snapshot))).tables[0].columns[2].meta.calc);
});
test('표 주소: @ 표기, 여러 열, 없는 표와 열', () => {
  const list = [{ sid: 's', name: '표1', old: '표1', range: { startRow: 0, endRow: 3, startColumn: 0, endColumn: 1 }, cols: [{ name: 'a', old: 'a' }, { name: 'b#', old: 'b#' }] }];
  const f = (x) => tableRefs(x, list, 's', 1, 1);
  assert.equal(f('표1[@a]*[@a]'), '표1[[#This Row],[a]]*표1[[#This Row],[a]]');
  assert.equal(f("표1[[#Headers],[a]:[b'#]]"), "표1[[#Headers],[a]:[b'#]]");
  assert.equal(f('표1[#All]'), '표1[#All]');
  assert.equal(f('SUM(없음[a])+표1[없음]&"[x]"'), 'SUM(#REF!)+#REF!&"[x]"');
  assert.equal(f("[1]Sheet1!A1+'a[b]'!A1"), "[1]Sheet1!A1+'a[b]'!A1");
});
test('엑셀이 받지 않는 표는 쓰지 않고, 이름은 고쳐 쓴다', () => {
  const { snapshot, sid, data } = start();
  const set = (fn) => { const d = data(); fn(d[sid].tables); snapshot.resources.find((r) => r.name === 'SHEET_TABLE_PLUGIN').data = JSON.stringify(d); };
  set((t) => { t[0].name = 'A1'; t.push({ ...t[0], id: 'x' }); });
  assert.deepEqual(planTables(snapshot).list.map((t) => t.name), ['_A1']);
  snapshot.sheets[sid].mergeData = [{ startRow: 4, endRow: 4, startColumn: 1, endColumn: 2 }];
  assert.equal(planTables(snapshot).list.length, 0);
});
test('거르기 조건과 모양 색', () => {
  const c = (conditionType, compareType, expectedValue) => filterXml({ filterType: 'condition', filterInfo: { conditionType, compareType, expectedValue } });
  assert.equal(c('string', 'contains', 'a&b'), '<customFilters><customFilter val="*a&amp;b*"/></customFilters>');
  assert.equal(c('number', 'between', [9, 1]), '<customFilters and="1"><customFilter operator="greaterThanOrEqual" val="1"/><customFilter operator="lessThanOrEqual" val="9"/></customFilters>');
  assert.equal(c('date', 'today'), '');
  const s = themeStyle('TableStyleMedium2', 1, parseThemeColors(null));
  assert.match(s.headerRowStyle.bg.rgb, /^#[0-9A-F]{6}$/i);
  assert.match(s.firstRowStyle.bg.rgb, /^#[0-9A-F]{6}$/);
  assert.ok(s.firstRowStyle && s.name.startsWith('table'));
});
test('시트 자동 필터의 조건과 숨은 줄이 남는다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('가');
  [['이름', '수'], ['ㄱ', 1], ['ㄴ', 2], ['ㄷ', 3]].forEach((r) => ws.addRow(r));
  ws.autoFilter = 'A1:B4';
  const { snapshot } = excelToSnapshot(wb);
  const sid = snapshot.sheetOrder[0];
  const res = snapshot.resources.find((r) => r.name === 'SHEET_FILTER_PLUGIN');
  const cols = [{ colId: 0, filters: { blank: true, filters: ['ㄱ', 'a"&b'] } }, { colId: 1, customFilters: { and: 1, customFilters: [{ val: 1, operator: 'greaterThanOrEqual' }, { val: '*x*' }] } }];
  res.data = JSON.stringify({ [sid]: { ...JSON.parse(res.data)[sid], filterColumns: cols, cachedFilteredOut: [2, 3] } });
  const out = await snapshotToXlsxBytes(snapshot);
  const { found, lost } = await readFilters(out);
  assert.equal(lost, 0);
  assert.deepEqual(found.get('가'), cols);
  const again = new ExcelJS.Workbook();
  await again.xlsx.load(out);
  const snap2 = excelToSnapshot(again).snapshot;
  assert.equal(snap2.sheets[sid].rowData[2].hd, 1);
  filtersToSnapshot(snap2, found, () => sid);
  assert.deepEqual(JSON.parse(snap2.resources.find((r) => r.name === 'SHEET_FILTER_PLUGIN').data)[sid].cachedFilteredOut, [2, 3]);
  assert.ok(!snap2.sheets[sid].rowData[2].hd);
});
