// 시험용 통합문서 만들기: { 시트이름: { A1: 값 또는 '=수식', ... } }
import { keyOf } from '../../src/xlsx/calc.js';

export function a1(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: Number(m[2]), col };
}

export function makeWb(spec) {
  const sheets = [];
  for (const [name, cells] of Object.entries(spec)) {
    const sh = { name, cells: new Map(), maxRow: 0, maxCol: 0 };
    for (const [ref, val] of Object.entries(cells)) {
      const { row, col } = a1(ref);
      const cell = typeof val === 'string' && val[0] === '=' ? { f: val.slice(1) } : { v: val };
      sh.cells.set(keyOf(row, col), cell);
      sh.maxRow = Math.max(sh.maxRow, row);
      sh.maxCol = Math.max(sh.maxCol, col);
    }
    sheets.push(sh);
  }
  return { sheets };
}

export function val(wb, si, ref) {
  const { row, col } = a1(ref);
  const c = wb.sheets[si].cells.get(keyOf(row, col));
  return c ? c.v : undefined;
}
