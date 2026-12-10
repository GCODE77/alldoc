// 탭 상태 논리(화면과 무관한 순수 함수). main.js 가 화면을 맡고, 여기서는 목록·활성·변경 여부·한도만 다룬다.
// 탭 객체는 { id, name, size, dirty } 이고 main.js 가 pane, viewer 같은 항목을 더 붙여도 된다.
import { t } from './i18n.js';
export const MAX_TABS = 6;
export const MAX_TOTAL_BYTES = 300 * 1024 * 1024;

const MB = 1024 * 1024;
const fmtMB = (n) => (n / MB >= 10 ? Math.round(n / MB) : Math.round((n / MB) * 10) / 10) + 'MB';

export function createTabState() {
  return { tabs: [], activeId: null, nextId: 1 };
}

export function totalBytes(state) {
  return state.tabs.reduce((s, t) => s + (t.size || 0), 0);
}

// 새 파일(size 바이트)을 열 수 있는가. 안 되면 한국어 안내 문구를 돌려준다.
export function canOpen(state, size, { maxTabs = MAX_TABS, maxBytes = MAX_TOTAL_BYTES } = {}) {
  const n = Number.isFinite(size) && size > 0 ? size : 0;
  if (state.tabs.length >= maxTabs) {
    return { ok: false, reason: 'tabs', message: t('문서는 한 번에 {max}개까지 열 수 있습니다. 탭을 닫고 다시 열어 주세요.', { max: maxTabs }) };
  }
  if (totalBytes(state) + n > maxBytes) {
    return { ok: false, reason: 'bytes', message: t('열려 있는 문서가 너무 큽니다(합계 {total}, 최대 {max}). 탭을 닫고 다시 열어 주세요.', { total: fmtMB(totalBytes(state) + n), max: fmtMB(maxBytes) }) };
  }
  return { ok: true, reason: '', message: '' };
}

// 탭을 추가하고 활성으로 만든다. 한도를 넘으면 던진다(호출 전에 canOpen 으로 확인한다).
export function addTab(state, info, limits) {
  const c = canOpen(state, info.size, limits);
  if (!c.ok) throw new Error(c.message);
  const tab = { ...info, id: state.nextId++, size: info.size || 0, dirty: false };
  state.tabs.push(tab);
  state.activeId = tab.id;
  return tab;
}

export function getTab(state, id) {
  return state.tabs.find((t) => t.id === id) || null;
}

export function activeTab(state) {
  return getTab(state, state.activeId);
}

export function setActive(state, id) {
  if (!getTab(state, id)) return false;
  state.activeId = id;
  return true;
}

// 탭을 지운다. 지운 탭이 활성이었으면 오른쪽 이웃(없으면 왼쪽)이 활성이 된다. 지운 탭 객체를 돌려준다.
export function removeTab(state, id) {
  const i = state.tabs.findIndex((t) => t.id === id);
  if (i < 0) return null;
  const [gone] = state.tabs.splice(i, 1);
  if (state.activeId === id) {
    const next = state.tabs[i] || state.tabs[i - 1] || null;
    state.activeId = next ? next.id : null;
  }
  return gone;
}

export function setDirty(state, id, v) {
  const t = getTab(state, id);
  if (!t) return false;
  t.dirty = !!v;
  return true;
}

export function dirtyTabs(state) {
  return state.tabs.filter((t) => t.dirty);
}

export function anyDirty(state) {
  return state.tabs.some((t) => t.dirty);
}

// 탭 표시 글자: 이름, 저장하지 않은 변경이 있으면 앞에 ● 를 붙인다
export function tabLabel(tab) {
  return (tab.dirty ? '● ' : '') + tab.name;
}

// 활성 탭 기준으로 방향키 이동할 때 다음 탭 id(끝에서 순환)
export function neighborId(state, dir) {
  const n = state.tabs.length;
  if (!n) return null;
  const i = state.tabs.findIndex((t) => t.id === state.activeId);
  return state.tabs[((((i < 0 ? 0 : i) + dir) % n) + n) % n].id;
}
