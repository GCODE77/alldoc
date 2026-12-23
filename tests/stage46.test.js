// 46단계: 만든 차트의 종류, 범위, 제목 고치기. 전송 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { blockOf, blockText, buildChartXml, editSpec, parseBlock, parseChartXml, readData, shiftRef, specFromBlock } from '../src/xlsx/chart/chartxml.js';

const GRID = [['월', '매출', '비용'], ['1월', 10, 4], ['2월', 20, 5], ['3월', 30, 6]];
const at = (r, c) => (GRID[r] || [])[c] ?? null;
const atOf = () => at;
const cellOf = (sid, r, c) => ({ v: at(r, c), s: String(at(r, c) ?? '') });
const env = { nameOf: () => '시트', cellOf };
const make = (type, b) => specFromBlock(type, '제목', 's1', parseBlock(b), at).spec;

test('차트의 주소에서 범위를 되찾고, 한 덩어리가 아니면 null 이다', () => {
  for (const b of ['A1:C4', 'A1:B4', 'A2:C4', 'B1:B4']) assert.equal(blockText(blockOf(make('col', b), atOf).block), b);
  assert.equal(blockText(blockOf(make('pie', 'A1:C4'), atOf).block), 'A1:B4');
  const s = make('col', 'A1:C4');
  assert.equal(blockOf({ ...s, series: [s.series[1]] }, atOf), null);
  assert.equal(blockOf({ ...s, refs: s.refs.map((r) => shiftRef(r, 's1', 'c', 1, -1)) }, atOf), null);
  assert.equal(blockOf({ ...s, refs: s.refs.map((r, i) => (i ? r : { text: '[1]x!A1' })) }, atOf), null);
});
test('종류와 제목만 바꾸면 주소는 그대로고, 범위를 바꾸면 새로 만든다. 원래 것은 건드리지 않는다', () => {
  const s = make('col', 'A1:C4');
  const keep = JSON.stringify(s);
  const line = editSpec(s, { type: 'line', title: '새 <제목>', block: null }, atOf).spec;
  assert.deepEqual([line.type, line.title, readData(line, cellOf).series.map((x) => x.values)], ['line', '새 <제목>', [[10, 20, 30], [4, 5, 6]]]);
  assert.equal(editSpec(s, { type: 'pie', title: '', block: null }, atOf).spec.series.length, 1);
  assert.deepEqual(readData(editSpec(s, { type: 'bar', title: '', block: parseBlock('A1:B3'), sid: 's1' }, atOf).spec, cellOf).series.map((x) => x.values), [[10, 20]]);
  assert.equal(editSpec(s, { type: 'bar', title: '', block: parseBlock('A1:A4'), sid: 's1' }, atOf).error, 'empty');
  assert.equal(JSON.stringify(s), keep);
});
test('파일에 있던 차트를 고치면 원래 XML 대신 새로 만든 XML 로 저장한다', () => {
  const own = parseChartXml(buildChartXml(make('col', 'A1:C4'), env), () => 's1');
  assert.ok(own.raw);
  const next = editSpec(own, { type: 'pie', title: '바꿈', block: null }, atOf).spec;
  assert.equal(next.raw, undefined);
  const back = parseChartXml(buildChartXml(next, env), () => 's1');
  assert.deepEqual([back.type, back.title, back.series.length], ['pie', '바꿈', 1]);
  // 긴 자료는 원 차트로 바꾸지 않는다
  assert.equal(editSpec(specFromBlock('col', '', 's1', parseBlock('A1:B20'), (r, c) => r + c).spec, { type: 'pie', title: '', block: null }, atOf).error, 'slices');
});
test('차트는 서식이 입혀진 글이 아니라 원래 숫자를 읽는다', () => {
  const src = fs.readFileSync('src/xlsx/univer/charts.js', 'utf8');
  assert.match(src, /g\.getRawValue\(\)/);
  assert.doesNotMatch(src, /g\.getValue\(\)/);
});
