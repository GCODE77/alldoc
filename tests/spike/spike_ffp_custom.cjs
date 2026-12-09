// 참고용: fast-formula-parser 에 없는 4개(MIN, MAX, COUNTA, MATCH)를 사용자 함수로 직접 추가하면 20/20 이 되는지 확인.
// 이것은 "엔진 단독 통과"가 아니라 "우리가 4개를 직접 구현"이므로 오너 결정 전에는 구현에 반영하지 않는다.
const FP = require('fast-formula-parser');
const { FormulaHelpers: H, Types } = FP;
const data = { A1: 10, A2: 20, A3: 30, A4: 40, A5: 50, D1: 1, D2: 't', D4: 2, D5: 5 };
const get = (r, c) => data[String.fromCharCode(64 + c) + r];
const nums = (args) => { const o = []; for (const a of args) { const v = a.value; const flat = Array.isArray(v) ? v.flat() : [v]; for (const x of flat) if (typeof x === 'number') o.push(x); } return o; };
const functions = {
  MIN: (...a) => { const n = nums(a); return n.length ? Math.min(...n) : 0; },
  MAX: (...a) => { const n = nums(a); return n.length ? Math.max(...n) : 0; },
  COUNTA: (...a) => { let c = 0; for (const x of a) { const v = x.value; for (const y of Array.isArray(v) ? v.flat() : [v]) if (y !== null && y !== undefined && y !== '') c++; } return c; },
  MATCH: (look, arr, type) => { const l = look.value, flat = arr.value.flat(); return flat.findIndex((x) => x === l) + 1 || new Error('NA'); },
};
const p = new FP({ functions, onCell: ({ row, col }) => get(row, col) ?? null, onRange: ({ from, to }) => { const o = []; for (let r = from.row; r <= to.row; r++) { const l = []; for (let c = from.col; c <= to.col; c++) l.push(get(r, c) ?? null); o.push(l); } return o; } });
for (const f of ['MIN(A1:A5)', 'MAX(A1:A5)', 'COUNTA(D1:D5)', 'MATCH(40,A1:A5,0)']) {
  try { console.log(f, '=>', p.parse(f, { sheet: 'S', row: 1, col: 1 })); } catch (e) { console.log(f, 'THROW', e.message); }
}
