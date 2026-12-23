// 55단계: 이름 정의와 기본 글꼴의 테마 표시
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { ExcelJS, excelToSnapshot, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';
import { readBaseFont, writeBaseFont } from '../src/xlsx/univer/colwidth.js';
import { okName, readNames, writeNames } from '../src/xlsx/univer/names.js';

async function book(names) {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("매출 '26 & <합>").getCell('A1').value = 1;
  wb.addWorksheet('둘').getCell('A1').value = 2;
  return writeNames(new Uint8Array(await wb.xlsx.writeBuffer()), names);
}
const LIST = [{ name: '세율', ref: '0.1' }, { name: '인사', ref: '"a<b"&"c"' }, { name: '두곳', ref: "둘!$A$1:$A$2,둘!$C$1" }, { name: '여기만', ref: "'매출 ''26 & <합>'!$A$1", index: 1 }, { name: '숨김', ref: 'SUM(둘!$A:$A)', hidden: true }];
test('값, 수식, 여러 범위, 시트 한정 이름이 저장해도 남는다', async () => {
  const bytes = await book(LIST);
  const names = await readNames(bytes);
  assert.deepEqual(names.map((n) => [n.name, n.ref, n.sheet, n.hidden]), LIST.map((n) => [n.name, n.ref, n.index ? '둘' : '', !!n.hidden]));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  const { snapshot } = excelToSnapshot(wb);
  const kept = names.map((n) => ({ ...n, sid: n.sheet ? snapshot.sheetOrder[1] : null }));
  snapshot.custom = { ...snapshot.custom, xlNames: undefined };
  const out = await snapshotToXlsxBytes(snapshot, { names: kept });
  assert.deepEqual(await readNames(out), names);
});
test('엑셀이 손상으로 볼 이름과 다른 파일을 가리키는 이름은 쓰지 않는다', async () => {
  const ok = (name, ref) => okName({ name, ref }, ['둘', 'A-1']);
  assert.ok(ok('세율', '0.1') && ok('x', "'A-1'!$A$1") && ok('x', '둘!$A$1') && ok('x', '둘!#REF!') && ok('x', '"(!"'));
  for (const [n, r] of [['A1', '1'], ['R1C1', '1'], ['1a', '1'], ['a b', '1'], ['x', 'SUM(1'], ['x', '없음!$A$1'], ['x', '"a'], ['x', 'A1'], ['x', '']]) assert.ok(!ok(n, r), n + ' ' + r);
  assert.deepEqual(await readNames(await book([{ name: '밖', ref: '[1]Sheet1!$A$1' }])), []);
});
test('기본 글꼴의 테마 표시를 지킨다', async () => {
  const src = await book([]);
  const font = { ...(await readBaseFont(src)), scheme: 'minor' };
  const out = await writeBaseFont(src, font);
  assert.equal((await readBaseFont(out)).scheme, 'minor');
  assert.match(await (await JSZip.loadAsync(out)).file('xl/styles.xml').async('string'), /<name val="[^"]+"\/>(?:<charset[^>]*>)?<scheme val="minor"\/><\/font>/);
});
import { prefixed } from '../src/xlsx/univer/nsfix.js';
import { MARK, markOver, nativeRules, readCfvo, wholeRanges } from '../src/xlsx/univer/iconset.js';
import { dropFalseFlags } from '../src/xlsx/univer/colwidth.js';
import { printPlan } from '../src/xlsx/printsheet.js';
import { fromDrawing, picXml, toDrawing } from '../src/xlsx/chart/images.js';
import { fromShapeDrawing, readShapes, shapeDrawing } from '../src/xlsx/chart/shapes.js';
import { shiftRef } from '../src/xlsx/chart/chartxml.js';

const SD = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
test('이름표 없는 그림 XML 에 이름표를 붙이고, 있던 것은 그대로 둔다', () => {
  assert.equal(prefixed('<wsDr xmlns="' + SD + '"><from><col>1</col></from><a:t xmlns:a="' + A + '">a&lt;b</a:t><graphic xmlns="' + A + '"><x/></graphic><clientData/></wsDr>'),
    '<xdr:wsDr xmlns:xdr="' + SD + '"><xdr:from><xdr:col>1</xdr:col></xdr:from><a:t xmlns:a="' + A + '">a&lt;b</a:t><a:graphic xmlns:a="' + A + '"><a:x/></a:graphic><xdr:clientData/></xdr:wsDr>');
  const same = '<xdr:wsDr xmlns:xdr="' + SD + '"><xdr:sp/></xdr:wsDr>';
  assert.equal(prefixed(same), same);
});
test("작은따옴표가 든 시트의 인쇄 영역도 다시 열리고, 너비 9 와 중복 값 조건이 남는다", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("It's");
  ws.getCell('A1').value = 1; ws.pageSetup.printArea = 'A1:B2'; ws.properties.defaultColWidth = 20;
  const { snapshot } = excelToSnapshot(wb);
  const sid = snapshot.sheetOrder[0];
  snapshot.sheets[sid].columnData = { ...snapshot.sheets[sid].columnData, 1: { w: 68 } };
  snapshot.resources = snapshot.resources.filter((r) => r.name !== 'SHEET_CONDITIONAL_FORMATTING_PLUGIN').concat({ name: 'SHEET_CONDITIONAL_FORMATTING_PLUGIN', data: JSON.stringify({ [sid]: [{ cfId: 'a', ranges: [{ startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 }], rule: { type: 'highlightCell', subType: 'duplicateValues', style: { bl: 1 } } }] }) });
  const out = await snapshotToXlsxBytes(snapshot);
  const zip = await JSZip.loadAsync(out);
  assert.match(await zip.file('xl/workbook.xml').async('string'), /'It''s'!\$A/);
  assert.match(await zip.file('xl/worksheets/sheet1.xml').async('string'), /<cfRule type="duplicateValues"[^>]*\/>/);
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await dropFalseFlags(out));
  assert.equal(back.worksheets[0].name, "It's");
});
test('범위가 열이나 행 전체인 조건부 서식, 칸에서 가져온 백분율', () => {
  assert.equal(wholeRanges('<conditionalFormatting sqref="A:A B1:B5 2:3">'), '<conditionalFormatting sqref="A1:A1048576 B1:B5 A2:XFD3">');
  const type = /type="([^"]+)"/.exec(markOver('<cfvo type="percent" val="$B$1"/>'))[1];
  assert.equal(readCfvo({ type }), null);
  assert.equal(readCfvo({ type: /type="([^"]+)"/.exec(markOver('<cfvo type="num" val="$B$1"/>'))[1] }).value, '=$B$1');
  assert.equal(nativeRules('<cfRule type="expression" priority="1"><formula>' + MARK.uniqueValues.replace(/"/g, '&quot;') + '</formula></cfRule>'), '<cfRule type="uniqueValues" priority="1"/>');
});
const BIG = { rowCount: 1048576, columnCount: 16384 };
test('멀리 놓인 작은 그림의 자리와 크기, 숨김 표시가 남는다', () => {
  const im = { from: { column: 40, columnOffset: 0, row: 400, rowOffset: 0 }, size: [20, 10], src: 'data:image/png;base64,AAAA', angle: 0, keep: {} };
  const d = toDrawing(BIG, im);
  const g = fromDrawing(BIG, d);
  assert.deepEqual([g.from.column, g.from.row, d.transform.width, d.transform.height, g.to.columnOffset, g.to.rowOffset], [40, 400, 20, 10, 20, 10]);
  assert.match(picXml({ ...g, hidden: true }, 1, 'r1'), /hidden="1"/);
});
test('칸에 이어진 글상자는 행을 넣은 뒤의 주소로 저장하고, 칸이 없어지면 이음을 푼다', async () => {
  const zip = new JSZip();
  zip.file('xl/workbook.xml', '<workbook><sheets><sheet name="표" sheetId="1" r:id="r1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/worksheets/_rels/sheet1.xml.rels', '<Relationships><Relationship Id="r1" Type="x/drawing" Target="../drawings/drawing1.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet1.xml', '<worksheet/>');
  zip.file('xl/drawings/drawing1.xml', '<xdr:wsDr><xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:row>1</xdr:row></xdr:from><xdr:to><xdr:col>3</xdr:col><xdr:row>4</xdr:row></xdr:to><xdr:sp macro="" textlink="표!$A$5"><xdr:nvSpPr><xdr:cNvPr id="2" name="a" hidden="1"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr><a:xfrm/></xdr:spPr></xdr:sp><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>');
  const { shapes } = await readShapes(await zip.generateAsync({ type: 'uint8array' }), () => 's1', null);
  assert.equal(shapes[0].hidden, true);
  const d = shapeDrawing(BIG, shapes[0]);
  const { cell } = d.data.shape;
  const link = () => /textlink="([^"]*)"/.exec(fromShapeDrawing(BIG, d, () => "새'표").xml(1))[1];
  cell.refs = cell.refs.map((r) => shiftRef(r, 's1', 'r', 0, 1));
  assert.equal(link().replace(/&#39;|&apos;/g, "'"), "'새''표'!$A$6");
  cell.refs = cell.refs.map((r) => shiftRef(r, 's1', 'r', 5, -1));
  assert.equal(link(), '');
});
test('긴 표의 인쇄 계획이 금방 끝난다', () => {
  const cellData = {};
  for (let r = 0; r < 40000; r++) cellData[r] = { 0: { v: r }, 1: { v: r } };
  const t0 = performance.now();
  const plan = printPlan({ sheets: { s: { cellData, rowCount: 40000 } }, styles: {} }, 's');
  assert.equal(plan.rows.length, 40000);
  assert.ok(performance.now() - t0 < 2000);
});
import { addCharts, readCharts } from '../src/xlsx/chart/chartxml.js';
import { scanLossy } from '../src/xlsx/univer/lossy.js';
import { chartPlace } from '../src/xlsx/chart/place.js';
test('openpyxl 이 만든 차트를 읽고, 빈 보호 요소는 보호로 세지 않는다', async () => {
  const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
  const zip = await JSZip.loadAsync(await book([]));
  zip.file('xl/workbook.xml', (await zip.file('xl/workbook.xml').async('string')).replace('<sheets>', '<workbookProtection/><sheets>'));
  zip.file('xl/worksheets/_rels/sheet2.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="/xl/drawings/drawing1.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet2.xml', (await zip.file('xl/worksheets/sheet2.xml').async('string')).replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>'));
  zip.file('xl/drawings/_rels/drawing1.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="/xl/charts/chart1.xml"/></Relationships>');
  zip.file('xl/drawings/drawing1.xml', '<wsDr xmlns="' + SD + '"><oneCellAnchor><from><col>3</col><colOff>0</colOff><row>2</row><rowOff>0</rowOff></from><ext cx="5400000" cy="2700000"/><graphicFrame><nvGraphicFramePr><cNvPr id="1" name="Chart 1"/><cNvGraphicFramePr/></nvGraphicFramePr><xfrm/><a:graphic xmlns:a="' + A + '"><a:graphicData uri="' + C + '"><c:chart xmlns:c="' + C + '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"/></a:graphicData></a:graphic></graphicFrame><clientData/></oneCellAnchor></wsDr>');
  zip.file('xl/charts/chart1.xml', '<chartSpace xmlns="' + C + '"><chart><plotArea><barChart><barDir val="col"/><grouping val="clustered"/><ser><idx val="0"/><order val="0"/><val><numRef><f>\'둘\'!$A$1:$A$2</f></numRef></val></ser></barChart></plotArea></chart></chartSpace>');
  const clean = await dropFalseFlags(await zip.generateAsync({ type: 'uint8array' }));
  await new ExcelJS.Workbook().xlsx.load(clean); // 열리는지
  assert.deepEqual((await scanLossy(clean)).map((x) => x.code), ['charts']);
  const [c] = await readCharts(clean, (n) => n);
  assert.deepEqual([c.sheet, c.spec.type, c.spec.series.length], ['둘', 'col', 1]);
  const { transform } = chartPlace(BIG, c);
  assert.deepEqual([Math.round(transform.width), Math.round(transform.height)], [567, 283]);
  const saved = await addCharts(await book([]), [{ ...c, ...chartPlace(BIG, c).sheetTransform, size: [transform.width, transform.height] }], { nameOf: (x) => x, cellOf: () => ({ v: 1, s: '1' }) });
  const [again] = await readCharts(saved, (n) => n);
  assert.deepEqual(again.size.map(Math.round), [567, 283]);
});
