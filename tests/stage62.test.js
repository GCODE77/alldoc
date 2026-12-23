// 62단계: 이름의 범위가 바뀌면 해석해 둔 수식을 비워 =SUM(이름) 이 새 범위를 더한다
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { followRanges } from '../src/xlsx/univer/renew.js';

const req = createRequire(import.meta.url);
const c = req('@univerjs/core');
const E = req('@univerjs/engine-formula');
const { UniverSheetsPlugin } = req('@univerjs/sheets');

test('이름을 바꾸거나 지우면 예전 해석을 다시 쓰지 않는다', () => {
  const u = new c.Univer({ logLevel: 0, locale: 'enUS', locales: { enUS: {} } });
  for (const p of [E.UniverFormulaEnginePlugin, UniverSheetsPlugin]) u.registerPlugin(p);
  u.createUnit(c.UniverInstanceType.UNIVER_SHEET, { id: 'b', sheetOrder: ['s'], sheets: { s: { id: 's', name: 's' } } });
  const i = u.__getInjector(); const cs = i.get(c.ICommandService);
  let cleared = 0; const functions = i.get(E.IFunctionService); const real = functions.deleteFormulaAstCacheKey.bind(functions);
  const sub = followRanges({ commands: cs, functions: { deleteFormulaAstCacheKey: (k) => { cleared++; real(k); } }, names: () => [{ id: 'n2', name: '금액들', formulaOrRefString: '판매표[금액]' }, { id: 'n1', name: 'nm', formulaOrRefString: 's!$B$3:$B$6' }] });
  const set = (id, name, ref) => cs.syncExecuteCommand(E.SetDefinedNameMutation.id, { unitId: 'b', id, name, formulaOrRefString: ref });
  set('n1', 'nm', 's!$B$3:$B$6'); assert.equal(cleared, 1);
  set('n1', 'nm', 's!$B$3:$B$8'); assert.equal(cleared, 2);
  cs.syncExecuteCommand(E.RemoveDefinedNameMutation.id, { unitId: 'b', id: 'n1' }); assert.equal(cleared, 3);
  // 표가 바뀌면 그 표를 가리키는 이름만 다시 알린다
  cs.syncExecuteCommand(E.SetSuperTableMutation.id, { unitId: 'b', tableName: '판매표', reference: { sheetId: 's', titleMap: new Map(), range: { startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 } } });
  assert.equal(cleared, 5);
  assert.deepEqual(Object.keys(i.get(E.IDefinedNamesService).getDefinedNameMap('b')), ['n2']);
  sub.dispose(); set('n1', 'nm', 's!$B$1'); assert.equal(cleared, 5);
});
