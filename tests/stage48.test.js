// 48단계: 묶음 속 그림, 그림 링크, AI 로 있는 차트 고치기. 전송 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { addCharts } from '../src/xlsx/chart/chartxml.js';
import { fromDrawing, picXml, readImages, toDrawing } from '../src/xlsx/chart/images.js';
import { excelToSnapshot, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';
import { digitWidth, readBaseFont } from '../src/xlsx/univer/colwidth.js';
import { chartLines, parseCellAnswer } from '../src/ai/celledit.js';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const sh = { columnCount: 50, rowCount: 200, defaultColumnWidth: 100, defaultRowHeight: 20, cellData: {} };
const sidOf = (n) => (n === '표' ? 's1' : null);
const xf = (o, e, more = '', attrs = '') => `<a:xfrm${attrs}><a:off x="${o[0]}" y="${o[1]}"/><a:ext cx="${e[0]}" cy="${e[1]}"/>${more}</a:xfrm>`;
const pic = (o, e, link = '') => `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="P">${link}<a:extLst><a:ext uri="{X}"/></a:extLst></xdr:cNvPr><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch/></xdr:blipFill><xdr:spPr>${xf(o, e)}</xdr:spPr></xdr:pic>`;
const grp = (o, e, co, ce, body, attrs = '') => `<xdr:grpSp><xdr:nvGrpSpPr/><xdr:grpSpPr>${xf(o, e, `<a:chOff x="${co[0]}" y="${co[1]}"/><a:chExt cx="${ce[0]}" cy="${ce[1]}"/>`, attrs)}</xdr:grpSpPr>${body}</xdr:grpSp>`;
const anchor = (x) => `<xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>5</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>5</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>15</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>${x}<xdr:clientData/></xdr:twoCellAnchor>`;
const blank = async () => { const wb = new ExcelJS.Workbook(); wb.addWorksheet('표').getCell('A1').value = 1; return wb.xlsx.writeBuffer(); };
async function book(anchors, links = '') {
  const zip = await JSZip.loadAsync(await blank());
  zip.file('xl/media/image1.png', PNG, { base64: true });
  zip.file('xl/drawings/drawing1.xml', `<xdr:wsDr>${anchors}</xdr:wsDr>`);
  zip.file('xl/drawings/_rels/drawing1.xml.rels', `<Relationships><Relationship Id="rId1" Type="${R}/image" Target="../media/image1.png"/>${links}</Relationships>`);
  zip.file('xl/worksheets/_rels/sheet1.xml.rels', `<Relationships><Relationship Id="rId1" Type="${R}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`);
  return zip.generateAsync({ type: 'uint8array' });
}
const boxOf = (im) => { const t = toDrawing(sh, im).transform; return [t.left, t.top, t.width, t.height].map((v) => Math.round(v * 100) / 100); };

test('묶음(묶음 속 묶음 포함)의 그림을 풀어 제자리에 놓는다', async () => {
  // 자리는 왼쪽 100, 위 100, 너비 400, 높이 200. 묶음 안 좌표는 1000 x 1000 부터 800 x 400
  const inner = grp([1400, 1000], [400, 400], [0, 0], [100, 100], pic([50, 50], [50, 50]));
  const { images, lost } = await readImages(await book(anchor(grp([7, 7], [9, 9], [1000, 1000], [800, 400], pic([1000, 1000], [400, 200]) + '<xdr:sp/>' + inner))), sidOf);
  assert.equal(lost, 0);
  assert.deepEqual(images.map(boxOf), [[100, 100, 200, 100], [400, 200, 100, 100]]);
});
test('돌린 묶음의 그림은 잃는 것으로 센다', async () => {
  const r = await readImages(await book(anchor(grp([0, 0], [9, 9], [0, 0], [10, 10], pic([0, 0], [5, 5]), ' rot="600000"')) + anchor(pic([0, 0], [1, 1]))), sidOf);
  assert.deepEqual([r.images.length, r.lost], [1, 1]);
});
test('웹과 문서 안 링크는 남기고, 파일이나 스크립트 주소는 버린다', async () => {
  const urls = [['https://example.com/?a=1&amp;b=2', 1], ['#표!A1', 0], ['file:///C:/x.exe', 1], ['javascript:alert(1)', 1]];
  const b = await book(urls.map((_, i) => anchor(pic([0, 0], [1, 1], `<a:hlinkClick r:id="h${i}" tooltip="가 &amp; 나"/>`))).join(''), urls.map(([u, e], i) => `<Relationship Id="h${i}" Type="${R}/hyperlink" Target="${u}"${e ? ' TargetMode="External"' : ''}/>`).join(''));
  const one = await readImages(b, sidOf);
  assert.deepEqual(one.images.map((x) => x.keep.link && x.keep.link.target), ['https://example.com/?a=1&b=2', '#표!A1', undefined, undefined]);
  const pics = one.images.map((im) => { const x = fromDrawing(sh, toDrawing(sh, im)); return { ...x, sheet: '표', link: x.keep.link, xml: (...a) => picXml(x, ...a) }; });
  const two = await readImages(await addCharts(new Uint8Array(await blank()), [], {}, pics), sidOf);
  assert.deepEqual(two.images.map((x) => x.keep.link), one.images.map((x) => x.keep.link));
});
test('AI 답으로 있는 차트를 고치고 지운다', () => {
  const charts = [{ type: 'col', ref: 'A1:B4', title: '매출' }, { type: 'other', ref: '', title: '' }, { type: 'pie', ref: 'A1:B4', title: '몫' }];
  const snap = { cells: new Map(), covered: new Set(), rows: 100, cols: 26, names: ['표'], name: '표', charts };
  assert.equal(chartLines(charts), '\n[차트1] 세로막대 A1:B4 | 매출\n[차트2] 다른 종류 (범위 여러 곳) | \n[차트3] 원 A1:B4 | 몫');
  const r = parseCellAnswer('[차트1 꺾은선 A1:C4] 새 제목\n[차트 2 원]\n[차트3-]', snap);
  assert.deepEqual([...r.chartEdits], [[0, { type: 'line', ref: 'A1:C4', title: '새 제목', block: { r0: 0, r1: 3, c0: 0, c1: 2 } }], [1, { type: 'pie', ref: '', title: '', block: null }]]);
  assert.deepEqual([[...r.chartDels], r.charts.length, r.bad], [[2], 0, 0]);
  // 바뀐 것이 없으면 넘기고, 없는 번호와 겹친 답은 받지 않는다
  const q = parseCellAnswer('[차트1 세로막대 A1:B4] 매출\n[차트9 원]\n[차트3-]\n[차트3 원] 다시\n[차트 원 A1:B4] 새것', snap);
  assert.deepEqual([q.chartEdits.size, [...q.chartDels], q.charts.length, q.bad], [0, [2], 1, 2]);
  assert.equal(parseCellAnswer('[차트1 원]', { ...snap, charts: undefined }).bad, 1);
});
// Excel 로 잰 값: 맑은 고딕 11 은 기본 열 72px, 열 너비 10(파일에는 10.625)은 85px. Calibri 11 은 64px, 75px
test('열 너비는 기본 글꼴에 맞고, 저장해도 글꼴과 너비가 그대로다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('표');
  ws.getCell('A1').value = 1;
  ws.getColumn(2).width = 10.625;
  const plain = new Uint8Array(await wb.xlsx.writeBuffer());
  const zip = await JSZip.loadAsync(plain);
  const st = await zip.file('xl/styles.xml').async('string');
  zip.file('xl/styles.xml', st.replace(/<font>[\s\S]*?<\/font>/, '<font><sz val="11"/><name val="맑은 고딕"/><charset val="129"/><scheme val="minor"/></font>'));
  const open = async (b) => { const e = new ExcelJS.Workbook(); await e.xlsx.load(b); return excelToSnapshot(e, { font: await readBaseFont(b) }).snapshot; };
  const widths = (s) => { const x = Object.values(s.sheets)[0]; return [x.defaultColumnWidth, x.columnData[1].w]; };
  const one = await open(await zip.generateAsync({ type: 'uint8array' }));
  assert.deepEqual(widths(one), [72, 85]);
  const saved = await snapshotToXlsxBytes(one);
  assert.deepEqual(await readBaseFont(saved), { name: '맑은 고딕', size: 11, charset: 129, scheme: 'minor' });
  assert.deepEqual(widths(await open(saved)), [72, 85]);
  assert.equal(widths(await open(plain))[0], 64);
  assert.deepEqual([digitWidth(null), digitWidth({ name: 'X', size: 11 }), digitWidth({ name: 'Arial', size: 10.5 })], [7, 7, 7]);
});
test('파일에 적힌 기본 열 너비도 저장하면 남는다', async () => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('표', { properties: { defaultColWidth: 15 } }).getCell('A1').value = 1;
  const { snapshot } = excelToSnapshot(wb);
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await snapshotToXlsxBytes(snapshot));
  assert.equal(back.worksheets[0].properties.defaultColWidth, 15);
});
