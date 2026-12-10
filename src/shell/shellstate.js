// 셸(사이드바 + 홈) 화면 상태와, 상태에 따라 라이브러리 목록을 고르는 순수 함수(node 시험 가능).
import { filterSort, recentItems } from '../library/libcore.js';

export function createShellState() {
  const subs = new Set();
  const s = {
    view: 'all', // all | recent | favorites | folder
    folderId: null,
    query: '',
    group: 'all',
    sortKey: 'updatedAt',
    dir: 'desc',
    selected: new Set(),
    set(patch) {
      Object.assign(s, patch);
      if ('view' in patch || 'folderId' in patch || 'group' in patch || 'query' in patch) s.selected = new Set();
      for (const f of subs) f();
    },
    onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
    // 같은 상태에서 정렬 열을 누르면 방향을 뒤집고, 다른 열이면 그 열로 바꾼다(이름은 오름차순부터)
    toggleSort(key) {
      if (s.sortKey === key) s.set({ dir: s.dir === 'asc' ? 'desc' : 'asc' });
      else s.set({ sortKey: key, dir: key === 'name' ? 'asc' : 'desc' });
    },
  };
  return s;
}

// 화면에 보일 항목: 보기(전체/최근/즐겨찾기/폴더) + 형식 묶음 + 검색 + 정렬
export function visibleItems(items, st) {
  let base = items;
  if (st.view === 'recent') base = recentItems(items, 1000);
  const opts = { group: st.group, query: st.query, sortKey: st.sortKey, dir: st.dir };
  if (st.view === 'favorites') opts.favoritesOnly = true;
  if (st.view === 'folder') opts.folderId = st.folderId || null;
  return filterSort(base, opts);
}
