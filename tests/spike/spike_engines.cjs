// 2단계 수식 엔진 후보 비교 스파이크: 고정 20함수를 각 후보가 직접 계산하는지 본다.
const data = { A1: 10, A2: 20, A3: 30, A4: 40, A5: 50, B1: 'apple', B2: 'banana', B3: 'apple', B4: 'cherry', B5: 'apple', C1: 1, C2: 2, C3: 3, C4: 4, C5: 5, D1: 1, D2: 't', D4: 2, D5: 5 };
const CASES = [
  ['SUM', 'SUM(A1:A5)', 150], ['AVERAGE', 'AVERAGE(A1:A5)', 30], ['MIN', 'MIN(A1:A5)', 10], ['MAX', 'MAX(A1:A5)', 50],
  ['COUNT', 'COUNT(D1:D5)', 3], ['COUNTA', 'COUNTA(D1:D5)', 4], ['IF', 'IF(A1>5,"big","small")', 'big'],
  ['IFERROR', 'IFERROR(1/0,"err")', 'err'], ['AND', 'AND(A1>5,A2>5)', true], ['OR', 'OR(A1>100,A2>5)', true],
  ['ROUND', 'ROUND(3.14159,2)', 3.14], ['ABS', 'ABS(-7.5)', 7.5], ['SUMIF', 'SUMIF(B1:B5,"apple",A1:A5)', 90],
  ['COUNTIF', 'COUNTIF(B1:B5,"apple")', 3], ['VLOOKUP', 'VLOOKUP("banana",B1:C5,2,FALSE)', 2], ['INDEX', 'INDEX(A1:A5,3)', 30],
  ['MATCH', 'MATCH(40,A1:A5,0)', 4], ['CONCATENATE', 'CONCATENATE("가",B1,1)', '가apple1'], ['LEFT', 'LEFT("안녕하세요",2)', '안녕'],
  ['DATE', 'DATE(2026,12,9)', Date.UTC(2026, 11, 9) / 86400000 + 25569],
];
const report = (label, fn) => {
  let ok = 0; const bad = [];
  for (const [n, f, e] of CASES) { let v; try { v = fn(f); } catch (x) { v = 'THROW ' + (x.message || x); } if (JSON.stringify(v) === JSON.stringify(e)) ok++; else bad.push(n + '=' + JSON.stringify(v)); }
  console.log(label, ok + '/20', bad.length ? 'FAIL: ' + bad.join(' | ') : '');
};
// fast-formula-parser
{
  const FP = require('fast-formula-parser');
  const col = (c) => c.charCodeAt(0) - 64;
  const get = (r, c) => data[String.fromCharCode(64 + c) + r];
  const p = new FP({ onCell: ({ row, col }) => get(row, col) ?? null, onRange: ({ from, to }) => { const o = []; for (let r = from.row; r <= to.row; r++) { const l = []; for (let c = from.col; c <= to.col; c++) l.push(get(r, c) ?? null); o.push(l); } return o; } });
  report('fast-formula-parser 1.0.19', (f) => p.parse(f, { sheet: 'S', row: 1, col: 1 }));
}
// hot-formula-parser
{
  const { Parser } = require('hot-formula-parser');
  const p = new Parser();
  p.on('callCellValue', (c, done) => done(data[c.label] ?? null));
  p.on('callRangeValue', (a, b, done) => { const o = []; for (let r = a.row.index; r <= b.row.index; r++) { const l = []; for (let c = a.column.index; c <= b.column.index; c++) l.push(data[String.fromCharCode(65 + c) + (r + 1)] ?? null); o.push(l); } done(o); });
  report('hot-formula-parser', (f) => { const r = p.parse(f); if (r.error) throw new Error(r.error); return r.result; });
}
// xlsx-calc
{
  const XC = require('xlsx-calc');
  report('xlsx-calc 0.9.2', (f) => { const sh = {}; for (const [k, v] of Object.entries(data)) sh[k] = { v }; sh.F1 = { f }; XC({ Sheets: { Sheet1: sh } }); return sh.F1.v; });
}
