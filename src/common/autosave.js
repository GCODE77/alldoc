// 24단계 자동 저장·복구 순수 논리(DOM·저장소 없음, Node 시험 가능).
//  - 자동 저장: 바뀐 문서를 30초마다 이 기기 보관함 사본에 저장한다(기본 켜짐). 실패하면 간격을 늘리고(최대 5분) 같은 오류를 계속 띄우지 않는다.
//  - 복구: 열려 있는 탭 목록(세션)을 localStorage 에 적어 두고, 비정상 종료나 저장하지 않은 변경이 있으면 다음 실행에서 복구를 권한다.
export const AUTOSAVE_INTERVAL_MS = 30_000;
export const AUTOSAVE_BACKOFF_MAX_MS = 5 * 60_000;
export const AUTOSAVE_MAX_BYTES = 40 * 1024 * 1024; // 이보다 큰 문서는 자동 저장하지 않는다(저장할 때마다 통째로 만들어야 하므로)
export const AUTOSAVE_PREF_KEY = 'alldoc-autosave';
export const SESSION_KEY = 'alldoc-session';
export const SESSION_LIVE_MS = 20_000; // 이 안에 갱신된 세션은 다른 창이 아직 쓰는 중으로 본다
export const SESSION_MAX_TABS = 6;

// 저장된 설정 값 -> 켜짐 여부. 값이 없으면 켜짐(기본), 'off' 만 끔.
export function autosavePref(v) {
  return v !== 'off';
}

// 다음 자동 저장까지 기다릴 시간(ms): 정상이면 30초, 연속 실패 n 번이면 2^n 배(최대 5분)
export function nextDelay({ fails = 0, interval = AUTOSAVE_INTERVAL_MS } = {}) {
  const f = Math.max(0, Math.min(10, Math.floor(fails)));
  return Math.min(AUTOSAVE_BACKOFF_MAX_MS, interval * 2 ** f);
}

// 지금 자동 저장을 해도 되는가. reason 은 하지 않는 까닭(시험·표시용).
export function shouldAutosave({ enabled, dirty, saving, running, size = 0, libOk, hasGetSave, hasLibCopy = true }) {
  if (!enabled) return { run: false, reason: 'off' };
  if (!libOk) return { run: false, reason: 'no-library' };
  if (!dirty) return { run: false, reason: 'clean' };
  if (saving || running) return { run: false, reason: 'busy' };
  if (!hasGetSave) return { run: false, reason: 'no-save' };
  if (size > AUTOSAVE_MAX_BYTES) return { run: false, reason: 'too-big' };
  if (!hasLibCopy) return { run: false, reason: 'no-copy' };
  return { run: true, reason: '' };
}

// 보관함에서 연 문서를 처음 자동 저장하기 전에 원본을 따로 두는 파일 이름
export const BACKUP_PREFIX = '[자동 저장 전] ';
export function backupName(name) {
  const base = String(name || 'document').replace(/^\[자동 저장 전\] /, '');
  return (BACKUP_PREFIX + base).slice(0, 120);
}

// ---------- 세션(열린 탭 목록) ----------
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);

// 탭 목록 -> 저장할 세션. 보관함 사본이 있는 탭만 담는다(사본이 없으면 복구할 방법이 없다). 파일 내용은 담지 않는다.
// live: 이 창이 지금 쓰는 중(true) / 창을 닫으며 놓아 줌(false). 비정상 종료면 true 인 채로 남아, 오래된 시각이 되면 복구 대상이 된다.
export function buildSession(tabs, activeId, now = Date.now(), { clean = false, live = true } = {}) {
  const list = [];
  let active = -1;
  for (const tab of tabs) {
    if (!tab || !tab.libId) continue;
    if (tab.id === activeId) active = list.length;
    list.push({ libId: clip(tab.libId, 80), name: clip(tab.name, 120), type: clip(tab.type, 16), dirty: !!tab.dirty, autosavedAt: Number(tab.autosavedAt) || 0, view: sanitizeView(tab.view) });
    if (list.length >= SESSION_MAX_TABS) break;
  }
  return { v: 1, savedAt: now, clean: !!clean, live: !!live, active, tabs: list };
}

// 글(JSON) -> 검증한 세션, 아니면 null. 모르는 필드는 버리고 길이를 제한한다.
export function parseSession(text) {
  let o;
  try { o = typeof text === 'string' ? JSON.parse(text) : text; } catch { return null; }
  if (!o || o.v !== 1 || !Array.isArray(o.tabs)) return null;
  const tabs = [];
  for (const x of o.tabs.slice(0, SESSION_MAX_TABS)) {
    if (!x || typeof x.libId !== 'string' || !x.libId || typeof x.name !== 'string') continue;
    tabs.push({ libId: clip(x.libId, 80), name: clip(x.name, 120), type: clip(x.type, 16), dirty: !!x.dirty, autosavedAt: Number(x.autosavedAt) || 0, view: sanitizeView(x.view) });
  }
  const active = Number.isInteger(o.active) && o.active >= 0 && o.active < tabs.length ? o.active : -1;
  return { v: 1, savedAt: Number(o.savedAt) || 0, clean: !!o.clean, live: o.live !== false, active, tabs };
}

// 다른 창이 지금 쓰고 있는 세션인가(최근에 갱신됨)
export function isLiveSession(session, now = Date.now(), live = SESSION_LIVE_MS) {
  return !!session && !session.clean && session.live !== false && now - session.savedAt >= 0 && now - session.savedAt < live;
}

// 세션과 보관함 목록으로 복구 계획을 만든다.
//  items: 다시 열 수 있는 탭(보관함에 사본이 있음), missing: 사본이 사라진 탭 수,
//  unsaved: 저장하지 않은 변경이 있던 탭 수, lost: 그중 자동 저장된 적이 없어 변경이 사라졌을 수 있는 탭 수
export function planRecovery(session, libFiles) {
  const byId = new Map((libFiles || []).map((f) => [f.id, f]));
  const items = [];
  let missing = 0;
  let unsaved = 0;
  let lost = 0;
  let active = -1;
  (session ? session.tabs : []).forEach((tb, i) => {
    const f = byId.get(tb.libId);
    if (!f) { missing++; return; }
    if (i === session.active) active = items.length;
    if (tb.dirty) { unsaved++; if (!tb.autosavedAt) lost++; }
    items.push({ libId: tb.libId, name: f.name || tb.name, type: f.type || tb.type, dirty: tb.dirty, lost: tb.dirty && !tb.autosavedAt, view: tb.view });
  });
  return { items, missing, unsaved, lost, active };
}

// 복구를 권할까: 열 수 있는 탭이 있고, 비정상 종료(clean 아님)이거나 저장하지 않은 변경이 있었을 때만
export function shouldOffer(session, plan) {
  return !!session && plan.items.length > 0 && (!session.clean || plan.unsaved > 0);
}

// ---------- 보기 위치(엑셀: 마지막 시트와 셀) ----------
// 믿을 수 없는 값(저장소에서 읽음)을 걸러 { sheet, r, c } 만 남긴다. 아니면 null.
export function sanitizeView(v) {
  if (!v || typeof v !== 'object') return null;
  const { sheet, r, c } = v;
  if (![sheet, r, c].every((x) => typeof x === 'number' && Number.isInteger(x))) return null;
  if (sheet < 0 || sheet > 255 || r < 1 || r > 1048576 || c < 1 || c > 16384) return null;
  return { sheet, r, c };
}
