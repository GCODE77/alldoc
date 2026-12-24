// 64단계: 칸을 넣고 지우고 옮길 때 조건부 서식, 입력 제한, 차트의 범위가 진짜 엑셀과 같게 간다. 기준(fixtures_stage64.json)은 엑셀에서 직접 뽑았다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import JSZip from 'jszip';
import { createRequire } from 'node:module';
import { opOf, shiftRange, shiftRule } from '../src/xlsx/univer/refshift.js';
import { readValidations, validationXml } from '../src/xlsx/univer/validations.js';
import { ExcelJS, excelToSnapshot, parseRef, rangeText, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';

const req = createRequire(import.meta.url);
const { Rectangle } = req('@univerjs/core');
const E = req('@univerjs/engine-formula');
const want = JSON.parse(fs.readFileSync(new URL('./fixtures_stage64.json', import.meta.url), 'utf8'));
const env = { lexer: new E.LexerTreeBuilder(), REF: E.sequenceNodeType.REFERENCE, read: E.deserializeRangeWithSheet, write: E.serializeRangeToRefString, merge: (l) => Rectangle.mergeRanges(l) };
const rows = (a, b) => ({ startRow: a - 1, endRow: b - 1, startColumn: 0, endColumn: 25 });
const cols = (a, b) => ({ startRow: 0, endRow: 99, startColumn: a, endColumn: b });
const one = (id, a) => ['sheet.command.' + id, { range: typeof a === 'string' ? parseRef(a) : a }];
const OPS = {
  insRow: one('insert-row', rows(4, 5)), delRow: one('remove-row', rows(4, 4)), delEdge: one('remove-row', rows(7, 9)), delTop: one('remove-row', rows(2, 3)), insCol: one('insert-col', cols(1, 1)), delCol: one('remove-col', cols(2, 2)),
  delLeft: one('delete-range-move-left', 'B7:B8'), delUp: one('delete-range-move-up', 'A4:B4'), delMid: one('delete-range-move-left', 'B4:B5'), insDown: one('insert-range-move-down', 'A4:C4'), insRight: one('insert-range-move-right', 'B4:B5'),
  cut: ['sheet.command.move-range', { fromRange: parseRef('B2:B8'), toRange: parseRef('J2:J8') }],
};
const go = (op, ref, fs) => shiftRule(op, ref.split(',').map(parseRef), fs, env) || [{ ranges: ref.split(',').map(parseRef), formulas: fs }];
const cells = (list) => list.flatMap((x) => x.ranges).flatMap((r) => { const o = []; for (let i = r.startRow; i <= r.endRow; i++) for (let c = r.startColumn; c <= r.endColumn; c++) o.push(rangeText({ startRow: i, endRow: i, startColumn: c, endColumn: c })); return o; }).sort();
const text = (list) => list.map((x) => x.ranges.map(rangeText).sort().join(',') + ' ' + x.formulas[0]).sort();

test('엑셀에서 뽑은 12가지와 같다', () => {
  for (const [k, v] of Object.entries(want)) {
    const op = opOf(...OPS[k]);
    const cf = v.cf.map((s) => { const [r, f] = s.split(' '); return r.split(',').sort().join(',') + ' ' + f; }).sort();
    // 가운데 칸을 왼쪽으로 당기면 엑셀은 당겨 온 칸에도 옛 규칙을 남긴다. 앱은 칸과 함께 지운다
    const own = go(op, 'B2:B8', ['']).map((x) => ({ ...x, formulas: ['=50'] }));
    assert.deepEqual(text([...own, ...go(op, 'C2:D8', ['=$B2>50'])]), cf.map((s) => (k === 'delMid' && s === 'B2:B8 =50' ? 'B2:B3,B6:B8 =50' : s)), k);
    assert.deepEqual(cells(go(op, 'E2:E8', [''])), [...v.dv].sort(), k + ' 입력 제한');
    const at = (a) => { const q = shiftRange(op, parseRef(a)); return q && rangeText(q); };
    assert.deepEqual([['B1', 'A2:A8', 'B2:B8'], ['C1', 'A2:A8', 'C2:C8']].map((s) => s.map(at)).filter((s) => s[2]), v.chart, k + ' 차트');
  }
});
test('기준 칸이 다른 줄이거나 고정된 참조, 다른 시트의 참조', () => {
  const ins = opOf(...one('insert-row', rows(4, 4)));
  // 윗줄과 견주는 규칙: 넣은 줄 바로 다음 줄은 여전히 3행을 본다
  const list = go(ins, 'B2:B6', ['=B1<$F$5']);
  const at = (a) => { const p = parseRef(a); const x = list.find((q) => q.ranges.some((r) => p.startRow >= r.startRow && p.startRow <= r.endRow)); return env.lexer.moveFormulaRefOffset(x.formulas[0], 0, p.startRow - x.ranges[0].startRow); };
  assert.deepEqual(['B2', 'B3', 'B5', 'B6', 'B7'].map(at), ['=B1<$F$6', '=B2<$F$6', '=B3<$F$6', '=B5<$F$6', '=B6<$F$6']);
  assert.equal(shiftRule(ins, [parseRef('B2:B3')], ['=B2>1'], env), null); // 닿지 않으면 그대로
  assert.deepEqual(shiftRule(ins, [parseRef('B2:B9')], ['=t!$A$5>1'], { ...env, moves: false, onSheet: (n) => n === 't' })[0].formulas, ['=t!$A$6>1']);
  assert.equal(opOf('sheet.command.move-rows', {}), null);
});

const book = async (xml) => {
  const wb = new ExcelJS.Workbook(); wb.addWorksheet('s').getCell('A1').value = 1; wb.addWorksheet('t');
  const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer()); const p = 'xl/worksheets/sheet1.xml';
  zip.file(p, (await zip.file(p).async('string')).replace(/(<pageMargins)/, xml + '$1'));
  return zip.generateAsync({ type: 'uint8array' });
};
test('칸을 기준으로 한 숫자·날짜 제한, 사용자 지정, 다른 시트 목록(x14)이 저장해도 그대로다', async () => {
  const b = await book('<dataValidations count="3"><dataValidation type="whole" allowBlank="1" showErrorMessage="1" error="a &lt;b&gt;" sqref="E2:E8"><formula1>1</formula1><formula2>$B$8</formula2></dataValidation><dataValidation type="date" operator="greaterThanOrEqual" sqref="C2:C4 C7"><formula1>TODAY()</formula1></dataValidation><dataValidation type="custom" sqref="B2:B9"><formula1>COUNTIF($B$2:$B$9,B2)=1</formula1></dataValidation></dataValidations>');
  const zip = await JSZip.loadAsync(b); const p = 'xl/worksheets/sheet1.xml';
  zip.file(p, (await zip.file(p).async('string')).replace('</worksheet>', '<extLst><ext><x14:dataValidations count="1"><x14:dataValidation type="list" allowBlank="1"><x14:formula1><xm:f>t!$A$1:$A$2</xm:f></x14:formula1><xm:sqref>A2:A9</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst></worksheet>'));
  const src = await zip.generateAsync({ type: 'uint8array' });
  const dv = await readValidations(src);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(src);
  const { snapshot, lost } = excelToSnapshot(wb, { dv });
  assert.equal(lost.includes ? lost.includes('dataValidation') : lost.has('dataValidation'), false);
  const again = await readValidations(await snapshotToXlsxBytes(snapshot));
  assert.deepEqual(again.get('s'), dv.get('s'));
  assert.deepEqual(dv.get('s').map((v) => [v.sqref, v.formula1, v.formula2]), [['E2:E8', '1', '=$B$8'], ['C2:C4 C7', '=TODAY()', ''], ['B2:B9', '=COUNTIF($B$2:$B$9,B2)=1', ''], ['A2:A9', '=t!$A$1:$A$2', '']]);
});
test('앱에서 만든 규칙도 엑셀이 읽는 글로 쓴다', () => {
  const x = (dv) => validationXml(dv, 'A1').replace(/^.*?<formula1>/, '').replace(/<\/data.*$/, '');
  assert.equal(x({ type: 'date', formula1: '2026/01/05', formula2: '2026-01-06 12:00' }), '46027</formula1><formula2>46028.5</formula2>');
  assert.equal(x({ type: 'list', formula1: '예,"아니오"' }), '"예,""아니오"""</formula1>');
  assert.equal(validationXml({ type: 'whole', formula1: 'NaN' }, 'A1'), '');
  assert.equal(validationXml({ type: 'checkbox', formula1: '1' }, 'A1'), '');
});
