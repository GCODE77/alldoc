// 66단계: 묶은 행·열(윤곽)을 접고 편다(DOM 없음). lv 는 줄마다의 묶음 단계, shut 은 접힘 표시(요약 줄에 붙는다)
// lv: Map(번호 -> 단계), below: 요약 줄이 묶음 아래(오른쪽)에 있는지
export function groupsOf(lv, below = true) {
  const out = [];
  let max = 0; for (const n of lv.values()) if (n > max) max = n;
  const at = [...lv.keys()].sort((a, b) => a - b);
  for (let level = 1; level <= max; level++) {
    let g = null;
    for (const i of at) {
      if (lv.get(i) < level) continue;
      if (g && g.end === i - 1) g.end = i;
      else { g = { level, start: i, end: i }; out.push(g); }
    }
  }
  for (const g of out) g.sum = below ? g.end + 1 : g.start - 1;
  return out;
}

// 고른 줄(from~to)에서 접거나 펼 묶음. 요약 줄을 골랐으면 그 묶음, 묶음 안이면 가장 안쪽, 근처에 없으면 null
export function pickGroup(groups, from, to = from) {
  const own = groups.filter((g) => g.sum >= from && g.sum <= to).sort((a, b) => a.level - b.level)[0];
  return own || groups.filter((g) => g.start <= from && g.end >= to).sort((a, b) => b.level - a.level)[0] || null;
}

const inside = (a, b) => a.level > b.level && a.start >= b.start && a.end <= b.end;
// 필터로 숨은 줄(filtered)은 보이지 않는 것으로 치되, 접어서 숨긴 줄이 하나는 있어야 접힌 묶음이다
export const isShut = (g, hidden, filtered = () => false) => { let own = false; for (let i = g.start; i <= g.end; i++) { if (hidden(i)) own = true; else if (!filtered(i)) return false; } return own; };

// 시트 자료의 묶음 정보. isRow 면 행, 아니면 열
export function sideOf(sh, isRow, filtered = () => false) {
  const map = (isRow ? sh.rowData : sh.columnData) || {};
  const xl = (i) => (map[i] && map[i].custom && map[i].custom.xl) || {};
  const op = (sh.custom && sh.custom.xl && sh.custom.xl.outline) || {};
  const lv = new Map(Object.keys(map).filter((i) => xl(i).lv).map((i) => [Number(i), xl(i).lv]));
  const below = (isRow ? op.summaryBelow : op.summaryRight) !== false;
  return { map, isRow, lv, below, groups: groupsOf(lv, below), hidden: (i) => (map[i] || {}).hd === 1, marked: (i) => !!xl(i).shut, filtered: isRow ? filtered : () => false };
}
// 파일에서 접혀 있던 묶음의 줄
export function foldedRows(sh) {
  const s = sideOf(sh, true); const out = new Set();
  for (const g of s.groups) if (s.marked(g.sum) && isShut(g, s.hidden)) for (let i = g.start; i <= g.end; i++) out.add(i);
  return out;
}

export const MAX_LEVEL = 7; // 엑셀 한도
// from~to 를 한 단계 묶거나(up) 푼다 -> { lv: 바뀐 줄만 Map(번호 -> 단계), marks, show } 또는 못 하면 { error: 'max' | 'none' }
export function regroup(s, from, to, up) {
  const next = new Map(s.lv); const lv = new Map();
  for (let i = from; i <= to; i++) {
    const n = s.lv.get(i) || 0;
    if (up && n >= MAX_LEVEL) return { error: 'max' };
    if (up || n) { lv.set(i, up ? n + 1 : n - 1); if (up || n > 1) next.set(i, up ? n + 1 : n - 1); else next.delete(i); }
  }
  if (!lv.size) return { error: 'none' };
  const marks = new Map(); const show = [];
  if (!up) {
    // 접힌 묶음을 풀면 숨어 있던 줄을 보이게 한다(다른 접힌 묶음 안이면 그대로)
    const shut = groupsOf(next, s.below).filter((g) => s.marked(g.sum) && isShut(g, s.hidden, s.filtered));
    const was = s.groups.filter((g) => s.marked(g.sum) && isShut(g, s.hidden, s.filtered));
    for (const g of was) if (!shut.some((x) => x.sum === g.sum)) marks.set(g.sum, false);
    for (const i of lv.keys()) if (s.hidden(i) && was.some((g) => i >= g.start && i <= g.end) && !shut.some((g) => i >= g.start && i <= g.end)) { const z = show[show.length - 1]; if (z && z[1] === i - 1) z[1] = i; else show.push([i, i]); }
  }
  return { lv, marks, show, hide: [] };
}

// targets 를 접거나(shut=true) 편다 -> { hide:[[시작,끝]], show:[[시작,끝]], marks: Map(요약 줄 -> 접힘) }
export function foldPlan(groups, targets, shut, { hidden, marked, filtered }) {
  const marks = new Map();
  const spans = (keep) => {
    const set = new Set();
    for (const g of targets) for (let i = g.start; i <= g.end; i++) if (keep(i)) set.add(i);
    const list = [];
    for (const i of [...set].sort((a, b) => a - b)) { const z = list[list.length - 1]; if (z && z[1] === i - 1) z[1] = i; else list.push([i, i]); }
    return list;
  };
  for (const g of targets) if (g.sum >= 0) marks.set(g.sum, shut);
  if (shut) return { hide: spans((i) => !hidden(i)), show: [], marks };
  // 안쪽에 따로 접어 둔 묶음은 접힌 채로 둔다(엑셀과 같다)
  const still = groups.filter((x) => !targets.includes(x) && targets.some((g) => inside(x, g) && x.sum !== g.sum) && marked(x.sum) && isShut(x, hidden, filtered));
  return { hide: [], show: spans((i) => hidden(i) && !still.some((x) => i >= x.start && i <= x.end)), marks };
}

// 새로 넣은 줄은 바로 앞줄의 묶음 단계를 이어받는다(엑셀과 같다). 되돌릴 때는 줄이 없어지므로 따로 할 일이 없다
export function followInsert({ interceptor, instances, ROW, COL }) {
  return interceptor.interceptCommand({
    getMutations(command) {
      const none = { redos: [], undos: [] };
      const isRow = command.id === 'sheet.command.insert-row';
      if ((!isRow && command.id !== 'sheet.command.insert-col') || !command.params) return none;
      const { unitId, subUnitId, range } = command.params;
      const book = instances.getUnit(unitId);
      const sheet = book && book.getSheetBySheetId(subUnitId);
      if (!sheet || !range) return none;
      const [from, to] = isRow ? [range.startRow, range.endRow] : [range.startColumn, range.endColumn];
      const custom = from > 0 && (isRow ? sheet.getRowManager() : sheet.getColumnManager()).getCustomMetadata(from - 1);
      const lv = custom && custom.xl && custom.xl.lv;
      if (!lv) return none;
      const data = {};
      for (let i = from; i <= to; i++) data[i] = { custom: { xl: { lv } } };
      return { redos: [{ id: isRow ? ROW : COL, params: { unitId, subUnitId, [isRow ? 'rowData' : 'columnData']: data } }], undos: [] };
    },
  });
}
