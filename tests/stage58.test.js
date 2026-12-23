// 58단계: 색, 아이콘, 날짜, 순위로 거른 조건 보존
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { planTables, readFilters, readTables, writeFilters, writeTables } from '../src/xlsx/univer/tables.js';

const RED = '<dxf><fill><patternFill patternType="solid"><fgColor rgb="FFFF0000"/><bgColor rgb="FF000000"/></patternFill></fill></dxf>';
const OTHER = '<dxf><font><b/></font></dxf>';
async function book({ table, sheet, dxfs }) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('가');
  if (table) ws.addTable({ name: 'T1', ref: 'A1', headerRow: true, columns: [{ name: '이름', filterButton: true }, { name: '값', filterButton: true }], rows: [['a', 1], ['b', 2]] });
  else { ws.addRows([['이름', '값'], ['a', 1], ['b', 2]]); ws.autoFilter = 'A1:B3'; }
  const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer());
  const edit = async (p, f) => zip.file(p, f(await zip.file(p).async('string')));
  if (dxfs) await edit('xl/styles.xml', (x) => x.replace(/<dxfs\b[^>]*\/>/, '<dxfs count="' + dxfs.length + '">' + dxfs.join('') + '</dxfs>'));
  if (table) await edit('xl/tables/table1.xml', (x) => x.replace(/<autoFilter[\s\S]*<\/autoFilter>/, '<autoFilter ref="A1:B3">' + table + '</autoFilter>'));
  if (sheet) await edit('xl/worksheets/sheet1.xml', (x) => x.replace(/<autoFilter\b([^>]*)\/>/, '<autoFilter$1>' + sheet + '</autoFilter>'));
  return zip.generateAsync({ type: 'uint8array' });
}
const text = async (b, p) => (await JSZip.loadAsync(b)).file(p).async('string');
const col = (x, id = 0) => '<filterColumn colId="' + id + '">' + x + '</filterColumn>';
const sheetSnap = (f, hd = true) => ({ sheets: { s: { cellData: {}, rowData: hd ? { 1: { hd: 1 } } : {} } }, resources: [{ name: 'SHEET_FILTER_PLUGIN', data: JSON.stringify({ s: { ref: { startRow: 0, endRow: 2, startColumn: 0, endColumn: 1 }, ...f } }) }] });

test('표의 색 조건: 색 정보를 들고 있다가 새 번호로 적는다', async () => {
  const src = await book({ table: col('<colorFilter dxfId="1"/>') + col('<iconFilter iconSet="3Arrows" iconId="0"/>', 1), dxfs: [OTHER, RED] });
  const { tables: [tb], rules } = await readTables(src);
  assert.equal(rules, 0);
  assert.deepEqual([tb.columns[0].meta.dxf, tb.columns[1].meta.fx], [RED, '<iconFilter iconSet="3Arrows" iconId="0"/>']);
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('가').addRows([['이름', '값'], ['a', 1], ['b', 2]]);
  const list = [{ sid: 's', name: 'T1', old: 'T1', range: tb.range, cols: tb.columns.map((c) => ({ name: c.name, old: c.name, meta: c.meta })), meta: tb.meta, totals: false, styleId: '' }];
  const out = await writeTables(new Uint8Array(await wb.xlsx.writeBuffer()), list, () => '가', () => ({}));
  assert.match(await text(out, 'xl/tables/table1.xml'), /colId="0"><colorFilter dxfId="0"\/><\/filterColumn><filterColumn colId="1"><iconFilter/);
  assert.ok((await text(out, 'xl/styles.xml')).includes('<dxfs count="1">' + RED + '</dxfs>'));
});
test('시트 필터의 색과 순위 조건: 그대로 두고, 앱에서 새로 거르거나 줄을 모두 펴면 적지 않는다', async () => {
  const src = await book({ sheet: col('<colorFilter dxfId="0"/>') + col('<top10 val="1"/>', 1), dxfs: [RED] });
  const { found, lost, kept } = await readFilters(src);
  assert.deepEqual([found.size, lost, kept.get('가').length], [0, 0, 2]);
  const filters = { s: { cols: kept.get('가'), from: 0, to: 1 } };
  const base = await book({ dxfs: [OTHER] });
  const out = await writeFilters(base, sheetSnap({}), () => '가', filters);
  assert.match(await text(out, 'xl/worksheets/sheet1.xml'), /<autoFilter[^>]*><filterColumn colId="0"><colorFilter dxfId="1"\/><\/filterColumn><filterColumn colId="1"><top10 val="1"\/>/);
  assert.ok((await text(out, 'xl/styles.xml')).includes('<dxfs count="2">' + OTHER + RED + '</dxfs>'));
  assert.equal(await writeFilters(base, sheetSnap({}, false), () => '가', filters), base);
  const own = await writeFilters(base, sheetSnap({ filterColumns: [{ colId: 1, filters: { filters: ['2'] } }] }), () => '가', filters);
  assert.doesNotMatch(await text(own, 'xl/worksheets/sheet1.xml'), /colorFilter|top10/);
});
test('앱에서 건 색 필터: 색 하나는 적고, 색 없음도 적고, 여러 색은 알린다', async () => {
  const one = sheetSnap({ filterColumns: [{ colId: 0, colorFilters: { cellFillColors: ['rgb(255, 0, 16)'] } }, { colId: 1, colorFilters: { cellTextColors: ['#00ff00'] } }] });
  const out = await writeFilters(await book({}), one, () => '가');
  assert.match(await text(out, 'xl/worksheets/sheet1.xml'), /dxfId="0"\/>.*dxfId="1" cellColor="0"\/>/);
  assert.match(await text(out, 'xl/styles.xml'), /<dxfs count="2">.*FFFF0010.*FF00FF00.*<\/dxfs>/);
  assert.equal(planTables(one).rules, 0);
  assert.equal(planTables(sheetSnap({ filterColumns: [{ colId: 0, colorFilters: { cellFillColors: ['#ff0000', '#00ff00'] } }, { colId: 1, colorFilters: { cellFillColors: [null] } }] })).rules, 1);
});
