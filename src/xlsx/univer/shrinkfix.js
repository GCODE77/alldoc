// 63단계: 칸을 당겨 지울 때 참조의 끝 일부만 지워지면 엑셀은 참조를 줄인다(B4:B5 를 왼쪽으로 당겨 지우면 B2:B5 가 B2:B3).
// Univer 0.25.1 은 참조를 그대로 두어 옆에서 당겨 온 칸까지 더한다. 위로 당길 때도 같다.
// 나머지 참조는 Univer 가 맞게 고치므로, 그 참조만 골라 Univer 가 고친 뒤의 수식에 덮어쓴다. 같은 되돌리기 묶음에 들어간다.
export const LEFT = 'sheet.command.delete-range-move-left';
export const UP = 'sheet.command.delete-range-move-up';
const SET_NAME = 'formula.mutation.set-defined-name';

// 당기는 방향으로 참조의 폭을 모두 덮고 옆쪽 끝에 걸쳤을 때만 줄어든 범위를 준다. 가운데만 지우면 엑셀도 그대로 둔다
export function shrink(id, d, t) {
  const [a, b, s, e] = id === LEFT ? ['startColumn', 'endColumn', 'startRow', 'endRow'] : ['startRow', 'endRow', 'startColumn', 'endColumn'];
  if (![d[a], d[b], d[s], d[e], t[a], t[b], t[s], t[e]].every(Number.isFinite)) return null;
  if (d[a] > t[a] || d[b] < t[b] || d[s] > t[e] || d[e] < t[s]) return null;
  if (d[s] <= t[s] && d[e] >= t[e]) return null;
  if (d[e] >= t[e]) return { ...t, [e]: d[s] - 1 };
  if (d[s] <= t[s]) return { ...t, [s]: d[e] + 1 };
  return null;
}

export function followShrink({ interceptor, instances, model, lexer, names, SET, REF, read, write }) {
  let plan = null;
  const nodes = (f) => lexer.sequenceNodesBuilder(f.startsWith('=') ? f : '=' + f) || [];
  const isRef = (n) => typeof n !== 'string' && n.nodeType === REF;
  const gone = (g, home, ctx) => {
    if (g.unitId && g.unitId !== ctx.unitId) return false;
    const on = g.sheetName ? ctx.book.getSheetBySheetName(g.sheetName)?.getSheetId() : home;
    const d = ctx.range; const t = g.range;
    return on === ctx.subUnitId && t.startRow >= d.startRow && t.endRow <= d.endRow && t.startColumn >= d.startColumn && t.endColumn <= d.endColumn;
  };
  // 수식에서 줄여야 할 참조: [몇 번째 참조인지, 새 글자]
  const find = (f, home, ctx) => {
    const out = []; let k = -1;
    for (const n of nodes(f)) {
      if (!isRef(n)) continue;
      const g = read(n.token);
      if (gone(g, home, ctx)) continue; // 지운 뒤에는 #REF! 가 되어 참조로 세지 않는다
      k++;
      if (g.unitId && g.unitId !== ctx.unitId) continue;
      const on = g.sheetName ? ctx.book.getSheetBySheetName(g.sheetName)?.getSheetId() : home;
      if (on !== ctx.subUnitId) continue;
      const r = shrink(ctx.id, ctx.range, g.range);
      if (r) out.push([k, write({ ...g, range: r })]);
    }
    return out;
  };
  const apply = (f, list) => {
    const to = new Map(list); let k = -1;
    const s = nodes(f).map((n) => { if (typeof n === 'string') return n; if (!isRef(n)) return n.token; k++; return to.has(k) ? to.get(k) : n.token; }).join('');
    return f.startsWith('=') ? '=' + s.replace(/^=/, '') : s.replace(/^=/, '');
  };
  // 지운 뒤 그 칸이 있을 자리. 지워진 칸이면 null
  const moved = (id, d, r, c) => {
    if (id === LEFT) return r < d.startRow || r > d.endRow || c < d.startColumn ? [r, c] : c <= d.endColumn ? null : [r, c - (d.endColumn - d.startColumn + 1)];
    return c < d.startColumn || c > d.endColumn || r < d.startRow ? [r, c] : r <= d.endRow ? null : [r - (d.endRow - d.startRow + 1), c];
  };
  const none = { redos: [], undos: [] };
  const target = (cmd) => (cmd.id === LEFT || cmd.id === UP) && cmd.params && cmd.params.range;

  const before = interceptor.interceptCommand({
    getMutations(cmd) {
      if (!target(cmd)) return none;
      plan = null;
      const book = instances.getCurrentUnitOfType(2);
      if (!book) return none;
      const ctx = { id: cmd.id, range: cmd.params.range, book, unitId: book.getUnitId(), subUnitId: book.getActiveSheet().getSheetId() };
      const cells = [];
      for (const sheet of book.getSheets()) {
        const sid = sheet.getSheetId(); const rows = []; const groups = new Set();
        sheet.getCellMatrix().forValue((r, c, cell) => {
          if (!cell || !(cell.f || cell.si)) return;
          const f = model.getFormulaStringByCell(r, c, sid, ctx.unitId);
          if (!f) return;
          const list = find(f, sid, ctx);
          if (list.length && cell.si) groups.add(cell.si);
          rows.push({ sid, r, c, si: cell.si, list });
        });
        // 묶음 수식은 하나라도 바뀌면 모두 낱개로 푼다
        for (const x of rows) {
          if (!x.list.length && !groups.has(x.si)) continue;
          const at = sid === ctx.subUnitId ? moved(ctx.id, ctx.range, x.r, x.c) : [x.r, x.c];
          if (at) cells.push({ sid, r: at[0], c: at[1], list: x.list });
        }
      }
      const named = Object.values(names.getDefinedNameMap(ctx.unitId) || {}).map((n) => ({ id: n.id, list: find(String(n.formulaOrRefString), null, ctx) })).filter((n) => n.list.length);
      if (cells.length || named.length) plan = { ...ctx, cells, named };
      return none;
    },
  });
  const after = interceptor.interceptAfterCommand({
    getMutations(cmd) {
      if (!target(cmd) || !plan) return none;
      const p = plan; plan = null;
      const redo = {}; const undo = {};
      const put = (to, x, v) => { const s = to[x.sid] || (to[x.sid] = {}); (s[x.r] || (s[x.r] = {}))[x.c] = v; };
      for (const x of p.cells) {
        const cell = p.book.getSheetBySheetId(x.sid).getCellRaw(x.r, x.c);
        const f = model.getFormulaStringByCell(x.r, x.c, x.sid, p.unitId);
        if (!cell || !f) continue;
        put(redo, x, { f: apply(f, x.list), si: null });
        put(undo, x, { f: cell.f || null, si: cell.si || null });
      }
      const cellsOf = (m) => Object.keys(m).map((sid) => ({ id: SET, params: { unitId: p.unitId, subUnitId: sid, cellValue: m[sid] } }));
      const map = names.getDefinedNameMap(p.unitId) || {};
      const was = p.named.filter((n) => map[n.id]).map((n) => ({ list: n.list, now: { ...map[n.id] } }));
      const nameTo = (n, s) => ({ id: SET_NAME, params: { ...n.now, unitId: p.unitId, formulaOrRefString: s } });
      return {
        redos: [...was.map((n) => nameTo(n, apply(String(n.now.formulaOrRefString), n.list))), ...cellsOf(redo)],
        undos: [...was.map((n) => nameTo(n, n.now.formulaOrRefString)), ...cellsOf(undo)],
      };
    },
  });
  return { dispose() { before.dispose(); after.dispose(); } };
}
