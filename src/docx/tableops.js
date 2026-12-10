// 표 연산(순수 함수, 가상 노드 위에서). 표는 HTML 처럼 colspan/rowspan 을 가진 칸 목록이고,
// 격자(gridCol, 칸 폭 합)와 일치하도록 행·열 삽입/삭제, 칸 병합/나누기, 테두리, 배경을 처리한다.
// 표 가상 노드: table{data-gw=격자 폭 목록(쉼표), data-tb, data-tw} > tr > td{colspan, rowspan, data-w, data-shd, data-bd} > 블록들
import { h, isEl } from './vnode.js';

export const DEFAULT_CELL_PAD = 'padding:2px 5px';

// ---- CSS
export function tableCss(a) {
  const tw = a['data-tw'];
  const parts = ['border-collapse:collapse', 'table-layout:fixed'];
  if (tw === 'pct') parts.push('width:100%');
  else if (/^\d+$/.test(tw || '') && Number(tw) > 0) parts.push('width:' + Number(tw) / 20 + 'pt');
  return parts.join(';');
}
export function parseBd(s) {
  const o = {};
  if (!s) return o;
  for (const m of String(s).matchAll(/([tlbr]):([01])/g)) o[m[1]] = m[2];
  return o;
}
export function bdToAttr(o) {
  return ['t', 'l', 'b', 'r'].filter((k) => o[k] !== undefined).map((k) => k + ':' + o[k]).join(',');
}
export function tdCss(a, tb) {
  const parts = ['vertical-align:top', DEFAULT_CELL_PAD, 'word-break:break-word'];
  const w = Number(a['data-w']);
  if (Number.isFinite(w) && w > 0) parts.push('width:' + w / 20 + 'pt');
  const bd = parseBd(a['data-bd']);
  const sides = { t: 'top', l: 'left', b: 'bottom', r: 'right' };
  for (const k of Object.keys(sides)) {
    const v = bd[k] !== undefined ? bd[k] : tb ? '1' : '0';
    parts.push('border-' + sides[k] + ':' + (v === '1' ? '1px solid #000' : 'none'));
  }
  if (/^[0-9A-F]{6}$/.test(a['data-shd'] || '')) parts.push('background-color:#' + a['data-shd']);
  return parts.join(';');
}
export function restyleTable(t) {
  t.a.style = tableCss(t.a);
  const tb = t.a['data-tb'] === '1';
  for (const tr of t.c) for (const td of tr.c) td.a.style = tdCss(td.a, tb);
  return t;
}

// ---- 격자 모델
const num = (v, d = 1) => (v !== undefined && /^\d+$/.test(String(v)) ? Math.max(1, Number(v)) : d);

// 각 칸이 차지하는 격자 위치. 반환: { grid: [행][열] = 칸 또는 null, pos: Map(칸 -> {r, c}), cols }
export function layout(t) {
  const grid = [];
  const pos = new Map();
  let cols = 0;
  t.c.forEach((tr, r) => {
    grid[r] = grid[r] || [];
    let c = 0;
    for (const td of tr.c) {
      while (grid[r][c]) c++;
      const cs = num(td.a.colspan);
      const rs = num(td.a.rowspan);
      pos.set(td, { r, c });
      for (let i = 0; i < rs; i++) {
        grid[r + i] = grid[r + i] || [];
        for (let j = 0; j < cs; j++) grid[r + i][c + j] = td;
      }
      c += cs;
    }
    cols = Math.max(cols, c);
  });
  for (let r = 0; r < grid.length; r++) for (let c = 0; c < cols; c++) if (grid[r][c] === undefined) grid[r][c] = null;
  return { grid, pos, cols, rows: t.c.length };
}

export function gridWidths(t, cols) {
  const gw = String(t.a['data-gw'] || '').split(',').map(Number).filter((x) => Number.isFinite(x) && x > 0);
  if (gw.length === cols) return gw;
  const total = gw.reduce((a, b) => a + b, 0) || 8000;
  return Array.from({ length: cols }, () => Math.max(200, Math.round(total / cols)));
}

// 격자 폭에 맞춰 칸 폭(data-w)과 표 가로 크기(data-gw) 다시 쓰기
export function syncWidths(t, widths) {
  const { pos } = layout(t);
  t.a['data-gw'] = widths.join(',');
  for (const tr of t.c) for (const td of tr.c) {
    const p = pos.get(td);
    const cs = num(td.a.colspan);
    let w = 0;
    for (let j = 0; j < cs; j++) w += widths[p.c + j] || 0;
    td.a['data-w'] = String(w);
  }
  restyleTable(t);
}

export function emptyPara(srcPara) {
  const a = {};
  if (srcPara && srcPara.a) for (const k of ['data-pp', 'data-sid', 'data-jc', 'data-il', 'data-fl', 'data-ls', 'data-bf', 'data-af', 'data-pa']) if (srcPara.a[k] !== undefined) a[k] = srcPara.a[k];
  return h('p', a, [h('br')]);
}
function firstPara(td) {
  for (const b of td.c) if (isEl(b) && b.t === 'p') return b;
  return null;
}
function newCellLike(src, w) {
  const a = {};
  if (src.a['data-tcp'] !== undefined) a['data-tcp'] = src.a['data-tcp'];
  if (w) a['data-w'] = String(w);
  if (src.a['data-bd'] !== undefined) a['data-bd'] = src.a['data-bd'];
  return h('td', a, [emptyPara(firstPara(src))]);
}

// ---- 행
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

export function insertRow(t, at, after = true) {
  const L = layout(t);
  const ref = clamp(at, 0, L.rows - 1);
  const rowIdx = after ? ref + 1 : ref;
  const widths = gridWidths(t, L.cols);
  const cells = [];
  const bumped = new Set();
  for (let c = 0; c < L.cols; c++) {
    const upper = rowIdx > 0 ? L.grid[rowIdx - 1][c] : null;
    const lower = rowIdx < L.rows ? L.grid[rowIdx][c] : null;
    // 세로 병합 칸이 새 행 자리를 가로지르면 그 칸이 한 행 더 차지한다
    if (upper && upper === lower) {
      if (!bumped.has(upper)) { bumped.add(upper); upper.a.rowspan = String(num(upper.a.rowspan) + 1); }
      continue;
    }
    const src = L.grid[ref][c] || upper || lower;
    cells.push(src ? newCellLike(src, widths[c]) : h('td', { 'data-w': String(widths[c]) }, [emptyPara(null)]));
  }
  const refRow = t.c[ref];
  t.c.splice(rowIdx, 0, h('tr', refRow.a['data-trp'] !== undefined ? { 'data-trp': refRow.a['data-trp'] } : {}, cells));
  syncWidths(t, widths);
  return t;
}

export function deleteRow(t, at) {
  const L = layout(t);
  if (L.rows <= 1) return null; // 표 전체 삭제는 호출한 쪽이 한다
  const r = clamp(at, 0, L.rows - 1);
  const handled = new Set();
  for (let c = 0; c < L.cols; c++) {
    const td = L.grid[r][c];
    if (!td || handled.has(td)) continue;
    handled.add(td);
    const p = L.pos.get(td);
    const rs = num(td.a.rowspan);
    if (rs <= 1) continue;
    if (p.r === r) {
      // 지워지는 행에서 시작한 병합 칸은 다음 행으로 옮기고 한 행 줄인다
      const clone = h('td', { ...td.a }, td.c);
      if (rs - 1 > 1) clone.a.rowspan = String(rs - 1); else delete clone.a.rowspan;
      let ins = 0;
      for (const x of t.c[r + 1].c) if (L.pos.get(x).c < p.c) ins++;
      t.c[r + 1].c.splice(ins, 0, clone);
    } else if (rs - 1 > 1) td.a.rowspan = String(rs - 1);
    else delete td.a.rowspan;
  }
  t.c.splice(r, 1);
  syncWidths(t, gridWidths(t, layout(t).cols));
  return t;
}

// ---- 열
export function insertCol(t, at, after = true) {
  const L = layout(t);
  const ref = clamp(at, 0, L.cols - 1);
  const colIdx = after ? ref + 1 : ref;
  const widths = gridWidths(t, L.cols);
  const total = widths.reduce((a, b) => a + b, 0);
  const newW = Math.max(200, widths[ref]);
  const w2 = widths.slice();
  w2.splice(colIdx, 0, newW);
  const sum = w2.reduce((a, b) => a + b, 0);
  const scaled = w2.map((x) => Math.max(200, Math.round((x * total) / sum)));
  const bumped = new Set();
  for (let r = 0; r < L.rows; r++) {
    const left = colIdx > 0 ? L.grid[r][colIdx - 1] : null;
    const right = colIdx < L.cols ? L.grid[r][colIdx] : null;
    if (left && left === right) {
      if (!bumped.has(left)) { bumped.add(left); left.a.colspan = String(num(left.a.colspan) + 1); }
      continue;
    }
    const src = L.grid[r][ref] || left || right;
    let ins = 0;
    for (const x of t.c[r].c) if (L.pos.get(x).c < colIdx) ins++;
    t.c[r].c.splice(ins, 0, src ? newCellLike(src, newW) : h('td', {}, [emptyPara(null)]));
  }
  syncWidths(t, scaled);
  return t;
}

export function deleteCol(t, at) {
  const L = layout(t);
  if (L.cols <= 1) return null;
  const col = clamp(at, 0, L.cols - 1);
  const widths = gridWidths(t, L.cols);
  const total = widths.reduce((a, b) => a + b, 0);
  const handled = new Set();
  for (let r = 0; r < L.rows; r++) {
    const td = L.grid[r][col];
    if (!td || handled.has(td)) continue;
    handled.add(td);
    const cs = num(td.a.colspan);
    if (cs > 1) { if (cs - 1 > 1) td.a.colspan = String(cs - 1); else delete td.a.colspan; }
    else for (const row of t.c) { const i = row.c.indexOf(td); if (i >= 0) row.c.splice(i, 1); }
  }
  const w2 = widths.slice();
  w2.splice(col, 1);
  const sum = w2.reduce((a, b) => a + b, 0) || 1;
  syncWidths(t, w2.map((x) => Math.max(200, Math.round((x * total) / sum))));
  return t;
}

// ---- 병합/나누기. 사각형 {r1,c1,r2,c2}(격자 좌표, 포함)
export function rectOf(t, cellA, cellB) {
  const L = layout(t);
  const a = L.pos.get(cellA);
  const b = L.pos.get(cellB || cellA);
  if (!a || !b) return null;
  let r1 = Math.min(a.r, b.r);
  let c1 = Math.min(a.c, b.c);
  let r2 = Math.max(a.r + num(cellA.a.rowspan) - 1, b.r + num((cellB || cellA).a.rowspan) - 1);
  let c2 = Math.max(a.c + num(cellA.a.colspan) - 1, b.c + num((cellB || cellA).a.colspan) - 1);
  // 병합된 칸이 걸치면 사각형을 넓혀 완전히 포함하게 한다
  let changed = true;
  while (changed) {
    changed = false;
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
      const td = L.grid[r][c];
      if (!td) continue;
      const p = L.pos.get(td);
      const rr2 = p.r + num(td.a.rowspan) - 1;
      const cc2 = p.c + num(td.a.colspan) - 1;
      if (p.r < r1) { r1 = p.r; changed = true; }
      if (p.c < c1) { c1 = p.c; changed = true; }
      if (rr2 > r2) { r2 = rr2; changed = true; }
      if (cc2 > c2) { c2 = cc2; changed = true; }
    }
  }
  return { r1, c1, r2, c2 };
}
export function cellsInRect(t, rect) {
  const L = layout(t);
  const out = [];
  const seen = new Set();
  for (let r = rect.r1; r <= rect.r2; r++) for (let c = rect.c1; c <= rect.c2; c++) {
    const td = L.grid[r] && L.grid[r][c];
    if (td && !seen.has(td)) { seen.add(td); out.push(td); }
  }
  return out;
}

export function mergeCells(t, rect) {
  const cells = cellsInRect(t, rect);
  if (cells.length < 2) return null;
  const L = layout(t);
  const first = L.grid[rect.r1][rect.c1];
  const isEmptyP = (b) => isEl(b) && b.t === 'p' && b.c.every((x) => isEl(x) && x.t === 'br');
  const blocks = [];
  for (const td of cells) {
    if (td === first) blocks.push(...td.c);
    else blocks.push(...td.c.filter((b) => !isEmptyP(b)));
  }
  // 안 비어 있는 글이 하나도 없으면 빈 문단 하나만 둔다
  first.c = blocks.length ? blocks : [emptyPara(null)];
  const rs = rect.r2 - rect.r1 + 1;
  const cs = rect.c2 - rect.c1 + 1;
  if (cs > 1) first.a.colspan = String(cs); else delete first.a.colspan;
  if (rs > 1) first.a.rowspan = String(rs); else delete first.a.rowspan;
  for (const td of cells) {
    if (td === first) continue;
    for (const row of t.c) { const i = row.c.indexOf(td); if (i >= 0) row.c.splice(i, 1); }
  }
  syncWidths(t, gridWidths(t, L.cols));
  return t;
}

export function splitCell(t, cell) {
  const L = layout(t);
  const p = L.pos.get(cell);
  if (!p) return null;
  const cs = num(cell.a.colspan);
  const rs = num(cell.a.rowspan);
  if (cs === 1 && rs === 1) return null;
  const widths = gridWidths(t, L.cols);
  delete cell.a.colspan;
  delete cell.a.rowspan;
  for (let r = p.r; r < p.r + rs; r++) {
    // r 행에서 새 칸을 넣을 위치: 시작 열이 p.c 보다 작은 칸 개수(자기 자신 제외)
    let ins = 0;
    for (const x of t.c[r].c) { if (x !== cell && L.pos.get(x).c < p.c) ins++; }
    const startCol = r === p.r ? 1 : 0;
    const add = [];
    for (let c = startCol; c < cs; c++) add.push(newCellLike(cell, widths[p.c + c]));
    if (r === p.r) ins += 1; // 자기 자신 뒤
    t.c[r].c.splice(ins, 0, ...add);
  }
  syncWidths(t, widths);
  return t;
}

// ---- 배경, 테두리
export function setShade(cells, hex) {
  for (const td of cells) {
    if (hex) td.a['data-shd'] = hex; else delete td.a['data-shd'];
  }
}
// kind: 'all' | 'none' | 'outer' | 'top' | 'bottom' | 'left' | 'right'  (rect 안의 칸 기준)
export function setBorders(t, rect, kind) {
  const L = layout(t);
  const cells = cellsInRect(t, rect);
  const tb = t.a['data-tb'] === '1';
  for (const td of cells) {
    const p = L.pos.get(td);
    const r2 = p.r + num(td.a.rowspan) - 1;
    const c2 = p.c + num(td.a.colspan) - 1;
    const bd = parseBd(td.a['data-bd']);
    // 표 기본 테두리가 있는 표에서 일부만 바꿀 때 나머지 변이 사라지지 않게 기본값을 먼저 채운다
    for (const k of ['t', 'l', 'b', 'r']) if (bd[k] === undefined) bd[k] = tb ? '1' : '0';
    const edge = { t: p.r === rect.r1, b: r2 === rect.r2, l: p.c === rect.c1, r: c2 === rect.c2 };
    if (kind === 'all') for (const k of ['t', 'l', 'b', 'r']) bd[k] = '1';
    else if (kind === 'none') for (const k of ['t', 'l', 'b', 'r']) bd[k] = '0';
    else if (kind === 'outer') { for (const k of ['t', 'l', 'b', 'r']) if (edge[k]) bd[k] = '1'; }
    else if (kind === 'top' && edge.t) bd.t = '1';
    else if (kind === 'bottom' && edge.b) bd.b = '1';
    else if (kind === 'left' && edge.l) bd.l = '1';
    else if (kind === 'right' && edge.r) bd.r = '1';
    td.a['data-bd'] = bdToAttr(bd);
  }
  restyleTable(t);
}

// 새 표 만들기(rows x cols). contentWidth: 글 영역 폭(twips)
export function newTable(rows, cols, contentWidth) {
  const total = Math.max(cols * 200, Math.round(contentWidth || 9000));
  const cw = Math.floor(total / cols);
  const widths = Array.from({ length: cols }, () => cw);
  const trs = [];
  for (let r = 0; r < rows; r++) {
    const tds = [];
    for (let c = 0; c < cols; c++) tds.push(h('td', { 'data-w': String(cw) }, [h('p', {}, [h('br')])]));
    trs.push(h('tr', {}, tds));
  }
  const t = h('table', { class: 'dx-tbl', 'data-gw': widths.join(','), 'data-tb': '1', 'data-tw': String(widths.reduce((a, b) => a + b, 0)), 'data-new': '1' }, trs);
  return restyleTable(t);
}
