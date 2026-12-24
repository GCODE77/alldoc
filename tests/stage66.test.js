// 66단계: 시간 입력 제한, 보호된 시트의 편집 허용 범위, 묶음 접고 펴기. 시험 파일은 진짜 엑셀로 만들었다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import JSZip from 'jszip';
import { ExcelJS, excelToSnapshot, snapshotToXlsxBytes } from '../src/xlsx/univer/convert.js';
import { readKeep } from '../src/xlsx/univer/keep.js';
import { readValidations, validationXml } from '../src/xlsx/univer/validations.js';
import { createRequire } from 'node:module';
import { followInsert, foldPlan, groupsOf, isShut, pickGroup } from '../src/xlsx/univer/outline.js';

const src = fs.readFileSync(new URL('./fixtures_stage66.xlsx', import.meta.url));
async function run(change = (x) => x) {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(src);
  const keep = await readKeep(src);
  const { snapshot, lost } = excelToSnapshot(wb, { keep, dv: await readValidations(src) });
  const names = change(keep.prints.map((p) => ({ ...p, sid: 'sheet1' })));
  const zip = await JSZip.loadAsync(await snapshotToXlsxBytes(snapshot, { names, livePrint: true }));
  return { lost, xml: await zip.file('xl/worksheets/sheet1.xml').async('string'), wb: await zip.file('xl/workbook.xml').async('string') };
}

test('시간 제한은 시간 제한으로 남는다', async () => {
  const { lost, xml } = await run();
  assert.deepEqual(lost, []);
  assert.equal((xml.match(/<dataValidation type="time"/g) || []).length, 3);
  assert.match(xml, /<dataValidation type="time"[^>]*sqref="L1:L4"><formula1>\$J\$1<\/formula1>/);
  const rule = { type: 'time', formula1: '9:00', formula2: '18:00' };
  assert.match(validationXml(rule, 'A1'), /type="time".*<formula1>0.375<\/formula1><formula2>0.75</);
  assert.match(validationXml({ ...rule, type: 'whole', formula1: '1', formula2: '2' }, 'A1'), /type="whole"/); // 종류를 바꿨으면 바꾼 대로
});

test('편집 허용 범위가 남고 행을 따라가며, 이름으로 새지 않는다', async () => {
  const a = await run();
  assert.match(a.xml, /<sheetProtection [^>]*\/><protectedRanges><protectedRange [^>]*name="입력칸"[^>]* sqref="B2:B5 D7"[^>]*\/><protectedRange [^>]*sqref="F1:F3"/);
  assert.doesNotMatch(a.wb, /AllDoc/);
  const b = await run((l) => l.map((n, i) => ({ ...n, ref: i ? '#REF!' : n.ref.replace('$D$7', '$D$9').replace("'가 나'!$B$2:$B$5", '#REF!') })));
  assert.match(b.xml, /sqref="D9"/);
  assert.equal((b.xml.match(/<protectedRange /g) || []).length, 1);
});

test('묶음: 고르기, 접기, 펴기', () => {
  // 1~8 단계 1, 그 안 2~4 단계 2(요약 줄 5)
  const lv = new Map([1, 2, 3, 4, 5, 6, 7, 8].map((i) => [i, i >= 2 && i <= 4 ? 2 : 1]));
  const gs = groupsOf(lv);
  assert.deepEqual(gs.map((g) => [g.level, g.start, g.end, g.sum]), [[1, 1, 8, 9], [2, 2, 4, 5]]);
  assert.equal(pickGroup(gs, 3).level, 2); assert.equal(pickGroup(gs, 7).level, 1);
  assert.equal(pickGroup(gs, 5).level, 2); assert.equal(pickGroup(gs, 9).level, 1); assert.equal(pickGroup(gs, 20), null);
  const st = (hid, marks) => ({ hidden: (i) => hid.includes(i), marked: (i) => marks.includes(i) });
  assert.deepEqual(foldPlan(gs, [gs[0]], true, st([2, 3, 4], [5])).hide, [[1, 1], [5, 8]]);
  // 안쪽을 접어 둔 채 바깥을 펴면 안쪽은 접힌 채
  const all = [1, 2, 3, 4, 5, 6, 7, 8];
  assert.equal(isShut(gs[0], st(all, []).hidden), true);
  assert.deepEqual(foldPlan(gs, [gs[0]], false, st(all, [5, 9])).show, [[1, 1], [5, 8]]);
  assert.deepEqual(foldPlan(gs, gs, false, st(all, [5, 9])).show, [[1, 8]]);
  assert.equal(groupsOf(lv, false)[0].sum, 0);
});

test('묶음 안에 넣은 줄은 앞줄의 묶음을 이어받는다(기준은 진짜 엑셀)', async () => {
  const req = createRequire(import.meta.url); const c = req('@univerjs/core'); const S = req('@univerjs/sheets'); const E = req('@univerjs/engine-formula');
  const orig = '12333222211222111111'; const lvOf = (m, n) => Array.from({ length: n }, (_, i) => 1 + ((((m[i] || {}).custom || {}).xl || {}).lv || 0)).join('');
  const want = { 2: '11123332222112221111', 3: '12223332222112221111', 4: '12333332222112221111', 6: '12333332222112221111', 7: '12333222222112221111', 10: '12333222222112221111', 12: '12333222211112221111', 15: '12333222211222221111' };
  const cols = { 3: '111222111', 4: '112222111', 6: '112222111' };
  const data = (s) => Object.fromEntries([...s].map((x, i) => [i, x - 1 ? { custom: { xl: { lv: x - 1 } } } : {}]));
  for (const [isRow, set] of [[true, want], [false, cols]]) for (const [at, exp] of Object.entries(set)) {
    const u = new c.Univer({ logLevel: 0, locale: 'enUS', locales: { enUS: {} } });
    for (const p of [E.UniverFormulaEnginePlugin, S.UniverSheetsPlugin]) u.registerPlugin(p);
    const book = u.createUnit(c.UniverInstanceType.UNIVER_SHEET, { id: 'b', sheetOrder: ['s'], sheets: { s: { id: 's', name: 's', rowCount: 40, columnCount: 12, cellData: {}, rowData: data(orig), columnData: data('11222111') } } });
    const i = u.__getInjector(); const instances = i.get(c.IUniverInstanceService); instances.focusUnit('b'); const cs = i.get(c.ICommandService);
    followInsert({ interceptor: i.get(S.SheetInterceptorService), instances, ROW: S.SetRowDataMutation.id, COL: S.SetColDataMutation.id });
    const see = () => { const s = book.save().sheets.s; return lvOf(isRow ? s.rowData : s.columnData, isRow ? 20 : 9); };
    const was = see(); const a = at - 1;
    const range = isRow ? { startRow: a, endRow: a + 1, startColumn: 0, endColumn: 11 } : { startRow: 0, endRow: 39, startColumn: a, endColumn: a };
    await cs.executeCommand(isRow ? 'sheet.command.insert-row' : 'sheet.command.insert-col', { unitId: 'b', subUnitId: 's', range, direction: isRow ? c.Direction.UP : c.Direction.LEFT });
    assert.equal(see(), exp, (isRow ? '행 ' : '열 ') + at);
    await cs.executeCommand(c.UndoCommand.id); assert.equal(see(), was);
    u.dispose();
  }
});
