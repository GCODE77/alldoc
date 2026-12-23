// 47단계: 엑셀 그림 읽기, 화면 개체로 바꾸기, 다시 저장하기. 전송 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { addCharts, specFromBlock } from '../src/xlsx/chart/chartxml.js';
import { fromDrawing, picXml, readImages, sniff, toDrawing } from '../src/xlsx/chart/images.js';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const sh = { columnCount: 50, rowCount: 200, defaultColumnWidth: 64, defaultRowHeight: 20, cellData: {} };
const sidOf = (n) => (n === '표' ? 's1' : null);
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pt = (t, c, r) => `<xdr:${t}><xdr:col>${c}</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>${r}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${t}>`;
const pic = (rid, { xf = '', cut = '', blip = '', sp = '', name = 'P' } = {}) => `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="${name}" descr="가 &lt;나&gt; &amp;"><a:hlinkClick r:id="rId9"/></xdr:cNvPr><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${rid}">${blip}</a:blip>${cut}<a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm${xf}><a:off x="5" y="6"/><a:ext cx="7" cy="8"/></a:xfrm><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>${sp}</xdr:spPr></xdr:pic><xdr:clientData/>`;

async function book(anchors, media = { 'image1.png': PNG }) {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('표').getCell('A1').value = 1;
  const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer());
  const names = Object.keys(media);
  for (const n of names) zip.file('xl/media/' + n, media[n], { base64: true });
  zip.file('xl/drawings/drawing1.xml', `<xdr:wsDr xmlns:xdr="x" xmlns:a="a" xmlns:r="${R}">${anchors}</xdr:wsDr>`);
  zip.file('xl/drawings/_rels/drawing1.xml.rels', '<Relationships>' + names.map((n, i) => `<Relationship Id="rId${i + 1}" Type="${R}/image" Target="../media/${n}"/>`).join('') + '</Relationships>');
  zip.file('xl/worksheets/_rels/sheet1.xml.rels', `<Relationships><Relationship Id="rId1" Type="${R}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`);
  return zip.generateAsync({ type: 'uint8array' });
}
async function save(images, charts = []) {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('표').getCell('A1').value = 1;
  const pics = images.map((im) => { const x = fromDrawing(sh, toDrawing(sh, im)); return { ...x, sheet: '표', xml: (id, rid) => picXml(x, id, rid) }; });
  return addCharts(new Uint8Array(await wb.xlsx.writeBuffer()), charts, { nameOf: () => '표', cellOf: () => ({ v: 1, s: '1' }) }, pics);
}

test('자리, 자르기, 회전, 뒤집기, 테두리, 대체 글이 저장하고 다시 읽어도 같다', async () => {
  const ln = '<a:ln w="50800"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln>';
  const b = await book(['', ' rot="1800000" flipH="1"', ' rot="5400000"', ' rot="16200000" flipV="1"'].map((xf, i) => `<xdr:twoCellAnchor editAs="${i ? 'oneCell' : 'absolute'}">${pt('from', 3, 5 + i * 9)}${pt('to', 7, 8 + i * 9)}${pic('rId1', { xf, cut: i % 2 ? '' : '<a:srcRect l="20000" b="-10000"/>', blip: '<a:lum bright="20000"/><a:extLst><a:ext uri="x"/></a:extLst>', sp: ln })}</xdr:twoCellAnchor>`).join(''));
  const one = await readImages(b, sidOf);
  assert.deepEqual([one.images.length, one.lost], [4, 0]);
  const out = await save(one.images);
  const two = await readImages(out, sidOf);
  const near = (p) => JSON.parse(JSON.stringify(p, (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 + 0 : v)));
  assert.deepEqual(near(two.images), near(one.images));
  assert.equal(one.images[0].keep.descr, '가 &lt;나&gt; &amp;');
  assert.match(one.images[0].keep.sp, /ellipse.*FF0000/);
  assert.equal(one.images[0].keep.blip, '<a:lum bright="20000"/>');
  // 같은 그림은 한 번만 담고, 가리키는 부품이 모두 있다
  const zip = await JSZip.loadAsync(out);
  assert.equal(Object.keys(zip.files).filter((n) => /^xl\/media\/./.test(n)).length, 1);
  assert.match(await zip.file('[Content_Types].xml').async('string'), /Extension="png"/);
  assert.doesNotMatch(await zip.file('xl/drawings/drawing1.xml').async('string'), /hlinkClick/);
});
test('90도 돌린 그림은 화면에서 가로세로가 바뀐 자리로 놓인다', () => {
  const im = { from: { column: 2, columnOffset: 0, row: 2, rowOffset: 0 }, to: { column: 3, columnOffset: 0, row: 12, rowOffset: 0 }, angle: 90, src: 'data:image/png;base64,' + PNG };
  const { width, height, left, top } = toDrawing(sh, im).transform;
  assert.deepEqual([width, height, left + width / 2, top + height / 2], [200, 64, 160, 140]);
});
test('크기만 적힌 자리(oneCell, absolute)도 읽는다', async () => {
  const b = await book(`<xdr:oneCellAnchor>${pt('from', 1, 1)}<xdr:ext cx="952500" cy="476250"/>${pic('rId1')}</xdr:oneCellAnchor><xdr:absoluteAnchor><xdr:pos x="95250" y="190500"/><xdr:ext cx="952500" cy="476250"/>${pic('rId1')}</xdr:absoluteAnchor>`);
  const { images } = await readImages(b, sidOf);
  assert.deepEqual(images.map((x) => { const t = toDrawing(sh, x).transform; return [t.left, t.top, t.width, t.height, x.anchorType]; }), [[74, 20, 100, 50, '0'], [10, 20, 100, 50, '2']]);
});
test('못 다루는 그림은 세어서 알린다: 묶음, 못 그리는 형식, 연결 그림', async () => {
  const b = await book(`<xdr:twoCellAnchor>${pt('from', 1, 1)}${pt('to', 3, 3)}${pic('rId1')}</xdr:twoCellAnchor><xdr:twoCellAnchor>${pt('from', 1, 1)}${pt('to', 3, 3)}<xdr:grpSp>${pic('rId1')}${pic('rId1')}</xdr:grpSp></xdr:twoCellAnchor><xdr:twoCellAnchor>${pt('from', 1, 1)}${pt('to', 3, 3)}${pic('rId2')}</xdr:twoCellAnchor>`, { 'image1.png': PNG, 'image2.emf': 'AQAAAGwAAAA=' });
  const r = await readImages(b, sidOf);
  assert.deepEqual([r.images.length, r.lost], [1, 3]);
  assert.equal(sniff(new Uint8Array([1, 0, 0, 0])), null);
  assert.equal(fromDrawing(sh, { source: 'data:image/webp;base64,AAAA', sheetTransform: {} }), null);
  assert.equal(fromDrawing(sh, { source: 'https://example.com/a.png', sheetTransform: {} }), null);
});
test('그림과 차트가 한 시트에 함께 있어도 번호가 겹치지 않는다', async () => {
  const at = { column: 1, columnOffset: 0, row: 1, rowOffset: 0 }; const to = { ...at, column: 4, row: 9 };
  const { spec } = specFromBlock('col', '', 's1', { r0: 0, r1: 2, c0: 0, c1: 1 }, () => 1);
  const out = await save([{ from: at, to, angle: 0, src: 'data:image/png;base64,' + PNG, keep: {} }], [{ sheet: '표', from: at, to, spec }]);
  const zip = await JSZip.loadAsync(out);
  const rels = await zip.file('xl/drawings/_rels/drawing1.xml.rels').async('string');
  assert.deepEqual([...rels.matchAll(/ Id="([^"]+)"/g)].map((m) => m[1]), ['rId1', 'rId2']);
  assert.match(rels, /rId1"[^>]*image1\.png/);
  assert.match(rels, /rId2"[^>]*chart1\.xml/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(out);
  assert.equal(wb.getWorksheet('표').getImages().length, 1);
});
