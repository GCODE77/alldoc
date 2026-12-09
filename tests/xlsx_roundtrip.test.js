// 2단계: 샘플 6종 열기(원본 기대값 대조), 값 편집 후 저장하고 다시 열어 대조(셀 단위), 불량 입력.
// 기대값은 samples/make_xlsx_samples.mjs 가 생성 시점에 기록한 expected.json (파일을 다시 해석한 값이 아님).
// 저장 결과 해석은 앱과 무관한 tests/lib/verify_xlsx.js (JSZip + XML)를 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadModel, saveModel, normalizeInput } from '../src/xlsx/model.js';
import { CalcEngine, keyOf } from '../src/xlsx/calc.js';
import { readXlsx, compareCells } from './lib/verify_xlsx.js';

const DIR = path.resolve('samples/xlsx');
const EXP = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const SIX = ['simple_table', 'korean_sheet', 'formulas', 'multi_sheet', 'merged', 'numfmt_date'];
const a1 = (ref) => {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  return { row: Number(m[2]), col: [...m[1]].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) };
};

async function editAndSave(file, edits) {
  const bytes = new Uint8Array(fs.readFileSync(path.join(DIR, file + '.xlsx')));
  const m = await loadModel(bytes);
  const eng = new CalcEngine(m.wb);
  eng.recalcAll(); // 캐시 없는 수식만 계산
  const dirty = new Set();
  for (const e of edits) {
    const si = m.wb.sheets.findIndex((s) => s.name === e.sheet);
    const { row, col } = a1(e.ref);
    const old = m.wb.sheets[si].cells.get(keyOf(row, col));
    for (const ch of eng.setCell(si, row, col, normalizeInput(e.input, old))) dirty.add(ch.si + ':' + ch.key);
  }
  return { saved: await saveModel(m, dirty), model: m };
}

for (const f of SIX) {
  test('열기: ' + f + ' 원본 기대값과 셀 단위 일치', async () => {
    const m = await loadModel(new Uint8Array(fs.readFileSync(path.join(DIR, f + '.xlsx'))));
    // 모델을 저장 형식으로 비교하기 위해 그대로 저장한 뒤 독립 해석기로 읽는다(편집 없음)
    const saved = await saveModel(m, new Set());
    const r = await readXlsx(saved);
    const c = compareCells(r, EXP[f + '.xlsx'].original);
    assert.deepEqual(c.mismatches, []);
    assert.ok(c.checked > 0);
    // 모델이 읽은 시트 이름도 기대와 같다
    assert.deepEqual(m.wb.sheets.map((s) => s.name), Object.keys(EXP[f + '.xlsx'].original));
  });
  test('편집 저장 재열기: ' + f + ' 값 편집 후 셀 단위 일치', async () => {
    const { saved } = await editAndSave(f, EXP[f + '.xlsx'].edits);
    const r = await readXlsx(saved);
    const c = compareCells(r, EXP[f + '.xlsx'].after);
    assert.deepEqual(c.mismatches, []);
    // 저장한 파일을 다시 앱 모델로 열어도 같은 값이어야 한다
    const m2 = await loadModel(saved);
    const r2 = await readXlsx(await saveModel(m2, new Set()));
    assert.deepEqual(compareCells(r2, EXP[f + '.xlsx'].after).mismatches, []);
  });
}

test('수식 시트: 편집 후 20개 함수 결과 20/20과 체인 5개 갱신', async () => {
  const { saved } = await editAndSave('formulas', EXP['formulas.xlsx'].edits);
  const r = await readXlsx(saved);
  const exp = EXP['formulas.xlsx'].after['데이터'];
  let ok = 0;
  for (let i = 1; i <= 20; i++) {
    const a = r.sheets['데이터']['F' + i];
    if (a && a.f === exp['F' + i].f && (typeof a.v === 'number' ? Math.abs(a.v - exp['F' + i].v) < 1e-9 : a.v === exp['F' + i].v)) ok++;
  }
  assert.equal(ok, 20);
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => r.sheets['데이터']['H' + i].v), [101, 102, 103, 104, 105]);
});

test('병합 셀과 서식은 편집 후에도 유지(병합 2건, 채움색)', async () => {
  const { saved } = await editAndSave('merged', EXP['merged.xlsx'].edits);
  const JSZip = (await import('jszip')).default;
  const z = await JSZip.loadAsync(saved);
  const sheet = await z.file('xl/worksheets/sheet1.xml').async('string');
  assert.equal((sheet.match(/<mergeCell /g) || []).length, 2);
  assert.match(await z.file('xl/styles.xml').async('string'), /FFFFFF00/);
});

test('수식을 입력해 저장하면 수식과 계산값이 모두 저장된다', async () => {
  const { saved } = await editAndSave('simple_table', [{ sheet: '표', ref: 'D2', input: '=B2*C2' }, { sheet: '표', ref: 'D3', input: '=SUM(B2:B11)' }]);
  const r = await readXlsx(saved);
  assert.deepEqual(r.sheets['표'].D2, { v: 150, f: 'B2*C2' });
  assert.deepEqual(r.sheets['표'].D3, { v: 55, f: 'SUM(B2:B11)' });
});

test('목록 밖 함수를 입력하면 수식은 저장하되 값은 비워 둔다(엑셀이 열 때 계산)', async () => {
  const { saved, model } = await editAndSave('simple_table', [{ sheet: '표', ref: 'D2', input: '=LEN(A2)' }]);
  assert.equal(model.wb.sheets[0].cells.get(keyOf(2, 4)).v, '#계산불가');
  const r = await readXlsx(saved);
  assert.equal(r.sheets['표'].D2.f, 'LEN(A2)');
  assert.equal(r.sheets['표'].D2.v, undefined);
});

// 불량 입력 (규칙 5.4): 일부러 틀린 기대값은 불일치로 잡혀야 하고, 깨진 파일은 사용자용 오류로 거절해야 한다
test('불량 입력: 틀린 기대값을 넣으면 대조 스크립트가 불일치를 잡는다', async () => {
  const { saved } = await editAndSave('simple_table', EXP['simple_table.xlsx'].edits);
  const wrong = JSON.parse(JSON.stringify(EXP['simple_table.xlsx'].after));
  wrong['표'].B3.v = 78; // 실제는 77
  const c = compareCells(await readXlsx(saved), wrong);
  assert.equal(c.mismatches.length, 1);
  assert.match(c.mismatches[0], /B3/);
});
test('불량 입력: 잘린 xlsx, 쓰레기 바이트는 오류(userMessage)로 거절', async () => {
  const good = new Uint8Array(fs.readFileSync(path.join(DIR, 'simple_table.xlsx')));
  for (const bad of [good.slice(0, 200), new Uint8Array(1000).fill(7)]) {
    await assert.rejects(loadModel(bad), (e) => typeof e.userMessage === 'string' && e.userMessage.length > 0);
  }
});
