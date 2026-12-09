// 2단계 수식 엔진 시험 (plan.md 2-A): 고정 함수 20개 20/20, 연쇄 재계산 3종, 순환 참조 3종, 목록 밖 함수 처리 5건.
// 미지원은 실패로 센다. 기대값은 손으로 계산한 값이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CalcEngine, SUPPORTED_FUNCTIONS, CIRC, UNCALC, unsupportedFunctions, parseInput, keyOf } from '../src/xlsx/calc.js';
import { makeWb, val } from './lib/wb.js';

const base = () => ({
  A1: 10, A2: 20, A3: 30, A4: 40, A5: 50,
  B1: 'apple', B2: 'banana', B3: 'apple', B4: 'cherry', B5: 'apple',
  C1: 1, C2: 2, C3: 3, C4: 4, C5: 5,
  D1: 1, D2: 't', D4: 2, D5: 5,
});
const serial = (y, m, d) => Date.UTC(y, m - 1, d) / 86400000 + 25569;

// [함수, 수식, 기대값]
const CASES = [
  ['SUM', '=SUM(A1:A5)', 150],
  ['AVERAGE', '=AVERAGE(A1:A5)', 30],
  ['MIN', '=MIN(A1:A5)', 10],
  ['MAX', '=MAX(A1:A5)', 50],
  ['COUNT', '=COUNT(D1:D5)', 3],
  ['COUNTA', '=COUNTA(D1:D5)', 4],
  ['IF', '=IF(A1>5,"big","small")', 'big'],
  ['IFERROR', '=IFERROR(1/0,"err")', 'err'],
  ['AND', '=AND(A1>5,A2>5)', true],
  ['OR', '=OR(A1>100,A2>5)', true],
  ['ROUND', '=ROUND(3.14159,2)', 3.14],
  ['ABS', '=ABS(-7.5)', 7.5],
  ['SUMIF', '=SUMIF(B1:B5,"apple",A1:A5)', 90],
  ['COUNTIF', '=COUNTIF(B1:B5,"apple")', 3],
  ['VLOOKUP', '=VLOOKUP("banana",B1:C5,2,FALSE)', 2],
  ['INDEX', '=INDEX(A1:A5,3)', 30],
  ['MATCH', '=MATCH(40,A1:A5,0)', 4],
  ['CONCATENATE', '=CONCATENATE("가",B1,1)', '가apple1'],
  ['LEFT', '=LEFT("안녕하세요",2)', '안녕'],
  ['DATE', '=DATE(2026,12,9)', serial(2026, 12, 9)],
];

test('고정 목록은 정확히 20개이고 시험 사례와 일대일', () => {
  assert.equal(SUPPORTED_FUNCTIONS.length, 20);
  assert.deepEqual(CASES.map((c) => c[0]).sort(), [...SUPPORTED_FUNCTIONS].sort());
});

for (const [name, formula, expected] of CASES) {
  test('함수 ' + name + ' 기대값 일치', () => {
    const wb = makeWb({ S: { ...base(), F1: formula } });
    const eng = new CalcEngine(wb);
    eng.recalcAll();
    assert.deepEqual(val(wb, 0, 'F1'), expected);
  });
}

test('수식 셀 20개(함수별 1건)를 한 통합문서에서 입력해 재계산, 20/20', () => {
  const wb = makeWb({ S: base() });
  const eng = new CalcEngine(wb);
  CASES.forEach(([, f], i) => eng.setCell(0, 20 + i, 6, f));
  let ok = 0;
  CASES.forEach(([n, , exp], i) => {
    const v = wb.sheets[0].cells.get(keyOf(20 + i, 6)).v;
    if (JSON.stringify(v) === JSON.stringify(exp)) ok++;
    else console.log('불일치', n, v, exp);
  });
  assert.equal(ok, 20);
});

// 연쇄 재계산 3종: 값 하나를 바꾸면 의존하는 5단 체인이 모두 갱신
test('연쇄 재계산 1: 덧셈 5단 체인', () => {
  const wb = makeWb({ S: { A10: 1, B10: '=A10+1', C10: '=B10+1', D10: '=C10+1', E10: '=D10+1', F10: '=E10+1' } });
  const eng = new CalcEngine(wb);
  eng.recalcAll();
  assert.equal(val(wb, 0, 'F10'), 6);
  const ch = eng.setCell(0, 10, 1, '100');
  assert.deepEqual(['B10', 'C10', 'D10', 'E10', 'F10'].map((r) => val(wb, 0, r)), [101, 102, 103, 104, 105]);
  assert.ok(ch.length >= 6);
});
test('연쇄 재계산 2: SUM 범위가 낀 5단 체인', () => {
  const wb = makeWb({ S: { A11: 1, A12: 2, B11: '=SUM(A11:A12)', C11: '=B11*2', D11: '=SUM(B11:C11)', E11: '=D11+A11', F11: '=ROUND(E11/2,1)' } });
  const eng = new CalcEngine(wb);
  eng.recalcAll();
  assert.equal(val(wb, 0, 'F11'), 5); // B=3 C=6 D=9 E=10 F=5
  eng.setCell(0, 12, 1, '5'); // A12=5: B=6 C=12 D=18 E=19 F=9.5
  assert.deepEqual(['B11', 'C11', 'D11', 'E11', 'F11'].map((r) => val(wb, 0, r)), [6, 12, 18, 19, 9.5]);
});
test('연쇄 재계산 3: 다른 시트를 거치는 IF 체인', () => {
  const wb = makeWb({
    S: { A13: 5, B13: '=IF(A13>3,Other!A1*2,0)', C13: '=B13+1' },
    Other: { A1: '=S!A13+10', B1: '=A1+1' },
  });
  const eng = new CalcEngine(wb);
  eng.recalcAll();
  assert.equal(val(wb, 0, 'C13'), 31); // Other!A1=15, B13=30, C13=31
  eng.setCell(0, 13, 1, '1'); // A13=1: Other!A1=11, B13=0 (A13<=3), C13=1
  assert.equal(val(wb, 1, 'A1'), 11);
  assert.equal(val(wb, 1, 'B1'), 12);
  assert.equal(val(wb, 0, 'B13'), 0);
  assert.equal(val(wb, 0, 'C13'), 1);
  eng.setCell(0, 13, 1, '4'); // A13=4: Other!A1=14, B13=28, C13=29
  assert.equal(val(wb, 0, 'C13'), 29);
});

// 순환 참조 3종: 멈추지 않고 오류 표시, 순환 밖 셀은 정상
test('순환 참조 1: 서로 참조(2개)', () => {
  const wb = makeWb({ S: { A20: '=B20', B20: '=A20', C20: 7, D20: '=C20+1' } });
  const eng = new CalcEngine(wb);
  eng.recalcAll();
  assert.equal(val(wb, 0, 'A20'), CIRC);
  assert.equal(val(wb, 0, 'B20'), CIRC);
  assert.equal(val(wb, 0, 'D20'), 8);
});
test('순환 참조 2: 자기 자신 참조', () => {
  const wb = makeWb({ S: { A21: '=A21+1' } });
  const eng = new CalcEngine(wb);
  eng.recalcAll();
  assert.equal(val(wb, 0, 'A21'), CIRC);
});
test('순환 참조 3: 3개 순환과 그에 기대는 셀, 풀면 복구', () => {
  const wb = makeWb({ S: { A22: '=B22+1', B22: '=C22+1', C22: '=A22+1', D22: '=A22+1', E22: 1 } });
  const eng = new CalcEngine(wb);
  eng.recalcAll();
  assert.deepEqual(['A22', 'B22', 'C22', 'D22'].map((r) => val(wb, 0, r)), [CIRC, CIRC, CIRC, CIRC]);
  eng.setCell(0, 22, 3, '5'); // C22 = 5 로 순환 해제: B=6, A=7, D=8
  assert.deepEqual(['C22', 'B22', 'A22', 'D22'].map((r) => val(wb, 0, r)), [5, 6, 7, 8]);
});
test('범위 안에 자기 자신을 넣은 순환(SUM(A30:A32) 을 A31 에)', () => {
  const wb = makeWb({ S: { A30: 1, A32: 2, A31: '=SUM(A30:A32)' } });
  const eng = new CalcEngine(wb);
  eng.recalcAll();
  assert.equal(val(wb, 0, 'A31'), CIRC);
});

// 목록 밖 함수 5건: 계산 불가 표시와 원본 캐시 값 유지
const OUT = [
  ['XLOOKUP', '=XLOOKUP(10,A1:A5,A1:A5)'],
  ['TEXTJOIN', '=TEXTJOIN(",",TRUE,B1:B3)'],
  ['SUMPRODUCT', '=SUMPRODUCT(A1:A5,C1:C5)'],
  ['LEN', '=LEN(B1)'],
  ['NOW', '=NOW()'],
];
for (const [name, f] of OUT) {
  test('목록 밖 함수 ' + name + ': 캐시가 있으면 유지, 없으면 계산불가 표시', () => {
    const wb = makeWb({ S: base() });
    wb.sheets[0].cells.set(keyOf(40, 1), { f: f.slice(1), v: 123 }); // 원본 캐시 값 123
    wb.sheets[0].cells.set(keyOf(41, 1), { f: f.slice(1) }); // 캐시 없음
    const eng = new CalcEngine(wb);
    eng.recalcAll({ force: true });
    assert.equal(val(wb, 0, 'A40'), 123);
    assert.deepEqual(wb.sheets[0].cells.get(keyOf(40, 1)).unsupported, [name]);
    assert.equal(val(wb, 0, 'A41'), UNCALC);
    // 입력으로 새로 넣어도 같은 처리
    eng.setCell(0, 42, 1, f);
    assert.equal(val(wb, 0, 'A42'), UNCALC);
  });
}

test('함수 이름 추출은 문자열 안의 괄호를 무시', () => {
  assert.deepEqual(unsupportedFunctions('SUM(A1:A2)&"LEN(x)"'), []);
  assert.deepEqual(unsupportedFunctions('IF(A1>1,LEN(B1),0)'), ['LEN']);
});

test('입력 해석', () => {
  assert.deepEqual(parseInput('12.5'), { v: 12.5 });
  assert.deepEqual(parseInput('=A1+1'), { f: 'A1+1' });
  assert.deepEqual(parseInput('true'), { v: true });
  assert.deepEqual(parseInput('가나다'), { v: '가나다' });
  assert.deepEqual(parseInput(''), {});
});

// 검증 독립성: 일부러 틀린 기대값은 실패해야 한다
test('불량 입력: 틀린 기대값은 단정이 실패해야 한다', () => {
  const wb = makeWb({ S: { ...base(), F1: '=SUM(A1:A5)' } });
  new CalcEngine(wb).recalcAll();
  assert.throws(() => assert.deepEqual(val(wb, 0, 'F1'), 151));
});
test('불량 입력: 순환 참조를 정상 값이라고 단정하면 실패해야 한다', () => {
  const wb = makeWb({ S: { A1: '=A1+1' } });
  new CalcEngine(wb).recalcAll();
  assert.throws(() => assert.equal(val(wb, 0, 'A1'), 1));
});
