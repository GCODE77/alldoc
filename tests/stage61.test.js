// 61단계: 정렬한 줄의 수식이 새 줄을 따라간다(진짜 엑셀의 결과와 같다)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { followSort, shiftRows } from '../src/xlsx/univer/sortfix.js';

const req = createRequire(import.meta.url); // ESM 판은 노드에서 글꼴 모듈을 못 읽는다
const c = req('@univerjs/core');
const { FormulaDataModel, LexerTreeBuilder, UniverFormulaEnginePlugin } = req('@univerjs/engine-formula');
const { ReorderRangeCommand, SetRangeValuesMutation, SheetInterceptorService, UniverSheetsPlugin } = req('@univerjs/sheets');
const { RemoveNoteMutation, SheetsNoteModel, UniverSheetsNotePlugin, UpdateNoteMutation } = req('@univerjs/sheets-note');
const { SortRangeCommand, UniverSheetsSortPlugin } = req('@univerjs/sheets-sort');

function start(cellData) {
  const u = new c.Univer({ logLevel: 0, locale: 'enUS', locales: { enUS: {} } });
  for (const p of [UniverFormulaEnginePlugin, UniverSheetsPlugin, UniverSheetsSortPlugin, UniverSheetsNotePlugin]) u.registerPlugin(p);
  u.createUnit(c.UniverInstanceType.UNIVER_SHEET, { id: 'b', sheetOrder: ['s'], sheets: { s: { id: 's', name: 's', rowCount: 20, columnCount: 10, cellData } } });
  const i = u.__getInjector(); const instances = i.get(c.IUniverInstanceService); instances.focusUnit('b');
  const model = i.get(FormulaDataModel); const lexer = i.get(LexerTreeBuilder); const cs = i.get(c.ICommandService);
  followSort({ interceptor: i.get(SheetInterceptorService), instances, model, lexer, notes: i.get(SheetsNoteModel), SET: SetRangeValuesMutation.id, REORDER: ReorderRangeCommand.id, NOTE: UpdateNoteMutation.id, UNNOTE: RemoveNoteMutation.id });
  return {
    lexer,
    note: (row, col, text) => cs.executeCommand(UpdateNoteMutation.id, { unitId: 'b', sheetId: 's', row, col, note: { note: text, width: 90, height: 40 } }),
    notes: () => [...i.get(SheetsNoteModel).getSheetNotes('b', 's').values()].map((n) => n.note + ':' + n.row + ',' + n.col).sort(),
    run: (id) => cs.executeCommand(id),
    sort: () => cs.executeCommand(SortRangeCommand.id, { unitId: 'b', subUnitId: 's', range: { startRow: 1, endRow: 4, startColumn: 0, endColumn: 2 }, orderRules: [{ colIndex: 0, type: 'asc' }], hasTitle: false }),
    see: () => [1, 2, 3, 4, 5].map((r) => [instances.getUnit('b').getSheetBySheetId('s').getCellRaw(r, 0)?.v, model.getFormulaStringByCell(r, 1, 's', 'b'), model.getFormulaStringByCell(r, 2, 's', 'b')]),
  };
}

test('정렬하면 수식이 새 줄을 가리키고, 실행취소와 다시 실행도 맞다', async () => {
  const cell = {};
  [3, 1, 4, 2].forEach((n, k) => { cell[k + 1] = { 0: { v: n, t: 2 }, 1: { f: `=A${k + 2}*$G$1+A$1` }, 2: k ? { si: 'g' } : { f: '=A2+1', si: 'g' } }; });
  cell[5] = { 2: { si: 'g' } }; // 정렬 범위 밖에 걸친 묶음 수식
  const x = start(cell);
  const want = (list) => [...list.map((n, k) => [n, `=A${k + 2}*$G$1+A$1`, `=A${k + 2}+1`]), [undefined, null, '=A6+1']];
  assert.deepEqual(x.see(), want([3, 1, 4, 2]));
  assert.equal(await x.sort(), true);
  assert.deepEqual(x.see(), want([1, 2, 3, 4]));
  await x.run(c.UndoCommand.id);
  assert.deepEqual(x.see(), want([3, 1, 4, 2]));
  await x.run(c.RedoCommand.id);
  assert.deepEqual(x.see(), want([1, 2, 3, 4]));
});
test('메모도 줄을 따라가고 실행취소하면 돌아온다', async () => {
  const cell = {};
  [3, 1, 4, 2].forEach((n, k) => { cell[k + 1] = { 0: { v: n, t: 2 } }; });
  const x = start(cell);
  for (const [r, t] of [[1, 'n3'], [2, 'n1'], [3, 'n4']]) await x.note(r, 0, t);
  await x.note(1, 6, 'out');
  const was = x.notes();
  await x.sort();
  assert.deepEqual(x.notes(), ['n1:1,0', 'n3:3,0', 'n4:4,0', 'out:1,6']);
  await x.run(c.UndoCommand.id);
  assert.deepEqual(x.notes(), was);
  await x.run(c.RedoCommand.id);
  assert.deepEqual(x.notes(), ['n1:1,0', 'n3:3,0', 'n4:4,0', 'out:1,6']);
});
test('표 이름, 다른 이름, 따옴표 속 글자, 고정 참조는 밀지 않는다', () => {
  const m = shiftRows(start({}).lexer);
  assert.equal(m('=표1[amt]*2+세율', 2), '=표1[amt]*2+세율');
  assert.equal(m('=SUM(표1[[#This Row],[amt]:[len]])', 2), '=SUM(표1[[#This Row],[amt]:[len]])');
  assert.equal(m('="B3"&B3&$B$3&B$3', 2), '="B3"&B5&$B$3&B$3');
  assert.equal(m("='다른 시트'!B3", 2), "='다른 시트'!B5");
});
