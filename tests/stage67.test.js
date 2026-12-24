// 67단계: 행·열 묶기와 풀기, 필터와 접힌 묶음이 함께 있는 파일(진짜 엑셀로 만들었다)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ExcelJS, excelToSnapshot } from '../src/xlsx/univer/convert.js';
import { readKeep } from '../src/xlsx/univer/keep.js';
import { regroup, sideOf } from '../src/xlsx/univer/outline.js';
import { readFilters, showKept } from '../src/xlsx/univer/tables.js';

const sheet = (lv, hd = [], shut = []) => ({ rowData: Object.fromEntries([...lv].map((x, i) => [i, { hd: hd.includes(i + 1) ? 1 : 0, custom: { xl: { ...(x > 1 ? { lv: x - 1 } : {}), ...(shut.includes(i + 1) ? { shut: 1 } : {}) } } }])) });
const after = (s, p, n) => Array.from({ length: n }, (_, i) => 1 + (p.lv.has(i) ? p.lv.get(i) : s.lv.get(i) || 0)).join('');

test('묶기와 풀기의 단계가 진짜 엑셀과 같다', () => {
  const s1 = sideOf(sheet('1233322221122211', [3, 4, 5], [6]), true);
  const p1 = regroup(s1, 2, 4, false);
  assert.equal(after(s1, p1, 16), '1222222221122211');
  assert.deepEqual([[...p1.marks], p1.show], [[[5, false]], [[2, 4]]]); // 접힌 묶음을 풀면 줄이 다시 보인다
  const s2 = sideOf(sheet('1222222221122211'), true);
  assert.equal(after(s2, regroup(s2, 2, 8, true), 16), '1233333331122211');
  const s3 = sideOf(sheet('1233333331122211'), true);
  assert.equal(after(s3, regroup(s3, 0, 3, false), 16), '1122333331122211');
  const s4 = sideOf(sheet('1188'), true);
  assert.equal(regroup(s4, 2, 3, true).error, 'max'); assert.equal(regroup(s4, 0, 1, false).error, 'none');
});

test('바깥 묶음이 접혀 있으면 안쪽을 풀어도 줄은 숨은 채', () => {
  const s = sideOf(sheet('12332211', [2, 3, 4, 5, 6], [5, 7]), true);
  const p = regroup(s, 2, 3, false);
  assert.deepEqual(p.show, []); assert.deepEqual([...p.marks], [[4, false]]);
});

test('접힌 묶음과 필터가 함께 있어도 필터 조건을 읽고, 접힌 줄은 접힌 줄로 남는다', async () => {
  const src = fs.readFileSync(new URL('./fixtures_stage67.xlsx', import.meta.url));
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(src);
  const { snapshot } = excelToSnapshot(wb, { keep: await readKeep(src) });
  const ft = await readFilters(src); const cols = [...ft.kept.values()][0];
  const view = showKept(snapshot, 'sheet1', cols, String);
  assert.deepEqual(view.map((c) => c.filters.filters), [['1']]);
  const hd = Object.entries(snapshot.sheets.sheet1.rowData).filter(([, x]) => x.hd).map(([i]) => Number(i) + 1);
  assert.deepEqual(hd, [4, 5, 6, 7, 8, 9]);
});
