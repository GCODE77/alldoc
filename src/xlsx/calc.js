// 엑셀 수식 재계산 엔진 어댑터 (fast-formula-parser 위에 의존 그래프, 연쇄 재계산, 순환 참조 처리를 얹음).
// DOM에 의존하지 않아 Node 시험에서도 그대로 쓴다.
//
// 모델
//   workbook = { sheets: [{ name, cells: Map<key, {v, f?, ...}>, maxRow, maxCol }] }
//   key = row * 16385 + col  (둘 다 1부터)
//   cell.v : 표시값 또는 캐시 값(number | string | boolean), cell.f : 수식(앞의 = 없음)
//
// 지원 함수는 plan.md 2단계의 고정 목록 20개로 제한한다. 목록 밖 함수가 있는 수식은 계산하지 않고
// 원본 캐시 값을 유지하며(캐시가 없으면 '#계산불가'), cell.unsupported 에 함수 이름을 남긴다.
import FormulaParser from 'fast-formula-parser';
import { EXTRA_FUNCTIONS } from './extra_funcs.js';

export const SUPPORTED_FUNCTIONS = [
  'SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'IF', 'IFERROR', 'AND', 'OR',
  'ROUND', 'ABS', 'SUMIF', 'COUNTIF', 'VLOOKUP', 'INDEX', 'MATCH', 'CONCATENATE', 'LEFT', 'DATE',
];
const SUPPORTED = new Set(SUPPORTED_FUNCTIONS);
export const CIRC = '#CIRC!';
export const UNCALC = '#계산불가';
const COLS = 16385;
// 셀에는 오류가 문자열로 저장되므로 다른 수식이 읽을 때 오류 값으로 되돌린다(엑셀처럼 전파)
const ERR_CODES = new Set(['#DIV/0!', '#N/A', '#NAME?', '#NULL!', '#NUM!', '#REF!', '#VALUE!']);
const toValue = (c) => {
  if (c === undefined || c.v === undefined || c.v === null) return null;
  const v = c.v;
  return typeof v === 'string' && ERR_CODES.has(v) ? new FormulaParser.FormulaError(v) : v;
};

export const keyOf = (row, col) => row * COLS + col;
export const rowOfKey = (k) => Math.floor(k / COLS);
export const colOfKey = (k) => k % COLS;

// 수식에서 쓰인 함수 이름(문자열 리터럴 안은 제외)
export function usedFunctions(formula) {
  const stripped = String(formula).replace(/"(?:[^"]|"")*"/g, '""');
  const names = new Set();
  const re = /([A-Za-z_][A-Za-z0-9_.]*)\s*\(/g;
  let m;
  while ((m = re.exec(stripped))) names.add(m[1].toUpperCase());
  return [...names];
}
export function unsupportedFunctions(formula) {
  return usedFunctions(formula).filter((n) => !SUPPORTED.has(n));
}

// 입력 문자열을 셀 값으로 해석한다. 반환 {f} 수식, {v} 값, {} 비우기
export function parseInput(text) {
  const t = String(text);
  if (t === '') return {};
  if (t[0] === '=' && t.length > 1) return { f: t.slice(1) };
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t.trim())) return { v: Number(t) };
  if (t.trim().toUpperCase() === 'TRUE') return { v: true };
  if (t.trim().toUpperCase() === 'FALSE') return { v: false };
  return { v: t };
}

export class CalcEngine {
  constructor(workbook) {
    this.wb = workbook;
    this.sheetIndex = new Map(workbook.sheets.map((s, i) => [s.name, i]));
    this.formulas = new Map(); // id -> {si, key, refs}
    this.singleIdx = new Map(); // `${si}!${key}` -> Set(id)
    this.rangeIdx = []; // {si, r1, c1, r2, c2, id}
    this.parser = new FormulaParser({
      functions: EXTRA_FUNCTIONS,
      onCell: ({ sheet, row, col }) => this._read(sheet, row, col),
      onRange: ({ sheet, from, to }) => this._range(sheet, from, to),
    });
    this.dep = new FormulaParser.DepParser();
    for (let si = 0; si < workbook.sheets.length; si++) {
      for (const [key, cell] of workbook.sheets[si].cells) if (cell.f) this._register(si, key, cell.f);
    }
  }

  _id(si, key) {
    return si + '!' + key;
  }

  _sheet(name) {
    const si = this.sheetIndex.get(name);
    return si === undefined ? null : this.wb.sheets[si];
  }

  _read(sheetName, row, col) {
    const sh = this._sheet(sheetName);
    if (!sh) return FormulaParser.FormulaError.REF;
    const c = sh.cells.get(keyOf(row, col));
    return toValue(c);
  }

  _range(sheetName, from, to) {
    const sh = this._sheet(sheetName);
    if (!sh) return [[FormulaParser.FormulaError.REF]];
    const r2 = Math.min(to.row, Math.max(sh.maxRow, from.row));
    const c2 = Math.min(to.col, Math.max(sh.maxCol, from.col));
    const out = [];
    for (let r = from.row; r <= r2; r++) {
      const line = [];
      for (let c = from.col; c <= c2; c++) {
        line.push(toValue(sh.cells.get(keyOf(r, c))));
      }
      out.push(line);
    }
    return out;
  }

  _refsOf(si, key, f) {
    const sheetName = this.wb.sheets[si].name;
    let list = [];
    try {
      list = this.dep.parse(f, { sheet: sheetName, row: rowOfKey(key), col: colOfKey(key) });
    } catch {
      list = [];
    }
    const refs = [];
    for (const r of list) {
      const ti = this.sheetIndex.get(r.sheet);
      if (ti === undefined) continue;
      if (r.from) refs.push({ si: ti, r1: r.from.row, c1: r.from.col, r2: r.to.row, c2: r.to.col });
      else refs.push({ si: ti, r1: r.row, c1: r.col, r2: r.row, c2: r.col });
    }
    return refs;
  }

  _register(si, key, f) {
    const id = this._id(si, key);
    this._unregister(id);
    const refs = this._refsOf(si, key, f);
    this.formulas.set(id, { si, key, refs });
    const bad = unsupportedFunctions(f);
    const cell = this.wb.sheets[si].cells.get(key);
    if (cell) {
      if (bad.length) cell.unsupported = bad;
      else delete cell.unsupported;
    }
    for (const r of refs) {
      if (r.r1 === r.r2 && r.c1 === r.c2) {
        const k = r.si + '!' + keyOf(r.r1, r.c1);
        if (!this.singleIdx.has(k)) this.singleIdx.set(k, new Set());
        this.singleIdx.get(k).add(id);
      } else {
        this.rangeIdx.push({ ...r, id });
      }
    }
  }

  _unregister(id) {
    const old = this.formulas.get(id);
    if (!old) return;
    for (const r of old.refs) {
      if (r.r1 === r.r2 && r.c1 === r.c2) {
        const s = this.singleIdx.get(r.si + '!' + keyOf(r.r1, r.c1));
        if (s) s.delete(id);
      }
    }
    this.rangeIdx = this.rangeIdx.filter((x) => x.id !== id);
    this.formulas.delete(id);
  }

  // 어떤 셀(si,key)을 읽는 수식 id 들
  _dependents(si, key) {
    const out = new Set(this.singleIdx.get(si + '!' + key) || []);
    const r = rowOfKey(key), c = colOfKey(key);
    for (const g of this.rangeIdx) if (g.si === si && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) out.add(g.id);
    return out;
  }

  _affectedFrom(startIds) {
    const A = new Set();
    const queue = [];
    for (const id of startIds) {
      A.add(id);
      queue.push(id);
    }
    while (queue.length) {
      const id = queue.pop();
      const f = this.formulas.get(id);
      if (!f) continue;
      for (const d of this._dependents(f.si, f.key)) {
        if (!A.has(d)) {
          A.add(d);
          queue.push(d);
        }
      }
    }
    return A;
  }

  // 수식 하나를 계산해 셀에 쓴다
  _evalOne(id) {
    const { si, key } = this.formulas.get(id);
    const sh = this.wb.sheets[si];
    const cell = sh.cells.get(key);
    const bad = unsupportedFunctions(cell.f);
    if (bad.length) {
      cell.unsupported = bad;
      if (cell.v === undefined || cell.v === null) cell.v = UNCALC;
      return;
    }
    delete cell.unsupported;
    let val;
    try {
      val = this.parser.parse(cell.f, { sheet: sh.name, row: rowOfKey(key), col: colOfKey(key) });
    } catch (e) {
      val = e && e.error ? e : '#ERROR!';
    }
    if (val instanceof FormulaParser.FormulaError) val = val.error;
    if (Array.isArray(val)) val = Array.isArray(val[0]) ? val[0][0] : val[0];
    if (val === null || val === undefined) val = 0;
    if (typeof val === 'object') val = String(val);
    cell.v = val;
  }

  // ids 집합을 의존 순서대로 계산한다. 순환에 걸린 셀과 그에 기대는 셀은 CIRC 로 표시한다.
  _recalc(A) {
    const adj = new Map(); // dep id -> [formula id]
    const indeg = new Map();
    for (const id of A) {
      adj.set(id, []);
      indeg.set(id, 0);
    }
    const byRow = new Map(); // `${si}!${row}` -> [{col,id}]
    let minRow = Infinity, maxRow = 0;
    for (const id of A) {
      const f = this.formulas.get(id);
      const r = rowOfKey(f.key);
      const rk = f.si + '!' + r;
      if (!byRow.has(rk)) byRow.set(rk, []);
      byRow.get(rk).push({ col: colOfKey(f.key), id });
      minRow = Math.min(minRow, r);
      maxRow = Math.max(maxRow, r);
    }
    const link = (dep, id) => {
      adj.get(dep).push(id);
      indeg.set(id, indeg.get(id) + 1);
    };
    for (const id of A) {
      const f = this.formulas.get(id);
      const seen = new Set();
      for (const r of f.refs) {
        const rs = Math.max(r.r1, minRow), re = Math.min(r.r2, maxRow);
        for (let row = rs; row <= re; row++) {
          const list = byRow.get(r.si + '!' + row);
          if (!list) continue;
          for (const e of list) {
            if (e.col >= r.c1 && e.col <= r.c2 && !seen.has(e.id)) {
              seen.add(e.id);
              link(e.id, id); // 자기 자신을 읽는 경우도 간선이 되어 순환으로 남는다
            }
          }
        }
      }
    }
    const ready = [];
    for (const [id, d] of indeg) if (d === 0) ready.push(id);
    const done = new Set();
    while (ready.length) {
      const id = ready.pop();
      this._evalOne(id);
      done.add(id);
      for (const nx of adj.get(id)) {
        indeg.set(nx, indeg.get(nx) - 1);
        if (indeg.get(nx) === 0) ready.push(nx);
      }
    }
    const circular = [];
    for (const id of A) {
      if (!done.has(id)) {
        const { si, key } = this.formulas.get(id);
        const cell = this.wb.sheets[si].cells.get(key);
        cell.v = CIRC;
        cell.circular = true;
        circular.push(id);
      } else {
        const { si, key } = this.formulas.get(id);
        delete this.wb.sheets[si].cells.get(key).circular;
      }
    }
    return { count: A.size, circular: circular.length };
  }

  // 캐시 값이 없는 수식(또는 force 지정 시 전부)을 계산한다
  recalcAll({ force = false } = {}) {
    const A = new Set();
    for (const [id, f] of this.formulas) {
      const cell = this.wb.sheets[f.si].cells.get(f.key);
      if (force || cell.v === undefined || cell.v === null) A.add(id);
    }
    // 캐시가 없는 수식에 기대는 수식도 함께 계산
    const all = this._affectedFrom(A);
    return this._recalc(all);
  }

  // 셀 하나를 바꾸고 영향받는 셀을 다시 계산한다. 반환: 바뀐 셀들 [{si,key}]
  setCell(si, row, col, text) {
    const sh = this.wb.sheets[si];
    const key = keyOf(row, col);
    const id = this._id(si, key);
    const p = parseInput(text);
    const old = sh.cells.get(key);
    if (p.f !== undefined) {
      const cell = old || {};
      cell.f = p.f;
      delete cell.v;
      delete cell.unsupported;
      delete cell.circular;
      sh.cells.set(key, cell);
      this._register(si, key, p.f);
    } else {
      this._unregister(id);
      if (p.v === undefined) sh.cells.delete(key);
      else {
        const cell = old || {};
        delete cell.f;
        delete cell.unsupported;
        delete cell.circular;
        cell.v = p.v;
        sh.cells.set(key, cell);
      }
    }
    sh.maxRow = Math.max(sh.maxRow, row);
    sh.maxCol = Math.max(sh.maxCol, col);
    const start = new Set();
    if (this.formulas.has(id)) start.add(id);
    for (const d of this._dependents(si, key)) start.add(d);
    const A = this._affectedFrom(start);
    const changed = [{ si, key }];
    this._recalc(A);
    for (const aid of A) {
      const f = this.formulas.get(aid);
      if (f) changed.push({ si: f.si, key: f.key });
    }
    return changed;
  }
}
