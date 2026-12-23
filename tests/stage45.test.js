// 45단계: 엑셀 차트(만들기, 주소 옮기기, 저장, 다시 읽기)와 열 넣고 지우기. 전송 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { addCharts, buildChartXml, parseBlock, parseChartXml, readCharts, readData, refText, shiftRef, specFromBlock } from '../src/xlsx/chart/chartxml.js';
import { niceTicks } from '../src/xlsx/chart/chartdraw.js';
import { freePlace, placeAt } from '../src/xlsx/chart/place.js';
import { parseCellAnswer, readCells, shiftFormula } from '../src/ai/celledit.js';

const GRID = [['월', '매출', '비용 <&>', '비고'], ['1월', 10, 4, 'x'], ['2월', -20, null, 'y'], ['3월', 30.5, 6, 'z']];
const at = (r, c) => (GRID[r] || [])[c] ?? null;
const cellOf = (sid, r, c) => ({ v: at(r, c), s: at(r, c) == null ? '' : String(at(r, c)) });
const env = { nameOf: (s) => ({ s1: "자료 '1' 표" })[s], cellOf };
const sidOf = (n) => (n === "자료 '1' 표" ? 's1' : null);
const make = (type = 'col', b = 'A1:D4') => specFromBlock(type, '제목 <1>', 's1', parseBlock(b), at);

test('범위에서 차트 만들기: 숫자 열만 계열이 되고, 만들 수 없으면 까닭을 알려 준다', () => {
  const { spec } = make();
  const d = readData(spec, cellOf);
  assert.deepEqual(d.cats, ['1월', '2월', '3월']);
  assert.deepEqual(d.series.map((s) => [s.name, s.values]), [['매출', [10, -20, 30.5]], ['비용 <&>', [4, null, 6]]]);
  assert.equal(make('pie').spec.series.length, 1);
  assert.equal(make('col', 'D1:D4').error, 'empty');
  assert.equal(specFromBlock('col', '', 's1', parseBlock('A1:K3'), (r, c) => r + c).error, 'series');
  assert.equal(specFromBlock('pie', '', 's1', parseBlock('A1:B20'), (r, c) => r + c).error, 'slices');
  assert.equal(specFromBlock('col', '', 's1', parseBlock('A1:B9999'), () => 1).error, 'size');
  assert.deepEqual([parseBlock('A1'), parseBlock('a0:b2'), parseBlock('$b$3:A1')], [null, null, { r0: 0, r1: 2, c0: 0, c1: 1 }]);
});
test('행과 열이 바뀌면 주소를 옮긴다', () => {
  const r = { sid: 's1', r0: 1, r1: 3, c0: 1, c1: 1 };
  const go = (...a) => { const x = shiftRef(r, 's1', ...a); return x.dead ? 'dead' : [x.r0, x.r1, x.c0, x.c1]; };
  assert.deepEqual([go('r', 1, 2), go('r', 3, 1), go('r', 4, 1), go('r', 0, -1), go('r', 1, -1), go('r', 3, -2), go('r', 0, -9), go('c', 0, 1), go('c', 1, -1)],
    [[3, 5, 1, 1], [1, 4, 1, 1], [1, 3, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1], [1, 2, 1, 1], 'dead', [1, 3, 2, 2], 'dead']);
  assert.equal(shiftRef(r, 's2', 'r', 0, 5), r);
  const { spec } = make();
  spec.refs = spec.refs.map((x) => shiftRef(x, 's1', 'c', 1, -1));
  assert.deepEqual(readData(spec, cellOf).series.map((x) => x.i), [1]);
  assert.equal(buildChartXml(spec, env).split('<c:ser>').length, 2);
  assert.equal(refText(r, env.nameOf), "'자료 ''1'' 표'!$B$2:$B$4");
  assert.equal(refText({ ...r, sid: '없음' }, env.nameOf), '#REF!');
});
test('네 종류 모두 저장한 뒤 다시 읽으면 같다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("자료 '1' 표");
  GRID.forEach((r) => ws.addRow(r));
  ws.getCell('A2').note = '메모';
  ws.pageSetup.orientation = 'landscape';
  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  const pos = placeAt({ columnCount: 26, rowCount: 100 }, 300, 50, 480, 288).sheetTransform;
  const charts = ['col', 'bar', 'line', 'pie'].map((k) => ({ sheet: "자료 '1' 표", from: pos.from, to: pos.to, spec: make(k).spec }));
  const out = await addCharts(bytes, charts, env);
  const back = await readCharts(out, sidOf);
  assert.deepEqual(back.map((c) => [c.spec.type, c.spec.title]), [['col', '제목 <1>'], ['bar', '제목 <1>'], ['line', '제목 <1>'], ['pie', '제목 <1>']]);
  back.forEach((c, i) => {
    assert.deepEqual(readData(c.spec, cellOf), readData(charts[i].spec, cellOf));
    assert.deepEqual([c.from.column, c.from.row, c.to.column, c.to.row], [pos.from.column, pos.from.row, pos.to.column, pos.to.row]);
  });
  const re = new ExcelJS.Workbook();
  await re.xlsx.load(out);
  assert.equal(re.worksheets[0].getCell('B4').value, 30.5);
  assert.equal(re.worksheets[0].getCell('A2').note.texts ? re.worksheets[0].getCell('A2').note.texts[0].text : re.worksheets[0].getCell('A2').note, '메모');
  // 시트 XML 안의 순서: pageSetup 뒤, legacyDrawing 앞
  const xml = await (await JSZip.loadAsync(out)).file('xl/worksheets/sheet1.xml').async('string');
  assert.ok(xml.indexOf('<pageSetup') < xml.indexOf('<drawing') && xml.indexOf('<drawing') < xml.indexOf('<legacyDrawing'));
});
test('파일에 있던 차트는 모양을 두고 주소와 값만 새로 적는다', async () => {
  const [c] = await readCharts(new Uint8Array(fs.readFileSync('samples/xlsx/features.xlsx')), () => 's1');
  assert.equal(c.spec.type, 'col');
  c.spec.refs = c.spec.refs.map((r) => shiftRef(r, 's1', 'r', 0, 1));
  const xml = buildChartXml(c.spec, { nameOf: () => '기능', cellOf });
  assert.match(xml, /<c:f>'기능'!\$A\$3:\$A\$5<\/c:f>/);
  const src = buildChartXml(make('line').spec, env).replace('<c:v>10</c:v>', '<c:v>999</c:v>').replace('</c:chartSpace>', '<c:externalData r:id="rId9"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>');
  const s = parseChartXml(src, sidOf);
  const again = buildChartXml(s, env);
  assert.ok(again.includes('<c:v>10</c:v>') && !again.includes('999') && !again.includes('externalData'));
  assert.equal(parseChartXml(src.replace('<c:lineChart>', '<c:areaChart>').replace('</c:lineChart>', '</c:areaChart>'), sidOf).type, 'other');
  assert.equal(parseChartXml(src.replace('<c:lineChart>', '<c:lineChart r:embed="rId1">'), sidOf), null);
  assert.equal(parseChartXml('<c/>', sidOf), null);
});
test('눈금과 자리', () => {
  assert.deepEqual(niceTicks(0, 30.5), [0, 10, 20, 30, 40]);
  assert.deepEqual(niceTicks(-20, 30), [-20, -10, 0, 10, 20, 30]);
  assert.deepEqual(niceTicks(0, 0).slice(0, 1), [0]);
  const sh = { columnCount: 10, rowCount: 50, defaultColumnWidth: 100, defaultRowHeight: 20, columnData: { 1: { w: 50 }, 2: { hd: 1 } }, cellData: { 0: { 0: { v: 1 }, 1: { v: 2 } } } };
  const a = freePlace(sh, []);
  assert.deepEqual([a.transform.left, a.transform.top, a.sheetTransform.from.column], [150, 20, 3]);
  assert.equal(freePlace(sh, [a]).transform.top, 20 + 288 + 16);
});

const sheet = { rowCount: 20, columnCount: 10, mergeData: [{ startRow: 9, endRow: 9, startColumn: 4, endColumn: 5 }], cellData: { 0: { 0: { v: '품목', t: 1 }, 1: { v: '값', t: 1 } }, 1: { 0: { v: '가', t: 1 }, 1: { v: 3, t: 2 } }, 2: { 0: { v: '나', t: 1 }, 1: { v: 4, t: 2 } } } };
test('AI 답: 열과 차트', () => {
  const snap = { ...readCells(sheet), names: ['자료'], name: '자료' };
  const r = parseCellAnswer('[B열+] 두 배 | =B{행}*2\n[0열+] 번호 | 1\n[A열-]\n[A2] 지울 열\n[차트 세로막대 A1:B3] 매출\n[새 시트 요약!A1] 합\n[차트 원 요약!A1:B2]', snap);
  assert.deepEqual([[...r.colAdds], [...r.colDels], r.edits.size, r.bad], [[[1, [['두 배', '=B{행}*2', '=B{행}*2']]], [-1, [['번호', '1']]]], [0], 0, 0]);
  assert.deepEqual(r.charts.map((c) => [c.type, c.sheet, c.ref, c.title]), [['col', '', 'A1:B3', '매출'], ['pie', '요약', 'A1:B2', '']]);
  const b = parseCellAnswer(['[E열+] 합친 칸 사이', '[F열-]', '[Z열-]', '[B열-] 글', '[B열+] | ', '[B열+] =IMAGE("x")', '[차트 원 없음!A1:B2]', '[차트 도넛 A1:B2]', '[차트 원 A1]'].join('\n'), snap);
  assert.deepEqual([b.colAdds.size, b.colDels.size, b.charts.length, b.bad], [0, 0, 0, 9]);
  assert.equal(parseCellAnswer('[차트 원 A1:B2]', readCells(sheet)).bad, 1);
});
test('AI 수식: 넣고 지운 열만큼 주소를 옮긴다', () => {
  const none = new Map();
  const cols = { adds: new Map([[0, [['x']]]]), dels: new Set([2]) };
  assert.equal(shiftFormula('=SUM($A1:B$2)+$B{행}+D3+LOG10(A1)', 4, none, new Set(), '', cols), '=SUM($A1:C$2)+$C5+D3+LOG10(A1)');
  assert.equal(shiftFormula('=C1', 4, none, new Set(), '', cols), null);
  assert.equal(shiftFormula('=SUM(A:A)', 4, none, new Set(), '', cols), null);
  assert.equal(shiftFormula('=SUM(A:A)', 4, none, new Set()), '=SUM(A:A)');
});
