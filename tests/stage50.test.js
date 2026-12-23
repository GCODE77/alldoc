// 50단계: 시트 모양 그대로 인쇄(계획 계산)와 도형 글 고치기. 전송 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ExcelJS, excelToSnapshot, snapshotToExcel } from '../src/xlsx/univer/convert.js';
import { hostOf, printPlan } from '../src/xlsx/printsheet.js';
import { lookOf } from '../src/xlsx/chart/shapes.js';
import { setShapeText, textOfLook } from '../src/xlsx/chart/shapetext.js';

const book = (sh, styles = {}) => ({ styles, sheets: { s: { rowCount: 100, columnCount: 30, defaultColumnWidth: 100, defaultRowHeight: 20, cellData: {}, ...sh } } });
const setup = (pageSetup) => ({ custom: { xl: { pageSetup } } });

test('내용, 테두리, 병합, 떠 있는 것까지 찍고 숨긴 줄은 뺀다', () => {
  const cellData = { 0: { 0: { v: 1 } }, 3: { 1: { s: 'b' } }, 9: { 9: { s: 'n' } } };
  const snap = book({ cellData, rowData: { 1: { hd: 1 } }, mergeData: [{ startRow: 3, endRow: 4, startColumn: 1, endColumn: 2 }] }, { b: { bd: { t: { s: 1 } } }, n: { bl: 1 } });
  const p = printPlan(snap, 's');
  assert.deepEqual([p.rows.map((x) => x.i), p.cols.map((x) => x.i), p.width], [[0, 2, 3, 4], [0, 1, 2], 300]);
  const q = printPlan(snap, 's', [{ left: 350, top: 100, width: 100, height: 50 }]);
  assert.deepEqual([q.rows.at(-1).i, q.cols.at(-1).i], [8, 4]);
  assert.deepEqual(hostOf(q, { left: 350, top: 105 }), { r: 6, c: 3, dx: 50, dy: 5 });
  assert.equal(printPlan(book({}), 's'), null);
});
test('종이에 맞춰 줄이고, 방향과 인쇄 영역은 파일의 설정을 따른다', () => {
  const row = (n) => ({ 0: Object.fromEntries(Array.from({ length: n }, (_, i) => [i, { v: 1 }])), 9: { 0: { v: 1 } } });
  const small = printPlan(book({ cellData: row(3) }), 's');
  assert.deepEqual([small.scale, small.page.size], [1, [210, 297]]);
  const wide = printPlan(book({ cellData: row(20) }), 's');
  assert.deepEqual(wide.page.size, [297, 210]);
  assert.ok(wide.scale < 0.6 && wide.scale > 0.4);
  const own = printPlan(book({ cellData: row(20), ...setup({ orientation: 'portrait', printArea: 'B1:C5', paperSize: 8, scale: 50, printTitlesRow: '1:2' }) }), 's');
  assert.deepEqual([own.page.size, own.cols.map((x) => x.i), own.rows.length, own.scale, own.head], [[297, 420], [1, 2], 5, 0.5, 2]);
  assert.equal(printPlan(book({ cellData: { 9000: { 20: { v: 1 } } }, rowCount: 9999 }), 's').tooBig, true);
});
const body = '<xdr:txBody><a:bodyPr/><a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="1400" b="1"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:rPr><a:t>가</a:t></a:r><a:r><a:rPr sz="900"/><a:t>나</a:t></a:r></a:p><a:p><a:endParaRPr sz="800"/></a:p></xdr:txBody>';
test('도형 글을 바꿔도 문단 서식이 이어지고, 특수 글자가 XML 을 깨지 않는다', () => {
  const x = setShapeText('<xdr:sp macro="" textlink="$A$1"><xdr:spPr/>' + body + '</xdr:sp>', '새 <글> & $& "인용"\n\n셋째');
  const look = lookOf(x, null);
  assert.equal(textOfLook(look), '새 <글> & $& "인용"\n\n셋째');
  assert.deepEqual([look.paras[0].align, look.paras[0].runs[0].size, look.paras[0].runs[0].b, look.paras[0].runs[0].color, look.paras[2].runs[0].size], ['ctr', 14, true, '#FF0000', 8]);
  assert.match(x, /textlink=""/);
});
test('글이 없던 도형에도 넣고, 선에는 넣지 않는다', () => {
  assert.equal(textOfLook(lookOf(setShapeText('<xdr:sp><xdr:spPr/></xdr:sp>', '안녕'), null)), '안녕');
  assert.equal(setShapeText('<xdr:cxnSp></xdr:cxnSp>', 'x'), null);
});
test('엑셀 기본 날짜 서식은 한국식으로 보이고, 저장하면 원래 기본 서식으로 돌아간다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('a');
  ['mm-dd-yy', 'm/d/yy "h":mm', 'yyyy-mm-dd'].forEach((f, i) => { ws.getCell(1, i + 1).value = 46000; ws.getCell(1, i + 1).numFmt = f; });
  const { snapshot } = excelToSnapshot(wb);
  const row = Object.values(snapshot.sheets)[0].cellData[0];
  const pat = (c) => (typeof c.s === 'string' ? snapshot.styles[c.s] : c.s).n.pattern;
  assert.deepEqual([0, 1, 2].map((i) => pat(row[i])), ['yyyy"-"mm"-"dd', 'yyyy"-"mm"-"dd h:mm', 'yyyy-mm-dd']);
  const back = snapshotToExcel(snapshot).worksheets[0];
  assert.deepEqual([1, 2, 3].map((i) => back.getCell(1, i).numFmt), ['mm-dd-yy', 'm/d/yy "h":mm', 'yyyy-mm-dd']);
});
