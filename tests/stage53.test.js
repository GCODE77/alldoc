// 53단계: 기준값 수식, 다른 조건부 서식, 도형의 모양과 글자, PDF 의 보이지 않는 글자
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { ExcelJS, excelToSnapshot, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';
import { dropFalseFlags } from '../src/xlsx/univer/colwidth.js';
import { markOver, readCfvo } from '../src/xlsx/univer/iconset.js';
import { lookOf, newShape } from '../src/xlsx/chart/shapes.js';
import { firstText, setShapeKind, setShapeText, styleShapeText } from '../src/xlsx/chart/shapetext.js';
import { fullPagesToPdf } from '../src/export/pdfdoc.js';

const KEY = 'SHEET_CONDITIONAL_FORMATTING_PLUGIN';
async function through(rules) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('a');
  for (let r = 1; r <= 5; r++) ws.getCell(r, 1).value = r;
  ws.addConditionalFormatting({ ref: 'A1:A5', rules: [{ type: 'top10', rank: 3, priority: 1, style: { font: { bold: true } } }] });
  const { snapshot } = excelToSnapshot(wb);
  const sid = snapshot.sheetOrder[0];
  const res = snapshot.resources.find((r) => r.name === KEY);
  const d = JSON.parse(res.data);
  const base = d[sid][0];
  d[sid] = rules.map((rule, i) => ({ ...base, cfId: 'x' + i, rule: { style: { bl: 1 }, ...rule } }));
  res.data = JSON.stringify(d);
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await dropFalseFlags(await snapshotToXlsxBytes(snapshot)));
  const two = excelToSnapshot(back);
  return { lost: [...two.lost], rules: JSON.parse(two.snapshot.resources.find((r) => r.name === KEY).data)[sid].map((c) => c.rule) };
}
test('순위, 평균, 중복, 글자, 날짜 조건이 저장해도 남는다', async () => {
  const h = (x) => ({ type: 'highlightCell', ...x });
  const { rules, lost } = await through([
    h({ subType: 'rank', isBottom: true, isPercent: true, value: 20 }), h({ subType: 'average', operator: 'lessThan' }), h({ subType: 'average', operator: 'greaterThanOrEqual' }),
    h({ subType: 'duplicateValues' }), h({ subType: 'text', operator: 'beginsWith', value: 'a"b' }), h({ subType: 'timePeriod', operator: 'today' }),
  ]);
  assert.equal(rules.length, 6);
  assert.ok(!JSON.stringify(lost).includes('conditionalFormat'));
  assert.ok(rules.every((r) => r.style.bl === 1));
  assert.deepEqual([rules[0].subType, rules[0].isBottom, rules[0].isPercent, rules[0].value, rules[1].operator], ['rank', true, true, 20, 'lessThan']);
  assert.deepEqual([rules[2].value, rules[3].subType, rules[4].value], ['=AND(ISNUMBER(A1),A1>=AVERAGE($A$1:$A$5))', 'duplicateValues', '=LEFT(A1,LEN("a""b"))="a""b"']);
});
test('기준값이 수식인 아이콘, 색조, 막대가 저장해도 남는다', async () => {
  const f = { type: 'formula', value: '=$C$1&""' };
  const icon = { type: 'iconSet', isShowValue: true, config: [{ operator: 'greaterThan', value: f, iconType: '3Arrows', iconId: '0' }, { operator: 'greaterThanOrEqual', value: { type: 'num', value: 2 }, iconType: '3Arrows', iconId: '1' }, { operator: 'greaterThanOrEqual', value: { type: 'percent', value: 0 }, iconType: '3Arrows', iconId: '2' }] };
  const stars = { ...icon, config: icon.config.map((c) => ({ ...c, iconType: '3Stars' })) };
  const scale = { type: 'colorScale', config: [{ index: 0, color: '#FF0000', value: { type: 'min' } }, { index: 1, color: '#00FF00', value: f }] };
  const bar = { type: 'dataBar', isShowValue: true, config: { min: { type: 'min' }, max: f, isGradient: true, positiveColor: '#638EC6', nativeColor: '#638EC6' } };
  const strip = ({ style: _, ...r }) => JSON.stringify(r);
  const { rules } = await through([icon, stars, scale, bar]);
  assert.deepEqual(rules.map(strip).sort(), [icon, stars, scale, bar].map(strip).sort());
  assert.deepEqual(readCfvo({ type: 'num', value: NaN }), null);
  assert.equal(markOver('<cfvo type="num" val="-1.5"/><cfvo type="min"/>'), '<cfvo type="num" val="-1.5"/><cfvo type="min"/>');
});
test('도형의 모양, 글자 크기와 색을 바꾼다', () => {
  const x = setShapeText(newShape('rect', { fill: '#FFFFFF', line: '#000000', width: 1 }), '가\n\n나');
  const y = styleShapeText(setShapeKind(x, 'star5'), { size: 20, color: '#ff0000' });
  const k = lookOf(y, null);
  assert.deepEqual([k.geom, firstText(k), k.paras[2].runs[0].size, k.fill], ['star5', { size: 20, color: '#FF0000' }, 20, '#FFFFFF']);
  assert.equal((y.match(/<a:solidFill><a:srgbClr val="FF0000"/g) || []).length, 3);
  assert.equal(styleShapeText(x, {}), x);
  assert.equal(setShapeKind(x, undefined), x);
  const cust = '<xdr:sp><xdr:spPr><a:custGeom><a:pathLst/></a:custGeom></xdr:spPr><xdr:txBody><a:bodyPr/><a:p><a:r><a:t>a</a:t></a:r></a:p></xdr:txBody></xdr:sp>';
  assert.match(styleShapeText(setShapeKind(cust, 'ellipse'), { size: 9 }), /prst="ellipse"><a:avLst\/><\/a:prstGeom><\/xdr:spPr>.*<a:r><a:rPr sz="900"\/><a:t>a/);
  const ln = newShape('arrow', { line: '#000000', width: 1 });
  assert.equal(lookOf(setShapeKind(ln, 'line'), null).tail, false);
  assert.equal(lookOf(setShapeKind(setShapeKind(ln, 'line'), 'arrow'), null).tail, true);
});
test('쪽 그림 PDF 에 보이지 않는 글자가 들어가고, 글꼴이 없으면 그림만 넣는다', async () => {
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const pages = [{ w: 100, h: 100, texts: [{ t: '합계 1,200', x: 10, y: 10, w: 60, h: 16 }] }];
  const a = await fullPagesToPdf(pages, async () => png, { fontBytes: new Uint8Array(fs.readFileSync(new URL('../src/assets/fonts/NanumGothic-Regular.ttf', import.meta.url))) });
  const b = await fullPagesToPdf(pages, async () => png, {});
  assert.ok(a.bytes.length > b.bytes.length + 1000 && a.bytes.length < 200_000);
  assert.equal((await PDFDocument.load(a.bytes)).getPageCount(), 1);
});
