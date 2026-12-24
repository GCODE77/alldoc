// 65단계: 앱에 고치는 화면이 없는 설정도 저장하면 남는다. 시험 파일은 진짜 엑셀로 만들었다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import JSZip from 'jszip';
import { ExcelJS, excelToSnapshot, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';
import { livePrint, readKeep } from '../src/xlsx/univer/keep.js';

const src = fs.readFileSync(new URL('./fixtures_stage65.xlsx', import.meta.url));
const load = async (b) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(b); return wb; };
const open = async () => { const keep = await readKeep(src); const { snapshot, lost } = excelToSnapshot(await load(src), { keep }); const names = keep.prints.map((p) => ({ ...p, sid: Object.values(snapshot.sheets).find((x) => x.name === p.sheet).id })); return { keep, snapshot, lost, names }; };
const save = async (o, opts = {}) => { const b = await snapshotToXlsxBytes(o.snapshot, { names: o.names, livePrint: true, ...opts }); const zip = await JSZip.loadAsync(b); return { b, xml: (p) => zip.file('xl/' + p).async('string') }; };

test('보호, 묶기, 쪽 나눔, 보기 설정, 문서 정보가 남는다', async () => {
  const o = await open();
  assert.deepEqual(o.lost, []);
  const { xml, b } = await save(o);
  const [s1, s2, wb] = [await xml('worksheets/sheet1.xml'), await xml('worksheets/sheet2.xml'), await xml('workbook.xml')];
  assert.match(s1, /<\/sheetData><sheetProtection [^>]*hashValue="[^"]+"[^>]*\/>/);
  assert.match(s1, /<outlinePr summaryBelow="0"\/><pageSetUpPr/); // 순서가 바뀌면 엑셀이 파일을 열지 못한다
  assert.match(s1, /<row r="4"[^>]*outlineLevel="2"/);
  assert.deepEqual([...s1.matchAll(/<row r="(\d+)"[^>]*collapsed="1"/g)].map((m) => m[1]), ['7', '10']); // 원본에서 접힌 자리만
  assert.match(s1, /<sheetView view="pageBreakPreview"/);
  assert.match(s2, /<rowBreaks [^>]*><brk id="5"[^>]*\/><\/rowBreaks><colBreaks [^>]*><brk id="3"/);
  assert.match(s2, /showZeros="0" showRowColHeaders="0" tabSelected="1"/);
  assert.match(wb, /<workbookProtection [^>]*lockStructure="1"\/><bookViews><workbookView activeTab="1"/);
  assert.match(wb, /state="veryHidden"/);
  assert.match(wb, />가!\$A\$1:\$F\$12,가!\$H\$1:\$H\$5</);
  assert.equal((wb.match(/_xlnm\.Print_Area/g) || []).length, 1);
  assert.equal((await load(b)).title, '제목');
});

test('배열 수식은 배열 수식으로 남고, 칸의 특수 서식이 남는다', async () => {
  const { b, xml } = await save(await open());
  const ws = (await load(b)).worksheets[0];
  assert.match(await xml('worksheets/sheet1.xml'), /<f t="array" ref="B2">SUM\(A1:A2\*2\)<\/f>/);
  const st = (a) => ws.getCell(a);
  assert.equal(st('C2').font.underline, 'double'); assert.equal(st('C3').fill.pattern, 'darkGrid'); assert.equal(st('C4').alignment.shrinkToFit, true);
  assert.equal(st('C10').alignment.horizontal, 'centerContinuous'); assert.equal(st('C11').alignment.horizontal, 'fill'); assert.equal(st('C12').alignment.vertical, 'distributed');
  assert.equal(st('E1').protection.locked, false); assert.equal(st('E2').protection.hidden, true);
  assert.match(await xml('sharedStrings.xml'), /x_x005F_x0041_y/);
  assert.match(await xml('styles.xml'), /<cellXfs[^>]*><xf [^>]*><alignment vertical="center"\/>/);
});

test('앱에서 바꾼 서식은 원래 특수 서식보다 우선한다', async () => {
  const o = await open(); const cd = o.snapshot.sheets.sheet1.cellData;
  const re = (r, c, x) => { cd[r][c].s = { ...o.snapshot.styles[cd[r][c].s], ...x }; };
  re(2, 2, { bg: { rgb: '#00FF00' } }); re(9, 2, { ht: 3 });
  const ws = (await load((await save(o)).b)).worksheets[0];
  assert.equal(ws.getCell('C3').fill.pattern, 'solid'); assert.equal(ws.getCell('C10').alignment.horizontal, 'right');
});

test('여러 칸 배열 수식: 채운 칸 값도 적고, 그 자리에 친 값은 지키며, 지금 크기를 따른다', async () => {
  const wb = new ExcelJS.Workbook(); const w = wb.addWorksheet('S');
  for (let r = 1; r <= 3; r++) { w.getCell(r, 1).value = r; }
  w.getCell('C1').value = { formula: 'A1:A3*2', shareType: 'array', ref: 'C1:C3', result: 2 }; w.getCell('C2').value = 4; w.getCell('C3').value = 6;
  const make = async () => ({ snapshot: excelToSnapshot(await load(await wb.xlsx.writeBuffer())).snapshot, names: [] });
  const show = (n) => (s, r, c) => (c === 2 && r < n ? (r + 1) * 2 : null);
  const o = await make();
  assert.equal(o.snapshot.sheets.sheet1.cellData[0][2].v, undefined);
  let x = await (await save(o, { shownValue: show(3) })).xml('worksheets/sheet1.xml');
  assert.match(x, /ref="C1:C3"/); assert.match(x, /<c r="C3"[^>]*><v>6<\/v>/);
  const cell = o.snapshot.sheets.sheet1.cellData[0][2]; // 줄을 넣고 지우면 엔진이 수식의 범위를 고친다
  cell.f = '=A1:A5*2'; x = await (await save(o, { shownValue: show(5), arrayOf: () => [5, 1] })).xml('worksheets/sheet1.xml'); assert.match(x, /ref="C1:C5"/);
  cell.f = '=A1:A2*2'; x = await (await save(o, { shownValue: show(2), arrayOf: () => [2, 1] })).xml('worksheets/sheet1.xml'); assert.match(x, /ref="C1:C2"/);
  cell.f = '=A1:A3*2'; await save(o); // 값을 알려 주지 않아도 저장된다
  o.snapshot.sheets.sheet1.cellData[1] = { ...o.snapshot.sheets.sheet1.cellData[1], 2: { v: 99, t: 2 } };
  x = await (await save(o)).xml('worksheets/sheet1.xml');
  assert.ok(!/t="array"/.test(x)); assert.match(x, /<c r="C2"[^>]*><v>99<\/v>/);
});

test('인쇄 영역은 지금 이름을 따르고, 설정이 없는 파일은 A4 로 적는다', async () => {
  const { snapshot } = await open();
  const s = livePrint(snapshot, 'sheet1', [{ name: '_xlnm.Print_Area', sid: 'sheet1', ref: '가!$A$1:$G$14,가!$I$1:$I$7' }, { name: '_xlnm.Print_Titles', sid: 'sheet1', ref: "='가'!$A:$A,'가'!$1:$2" }]).sheets.sheet1.custom.xl.pageSetup;
  assert.equal(s.printArea, '$A$1:$G$14&&$I$1:$I$7'); assert.equal(s.printTitlesRow, '$1:$2');
  const zip = await JSZip.loadAsync(await snapshotToXlsxBytes({ id: 'x', sheetOrder: ['a'], styles: {}, sheets: { a: { id: 'a', name: 'S', cellData: { 0: { 0: { v: 1, t: 2 } } } } } }));
  assert.match(await zip.file('xl/worksheets/sheet1.xml').async('string'), /<pageSetup paperSize="9"/);
});
