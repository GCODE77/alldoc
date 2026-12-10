// 리본 순수 논리(DOM 비의존, node 시험 가능).
// 뷰어 계약(선택): ribbon() -> [{ tab, group, items: [{ label, icon, run, active?, disabled?, small? }] }]
//   undo()/redo() 가 있으면 빠른 막대에 실행취소/다시실행이 나타난다(canUndo()/canRedo() 가 있으면 그 값으로 켜고 끈다).
// 26단계 확장 항목(kind): 'select'(options + value() + run(값)), 'color'(color() + run(#RRGGBB|null)), 'menu'(items: [{label, run, active?}] 또는 함수),
//   'grid'(rows, cols, run(행, 열)). 그룹 옵션: row(true 면 작은 단추를 줄로 묶음), show(함수, false 면 그룹 숨김), ctx(true 면 상황별 탭: 눈에 띄게 표시).
//   뷰어 플래그 slimRibbon: true 면 우리 탭 줄은 숨기고 빠른 막대만 둔다(Univer 처럼 자체 리본이 있는 뷰어).
// ribbon() 이 없거나 쓸 만한 항목이 하나도 없으면 null -> 호출한 쪽은 뷰어 자신의 도구 막대(폴백)를 그대로 둔다.

const isFn = (f) => typeof f === 'function';

// 값 또는 함수(() => boolean)를 불리언으로. 함수가 던지면 undefined(상태 없음)로 본다.
export function evalFlag(v) {
  if (v === undefined || v === null) return undefined;
  if (isFn(v)) {
    try { return !!v(); } catch { return undefined; }
  }
  return !!v;
}

// 리본 명세를 탭 -> 그룹 -> 항목 구조로 정리한다. 항목에 글자(label)와 실행 함수(run)가 없으면 버린다(가짜 버튼 방지).
// always: 뷰어에 ribbon() 이 없어도 extra 그룹(예: 공통 내보내기)이 있으면 그것만으로 리본을 만든다(23단계).
export function resolveRibbon(viewer, { extra = [], always = false } = {}) {
  if (!viewer) return null;
  let spec;
  if (!isFn(viewer.ribbon)) {
    if (!always) return null;
    spec = [];
  } else {
    try { spec = viewer.ribbon(); } catch { if (!always) return null; spec = []; }
  }
  if (!Array.isArray(spec)) return null;
  const tabs = [];
  const byTab = new Map();
  for (const g of [...spec, ...extra]) {
    if (!g || typeof g.tab !== 'string' || !g.tab || !Array.isArray(g.items)) continue;
    if (isFn(g.show) && safe(() => g.show(), false) === false) continue;
    const items = g.items.filter(validItem);
    if (!items.length) continue;
    let tab = byTab.get(g.tab);
    if (!tab) { tab = { id: g.tab, label: g.tab, groups: [], ctx: false }; byTab.set(g.tab, tab); tabs.push(tab); }
    if (g.ctx) tab.ctx = true;
    let grp = tab.groups.find((x) => x.label === g.group);
    if (!grp) { grp = { label: String(g.group || ''), items: [], row: !!g.row }; tab.groups.push(grp); }
    grp.items.push(...items);
  }
  return tabs.length ? { tabs } : null;
}

export const ITEM_KINDS = ['button', 'select', 'color', 'menu', 'grid'];
export function validItem(it) {
  if (!it || typeof it.label !== 'string' || !it.label) return false;
  const k = it.kind === undefined ? 'button' : it.kind;
  if (!ITEM_KINDS.includes(k)) return false;
  if (k === 'menu') return Array.isArray(it.items) || isFn(it.items);
  if (k === 'select') return isFn(it.run) && (Array.isArray(it.options) || isFn(it.options));
  if (k === 'grid') return isFn(it.run) && Number.isInteger(it.rows) && Number.isInteger(it.cols) && it.rows > 0 && it.cols > 0 && it.rows <= 20 && it.cols <= 20;
  return isFn(it.run);
}
// 리본 구조가 바뀌었는지 비교하는 서명(탭, 그룹, 항목 글자). 같으면 다시 그리지 않고 상태만 고친다.
export function ribbonSig(resolved) {
  if (!resolved) return '';
  return resolved.tabs.map((x) => x.id + '[' + x.groups.map((g) => g.label + ':' + g.items.map((i) => i.label).join(',')).join('|') + ']').join(';');
}

export function itemState(item) {
  return { active: evalFlag(item.active), disabled: evalFlag(item.disabled) === true };
}

// 빠른 막대의 실행취소/다시실행 상태
export function undoState(viewer) {
  const hasUndo = !!viewer && isFn(viewer.undo);
  const hasRedo = !!viewer && isFn(viewer.redo);
  return {
    hasUndo,
    hasRedo,
    canUndo: hasUndo && (isFn(viewer.canUndo) ? !!safe(() => viewer.canUndo(), true) : true),
    canRedo: hasRedo && (isFn(viewer.canRedo) ? !!safe(() => viewer.canRedo(), true) : true),
  };
}
function safe(fn, dflt) {
  try { return fn(); } catch { return dflt; }
}

// 선택한 리본 탭 id 가 아직 있으면 그대로, 없으면 첫 탭
export function pickTab(resolved, wanted) {
  if (!resolved) return null;
  return resolved.tabs.find((x) => x.id === wanted) || resolved.tabs[0];
}

// 실행취소/다시실행 기록(순수): 항목은 { undo(), redo() } 를 가진 객체. 새 항목을 넣으면 다시실행 목록은 비운다. 상한을 넘으면 오래된 것부터 버린다.
export function createHistory(limit = 200) {
  const past = [];
  const future = [];
  return {
    push(entry) {
      past.push(entry);
      if (past.length > limit) past.shift();
      future.length = 0;
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undo() {
      const e = past.pop();
      if (!e) return false;
      e.undo();
      future.push(e);
      return true;
    },
    redo() {
      const e = future.pop();
      if (!e) return false;
      e.redo();
      past.push(e);
      return true;
    },
    clear() { past.length = 0; future.length = 0; },
    size: () => past.length,
  };
}
