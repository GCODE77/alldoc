// 21단계 리본: 명세 정리와 폴백(ribbon() 이 없으면 null), 가짜 버튼 제거, 실행취소 기록, 엑셀 시트 추가 저장.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRibbon, itemState, undoState, pickTab, createHistory, evalFlag } from '../src/ribbon/ribboncore.js';
import { loadModel, saveModel } from '../src/xlsx/model.js';
import { sample } from './helpers.js';

const run = () => {};

test('폴백: ribbon() 이 없거나 이상한 뷰어는 null(뷰어 자신의 도구 막대를 그대로 둔다)', () => {
  assert.equal(resolveRibbon(null), null);
  assert.equal(resolveRibbon({}), null);
  assert.equal(resolveRibbon({ ribbon: 1 }), null);
  assert.equal(resolveRibbon({ ribbon: () => 'x' }), null);
  assert.equal(resolveRibbon({ ribbon: () => [] }), null);
  assert.equal(resolveRibbon({ ribbon() { throw new Error('boom'); } }), null);
  // 쓸 만한 항목이 하나도 없으면 폴백
  assert.equal(resolveRibbon({ ribbon: () => [{ tab: '홈', group: 'g', items: [{ label: 'x' }, { run }, null] }] }), null);
});

test('가짜 버튼 제거: 글자와 실행 함수가 모두 있는 항목만, 탭과 그룹은 순서대로 묶인다', () => {
  const v = {
    ribbon: () => [
      { tab: '홈', group: 'A', items: [{ label: 'a1', run }, { label: '', run }, { label: 'bad' }] },
      { tab: '보기', group: 'B', items: [{ label: 'b1', run }] },
      { tab: '홈', group: 'A', items: [{ label: 'a2', run }] },
      { tab: '홈', group: 'C', items: [{ label: 'c1', run }] },
      { group: 'no tab', items: [{ label: 'z', run }] },
    ],
  };
  const r = resolveRibbon(v);
  assert.deepEqual(r.tabs.map((x) => x.id), ['홈', '보기']);
  assert.deepEqual(r.tabs[0].groups.map((g) => g.label + ':' + g.items.map((i) => i.label).join('+')), ['A:a1+a2', 'C:c1']);
  // 추가 그룹(AI)은 같은 탭에 합쳐진다
  const r2 = resolveRibbon(v, { extra: [{ tab: '홈', group: 'AI', items: [{ label: 'ai', run }] }] });
  assert.equal(r2.tabs[0].groups.length, 3);
  assert.equal(pickTab(r, '보기').id, '보기');
  assert.equal(pickTab(r, '없음').id, '홈');
  assert.equal(pickTab(null, 'x'), null);
});

test('항목 상태: 값 또는 함수, 던지면 상태 없음', () => {
  assert.deepEqual(itemState({ active: true, disabled: false }), { active: true, disabled: false });
  assert.deepEqual(itemState({ active: () => false, disabled: () => true }), { active: false, disabled: true });
  assert.deepEqual(itemState({}), { active: undefined, disabled: false });
  assert.equal(evalFlag(() => { throw new Error('x'); }), undefined);
});

test('빠른 막대 실행취소: 뷰어가 undo/redo 를 낼 때만, canUndo 로 켜고 끈다', () => {
  assert.deepEqual(undoState({}), { hasUndo: false, hasRedo: false, canUndo: false, canRedo: false });
  assert.deepEqual(undoState({ undo: run, redo: run }), { hasUndo: true, hasRedo: true, canUndo: true, canRedo: true });
  const s = undoState({ undo: run, redo: run, canUndo: () => false, canRedo: () => true });
  assert.equal(s.canUndo, false);
  assert.equal(s.canRedo, true);
  assert.equal(undoState(null).hasUndo, false);
});

test('실행취소 기록: 되돌리기, 다시 하기, 새 입력은 다시 하기 목록을 비운다, 상한', () => {
  const log = [];
  const h = createHistory(3);
  const e = (n) => ({ undo: () => log.push('u' + n), redo: () => log.push('r' + n) });
  assert.equal(h.undo(), false);
  h.push(e(1)); h.push(e(2));
  assert.equal(h.canUndo(), true);
  assert.equal(h.canRedo(), false);
  assert.equal(h.undo(), true);
  assert.equal(h.canRedo(), true);
  assert.equal(h.redo(), true);
  assert.deepEqual(log, ['u2', 'r2']);
  h.undo();
  h.push(e(3)); // 새 입력
  assert.equal(h.canRedo(), false);
  h.push(e(4)); h.push(e(5));
  assert.equal(h.size(), 3); // 상한 3: 가장 오래된 것은 버려졌다
  h.clear();
  assert.equal(h.canUndo(), false);
});

test('엑셀 시트 추가: 빈 시트를 더해 저장하면 다시 열었을 때 시트가 하나 늘고 기존 셀은 그대로', async () => {
  const f = sample('xlsx/simple_table.xlsx');
  const m = await loadModel(f.bytes);
  const before = m.wb.sheets.length;
  const firstVal = m.wb.sheets[0].cells.size;
  m.ex.addWorksheet('새 시트');
  const out = await saveModel(m, new Set());
  const m2 = await loadModel(out);
  assert.equal(m2.wb.sheets.length, before + 1);
  assert.equal(m2.wb.sheets[before].name, '새 시트');
  assert.equal(m2.wb.sheets[0].cells.size, firstVal);
});
