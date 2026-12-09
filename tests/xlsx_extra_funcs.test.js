// MIN, MAX, COUNTA, MATCH 직접 구현분의 엑셀 동작 경계 사례 시험. 기대값은 엑셀 동작 기준으로 손으로 정했다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CalcEngine } from '../src/xlsx/calc.js';
import { makeWb, val } from './lib/wb.js';

function ev(cells, formula) {
  const wb = makeWb({ S: { ...cells, Z1: '=' + formula } });
  new CalcEngine(wb).recalcAll();
  return val(wb, 0, 'Z1');
}
const MIX = { A1: 5, A2: 'x', A3: true, A4: -2, A5: null }; // 문자, 논리값, 빈 셀 섞임

test('MIN/MAX: 참조 안 문자 논리값 빈 셀 무시', () => {
  assert.equal(ev(MIX, 'MIN(A1:A5)'), -2);
  assert.equal(ev(MIX, 'MAX(A1:A5)'), 5);
});
test('MIN/MAX: 숫자가 하나도 없으면 0', () => {
  assert.equal(ev({ A1: 'a', A2: 'b' }, 'MIN(A1:A2)'), 0);
  assert.equal(ev({ A1: 'a' }, 'MAX(A1:A3)'), 0);
});
test('MIN/MAX: 직접 인수는 숫자로 변환, 논리값 TRUE 는 1', () => {
  assert.equal(ev({}, 'MIN(3,"2",9)'), 2);
  assert.equal(ev({}, 'MAX(TRUE,0)'), 1);
});
test('MIN/MAX: 변환 불가 문자 직접 인수는 #VALUE!', () => {
  assert.equal(ev({}, 'MIN(1,"abc")'), '#VALUE!');
});
test('MIN/MAX: 범위 안 오류는 전파, 여러 범위와 음수 소수', () => {
  assert.equal(ev({ A1: 1, A2: '=1/0' }, 'MAX(A1:A2)'), '#DIV/0!');
  assert.equal(ev({ A1: -1.5, B1: -3.25, C1: 0 }, 'MIN(A1:A1,B1:C1)'), -3.25);
});
test('COUNTA: 빈 셀 제외, 문자 숫자 논리값 포함', () => {
  assert.equal(ev(MIX, 'COUNTA(A1:A5)'), 4);
});
test('COUNTA: 빈 문자열 결과 수식과 오류 값도 센다, 직접 인수는 모두 센다', () => {
  assert.equal(ev({ A1: '=""', A2: '=1/0', A3: 0 }, 'COUNTA(A1:A4)'), 3);
  assert.equal(ev({}, 'COUNTA(1,"",TRUE)'), 3);
});
test('COUNTA: 숫자 0 도 센다, 전부 빈 범위는 0', () => {
  assert.equal(ev({ A1: 0 }, 'COUNTA(A1:A3)'), 1);
  assert.equal(ev({}, 'COUNTA(B1:B3)'), 0);
});
const L = { A1: 10, A2: 20, A3: 30, A4: 40 };
test('MATCH 0: 정확히 일치, 첫 위치, 없으면 #N/A', () => {
  assert.equal(ev(L, 'MATCH(30,A1:A4,0)'), 3);
  assert.equal(ev(L, 'MATCH(35,A1:A4,0)'), '#N/A');
  assert.equal(ev({ A1: 7, A2: 7 }, 'MATCH(7,A1:A2,0)'), 1);
});
test('MATCH 0: 문자는 대소문자 무시, 와일드카드 ? *', () => {
  const T = { A1: 'Apple', A2: 'Banana', A3: 'cherry' };
  assert.equal(ev(T, 'MATCH("banana",A1:A3,0)'), 2);
  assert.equal(ev(T, 'MATCH("ch*",A1:A3,0)'), 3);
  assert.equal(ev(T, 'MATCH("App?e",A1:A3,0)'), 1);
  assert.equal(ev(T, 'MATCH("z*",A1:A3,0)'), '#N/A');
});
test('MATCH 0: 숫자와 문자 형식이 다르면 불일치', () => {
  assert.equal(ev({ A1: '10', A2: 10 }, 'MATCH(10,A1:A2,0)'), 2);
});
test('MATCH 1: 이하 중 최대(오름차순), 기본값 1, 첫 값보다 작으면 #N/A', () => {
  assert.equal(ev(L, 'MATCH(25,A1:A4,1)'), 2);
  assert.equal(ev(L, 'MATCH(25,A1:A4)'), 2);
  assert.equal(ev(L, 'MATCH(99,A1:A4,1)'), 4);
  assert.equal(ev(L, 'MATCH(5,A1:A4,1)'), '#N/A');
  assert.equal(ev(L, 'MATCH(30,A1:A4,1)'), 3);
});
test('MATCH -1: 이상 중 최소(내림차순)', () => {
  const D = { A1: 40, A2: 30, A3: 20, A4: 10 };
  assert.equal(ev(D, 'MATCH(25,A1:A4,-1)'), 2);
  assert.equal(ev(D, 'MATCH(40,A1:A4,-1)'), 1);
  assert.equal(ev(D, 'MATCH(50,A1:A4,-1)'), '#N/A');
});
test('MATCH: 가로 범위 지원, 2차원 범위는 #N/A, 찾는 값이 빈 셀이면 #N/A', () => {
  assert.equal(ev({ A1: 1, B1: 2, C1: 3 }, 'MATCH(3,A1:C1,0)'), 3);
  assert.equal(ev({ A1: 1, B1: 2, A2: 3, B2: 4 }, 'MATCH(3,A1:B2,0)'), '#N/A');
  assert.equal(ev({ A1: 1 }, 'MATCH(C9,A1:A2,0)'), '#N/A');
});
test('MATCH: 한글 문자열 일치', () => {
  assert.equal(ev({ A1: '가', A2: '나', A3: '다' }, 'MATCH("다",A1:A3,0)'), 3);
});
test('MATCH: 연쇄 재계산에 참여(찾는 값을 바꾸면 위치가 바뀐다)', () => {
  const wb = makeWb({ S: { A1: 10, A2: 20, A3: 30, B1: 20, C1: '=MATCH(B1,A1:A3,0)', D1: '=C1*2' } });
  const e = new CalcEngine(wb);
  e.recalcAll();
  assert.equal(val(wb, 0, 'D1'), 4);
  e.setCell(0, 1, 2, '30');
  assert.equal(val(wb, 0, 'D1'), 6);
});
test('불량 입력: MATCH 결과를 일부러 틀리게 단정하면 실패해야 한다', () => {
  assert.throws(() => assert.equal(ev(L, 'MATCH(30,A1:A4,0)'), 2));
});
