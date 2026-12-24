// 63단계: 칸을 당겨 지우면 참조가 진짜 엑셀과 같게 줄어든다. 기준(fixtures_stage63.json)은 엑셀에서 직접 뽑았다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { followShrink } from '../src/xlsx/univer/shrinkfix.js';

const req = createRequire(import.meta.url);
const c = req('@univerjs/core');
const E = req('@univerjs/engine-formula');
const S = req('@univerjs/sheets');
const F = req('@univerjs/sheets-formula');
const want = JSON.parse(fs.readFileSync(new URL('./fixtures_stage63.json', import.meta.url), 'utf8'));
const box = (a) => { const [x, y = x] = a.split(':'); const q = (s) => [s.charCodeAt(0) - 65, Number(s.slice(1)) - 1]; const [c1, r1] = q(x); const [c2, r2] = q(y); return { startRow: r1, endRow: r2, startColumn: c1, endColumn: c2, rangeType: 0 }; };
const wide = (f) => String(f).replace(/^=?SUM\(|^=|\)$|\$/g, '').replace(/^s!/, '').replace(/^([A-Z]+\d+)$/, '$1:$1');

function start(t, s = {}, name = 's!$B$2:$B$5') {
  const u = new c.Univer({ logLevel: 0, locale: 'enUS', locales: { enUS: {} } });
  for (const p of [E.UniverFormulaEnginePlugin, S.UniverSheetsPlugin, F.UniverSheetsFormulaPlugin]) u.registerPlugin(p);
  const book = u.createUnit(c.UniverInstanceType.UNIVER_SHEET, { id: 'b', sheetOrder: ['s1', 't1'], sheets: { s1: { id: 's1', name: 's', rowCount: 40, columnCount: 12, cellData: s }, t1: { id: 't1', name: 't', rowCount: 80, columnCount: 5, cellData: t } } });
  const i = u.__getInjector(); const instances = i.get(c.IUniverInstanceService); instances.focusUnit('b'); book.setActiveSheet(book.getSheetBySheetId('s1'));
  const model = i.get(E.FormulaDataModel); const cs = i.get(c.ICommandService); const names = i.get(E.IDefinedNamesService);
  followShrink({ interceptor: i.get(S.SheetInterceptorService), instances, model, lexer: i.get(E.LexerTreeBuilder), names, SET: S.SetRangeValuesMutation.id, REF: E.sequenceNodeType.REFERENCE, read: E.deserializeRangeWithSheet, write: E.serializeRangeToRefString });
  cs.syncExecuteCommand(E.SetDefinedNameMutation.id, { unitId: 'b', id: 'n1', name: 'nedge', formulaOrRefString: name });
  return {
    dispose: () => u.dispose(),
    del: (dir, a) => cs.executeCommand((dir === 'left' ? S.DeleteRangeMoveLeftCommand : S.DeleteRangeMoveUpCommand).id, { range: box(a) }),
    run: (id) => cs.executeCommand(id),
    f: (r, col = 0, sheet = 't1') => model.getFormulaStringByCell(r, col, sheet, 'b'),
    name: () => names.getDefinedNameMap('b').n1.formulaOrRefString,
  };
}

test('엑셀에서 뽑은 20가지와 참조, 이름이 모두 같고 실행취소와 다시 실행도 맞다', async () => {
  let n = 0;
  for (const [key, v] of Object.entries(want.cases)) {
    const cell = {}; want.refs.forEach((r, k) => { cell[k] = { 0: { f: `=SUM(s!${r})` } }; });
    const x = start(cell); const [dir, a] = key.split(' ');
    const see = () => want.refs.map((_, k) => wide(x.f(k)));
    const was = see();
    assert.equal(await x.del(dir, a), true);
    // 사라진 참조는 엑셀과 표기만 다르다(#REF! 와 s!#REF!)
    const check = () => { see().forEach((g, k) => { n++; assert.equal(g, v.f[k], `${key} ${want.refs[k]}`); }); assert.equal(wide(x.name()), v.name, key + ' 이름'); };
    check();
    await x.run(c.UndoCommand.id); assert.deepEqual(see(), was); assert.equal(x.name(), 's!$B$2:$B$5');
    await x.run(c.RedoCommand.id); check();
    x.dispose();
  }
  assert.equal(n, 2 * 20 * want.refs.length);
});

test('같은 시트의 옮겨진 수식, 묶음 수식, 고정 참조, 함께 쓴 다른 참조', async () => {
  const s = { 3: { 4: { f: '=SUM($B$2:$B$5)+C4+LEN("B2:B5")' } }, 8: { 1: { f: '=SUM(B$2:B$5)', si: 'g' }, 2: { si: 'g' } } };
  const x = start({ 0: { 0: { f: '=SUM(B2:B5)' } } }, s);
  await x.del('left', 'B4:B5');
  assert.equal(x.f(3, 3, 's1'), '=SUM($B$2:$B$3)+B4+LEN("B2:B5")');
  assert.equal(x.f(8, 1, 's1'), '=SUM(B$2:B$3)');
  assert.equal(x.f(8, 2, 's1'), '=SUM(C$2:C$5)');
  assert.equal(x.f(0), '=SUM(B2:B5)'); // 다른 시트의 자기 칸
  await x.run(c.UndoCommand.id);
  assert.equal(x.f(3, 4, 's1'), s[3][4].f); assert.equal(x.f(8, 2, 's1'), '=SUM(C$2:C$5)');
  x.dispose();
});
