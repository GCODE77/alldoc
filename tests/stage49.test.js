// 49단계: 엑셀 도형, 글상자, 선 남기기. 전송 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { addCharts } from '../src/xlsx/chart/chartxml.js';
import { cleanShape, colorOf, fromShapeDrawing, readShapes, shapeDrawing } from '../src/xlsx/chart/shapes.js';
import { excelToSnapshot, parseThemeColors, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const sh = { columnCount: 50, rowCount: 200, defaultColumnWidth: 100, defaultRowHeight: 20, cellData: {} };
const sidOf = (n) => (n === '표' ? 's1' : null);
const EXT = '<a:extLst><a:ext uri="{X}"><a16:creationId xmlns:a16="u" id="1"/></a:ext></a:extLst>';
const sp = (o = {}) => `<xdr:sp macro="${o.macro || ''}" textlink=""><xdr:nvSpPr><xdr:cNvPr id="2" name="가 &amp; 나">${o.link || ''}${EXT}</xdr:cNvPr><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr><xdr:spPr><a:xfrm${o.rot ? ` rot="${o.rot}"` : ''}><a:off x="0" y="0"/><a:ext cx="952500" cy="476250"/></a:xfrm><a:prstGeom prst="${o.geom || 'rect'}"><a:avLst/></a:prstGeom>${o.fill || '<a:solidFill><a:srgbClr val="FFEE00"/></a:solidFill>'}<a:ln w="19050"><a:solidFill><a:schemeClr val="accent2"/></a:solidFill></a:ln></xdr:spPr><xdr:txBody><a:bodyPr anchor="ctr"/><a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="1400" b="1">${o.runLink || ''}</a:rPr><a:t>결재 &lt;1&gt;</a:t></a:r></a:p></xdr:txBody></xdr:sp>`;
const line = '<xdr:cxnSp macro=""><xdr:nvCxnSpPr><xdr:cNvPr id="4" name="L"/><xdr:cNvCxnSpPr><a:stCxn id="2" idx="1"/></xdr:cNvCxnSpPr></xdr:nvCxnSpPr><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1" cy="0"/></a:xfrm><a:prstGeom prst="line"/></xdr:spPr></xdr:cxnSp>';
const anchor = (x, a = [1, 5, 5, 15]) => `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${a[0]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a[1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${a[2]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a[3]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>${x}<xdr:clientData/></xdr:twoCellAnchor>`;
const blank = async () => { const wb = new ExcelJS.Workbook(); wb.addWorksheet('표').getCell('A1').value = 1; return new Uint8Array(await wb.xlsx.writeBuffer()); };
async function book(anchors, rels = '') {
  const zip = await JSZip.loadAsync(await blank());
  zip.file('xl/drawings/drawing1.xml', `<xdr:wsDr>${anchors}</xdr:wsDr>`);
  zip.file('xl/drawings/_rels/drawing1.xml.rels', `<Relationships>${rels}</Relationships>`);
  zip.file('xl/worksheets/_rels/sheet1.xml.rels', `<Relationships><Relationship Id="rId1" Type="${R}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`);
  return zip.generateAsync({ type: 'uint8array' });
}
const save = async (list, edit = (d) => d) => addCharts(await blank(), [], {}, [], list.map((s) => ({ ...fromShapeDrawing(sh, edit(shapeDrawing(sh, s))), sheet: '표' })));

test('도형의 모양과 글을 읽고, 저장해 다시 읽어도 같다', async () => {
  const one = await readShapes(await book(anchor(sp()) + anchor(line, [1, 2, 4, 2])), sidOf, null);
  const { look } = one.shapes[0].data;
  assert.deepEqual([look.geom, look.fill, look.lineW, look.anchor, look.paras[0].align], ['rect', '#FFEE00', 2, 'ctr', 'ctr']);
  assert.deepEqual([look.paras[0].runs[0].t, look.paras[0].runs[0].size, look.paras[0].runs[0].b], ['결재 <1>', 14, true]);
  const two = await readShapes(await save(one.shapes), sidOf, null);
  assert.deepEqual(two.shapes.map((x) => [x.from, x.to, x.data.look, x.data.editAs]), one.shapes.map((x) => [x.from, x.to, x.data.look, x.data.editAs]));
  assert.match(two.shapes[0].data.xml, /name="가 &amp; 나"/);
});
test('높이가 0 인 선은 화면에서 잡을 수 있게 띄우고, 옮겨 저장해도 기울지 않는다', async () => {
  const { shapes } = await readShapes(await book(anchor(line, [1, 2, 4, 2])), sidOf, null);
  assert.equal(shapeDrawing(sh, shapes[0]).transform.height, 12);
  const moved = (d) => ({ ...d, sheetTransform: { ...d.sheetTransform, from: { column: 2, columnOffset: 0, row: 6, rowOffset: 0 }, to: { column: 5, columnOffset: 0, row: 6, rowOffset: 12 } } });
  const [x] = (await readShapes(await save(shapes, moved), sidOf, null)).shapes;
  assert.deepEqual([x.from.row, x.from.rowOffset, x.to.row, x.to.rowOffset], [6, 0, 6, 0]);
});
test('묶음 속 도형을 풀고, 90도 돌린 것은 앵커의 가로세로를 바꾼다', async () => {
  const g = `<xdr:grpSp><xdr:nvGrpSpPr/><xdr:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9" cy="9"/><a:chOff x="0" y="0"/><a:chExt cx="1905000" cy="952500"/></a:xfrm></xdr:grpSpPr>${sp()}${sp({ rot: 5400000 })}</xdr:grpSp>`;
  const { shapes } = await readShapes(await book(anchor(g)), sidOf, null);
  const at = shapes.map((s) => { const t = shapeDrawing(sh, s).transform; return [t.left, t.top, t.width, t.height]; });
  assert.deepEqual(at, [[100, 100, 200, 100], [150, 50, 100, 200]]);
});
test('링크는 안전한 것만 남기고 버린 수를 센다. 매크로 이름은 지운다', async () => {
  const hl = (i) => `<a:hlinkClick r:id="h${i}"/>`;
  const rel = (i, u) => `<Relationship Id="h${i}" Type="${R}/hyperlink" Target="${u}" TargetMode="External"/>`;
  const b = await book(anchor(sp({ link: hl(1), macro: '[0]!Run' })) + anchor(sp({ link: hl(2), runLink: hl(1) })), rel(1, 'https://example.com/?a=1&amp;b=2') + rel(2, 'file:///C:/x.exe'));
  const one = await readShapes(b, sidOf, null);
  assert.equal(one.lostLinks, 2);
  assert.ok(!/Run|hlink/.test(one.shapes.map((s) => s.data.xml).join('')));
  const two = await readShapes(await save(one.shapes), sidOf, null);
  assert.deepEqual(two.shapes.map((s) => s.data.link && s.data.link.target), ['https://example.com/?a=1&b=2', undefined]);
});
test('다른 부품이 필요하거나 대체 표시가 든 도형은 담지 않는다', async () => {
  assert.equal(cleanShape(sp({ fill: '<a:blipFill><a:blip r:embed="rId9"/></a:blipFill>' })), null);
  const r = await readShapes(await book(anchor(`<mc:AlternateContent><mc:Choice>${sp()}</mc:Choice></mc:AlternateContent>`)), sidOf, null);
  assert.equal(r.shapes.length, 0);
});
test('테마 색과 밝기를 읽고, 저장해도 원본 테마가 남는다', async () => {
  const theme = '<a:theme xmlns:a="x"><a:accent1><a:srgbClr val="112233"/></a:accent1></a:theme>';
  const c = parseThemeColors(theme);
  assert.equal(colorOf('<a:schemeClr val="accent1"/>', c), '#112233');
  assert.equal(colorOf('<a:srgbClr val="808080"><a:shade val="50000"/></a:srgbClr>', c), '#404040');
  assert.equal(colorOf('<a:srgbClr val="FF0000"><a:alpha val="50000"/></a:srgbClr>', c), 'rgba(255,0,0,0.5)');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blank());
  const zip = await JSZip.loadAsync(await snapshotToXlsxBytes(excelToSnapshot(wb).snapshot, { theme }));
  assert.equal(await zip.file('xl/theme/theme1.xml').async('string'), theme);
});
