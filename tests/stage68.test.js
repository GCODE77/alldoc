// 68단계: 입력 제한의 시간 종류, 63~67단계 재검토에서 찾은 오류
import test from 'node:test';
import assert from 'node:assert/strict';
import { addTimeRule, timeText, timeValue } from '../src/xlsx/univer/timerule.js';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import { readValidations, validationXml } from '../src/xlsx/univer/validations.js';
import { arraySize, ExcelJS, excelToSnapshot, rangeText, safeUrl, snapshotToExcel, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';
import { readKeep } from '../src/xlsx/univer/keep.js';
import { groupsOf } from '../src/xlsx/univer/outline.js';
import { clampRefs } from '../src/xlsx/univer/limits.js';
import { applyLinks, splitLinks } from '../src/xlsx/univer/links.js';
import { followClear, followCopy } from '../src/xlsx/univer/follow.js';
import { followShrink } from '../src/xlsx/univer/shrinkfix.js';

test('시각과 엑셀 숫자를 잃는 것 없이 오간다', () => {
  for (let s = 0; s < 86400; s += 7) assert.equal(timeValue(timeText(s / 86400)), s / 86400);
  assert.equal(timeText('0.70833333333333337'), '17:00'); assert.equal(timeText(0.123456), null); assert.equal(timeText(1), null); assert.equal(timeText(''), null);
  for (const x of ['24:00', '9:60', '9', '', null, '=A1']) assert.equal(timeValue(x), null);
  // 끝 시각을 반올림해 적으면 엑셀에서 17:00 이 "17:00 이하"에 걸린다
  assert.equal(Number(/<formula1>([^<]*)/.exec(validationXml({ type: 'time', operator: 'lessThanOrEqual', formula1: '17:00' }, 'A1'))[1]), 17 / 24);
  assert.equal(validationXml({ type: 'time', formula1: '아침' }, 'A1'), '');
});

test('소수 제한이 등록될 때 시간 제한도 한 번만 등록되고, 판정은 숫자로 화면은 시각으로 한다', async () => {
  class Reg { constructor() { this.m = new Map(); } register(v) { this.m.set(v.id, v); } getValidatorItem(id) { return this.m.get(id); } }
  class Dec { constructor() { this.id = 'decimal'; this.formulaInput = undefined; } async parseFormula(r) { return [r.formula1, r.formula2]; } validatorFormula(r) { return r.formula1; } generateRuleName(r) { return r.formula1 + '~' + r.formula2; } generateRuleErrorMessage(r) { return r.formula1; } }
  addTimeRule(Reg, () => '시간'); addTimeRule(Reg, () => '두 번째');
  const reg = new Reg(); const dec = new Dec(); reg.register(dec);
  const v = reg.getValidatorItem('time');
  assert.deepEqual([v.id, v.title, reg.m.size], ['time', '시간', 2]);
  dec.formulaInput = 'x'; assert.equal(v.formulaInput, 'x');
  assert.deepEqual(await v.parseFormula({ formula1: '9:00', formula2: '=B1' }), [0.375, '=B1']);
  assert.equal(v.generateRuleName({ formula1: 0.375, formula2: '18:00' }), '9:00~18:00');
});

// ---------- 63~67단계를 다시 검토해 찾은 오류 ----------
const req = createRequire(import.meta.url);
const c = req('@univerjs/core'); const S = req('@univerjs/sheets'); const E = req('@univerjs/engine-formula'); const SF = req('@univerjs/sheets-formula');
const SHEET = 'xl/worksheets/sheet1.xml';
async function open(build, edit = (x) => x) {
  const w = new ExcelJS.Workbook(); build(w.addWorksheet('S'), w);
  const z = await JSZip.loadAsync(await w.xlsx.writeBuffer()); z.file(SHEET, edit(await z.file(SHEET).async('string')));
  const b = await z.generateAsync({ type: 'uint8array' });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(b); const keep = await readKeep(b);
  const o = excelToSnapshot(wb, { keep, dv: await readValidations(b) });
  return { ...o, names: keep.prints.map((p) => ({ ...p, sid: 'sheet1' })) };
}
async function save(o, x = {}) {
  const b = await snapshotToXlsxBytes(o.snapshot, { names: o.names, livePrint: true, ...x });
  if (process.env.OUT68 && x.out) fs.writeFileSync(process.env.OUT68 + '/' + x.out + '.xlsx', b);
  const z = await JSZip.loadAsync(b);
  return { b, xml: (p = 'worksheets/sheet1.xml') => z.file('xl/' + p).async('string') };
}
async function boot(o) {
  const u = new c.Univer({ logLevel: 0, locale: 'enUS', locales: { enUS: {} } });
  for (const p of [E.UniverFormulaEnginePlugin, S.UniverSheetsPlugin, SF.UniverSheetsFormulaPlugin]) u.registerPlugin(p);
  const book = u.createUnit(c.UniverInstanceType.UNIVER_SHEET, o.snapshot); const i = u.__getInjector();
  const instances = i.get(c.IUniverInstanceService); instances.focusUnit(o.snapshot.id);
  const commands = i.get(c.ICommandService); const interceptor = i.get(S.SheetInterceptorService); const names = i.get(E.IDefinedNamesService);
  followClear({ interceptor, instances, selections: () => [], SET: S.SetRangeValuesMutation.id });
  followCopy({ interceptor, instances, commands, names });
  followShrink({ interceptor, instances, model: i.get(E.FormulaDataModel), lexer: i.get(E.LexerTreeBuilder), names, SET: S.SetRangeValuesMutation.id, REF: E.sequenceNodeType.REFERENCE, read: E.deserializeRangeWithSheet, write: E.serializeRangeToRefString });
  for (const n of o.names) commands.syncExecuteCommand('formula.mutation.set-defined-name', { unitId: 'wb1', id: n.name, name: n.name, formulaOrRefString: n.ref, localSheetId: n.sid, hidden: true });
  await new Promise((r) => setTimeout(r, 100));
  const run = (id, p = {}) => commands.executeCommand('sheet.command.' + id, { unitId: 'wb1', subUnitId: 'sheet1', ...p });
  return { u, book, names, run, undo: () => commands.executeCommand(c.UndoCommand.id), snap: () => ({ ...o, snapshot: { ...o.snapshot, ...book.getSnapshot() } }) };
}
const box = (startRow, startColumn, endRow = startRow, endColumn = startColumn) => ({ startRow, endRow, startColumn, endColumn });

test('줄이 아주 많아도 저장된다', () => {
  const rowData = {}; for (let i = 0; i < 200000; i++) rowData[i] = { h: 20, ia: 0 };
  const wb = snapshotToExcel({ id: 'x', sheetOrder: ['a'], styles: {}, sheets: { a: { id: 'a', name: 'S', cellData: { 0: { 0: { v: 1, t: 2 } } }, rowData } } });
  assert.equal(wb.worksheets[0].getCell('A1').value, 1);
  assert.equal(groupsOf(new Map(Array.from({ length: 200000 }, (_, i) => [i, 1]))).length, 1);
});

test('시트 한도를 넘은 범위와 참조는 잘라서 적는다', async () => {
  assert.equal(rangeText(box(0, 0, 1048577)), 'A1:A1048576'); assert.equal(rangeText(box(1048576, 0, 1048577)), '');
  for (const [a, b] of [['SUM(A1:A1048578)', 'SUM(A1:A1048576)'], ["'A9999999'!$B$2:$B$1048577+1", "'A9999999'!$B$2:$B$1048576+1"], ['A1048577', '#REF!'], ['"A1048577"&A1', '"A1048577"&A1'], ['ZZZ1+LOG10(5)', 'ZZZ1+LOG10(5)'], ['A1:XFF2', 'A1:XFD2'], ['A1:A1048576', 'A1:A1048576'], ['매출A1048577+1', '매출A1048577+1']]) assert.equal(clampRefs(a), b);
  const o = await open((s) => { s.getCell('A1').value = 1; }, (x) => x.replace('<pageMargins', '<dataValidations count="1"><dataValidation type="whole" sqref="A1:A1048576"><formula1>1</formula1><formula2>5</formula2></dataValidation></dataValidations><pageMargins'));
  const r = o.snapshot.resources.find((x) => /DATA_VALIDATION/.test(x.name)); const d = JSON.parse(r.data); d.sheet1[0].ranges[0].endRow += 2; r.data = JSON.stringify(d);
  assert.match(await (await save(o, { out: 'limit' })).xml(), /sqref="A1:A1048576"/);
});

test('배열 수식: 이웃 배열과 겹치지 않고, 건드리지 않은 크기는 그대로, 새로 쓴 수식은 새 수식대로, 칸 서식도 남는다', async () => {
  const put = (s, at, formula, ref) => { s.getCell(at).value = { formula, shareType: 'array', ref, result: 1 }; };
  const o = await open((s) => { for (let i = 1; i < 4; i++) { s.getCell(i, 1).value = i; s.getCell(i, 2).value = i * 10; } put(s, 'C2', 'A2:A3*2', 'C2:C3'); put(s, 'D1', 'B1:B3*2', 'D1:D3'); put(s, 'F1', 'A1:A3*2', 'F1:G3'); s.getCell('D2').value = 40; s.getCell('D2').numFmt = 'yyyy-mm-dd'; });
  const x = await (await save(o, { shownValue: () => 7, arrayOf: () => [3, 1], out: 'arrays' })).xml();
  assert.deepEqual([...x.matchAll(/t="array" ref="([^"]*)"/g)].map((m) => m[1]).sort(), ['C2:C3', 'D1:D3', 'F1:G3']);
  assert.match(x, /<c r="D2" s="[1-9]/);
  const was = [3, 1, '=A1:A3*2'];
  assert.deepEqual(arraySize(was, '=A1:A4*2', [4, 1]), [4, 1]); assert.equal(arraySize(was, '=1+1', null), null);
  assert.deepEqual(arraySize([1, 1, '=SUM(A1:A2*2)'], '=SUM(A1:A3*2)', null), [1, 1]); assert.deepEqual(arraySize([3, 2, '=A1:A3*2'], '=A2:A4*2', [3, 1]), [3, 2]);
});

test('줄 서식 위의 서식 없는 칸은 서식 없는 채로 남는다', async () => {
  const o = await open((s) => { s.getRow(2).numFmt = 'yyyy-mm-dd'; s.getCell('A2').value = 5; s.getCell('A2').style = {}; s.getCell('B2').value = 6; });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await save(o, { out: 'plain' })).b); const s = wb.worksheets[0];
  assert.equal(s.getCell('A2').value, 5); assert.ok(!s.getCell('A2').numFmt || s.getCell('A2').numFmt === 'General'); assert.equal(s.getCell('B2').numFmt, 'yyyy-mm-dd');
});

test('데이터 막대가 있어도 페이지 나누기는 제자리에, 부분 서식 글의 _x0041_ 도 그대로', async () => {
  const o = await open((s) => { for (let i = 1; i < 9; i++) s.getCell(i, 1).value = i; s.addConditionalFormatting({ ref: 'A1:A8', rules: [{ type: 'dataBar', cfvo: [{ type: 'min' }, { type: 'max' }], color: { argb: 'FF638EC6' }, gradient: false, minLength: 0, maxLength: 100 }] }); s.getRow(4).addPageBreak(); s.getCell('C1').value = { richText: [{ text: 'q_x005F_x0041_' }, { font: { bold: true }, text: 'z' }] }; });
  const out = await save(o, { out: 'bar' }); const x = await out.xml();
  assert.ok(x.indexOf('<rowBreaks') > x.lastIndexOf('</conditionalFormatting>')); assert.match(x, /<rowBreaks/);
  assert.match(await out.xml('sharedStrings.xml'), /q_x005F_x0041_/); assert.ok(!/_x005F_x005F_/.test(await out.xml('sharedStrings.xml')));
});

test('내용을 지워도 잠금 해제는 남고, 되돌리면 처음과 같다', async () => {
  const a = await boot(await open((s) => { for (const k of ['B2', 'B3']) { s.getCell(k).value = 5; s.getCell(k).protection = { locked: false }; } s.getCell('C1').value = { formula: 'A1:A3*2', shareType: 'array', ref: 'C1:C3', result: 1 }; }));
  const cells = () => JSON.parse(JSON.stringify(a.book.getSnapshot().sheets.sheet1.cellData)); const was = cells();
  await a.run('clear-selection-content', { ranges: [box(0, 1, 2, 2)] });
  assert.equal(/arr/.test(JSON.stringify(cells())), false);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await save(a.snap())).b);
  assert.equal(wb.worksheets[0].getCell('B2').protection.locked, false); assert.equal(wb.worksheets[0].getCell('B2').value, null);
  await a.undo(); assert.deepEqual(cells(), was); a.u.dispose();
});

test('시트를 복사하면 인쇄 영역과 편집 허용 범위도 새 시트 것이 생긴다', async () => {
  const a = await boot(await open((s) => { s.getCell('A1').value = 1; s.pageSetup.printArea = 'A1:B3'; }, (x) => x.replace('</sheetData>', '</sheetData><sheetProtection sheet="1"/><protectedRanges><protectedRange name="r" sqref="B2:B4"/></protectedRanges>')));
  await a.run('copy-sheet'); await a.undo(); await a.run('copy-sheet');
  const o = a.snap(); const list = Object.values(a.names.getDefinedNameMap('wb1')).map((n) => ({ name: n.name, ref: n.formulaOrRefString, sid: n.localSheetId, hidden: true }));
  const out = await save({ ...o, names: list }, { out: 'copy' });
  assert.match(await out.xml('worksheets/sheet2.xml'), /<protectedRange name="r" sqref="B2:B4"/); assert.match(await out.xml(), /<protectedRange name="r" sqref="B2:B4"/);
  const title = o.snapshot.sheets[o.snapshot.sheetOrder[1]].name; const wb = await out.xml('workbook.xml');
  assert.ok(wb.includes('localSheetId="1">' + "'" + title + "'!$A1:$B3"), wb.match(/<definedNames.*<\/definedNames>/)[0]); a.u.dispose();
});

test('당겨 지우기: 사라지는 참조가 섞여 있어도 줄일 참조만 줄인다', async () => {
  const a = await boot(await open((s) => { for (let i = 1; i < 9; i++) s.getCell(i, 2).value = i; s.getCell('H1').value = { formula: 'IFERROR(B4,0)+SUM(B2:B5)+G9', result: 1 }; }));
  await a.run('delete-range-move-left', { range: box(3, 1, 4, 1) });
  assert.equal(a.book.getSnapshot().sheets.sheet1.cellData[0][7].f, '=IFERROR(#REF!,0)+SUM(B2:B3)+G9'); a.u.dispose();
});

test('링크가 걸린 수식, 숫자, 부분 서식 칸은 내용과 링크가 모두 남고, 여러 칸 링크와 시트 안 링크도 남는다', async () => {
  const w = new ExcelJS.Workbook(); const s = w.addWorksheet('S');
  s.getCell('A1').value = 5; s.getCell('A2').value = { formula: 'A1*2', result: 10 }; s.getCell('A3').value = { richText: [{ text: '가' }, { font: { bold: true }, text: '나' }] }; s.getCell('A4').value = true; s.getCell('A5').value = '글'; s.getCell('B1').value = 1; s.getCell('B2').value = 2; s.getCell('C1').value = '안으로';
  const z = await JSZip.loadAsync(await w.xlsx.writeBuffer());
  z.file(SHEET, (await z.file(SHEET).async('string')).replace('<pageMargins', '<hyperlinks>' + ['A1', 'A2', 'A3', 'A4', 'A5', 'B1:B2'].map((r) => '<hyperlink ref="' + r + '" r:id="rId9" tooltip="a&amp;b"/>').join('') + '<hyperlink ref="C1" location="S!A1"/></hyperlinks><pageMargins'));
  z.file('xl/worksheets/_rels/sheet1.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/?a=1&amp;b=2" TargetMode="External"/></Relationships>');
  const apart = await splitLinks(await z.generateAsync({ type: 'uint8array' }), safeUrl);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(apart.bytes); const o = excelToSnapshot(wb); applyLinks(o.snapshot, apart.links);
  const cd = o.snapshot.sheets.sheet1.cellData;
  assert.equal(cd[0][0].v, 5); assert.equal(cd[1][0].f, '=A1*2'); assert.equal(cd[4][0].p.body.customRanges[0].properties.url, 'https://example.com/?a=1&b=2');
  const out = await save({ ...o, names: [] }, { out: 'links' }); const x = await out.xml();
  assert.match(x, /<c r="A2"[^>]*><f>A1\*2<\/f>/); assert.match(x, /<hyperlink ref="C1" location="S!A1"\/>/);
  assert.deepEqual([...x.matchAll(/<hyperlink ref="([^"]*)"/g)].map((m) => m[1]).sort(), ['A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'C1']);
  assert.equal((x.match(/tooltip="a&amp;b"/g) || []).length, 7); // 보통 글 칸(A5)의 설명도 남는다
  assert.equal((await splitLinks(out.b, safeUrl)).links.get('S').length, 8); // 다시 열어도 같다
});
