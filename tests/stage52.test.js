// 52단계: 조건부 서식 아이콘, 도형 넣기와 색
import test from 'node:test';
import assert from 'node:assert/strict';
import { ExcelJS, excelToSnapshot, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';
import { dropFalseFlags } from '../src/xlsx/univer/colwidth.js';
import { iconRuleFromExcel, iconRuleToExcel, markOver, unmarkOver } from '../src/xlsx/univer/iconset.js';
import { cleanShape, isLine, lookOf, newShape, paintShape } from '../src/xlsx/chart/shapes.js';
import { setShapeText, textOfLook } from '../src/xlsx/chart/shapetext.js';

const pct = (...v) => v.map((value) => ({ type: 'percent', value }));
const rulesOf = async (ex) => { const { snapshot, lost } = excelToSnapshot(ex); const sid = snapshot.sheetOrder[0]; return { snapshot, lost, rules: JSON.parse(snapshot.resources.find((r) => r.name === 'SHEET_CONDITIONAL_FORMATTING_PLUGIN').data)[sid].map((c) => c.rule) }; };
test('아이콘 집합: 기본, 뒤집기, 초과, 섞은 아이콘이 저장해도 같다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('a');
  for (let r = 1; r <= 5; r++) for (let c = 1; c <= 5; c++) ws.getCell(r, c).value = r * 10;
  const add = (col, r) => ws.addConditionalFormatting({ ref: col + '1:' + col + '5', rules: [{ type: 'iconSet', priority: 1, ...r }] });
  add('A', { iconSet: '3Arrows', cfvo: pct(0, 33, 67) });
  add('B', { iconSet: '5Quarters', reverse: true, showValue: false, cfvo: pct(0, 20, 40, 60, 80) });
  add('C', { iconSet: '3Stars', cfvo: pct(0, 33, 67) });
  const one = await rulesOf(wb);
  assert.deepEqual(one.rules[0].config.map((c) => [c.value.value, c.iconId]), [[67, '0'], [33, '1'], [0, '2']]);
  assert.deepEqual([one.rules[1].isShowValue, one.rules[1].config.map((c) => c.iconId).join('')], [false, '43210']);
  one.rules[0].config[1].operator = 'greaterThan';
  one.rules[2].config[0] = { ...one.rules[2].config[0], iconType: '3Flags', iconId: '2' };
  one.rules[2].config[2] = { ...one.rules[2].config[2], iconType: 'EMPTY_ICON_TYPE', iconId: '0' };
  const res = one.snapshot.resources.find((r) => r.name === 'SHEET_CONDITIONAL_FORMATTING_PLUGIN');
  const data = JSON.parse(res.data); data[one.snapshot.sheetOrder[0]].forEach((c, i) => { c.rule = one.rules[i]; }); res.data = JSON.stringify(data);
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await dropFalseFlags(await snapshotToXlsxBytes(one.snapshot)));
  const two = await rulesOf(back);
  const key = (r) => JSON.stringify(r);
  assert.deepEqual(two.rules.map(key).sort(), one.rules.map(key).sort());
});
test('막대 별점은 Univer 쪽 순서가 반대다', () => {
  const r = iconRuleFromExcel({ iconSet: '4Rating', cfvo: pct(0, 25, 50, 75) });
  assert.deepEqual(r.config.map((c) => c.iconId), ['3', '2', '1', '0']);
  const x = iconRuleToExcel(r);
  assert.deepEqual([x.iconSet, x.reverse, x.custom], ['4Rating', undefined, undefined]);
});
test('옮길 수 없는 아이콘 규칙은 null 이고, 초과 표시는 왕복된다', () => {
  assert.equal(iconRuleFromExcel({ iconSet: '3Arrows', cfvo: [{ type: 'percent', value: 0 }, { type: 'num', value: NaN }, { type: 'num', value: 3 }] }), null);
  assert.equal(iconRuleFromExcel({ iconSet: '9Things', cfvo: pct(0, 1, 2) }), null);
  assert.equal(iconRuleToExcel({ config: [{}, {}] }), null);
  const x = '<cfvo type="num" val="3" gte="0"/><cfvo type="num" val="3"/>';
  assert.equal(unmarkOver(markOver(x)), '<cfvo type="num" gte="0" val="3"/><cfvo type="num" val="3"/>');
});
test('새 도형은 저장할 수 있는 조각이고 색과 글이 맞다', () => {
  const x = setShapeText(newShape('ellipse', { fill: '#112233', line: '', width: 2 }), '가 <나>');
  assert.equal(cleanShape(x).xml, x);
  const k = lookOf(x, null);
  assert.deepEqual([k.geom, k.fill, k.line, textOfLook(k), k.paras[0].runs[0].color, k.anchor], ['ellipse', '#112233', null, '가 <나>', '#FFFFFF', 'ctr']);
  const l = newShape('arrow', { fill: '#112233', line: '#FF0000', width: 3 });
  const m = lookOf(l, null);
  assert.deepEqual([isLine(l), m.geom, m.line, m.lineW, m.tail, m.fill], [true, 'straightConnector1', '#FF0000', 4, true, null]);
});
test('색을 바꿔도 다른 꾸밈이 남고 요소 순서가 맞다', () => {
  const src = '<xdr:sp><xdr:spPr><a:xfrm rot="600"/><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs></a:gsLst></a:gradFill><a:ln w="9525" cap="rnd"><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill><a:prstDash val="dash"/></a:ln><a:effectLst/></xdr:spPr></xdr:sp>';
  assert.equal(paintShape(src, {}), src);
  const mid = (s) => /<\/a:prstGeom>([\s\S]*)<\/xdr:spPr>/.exec(s)[1];
  assert.equal(mid(paintShape(src, { fill: '#0000ff', width: 2 })), '<a:solidFill><a:srgbClr val="0000FF"/></a:solidFill><a:ln cap="rnd" w="25400"><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill><a:prstDash val="dash"/></a:ln><a:effectLst/>');
  assert.match(mid(paintShape(src, { line: '' })), /^<a:gradFill>.*<a:ln w="9525" cap="rnd"><a:noFill\/><a:prstDash val="dash"\/><\/a:ln><a:effectLst\/>$/);
  const bare = '<xdr:sp><xdr:spPr><a:prstGeom prst="rect"/><a:solidFill><a:schemeClr val="accent1"/></a:solidFill><a:effectLst/></xdr:spPr></xdr:sp>';
  assert.match(paintShape(bare, { line: '#000000' }), /<\/a:solidFill><a:ln><a:solidFill><a:srgbClr val="000000"\/><\/a:solidFill><\/a:ln><a:effectLst\/>/);
});
