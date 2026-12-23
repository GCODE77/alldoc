// 51단계: 머리글과 바닥글 읽기, 쪽 나누기(계산). 전송 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { ExcelJS, excelToSnapshot, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';
import { dropFalseFlags } from '../src/xlsx/univer/colwidth.js';
import { headFoot, pageRows, printPlan } from '../src/xlsx/printsheet.js';

test('머리글 코드를 자리별 글과 쪽 번호로 푼다', () => {
  const now = new Date(2026, 11, 3, 9, 5);
  const p = headFoot('&L&"맑은 고딕,굵게"&12&A&C&K01+000A&&B &D&R&P / &N쪽', { name: 'a.xlsx', sheet: '시트', now });
  assert.deepEqual(p, { l: ['시트'], c: ['A&B 2026-12-03'], r: [{ page: 1 }, ' / ', { pages: 1 }, '쪽'] });
  assert.deepEqual(headFoot('&F &T&G', { name: 'a.xlsx', now }).c, ['a.xlsx 09:05']);
  assert.deepEqual(headFoot(undefined), { l: [], c: [], r: [] });
});
const plan = (rows, pageSetup) => printPlan({ styles: {}, sheets: { s: { rowCount: 500, columnCount: 9, defaultColumnWidth: 100, defaultRowHeight: 20, custom: { xl: { pageSetup } }, cellData: Object.fromEntries(Array.from({ length: rows }, (_, i) => [i, { 0: { v: i } }])) } } }, 's');
test('행을 빠뜨리거나 자르지 않고 쪽을 나누며, 제목 행을 다음 쪽부터 되풀이한다', () => {
  const p = plan(120, { printTitlesRow: '2:3' });
  const pages = pageRows(p);
  assert.deepEqual(pages.flatMap((x) => x.rows.map((r) => r.i)), Array.from({ length: 120 }, (_, i) => i));
  assert.deepEqual(pages.map((x) => x.titles.map((r) => r.i)), [[], [1, 2], [1, 2]]);
  const room = (297 - 24) * 96 / 25.4;
  for (const x of pages) assert.ok([...x.titles, ...x.rows].reduce((a, r) => a + r.size, 0) <= room);
});
test('한 쪽보다 큰 행이 있어도 끝난다', () => {
  const p = plan(3);
  p.rows[1].size = 5000;
  assert.deepEqual(pageRows(p).map((x) => x.rows.length), [1, 1, 1]);
});

test('굵게만 지정한 조건부 서식이 기울임으로 바뀌지 않는다', async () => {
  const zip = new JSZip();
  zip.file('xl/styles.xml', '<styleSheet><dxfs><dxf><font><b/><i val="0"/></font></dxf><dxf><font><b val="false"/><i val="1"/></font></dxf></dxfs></styleSheet>');
  const out = await JSZip.loadAsync(await dropFalseFlags(await zip.generateAsync({ type: 'uint8array' })));
  assert.equal(await out.file('xl/styles.xml').async('string'), '<styleSheet><dxfs><dxf><font><b/></font></dxf><dxf><font><i val="1"/></font></dxf></dxfs></styleSheet>');
  const same = await new JSZip().file('xl/styles.xml', '<a/>').generateAsync({ type: 'uint8array' });
  assert.equal(await dropFalseFlags(same), same);
});
test('데이터 막대가 읽고 저장해도 남는다(그러데이션, 단색과 음수 색)', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('a');
  [5, 8, 2].forEach((v, i) => { ws.getCell(i + 1, 1).value = v; ws.getCell(i + 1, 2).value = v - 4; });
  ws.addConditionalFormatting({ ref: 'A1:A3', rules: [{ type: 'dataBar', priority: 1, gradient: true, cfvo: [{ type: 'min' }, { type: 'num', value: 9 }], color: { argb: 'FF638EC6' } }] });
  ws.addConditionalFormatting({ ref: 'B1:B3', rules: [{ type: 'dataBar', priority: 2, gradient: false, cfvo: [{ type: 'autoMin' }, { type: 'autoMax' }], color: { argb: 'FF00AA00' }, negativeBarColorSameAsPositive: false, negativeFillColor: { argb: 'FFCC0000' } }] });
  const read = async (x) => { const { snapshot, lost } = excelToSnapshot(x); const sid = snapshot.sheetOrder[0]; return { snapshot, lost, rules: JSON.parse(snapshot.resources.find((r) => r.name === 'SHEET_CONDITIONAL_FORMATTING_PLUGIN').data)[sid].map((c) => c.rule) }; };
  const one = await read(wb);
  assert.ok(![...one.lost].some((c) => (c.code || c) === 'conditionalFormat'));
  assert.deepEqual(one.rules.map((r) => r.config), [
    { min: { type: 'min' }, max: { type: 'num', value: 9 }, isGradient: true, positiveColor: '#638EC6', nativeColor: '#638EC6' },
    { min: { type: 'min' }, max: { type: 'max' }, isGradient: false, positiveColor: '#00AA00', nativeColor: '#CC0000' },
  ]);
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await snapshotToXlsxBytes(one.snapshot));
  assert.deepEqual((await read(back)).rules, one.rules);
});
