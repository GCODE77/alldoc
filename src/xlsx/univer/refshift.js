// 64단계: 칸을 넣고, 지우고, 당기고, 밀고, 옮길 때 참조와 규칙의 범위가 가는 곳(진짜 엑셀의 결과와 견준 규칙).
// Univer 0.25.1 의 registerRangeFormula 는 수식 조건부 서식과 사용자 지정 입력 제한에서 새 범위의 첫 칸과 수식의 기준 칸이 어긋난다
// (B열 앞에 열을 넣으면 =$B2 가 빈 새 열을 본다). 등록은 Univer 것을 그대로 쓰고 계산만 바꾼다. 차트 주소도 이 규칙을 쓴다.
const C = 'sheet.command.';
const EDGE = (v, inf) => (Number.isFinite(v) ? v : inf);
const box = (r) => ({ startRow: EDGE(r.startRow, -Infinity), endRow: EDGE(r.endRow, Infinity), startColumn: EDGE(r.startColumn, -Infinity), endColumn: EDGE(r.endColumn, Infinity) });
const AX = { r: ['startRow', 'endRow', 'startColumn', 'endColumn'], c: ['startColumn', 'endColumn', 'startRow', 'endRow'] };
const finite = (r) => r && [r.startRow, r.endRow, r.startColumn, r.endColumn].every(Number.isFinite);

// 명령 -> 한 가지 모양의 동작. 다루지 않는 명령이면 null
export function opOf(id, p) {
  if (!p) return null;
  const kinds = { 'insert-row': ['ins', 'r', 1], 'remove-row': ['del', 'r', 1], 'insert-col': ['ins', 'c', 1], 'remove-col': ['del', 'c', 1], 'insert-range-move-down': ['ins', 'r', 0], 'delete-range-move-up': ['del', 'r', 0], 'insert-range-move-right': ['ins', 'c', 0], 'delete-range-move-left': ['del', 'c', 0] };
  const k = id.startsWith(C) && Object.hasOwn(kinds, id.slice(C.length)) && kinds[id.slice(C.length)];
  if (k) {
    const [kind, axis, whole] = k; const [a, b, s, e] = AX[axis]; const r = p.range;
    if (!r || !Number.isFinite(r[a]) || !Number.isFinite(r[b]) || (!whole && !finite(r))) return null;
    return { kind, axis, at: r[a], n: r[b] - r[a] + 1, lo: whole ? -Infinity : r[s], hi: whole ? Infinity : r[e] };
  }
  if (id === C + 'move-range' && finite(p.fromRange) && finite(p.toRange)) {
    const { fromRange: from, toRange: to } = p;
    return { kind: 'move', from, to, dr: to.startRow - from.startRow, dc: to.startColumn - from.startColumn, fromSid: p.fromSubUnitId, toSid: p.toSubUnitId };
  }
  return null;
}

const within = (r, o) => r.startRow >= o.startRow && r.endRow <= o.endRow && r.startColumn >= o.startColumn && r.endColumn <= o.endColumn;
// 참조 하나가 가는 곳. 사라지면 null, 그대로면 받은 것을 그대로 준다
export function shiftRange(op, range) {
  const r = box(range);
  const out = (ch) => { const n = { ...range }; let hit = false; for (const [k, v] of Object.entries(ch)) if (Number.isFinite(v) && v !== range[k]) { n[k] = v; hit = true; } return hit ? n : range; };
  if (op.kind === 'move') {
    if (within(r, op.from)) return out({ startRow: r.startRow + op.dr, endRow: r.endRow + op.dr, startColumn: r.startColumn + op.dc, endColumn: r.endColumn + op.dc });
    return within(r, op.to) ? null : range;
  }
  const [a, b, s, e] = AX[op.axis]; const { at, n, lo, hi } = op;
  if (r[s] >= lo && r[e] <= hi) {
    if (op.kind === 'ins') return out({ [a]: r[a] >= at ? r[a] + n : r[a], [b]: r[b] >= at ? r[b] + n : r[b] });
    const end = at + n;
    if (r[a] >= at && r[b] < end) return null;
    return out({ [a]: r[a] >= end ? r[a] - n : r[a] > at ? at : r[a], [b]: r[b] >= end ? r[b] - n : r[b] >= at ? at - 1 : r[b] });
  }
  // 63단계와 같은 규칙: 지운 칸이 참조의 폭을 덮고 옆쪽 끝에 걸치면 그만큼 줄인다
  if (op.kind === 'del' && at <= r[a] && at + n - 1 >= r[b] && lo <= r[e] && hi >= r[s]) {
    if (hi >= r[e]) return out({ [e]: lo - 1 });
    if (lo <= r[s]) return out({ [s]: hi + 1 });
  }
  return range;
}
// 규칙이 걸린 칸 묶음이 가는 곳(묶음 안의 칸은 모두 같이 움직이도록 잘라서 부른다)
const goes = (op, r) => {
  if (op.kind === 'move') return shiftRange(op, r);
  const [a, , s, e] = AX[op.axis];
  if (r[s] < op.lo || r[e] > op.hi || r[a] < op.at) return r;
  return op.kind === 'del' && r[a] < op.at + op.n ? null : shiftRange(op, r);
};

const byTop = (a, b) => a.startRow - b.startRow || a.startColumn - b.startColumn;
const ROW_FIXED = (t) => t === 1 || t === 3;
const COL_FIXED = (t) => t === 2 || t === 3;

// ranges(첫 범위의 왼쪽 위가 수식의 기준 칸)와 formulas 를 op 뒤의 모습으로. -> [{ ranges, formulas }] 또는 바뀐 것이 없으면 null
// moves: 규칙이 op 와 같은 시트에 있나, onSheet(sheetName): 그 참조가 op 의 시트를 보나
export function shiftRule(op, ranges, formulas, { lexer, REF, read, write, merge, moves = true, onSheet = () => true }) {
  const [top] = ranges;
  const isF = (f) => typeof f === 'string' && f.length > 1 && f[0] === '=';
  const nodes = (f) => lexer.sequenceNodesBuilder(f) || [];
  const isRef = (n) => typeof n !== 'string' && n.nodeType === REF;
  const move = (f, dr, dc) => (isF(f) && (dr || dc) ? lexer.moveFormulaRefOffset(f, dc, dr) : f);
  // 자를 줄: 동작의 경계와, 상대 참조가 그 경계를 지나는 곳
  const cut = { r: new Set(), c: new Set() };
  const edges = op.kind === 'move' ? { r: [op.from, op.to].flatMap((x) => [x.startRow, x.endRow + 1]), c: [op.from, op.to].flatMap((x) => [x.startColumn, x.endColumn + 1]) }
    : { [op.axis]: op.kind === 'del' ? [op.at, op.at + op.n] : [op.at], [op.axis === 'r' ? 'c' : 'r']: [op.lo, op.hi + 1] };
  for (const k of ['r', 'c']) for (const v of edges[k]) if (moves && Number.isFinite(v)) cut[k].add(v);
  for (const f of formulas) if (isF(f)) for (const n of nodes(f)) {
    if (!isRef(n)) continue;
    const g = read(n.token);
    if (!onSheet(g.sheetName)) continue;
    const q = g.range;
    const ends = [[q.startRow, q.startColumn, q.startAbsoluteRefType], [q.endRow, q.endColumn, q.endAbsoluteRefType]];
    for (const [r, c, t] of ends) {
      if (Number.isFinite(r) && !ROW_FIXED(t)) for (const v of edges.r) for (const w of [v, v - 1]) if (Number.isFinite(w)) cut.r.add(w - (r - top.startRow));
      if (Number.isFinite(c) && !COL_FIXED(t)) for (const v of edges.c) for (const w of [v, v - 1]) if (Number.isFinite(w)) cut.c.add(w - (c - top.startColumn));
    }
  }
  const split = (lo, hi, set) => { const at = [...set].filter((v) => v > lo && v <= hi).sort((x, y) => x - y); return [lo, ...at].map((v, i) => [v, (at[i] ?? hi + 1) - 1]); };
  const groups = new Map();
  const add = (range, fs) => {
    // 같은 수식이면 기준 칸에서 잰 거리가 같다
    const key = JSON.stringify(fs.map((f) => (isF(f) ? nodes(f).map((n) => {
      if (typeof n === 'string') return n;
      if (!isRef(n)) return n.token;
      const { sheetName, range: q } = read(n.token);
      const d = (r, c, t) => [Number.isFinite(r) ? r - (ROW_FIXED(t) ? 0 : range.startRow) : '', Number.isFinite(c) ? c - (COL_FIXED(t) ? 0 : range.startColumn) : '', t];
      return [sheetName, d(q.startRow, q.startColumn, q.startAbsoluteRefType), d(q.endRow, q.endColumn, q.endAbsoluteRefType)];
    }) : f)));
    if (!groups.has(key)) groups.set(key, { fs, at: range, ranges: [] });
    groups.get(key).ranges.push(range);
  };
  for (const R of ranges) for (const [r0, r1] of split(R.startRow, R.endRow, cut.r)) for (const [c0, c1] of split(R.startColumn, R.endColumn, cut.c)) {
    const b = { startRow: r0, endRow: r1, startColumn: c0, endColumn: c1 };
    const to = moves ? goes(op, b) : b;
    if (!to) continue;
    const fs = formulas.map((f) => {
      if (!isF(f)) return f;
      return '=' + nodes(move(f, r0 - top.startRow, c0 - top.startColumn)).map((n) => {
        if (typeof n === 'string') return n;
        if (!isRef(n)) return n.token;
        const g = read(n.token);
        if (!onSheet(g.sheetName)) return n.token;
        const q = shiftRange(op, g.range);
        return q === null ? '#REF!' : q === g.range ? n.token : write({ ...g, range: q });
      }).join('').replace(/^=/, '');
    });
    // write 는 A1:A1 을 A1 로 줄이는 등 표기만 바꿀 수 있어 거리로 견준다
    add(to, fs);
    // 규칙 가운데에 새로 넣은 칸은 바로 앞(위, 왼쪽) 칸의 규칙을 잇는다
    if (moves && op.kind === 'ins') {
      const [a, z, s, e] = AX[op.axis];
      if (b[z] === op.at - 1 && R[z] >= op.at && b[s] >= op.lo && b[e] <= op.hi) add({ ...b, [a]: op.at, [z]: op.at + op.n - 1 }, fs.map((f) => move(f, op.axis === 'r' ? op.at - b.startRow : 0, op.axis === 'c' ? op.at - b.startColumn : 0)));
    }
  }
  const out = [];
  for (const g of groups.values()) {
    const all = merge(g.ranges).map(({ startRow, endRow, startColumn, endColumn }) => ({ startRow, endRow, startColumn, endColumn })).sort(byTop);
    // 엑셀은 묶음 전체의 왼쪽 위를, Univer 는 첫 범위를 기준 칸으로 본다. 둘이 다르면 범위마다 나눈다
    const same = all.every((r) => r.startColumn >= all[0].startColumn) || !g.fs.some(isF);
    for (const rs of same ? [all] : all.map((r) => [r])) out.push({ ranges: rs, formulas: g.fs.map((f) => move(f, rs[0].startRow - g.at.startRow, rs[0].startColumn - g.at.startColumn)) });
  }
  out.sort((x, y) => byTop(x.ranges[0], y.ranges[0]));
  const text = (l) => JSON.stringify(l.map((r) => [r.startRow, r.endRow, r.startColumn, r.endColumn]));
  if (out.length === 1 && text(out[0].ranges) === text(merge(ranges).sort(byTop)) && out[0].formulas.every((f, i) => f === formulas[i])) return null;
  return out;
}

// Univer 의 등록 함수를 감싼다. 문서를 만들기 전에 불러야 처음부터 있던 규칙에도 걸린다
export function fixRangeFormula(Service, { REF, read, write, merge }) {
  const proto = Service.prototype;
  if (proto.allDocFixed) return;
  proto.allDocFixed = true;
  const real = proto.registerRangeFormula;
  proto.registerRangeFormula = function (unitId, subUnitId, ranges, formulas, callback) {
    const refRange = this._refRangeService; const instances = this._univerInstanceService; const lexer = this._lexerTreeBuilder;
    const wrapped = new Map();
    const wrap = (theirs) => {
      if (!wrapped.has(theirs)) wrapped.set(theirs, (cmd) => {
        const op = opOf(cmd.id, cmd.params);
        const book = instances.getUnit(unitId);
        const active = book && instances.getCurrentUnitOfType(2) === book && book.getActiveSheet().getSheetId();
        const sid = (op && op.fromSid) || (cmd.params && cmd.params.subUnitId) || active;
        if (!op || !sid || (op.toSid && op.toSid !== sid) || !ranges.length || !ranges.every(finite)) return theirs(cmd);
        const res = shiftRule(op, ranges, formulas, { lexer, REF, read, write, merge, moves: sid === subUnitId, onSheet: (name) => (name ? (book.getSheetBySheetName(name) || { getSheetId: () => '' }).getSheetId() : subUnitId) === sid });
        return res ? callback(res) : { redos: [], undos: [] };
      });
      return wrapped.get(theirs);
    };
    let last = null;
    const own = Object.create(this, { _refRangeService: { value: { registerRefRange: (r, f, ...rest) => { last = wrap(f); return refRange.registerRefRange(r, last, ...rest); } } } });
    const sub = real.call(own, unitId, subUnitId, ranges, formulas, callback);
    // 고정 참조($F$1)는 Univer 가 듣지 않아 그 칸이 옮겨져도 수식이 그대로였다
    for (const f of formulas) if (last && typeof f === 'string' && f[0] === '=') for (const n of lexer.sequenceNodesBuilder(f) || []) {
      if (typeof n === 'string' || n.nodeType !== REF) continue;
      const g = read(n.token);
      if (g.range.startAbsoluteRefType !== 3 || g.range.endAbsoluteRefType !== 3) continue;
      const on = g.sheetName ? instances.getUnit(unitId)?.getSheetBySheetName(g.sheetName)?.getSheetId() : subUnitId;
      if (on) sub.add(refRange.registerRefRange(g.range, last, unitId, on));
    }
    return sub;
  };
}
