import './style.css';
import './shell/shell.css';
import { validateFile } from './common/detect.js';
import { DEFAULT_MAX_BYTES, formatSize, isTooLarge, makeEditedName, readFileBytes, saveBytes } from './common/fileio.js';
import { VIEWERS } from './common/viewers.js';
import { askUnsaved, showToast } from './common/ui.js';
import { assertZipSafe } from './common/zipgate.js';
import { desktopSave, initIncoming, isDesktop, isNative, nativeOpenExternal, nativeSave, nativeShare } from './common/native.js';
import { APP_VERSION, runNativeUpdateCheck, watchWebUpdate } from './common/update_ui.js';
import { NOTICES, PLANNED_NOTES, PRIVACY_NOTICE, TRADEMARK_NOTICE } from './common/licenses/index.js';
import { initButtonIcons } from './common/btnicons.js';
import { activeTab, addTab, anyDirty, canOpen, createTabState, dirtyTabs, getTab, neighborId, removeTab, setActive, setDirty as setTabDirtyState, tabLabel } from './common/tabs.js';
import { initAi } from './ai/aiui.js';
import { t, N_ } from './common/i18n.js';
import { buildTemplate } from './newdoc/templates.js';
import { buildOfficeDoc } from './newdoc/officedocs.js';
import { askConfirm } from './common/ui.js';
import { createLibrary, idbBackend } from './library/libstore.js';
import { typeOfName } from './library/libcore.js';
import { createShellState } from './shell/shellstate.js';
import { mountSidebar } from './shell/sidebar.js';
import { mountHome } from './shell/home.js';
import { houseIcon, menuIcon, plusIcon, typeBadge } from './shell/icons.js';
import { mountRibbon } from './ribbon/ribbon.js';
import { exportGroups } from './export/group.js';
import { openSwitcher } from './shell/switcher.js';
import { buildSwitcherItems } from './common/quickswitch.js';
import { AUTOSAVE_PREF_KEY, SESSION_KEY, autosavePref, backupName, buildSession, isLiveSession, nextDelay, parseSession, planRecovery, shouldAutosave, shouldOffer, BACKUP_PREFIX } from './common/autosave.js';
initButtonIcons();

const view = document.getElementById('view');
const tabbar = document.getElementById('tabbar');
const input = document.getElementById('file-input');
const btnOpen = document.getElementById('btn-open');
const btnSave = document.getElementById('btn-save');
const btnLicense = document.getElementById('btn-license');
const appEl = document.getElementById('app');
const quickbar = document.getElementById('quickbar');
const sidebarEl = document.getElementById('sidebar');
const btnSidebar = document.getElementById('btn-sidebar');
const backdrop = document.getElementById('sb-backdrop');
const ribbonEl = document.getElementById('ribbon');
let ribbon = null; // 21단계 리본(아래에서 만든다)

// 열린 문서(탭) 목록. 탭마다 { id, name, size, dirty, pane(문서 컨테이너), viewer, shown, saving } 를 가진다.
// 순수 상태 논리(한도, 활성, 변경 여부)는 common/tabs.js 에 있다.
const T = createTabState();
// 24단계: 자동 저장 설정(기본 켜짐, 모든 탭에 같이 적용)과 복구 세션 기록
let autosaveOn = true;
try { autosaveOn = autosavePref(localStorage.getItem(AUTOSAVE_PREF_KEY)); } catch { /* 저장소를 못 읽으면 기본값 */ }
let sessionGuard = false; // 복구 질문에 답하기 전에는 이전 세션 기록을 덮어쓰지 않는다
let toolsEl = null; // PDF 도구 화면(홈 자리를 대신 차지한다)
let toolsOpen = false;
let homeEl = null; // 홈 화면(만들기 카드 + 보관함 표). 활성 탭이 없을 때 보인다
let pendingPane = null; // 열리는 중인 문서의 컨테이너(아직 탭이 아니다)
let pendingHidden = false; // 열리는 동안 사용자가 다른 탭으로 옮겼으면 true
let pendingFocus = false; // 방향키로 탭을 옮긴 뒤 새 탭 버튼에 초점을 돌려 준다

// index.html 에 한국어로 적어 둔 글자를 현재 언어로 바꾼다(data-i18n: 글자, data-i18n-aria: aria-label)
function applyStaticText() {
  document.title = t('모두문서 AllDoc');
  for (const e of document.querySelectorAll('[data-i18n]')) e.textContent = t(e.dataset.i18n);
  for (const e of document.querySelectorAll('[data-i18n-aria]')) e.setAttribute('aria-label', t(e.dataset.i18nAria));
}

function safeCall(fn) {
  try { fn(); } catch { /* 뷰어의 선택 함수 오류가 화면 전환을 막지 않게 한다 */ }
}

// 상태(열린 문서, 탭별 변경 여부)가 바뀌면 버튼 모양, 탭 줄, 업데이트 배너가 따라 바뀐다
function refreshState() {
  const a = activeTab(T);
  btnSave.disabled = !(a && a.dirty);
  // 문서를 연 뒤에는 저장이 주 버튼, 열기는 보조 버튼이다
  btnSave.classList.toggle('primary', T.tabs.length > 0);
  btnOpen.classList.toggle('primary', T.tabs.length === 0);
  appEl.dataset.mode = a ? 'doc' : 'home';
  // 26단계: 문서를 열면 왼쪽 사이드바는 자동으로 접는다(토글 단추로 다시 펼칠 수 있고, 이 상태는 저장하지 않는다)
  if (!a) sbDocOpen = false;
  appEl.classList.toggle('sb-doc-hide', !!a && !sbDocOpen);
  if (a && !narrowMq.matches) btnSidebar.setAttribute('aria-expanded', String(sbDocOpen));
  quickbar.hidden = !a;
  renderTabs();
  if (ribbon) ribbon.refresh();
  scheduleSession();
  window.dispatchEvent(new CustomEvent('alldoc:state'));
}
function setTabDirty(tab, v) {
  const was = anyDirty(T);
  // 자동 저장으로 보관함 사본이 앞서 있거나 다운로드(사본)를 받은 뒤에는, 뷰어가 "원래 내용과 같다"고 해도 저장 전까지 변경 있음으로 둔다
  if (!setTabDirtyState(T, tab.id, !!v || !!tab.forceDirty)) return; // 이미 닫힌 탭
  if (!was && anyDirty(T)) pushGuardState();
  if (v) tab.editStamp = (tab.editStamp || 0) + 1;
  if (tab.dirty && tab.autosave) scheduleAutosave(tab);
  refreshState();
}

// 탭 줄: 맨 앞 고정 "홈" 탭 + 문서 탭(형식 색 아이콘, 이름, 저장하지 않은 변경 표시 ●, 닫기) + "+"(홈으로). 좁은 화면에서는 가로로 스크롤한다.
function renderTabs() {
  tabbar.replaceChildren();
  let activeEl = null;
  let focusEl = null;
  const homeActive = T.activeId == null && !(pendingPane && !pendingHidden);
  const home = document.createElement('div');
  home.className = 'tab tab-home' + (homeActive ? ' active' : '');
  const hb = document.createElement('button');
  hb.type = 'button';
  hb.className = 'tab-main tab-home-btn';
  hb.id = 'tab-home';
  hb.setAttribute('role', 'tab');
  hb.setAttribute('aria-selected', homeActive ? 'true' : 'false');
  hb.setAttribute('aria-label', t('홈'));
  hb.title = t('홈');
  hb.appendChild(houseIcon());
  hb.addEventListener('click', () => activateHome());
  home.appendChild(hb);
  tabbar.appendChild(home);
  if (homeActive) { activeEl = home; focusEl = hb; }
  for (const tab of T.tabs) {
    const isActive = tab.id === T.activeId;
    const item = document.createElement('div');
    item.className = 'tab' + (isActive ? ' active' : '') + (tab.dirty ? ' dirty' : '');
    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'tab-main';
    main.setAttribute('role', 'tab');
    main.setAttribute('aria-selected', isActive ? 'true' : 'false');
    main.dataset.tabId = String(tab.id);
    main.title = tab.name + (tab.dirty ? ' ' + t('(저장하지 않은 변경 있음)') : '');
    const label = document.createElement('span');
    label.className = 'tab-label';
    label.textContent = tabLabel(tab);
    if (tab.type) main.appendChild(typeBadge(tab.type));
    main.appendChild(label);
    main.addEventListener('click', () => activateTab(tab.id));
    main.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const id = neighborId(T, e.key === 'ArrowRight' ? 1 : -1);
      if (id != null) {
        pendingFocus = true;
        activateTab(id);
      }
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tab-close';
    close.setAttribute('aria-label', t('탭 닫기: {name}', { name: tab.name }));
    close.textContent = '✕';
    close.addEventListener('click', () => { closeTab(tab.id).catch(() => {}); });
    item.append(main, close);
    tabbar.appendChild(item);
    if (isActive) { activeEl = item; focusEl = main; }
  }
  const plus = document.createElement('button');
  plus.type = 'button';
  plus.className = 'tab-plus';
  plus.id = 'tab-plus';
  plus.setAttribute('aria-label', t('새 문서: 홈으로'));
  plus.title = t('새 문서: 홈으로');
  plus.appendChild(plusIcon());
  plus.addEventListener('click', () => activateHome());
  tabbar.appendChild(plus);
  // 24단계: 빠른 전환(Ctrl+Shift+P). 단축키가 브라우저에 가로채이는 환경을 위해 단추도 둔다.
  const sw = document.createElement('button');
  sw.type = 'button';
  sw.className = 'tab-plus tab-switch';
  sw.id = 'tab-switch';
  sw.setAttribute('aria-label', t('빠른 전환 (Ctrl+Shift+P)'));
  sw.title = t('빠른 전환 (Ctrl+Shift+P)');
  sw.textContent = '⌕';
  sw.addEventListener('click', () => showSwitcher());
  tabbar.appendChild(sw);
  if (activeEl) {
    const l = activeEl.offsetLeft;
    const r = l + activeEl.offsetWidth;
    if (l < tabbar.scrollLeft) tabbar.scrollLeft = l;
    else if (r > tabbar.scrollLeft + tabbar.clientWidth) tabbar.scrollLeft = r - tabbar.clientWidth;
  }
  if (pendingFocus && focusEl) focusEl.focus();
  pendingFocus = false;
}

// 활성 탭만 보이게 하고, 보이거나 숨겨지는 뷰어에는 onShow/onHide 를 알린다(없는 뷰어는 그대로 동작)
function applyVisibility() {
  for (const tab of T.tabs) {
    const want = tab.id === T.activeId;
    tab.pane.hidden = !want;
    if (want && !tab.shown) {
      tab.shown = true;
      if (tab.viewer && typeof tab.viewer.onShow === 'function') safeCall(() => tab.viewer.onShow());
    } else if (!want && tab.shown) {
      tab.shown = false;
      if (tab.viewer && typeof tab.viewer.onHide === 'function') safeCall(() => tab.viewer.onHide());
    }
  }
  if (pendingPane) pendingPane.hidden = pendingHidden;
  // 홈은 활성 탭이 없고 열리는 중인 문서도 없을 때만 보인다. PDF 도구 화면은 그 자리를 대신 차지한다(22단계).
  const onHome = T.activeId == null && !(pendingPane && !pendingHidden);
  if (homeEl) homeEl.hidden = !onHome || toolsOpen;
  if (toolsEl) toolsEl.hidden = !onHome || !toolsOpen;
}

function activateTab(id) {
  if (pendingPane) pendingHidden = true;
  toolsOpen = false;
  if (!setActive(T, id)) return;
  applyVisibility();
  refreshState();
}
// 홈 탭: 활성 탭을 없앤다(문서 탭과 변경 내용은 그대로 둔다)
function activateHome() {
  if (pendingPane) pendingHidden = true;
  T.activeId = null;
  toolsOpen = false;
  closeDrawer();
  applyVisibility();
  refreshState();
}

// 오류 알림: 홈이 늘 바탕에 있으므로 토스트로 알린다(문서가 열려 있어도 그대로 둔다)
function showError(title, message) {
  showToast(title + ': ' + message, { kind: 'error' });
}

// 뷰어가 쓰는 공통 기능(PDF 쪽 관리의 파일 내보내기, 오류 알림, 새 PDF 로 화면 교체). 탭마다 따로 만든다.
function makeHooks(getTab) {
  return {
    exportFile: async (name, bytes, mime) => {
      try {
        await deliver(name, bytes, mime);
      } catch (e) {
        showToast(t('저장하지 못했습니다: {msg}', { msg: (e && e.message) || t('알 수 없는 오류') }), { kind: 'error' });
      }
    },
    toast: (m, isError) => showToast(m, { kind: isError ? 'error' : 'ok' }),
    // 21단계: 뷰어의 리본 항목 상태(눌림, 사용 가능)가 바뀌었을 때 다시 그리게 한다
    ribbonChanged: (light) => { if (ribbon) { if (light && ribbon.sync) ribbon.sync(); else ribbon.refresh(); } },
    // 변환 결과 등 새 문서를 새 탭으로 연다(PDF -> 한글 변환)
    openAsTab: (name, bytes, mime) => requestOpen(new File([bytes], name, { type: mime || '' })),
    // 쪽 관리에서 "적용": 이 탭의 문서를 새 PDF 로 다시 만든다. 아직 저장하지 않았으면 변경 있음 상태로 둔다.
    remount: async (newBytes, unsaved) => {
      const tab = getTab();
      if (!tab || !getTabById(tab.id)) return;
      const old = tab.viewer;
      if (old && typeof old.dispose === 'function') safeCall(() => old.dispose());
      tab.viewer = null;
      tab.shown = false;
      tab.pane.replaceChildren();
      try {
        const viewer = await VIEWERS.pdf(tab.pane, { name: tab.name, bytes: newBytes, setSaveEnabled: (v) => setTabDirty(tab, v), startedAt: performance.now(), ...makeHooks(() => tab) });
        tab.viewer = viewer;
        tab.size = newBytes.length;
        applyVisibility();
        setTabDirty(tab, false);
        setTabDirty(tab, !!unsaved);
      } catch (e) {
        const box = document.createElement('div');
        box.className = 'error';
        box.setAttribute('role', 'alert');
        box.textContent = (e && e.userMessage) || t('화면을 만드는 중 오류가 났습니다. 이 탭을 닫고 파일을 다시 열어 주세요.');
        tab.pane.replaceChildren(box);
        setTabDirty(tab, false);
        showToast(t('파일을 열 수 없습니다'), { kind: 'error' });
      }
    },
  };
}
function getTabById(id) {
  return getTab(T, id);
}

async function openFile(file, opts = {}) {
  const startedAt = performance.now();
  const maxBytes = DEFAULT_MAX_BYTES;
  // 탭 수와 열린 문서 크기 합계 한도(6개, 300MB): 넘으면 읽기 전에 거절한다
  const gate = canOpen(T, file.size);
  if (!gate.ok) {
    showToast(gate.message, { kind: 'error' });
    return;
  }
  // 큰 파일은 메모리에 올리기 전에 크기만으로 거절한다.
  if (isTooLarge(file, maxBytes)) {
    const r = validateFile({ name: file.name, size: file.size, bytes: new Uint8Array(0) }, { maxBytes });
    showError(t('파일을 열 수 없습니다'), r.message + ' ' + t('(파일 {size}, 최대 {max})', { size: formatSize(file.size), max: formatSize(maxBytes) }));
    return;
  }
  let bytes;
  try {
    bytes = await readFileBytes(file);
  } catch (e) {
    showError(t('파일을 열 수 없습니다'), t('파일을 읽는 중 오류가 났습니다. 다시 선택해 주세요.'));
    return;
  }
  const r = validateFile({ name: file.name, size: file.size, bytes }, { maxBytes });
  if (!r.ok) {
    showError(t('파일을 열 수 없습니다'), r.message);
    return;
  }
  // zip 계열(xlsx, pptx, docx, hwpx)은 풀기 전에 폭탄 검사를 한다
  if (r.format === 'xlsx' || r.format === 'pptx' || r.format === 'docx' || r.format === 'epub' || r.format === 'xmind' || r.format === 'hwpx' || r.format === 'vsdx' || r.format === 'whiteboard') {
    try {
      await assertZipSafe(bytes);
    } catch (e) {
      showError(t('파일을 열 수 없습니다'), (e && e.userMessage) || t('파일 구조를 확인하지 못했습니다.'));
      return;
    }
  }
  // 실제 크기로 한 번 더 확인한다(앞의 검사는 File.size 기준)
  const gate2 = canOpen(T, bytes.length);
  if (!gate2.ok) {
    showToast(gate2.message, { kind: 'error' });
    return;
  }
  // 이 문서만의 컨테이너를 만든다. 다른 탭의 컨테이너는 숨기고 그대로 둔다.
  const pane = document.createElement('div');
  pane.className = 'tab-pane';
  const prev = activeTab(T);
  if (prev) prev.pane.hidden = true;
  if (homeEl) homeEl.hidden = true;
  // 보관함 사본: 보관함에서 연 문서는 그대로, 새로 연 문서와 새 문서는 이 기기 보관함에 사본을 둔다(뷰어가 버퍼를 가져가도 되게 복사본을 넘긴다)
  const libP = opts.libId ? null : libAdd(file.name, bytes, r.format);
  pendingPane = pane;
  pendingHidden = false;
  view.appendChild(pane);
  let tab = null;
  try {
    const viewer = await VIEWERS[r.format](pane, { name: file.name, bytes, setSaveEnabled: (v) => { if (tab) setTabDirty(tab, v); }, startedAt, ...makeHooks(() => tab) });
    // 24단계: autosave(전체 설정), fromLib(보관함에서 연 문서: 처음 자동 저장 전에 원본을 따로 둔다), backedUp(복구로 연 문서는 이미 따로 둔 원본을 지키려고 건너뜀)
    // 34A단계: 다른 형식으로 바꿔 연 문서(xls -> xlsx 등)는 탭 이름·형식을 새 것으로 두고, 보관함의 원본 항목은 덮어쓰지 않는다(첫 저장 때 새 항목)
    const converted = !!viewer.saveName;
    tab = addTab(T, { name: viewer.saveName || file.name, size: bytes.length, type: viewer.saveType || r.format, pane, viewer, shown: false, saving: false, isNew: !!opts.isNew, libId: converted ? null : opts.libId || null, libP: converted ? null : libP, autosave: autosaveOn, fromLib: !!opts.libId, backedUp: !!opts.recovered });
    if (opts.libId) lib.touchOpened(opts.libId).catch(() => {});
    else if (libP && !converted) libP.then((m) => { if (m && getTabById(tab.id)) { tab.libId = m.id; } }).catch(() => {});
    pendingPane = null;
    applyVisibility();
    refreshState(); // 연 직후에는 변경 없음
    // 24단계: 마지막으로 보던 자리(엑셀 시트·셀)로 돌아간다. 복구로 열면 세션에 적힌 자리를 우선한다.
    const vs = opts.view || (opts.libId && lib.get(opts.libId) ? lib.get(opts.libId).view : null);
    if (vs && typeof viewer.setViewState === 'function') safeCall(() => viewer.setViewState(vs));
    if (opts.isNew) setTabDirty(tab, true); // 새 문서는 저장하기 전까지 변경 있음
    if (opts.dirty) { tab.forceDirty = true; setTabDirty(tab, true); } // 복구: 저장하지 않은 변경이 있던 문서
  } catch (e) {
    pendingPane = null;
    pane.remove();
    applyVisibility();
    showError(t('파일을 열 수 없습니다'), (e && e.userMessage) || t('화면을 만드는 중 오류가 났습니다.'));
    refreshState();
  }
}

// 탭 닫기: 변경이 있으면 저장/버리기/취소를 묻는다
async function closeTab(id) {
  const tab = getTabById(id);
  if (!tab) return;
  if (tab.dirty) {
    const a = await askUnsaved(t('"{name}" 탭을 닫으면 이 문서의 변경이 사라집니다.', { name: tab.name }));
    if (a === 'cancel') return;
    if (a === 'save') {
      try {
        await saveTab(tab);
      } catch {
        return; // 저장 실패: 탭을 그대로 둔다
      }
    }
  }
  if (!getTabById(id)) return;
  persistView(tab); // 24단계: 닫기 전에 마지막 보기 위치를 적어 둔다
  if (tab.viewer && typeof tab.viewer.dispose === 'function') safeCall(() => tab.viewer.dispose());
  if (tab.shown && tab.viewer && typeof tab.viewer.onHide === 'function') safeCall(() => tab.viewer.onHide());
  tab.shown = false;
  tab.viewer = null;
  clearTimeout(tab.autosaveTimer);
  tab.autosaveTimer = null;
  tab.pane.remove();
  if (pendingPane) pendingHidden = true;
  removeTab(T, id);
  applyVisibility();
  refreshState();
}

// 22단계 PDF 도구 화면: 처음 열 때 코드를 받아 와 붙인다. 결과는 보관함에 사본을 두고, 다운로드/탭 열기는 기존 경로를 쓴다.
async function openPdfTools() {
  if (!toolsEl) {
    const { mountPdfTools } = await import('./pdf/toolsui.js');
    toolsEl = document.createElement('div');
    toolsEl.id = 'pdftools-host';
    toolsEl.className = 'home';
    toolsEl.hidden = true;
    view.appendChild(toolsEl);
    mountPdfTools(toolsEl, {
      deliver: (name, bytes, mime) => deliver(name, bytes, mime).catch((e) => { showToast(t('저장하지 못했습니다: {msg}', { msg: (e && e.message) || t('알 수 없는 오류') }), { kind: 'error' }); }),
      store: (name, bytes) => libAdd(name, bytes, 'pdf'),
      openAsTab: (name, bytes, mime) => requestOpen(new File([bytes.slice()], name, { type: mime || '' })),
      toast: (m, isError) => showToast(m, { kind: isError ? 'error' : 'ok' }),
      goHome: () => activateHome(),
    });
  }
  T.activeId = null;
  toolsOpen = true;
  closeDrawer();
  applyVisibility();
  refreshState();
}

// 새로 만들기: 홈의 카드(워드·엑셀은 officedocs, 나머지는 템플릿)를 고르면 새 탭(변경 있음)으로 연다
async function createFromCard(card) {
  if (card.kind === 'open') { btnOpen.click(); return; }
  if (card.kind === 'aiwrite') { ai.write(); return; }
  if (card.kind === 'pdftools') { openPdfTools().catch(() => {}); return; }
  try {
    const taken = T.tabs.map((x) => x.name);
    const r = card.kind === 'office' ? await buildOfficeDoc(card.id, taken) : await buildTemplate(card.id, taken);
    await requestOpen(new File([r.bytes], r.name, { type: r.mime }), { isNew: true });
  } catch (e) {
    showToast(t('새 문서를 만들지 못했습니다: {msg}', { msg: (e && e.message) || t('알 수 없는 오류') }), { kind: 'error' });
  }
}
// 위쪽 "새로 만들기" 버튼: 홈으로 가서 만들기 카드를 보여 준다
document.getElementById('btn-new').addEventListener('click', () => {
  activateHome();
  const g = document.getElementById('create-grid');
  if (g) { g.scrollIntoView({ block: 'start' }); g.querySelector('button')?.focus(); }
});

btnOpen.addEventListener('click', () => {
  input.value = ''; // 같은 파일을 다시 골라도 change 가 일어나게 한다
  input.click();
});
input.addEventListener('change', () => {
  for (const f of Array.from(input.files || [])) requestOpen(f);
});

// 파일 열기 요청은 순서대로 하나씩 처리한다(여러 개를 한꺼번에 받아도 한도 검사가 어긋나지 않게)
let openChain = Promise.resolve();
function requestOpen(file, opts) {
  openChain = openChain.then(() => openFile(file, opts)).catch(() => {});
  return openChain;
}

// 새로고침, 창 닫기: 어느 탭이든 변경이 있으면 브라우저 확인창
window.addEventListener('beforeunload', (e) => {
  if (!anyDirty(T)) return;
  e.preventDefault();
  e.returnValue = '';
});
// 뒤로가기(안드로이드 뒤로 버튼 포함): 변경이 생기면 기록을 한 칸 쌓아 두고, 되돌아가려 할 때 확인한다
let guardPushed = false;
function pushGuardState() {
  if (guardPushed) return;
  guardPushed = true;
  history.pushState({ alldocGuard: true }, '');
}
window.addEventListener('popstate', async () => {
  if (!guardPushed) return;
  guardPushed = false;
  if (!anyDirty(T)) return;
  const n = dirtyTabs(T).length;
  const a = await askUnsaved(t('뒤로 가면 저장하지 않은 문서 {n}개의 변경이 사라집니다.', { n }));
  if (a === 'cancel') {
    pushGuardState();
    return;
  }
  if (a === 'save') {
    try {
      await saveAll();
    } catch {
      pushGuardState();
      return;
    }
  }
  for (const x of T.tabs) setTabDirtyState(T, x.id, false);
  refreshState();
  history.back();
});

// 파일 하나를 기기에 내보내고 결과를 토스트로 알린다(저장, 쪽 추출, 분할이 함께 쓴다). quiet 이면 토스트 없이 결과만 돌려준다.
async function deliver(outName, bytes, mime, { quiet = false } = {}) {
  if (isDesktop) {
    const r = await desktopSave(outName, bytes);
    if (r.canceled) return { canceled: true, name: outName };
    if (!quiet) showToast(t('저장됨: {name}', { name: r.name || outName }));
    return r;
  }
  if (isNative) {
    const r = await nativeSave(outName, bytes, mime);
    if (!quiet) showToast(t('저장됨: {name} (다운로드 폴더)', { name: r.name || outName }), { action: { label: t('공유'), onClick: () => nativeShare(r.uri, mime).catch(() => {}) } });
    return r;
  }
  saveBytes(outName, bytes, mime);
  if (!quiet) showToast(t('저장됨: {name} (다운로드 폴더)', { name: outName }));
  return { name: outName };
}

// 탭 하나 저장. 성공하면 그 탭이 변경 없음 상태가 되고 토스트로 알린다. 실패하면 오류 토스트를 띄우고 던진다.
async function saveTab(tab, { quiet = false } = {}) {
  if (!tab || !tab.dirty || tab.saving || !tab.viewer || !tab.viewer.getSave) return null;
  tab.saving = true;
  refreshState();
  try {
    // 25단계: 저장하면 사라지는 내용이 있는 문서(엑셀)는 저장 전에 한 번 알린다. 취소하면 변경 상태 그대로 둔다.
    if (typeof tab.viewer.confirmSave === 'function' && !(await tab.viewer.confirmSave())) throw Object.assign(new Error('canceled'), { canceled: true });
    const { bytes, mime } = await tab.viewer.getSave();
    // 새 문서의 첫 저장은 이름 그대로("새 문서.md"), 그 뒤로는 평소처럼 _edited 이름
    const r = await deliver(tab.isNew ? tab.name : makeEditedName(tab.name), bytes, mime, { quiet });
    if (r && r.canceled) throw Object.assign(new Error('canceled'), { canceled: true }); // 저장 대화상자를 닫음: 변경 상태 유지, 닫기/업데이트 흐름은 멈춘다
    tab.isNew = false;
    tab.forceDirty = false;
    clearTimeout(tab.autosaveTimer);
    tab.autosaveTimer = null;
    setTabDirty(tab, false);
    await syncLibrary(tab, bytes);
    return r;
  } catch (e) {
    if (!(e && e.canceled)) showToast(t('저장하지 못했습니다: {msg}', { msg: (e && e.message) || t('알 수 없는 오류') }), { kind: 'error' });
    throw e;
  } finally {
    tab.saving = false;
    refreshState();
  }
}
// 저장 버튼: 지금 보이는 탭을 저장한다
function doSave() {
  return saveTab(activeTab(T));
}
// 변경이 있는 모든 탭을 차례로 저장한다("저장 후 업데이트", 뒤로 가기 확인). 하나라도 실패하면 던진다.
async function saveAll() {
  const list = dirtyTabs(T);
  if (list.length <= 1) {
    if (list[0]) await saveTab(list[0]);
    return;
  }
  for (const x of list) await saveTab(x, { quiet: true });
  showToast(t('{n}개 문서를 저장했습니다 (다운로드 폴더)', { n: list.length }));
}
btnSave.addEventListener('click', () => { doSave().catch(() => {}); });

// 다운로드(다른 이름으로 저장): 수정본 이름으로 내려받는다. 저장 상태(변경 있음)는 바꾸지 않는다 - 사본일 뿐이다.
async function downloadTab(tab) {
  if (!tab || !tab.viewer || !tab.viewer.getSave) return;
  tab.forceDirty = tab.dirty;
  if (typeof tab.viewer.confirmSave === 'function' && !(await tab.viewer.confirmSave())) throw Object.assign(new Error('canceled'), { canceled: true });
  const { bytes, mime } = await tab.viewer.getSave();
  const r = await deliver(makeEditedName(tab.name), bytes, mime);
  if (r && r.canceled) throw Object.assign(new Error('canceled'), { canceled: true });
}

// 자동 저장(24단계, 기본 켜짐): 바뀐 문서를 30초마다 이 기기 보관함의 사본에 저장한다(순수 판단은 common/autosave.js).
// 기기 파일(다운로드)은 건드리지 않고 "변경 있음"도 그대로 둔다. 보관함에서 연 문서는 첫 자동 저장 전에 원본을 "[자동 저장 전] 이름"으로 따로 둔다
// (보관함 사본이 유일한 사본일 수 있으므로). 원본을 못 두면 그 문서는 자동 저장하지 않는다. 실패하면 간격을 늘리고 같은 오류는 한 번만 알린다.
function scheduleAutosave(tab) {
  if (tab.autosaveTimer) return; // 이미 예약됨: 계속 고치는 중에도 30초마다 저장되도록 다시 미루지 않는다
  tab.autosaveTimer = setTimeout(() => { tab.autosaveTimer = null; runAutosave(tab).catch(() => {}); }, nextDelay({ fails: tab.autosaveFails || 0 }));
}
async function backupOriginal(tab) {
  // 25단계: 저장하면 내용이 사라지는 문서(차트가 있는 엑셀 등)는 보관함에서 연 것이 아니어도 원본을 따로 둔다(보관함 사본이 수정본으로 바뀌므로)
  const lossyDoc = !!(tab.viewer && tab.viewer.lossyWarn);
  if (tab.backedUp || (!tab.fromLib && !lossyDoc) || tab.isNew || !tab.libId || tab.name.startsWith(BACKUP_PREFIX)) return;
  const cur = lib.get(tab.libId);
  if (!cur) { tab.backedUp = true; return; }
  const orig = await lib.getBytes(tab.libId);
  if (!orig) { tab.backedUp = true; return; }
  const name = backupName(tab.name);
  const exist = lib.list().find((f) => f.name === name && (f.folderId || null) === (cur.folderId || null));
  if (exist) await lib.updateBytes(exist.id, orig);
  else await lib.add({ name, bytes: orig, folderId: cur.folderId || null, type: tab.type });
  tab.backedUp = true;
}
async function runAutosave(tab) {
  const d = shouldAutosave({ enabled: tab.autosave, dirty: tab.dirty, saving: tab.saving, running: tab.autosaving, size: tab.size, libOk, hasGetSave: !!(tab.viewer && tab.viewer.getSave) });
  if (!getTabById(tab.id)) return;
  if (!d.run) {
    if (d.reason === 'too-big' && !tab.bigNoticed) { tab.bigNoticed = true; showToast(t('이 문서는 커서 자동 저장하지 않습니다. 저장 버튼으로 저장해 주세요.'), { kind: 'error' }); }
    return;
  }
  tab.autosaving = true;
  const stamp = tab.editStamp;
  try {
    if (tab.libP) await tab.libP;
    await backupOriginal(tab);
    tab.forceDirty = true;
    const { bytes } = await tab.viewer.getSave({ auto: true }); // 자동 저장: 쓰고 있는 글을 끊지 않는다
    await syncLibraryStrict(tab, bytes);
    tab.autosavedAt = Date.now();
    tab.autosaveFails = 0;
    tab.autosaveWarned = false;
    writeSession();
  } catch (e) {
    tab.autosaveFails = (tab.autosaveFails || 0) + 1;
    if (!tab.autosaveWarned) {
      tab.autosaveWarned = true;
      showToast((e && e.userMessage) || t('자동 저장하지 못했습니다. 저장 버튼으로 직접 저장해 주세요. 다시 시도합니다.'), { kind: 'error' });
    }
  } finally {
    tab.autosaving = false;
    if (getTabById(tab.id) && tab.dirty && tab.autosave && (tab.editStamp !== stamp || tab.autosaveFails)) scheduleAutosave(tab); // 저장하는 동안 더 고쳤거나 실패했으면 다시 예약
    refreshState();
  }
}
// 자동 저장 켜기/끄기는 모든 탭에 같이 적용하고 기억한다(기본 켜짐)
function setAutosave(_tab, on) {
  autosaveOn = !!on;
  try { localStorage.setItem(AUTOSAVE_PREF_KEY, autosaveOn ? 'on' : 'off'); } catch { /* 저장 실패는 무시 */ }
  for (const x of T.tabs) {
    x.autosave = autosaveOn;
    if (!autosaveOn) { clearTimeout(x.autosaveTimer); x.autosaveTimer = null; } else if (x.dirty) scheduleAutosave(x);
  }
}

// ---- 24단계: 복구 세션(열린 탭 목록)과 마지막 보기 위치 ----
// 세션은 localStorage 에 파일 이름·보관함 id·변경 여부만 적는다(문서 내용은 보관함 사본에 있다). 이름은 이 기기 밖으로 나가지 않는다.
function persistView(tab) {
  if (!libOk || !tab || !tab.libId || !tab.viewer || typeof tab.viewer.getViewState !== 'function') return;
  try {
    tab.view = tab.viewer.getViewState();
    lib.setView(tab.libId, tab.view).catch(() => {});
  } catch { /* 보기 위치는 덤이다 */ }
}
function writeSession({ clean = false, live = true } = {}) {
  if (!sessionGuard || !libOk) return;
  try {
    for (const x of T.tabs) {
      if (x.viewer && typeof x.viewer.getViewState === 'function') { try { x.view = x.viewer.getViewState(); } catch { /* 무시 */ } }
    }
    const s = buildSession(T.tabs, T.activeId, Date.now(), { clean, live });
    if (!s.tabs.length) localStorage.removeItem(SESSION_KEY);
    else localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch { /* 저장소가 막혀 있으면 복구 기능만 쉰다 */ }
}
let sessionTimer = null;
function scheduleSession() {
  if (!sessionGuard || sessionTimer) return;
  sessionTimer = setTimeout(() => { sessionTimer = null; writeSession(); }, 800);
}
// 5초마다: 세션 갱신(다른 창이 쓰는 중인지 가리는 신호), 보기 위치 저장
setInterval(() => {
  if (!T.tabs.length) return;
  for (const x of T.tabs) persistView(x);
  writeSession();
}, 5000);
function leaving() {
  for (const x of T.tabs) persistView(x);
  writeSession({ clean: !anyDirty(T), live: false }); // 창을 닫는 중: 이 세션을 놓아 준다(다음 실행이 바로 복구를 권할 수 있게)
}
window.addEventListener('pagehide', leaving);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leaving(); });

// 시작할 때: 이전 세션이 비정상 종료였거나 저장하지 않은 변경이 있었으면 복구를 권한다.
async function offerRecovery() {
  let session = null;
  try { session = parseSession(localStorage.getItem(SESSION_KEY)); } catch { /* 무시 */ }
  const plan = session ? planRecovery(session, lib.list()) : null;
  // 다른 창이 지금 쓰는 중이면(최근에 갱신됨) 가로채지 않는다
  if (!session || isLiveSession(session) || !shouldOffer(session, plan)) { sessionGuard = true; return; }
  let msg = t('열려 있던 문서 {n}개를 다시 열까요?', { n: plan.items.length });
  if (plan.unsaved) msg += ' ' + t('저장하지 않은 변경이 있던 문서가 {n}개 있습니다. 자동 저장된 내용까지 복구됩니다.', { n: plan.unsaved });
  if (plan.lost) msg += ' ' + t('그중 {n}개는 자동 저장되기 전이라 마지막 변경이 사라졌을 수 있습니다.', { n: plan.lost });
  if (plan.missing) msg += ' ' + t('보관함에서 지워진 문서 {n}개는 열 수 없습니다.', { n: plan.missing });
  const ok = await askConfirm(msg, { okLabel: t('복구'), cancelLabel: t('복구 안 함'), title: t('복구할 문서가 있습니다') });
  sessionGuard = true;
  if (!ok) { try { localStorage.removeItem(SESSION_KEY); } catch { /* 무시 */ } return; }
  for (const it of plan.items) {
    const bytes = await lib.getBytes(it.libId).catch(() => null);
    if (!bytes) continue;
    await requestOpen(new File([bytes], it.name), { libId: it.libId, dirty: it.dirty, recovered: true, view: it.view });
  }
  const act = plan.active >= 0 ? plan.items[plan.active] : null;
  const at = act && T.tabs.find((x) => x.libId === act.libId);
  if (at) activateTab(at.id);
  scheduleSession();
}

// ---- 24단계: 빠른 전환(Ctrl+Shift+P) ----
function showSwitcher() {
  openSwitcher({
    getItems: () => buildSwitcherItems(T.tabs, T.activeId, libOk ? lib.list() : []),
    onPick: (it) => {
      if (it.kind === 'tab') activateTab(it.id);
      else { const m = lib.get(it.id); if (m) openLibItem(m); }
    },
  });
}
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'P' || e.key === 'p')) {
    e.preventDefault();
    showSwitcher();
  }
});

// 데스크톱 보조: 드래그 앤 드롭(여러 파일도 각각 새 탭으로)
view.addEventListener('dragover', (e) => e.preventDefault());
view.addEventListener('drop', (e) => {
  e.preventDefault();
  for (const f of Array.from((e.dataTransfer && e.dataTransfer.files) || [])) requestOpen(f);
});

// 라이선스 화면
const overlay = document.getElementById('license-overlay');
const licenseBody = document.getElementById('license-body');
function renderLicenses() {
  licenseBody.replaceChildren();
  const ver = document.createElement('h3');
  ver.id = 'app-version';
  ver.textContent = t('모두문서 AllDoc v{v}', { v: APP_VERSION });
  const priv = document.createElement('p');
  priv.className = 'tm';
  priv.id = 'privacy-notice';
  priv.textContent = PRIVACY_NOTICE;
  licenseBody.append(ver, priv);
  for (const n of NOTICES) {
    const h = document.createElement('h3');
    h.textContent = n.name + ' (' + n.kind + ')';
    const meta = document.createElement('p');
    meta.className = 'tm';
    meta.textContent = n.license + ' | ' + n.copyright + ' | ' + n.source;
    const pre = document.createElement('pre');
    pre.textContent = n.text;
    licenseBody.append(h, meta, pre);
  }
  for (const t of PLANNED_NOTES) {
    const p = document.createElement('p');
    p.className = 'tm';
    p.textContent = t;
    licenseBody.appendChild(p);
  }
  const tm = document.createElement('p');
  tm.className = 'tm';
  tm.id = 'trademark-notice';
  tm.textContent = TRADEMARK_NOTICE;
  licenseBody.appendChild(tm);
}
btnLicense.addEventListener('click', () => {
  renderLicenses();
  overlay.hidden = false;
});
document.getElementById('btn-license-close').addEventListener('click', () => {
  overlay.hidden = true;
});

// ---- 20단계: 보관함(IndexedDB, 이 기기 안에서만), 사이드바, 홈 ----
const lib = createLibrary(idbBackend());
const shell = createShellState();
let libOk = false;

// 보관함에 새 파일 사본을 둔다. 실패(용량, 저장소 사용 불가)해도 문서 열기는 계속한다.
async function libAdd(name, bytes, type) {
  if (!libOk) return null;
  try {
    return await lib.add({ name, bytes: bytes.slice(), folderId: shell.view === 'folder' ? shell.folderId : null, type });
  } catch (e) {
    showToast((e && e.userMessage) || t('보관함에 사본을 두지 못했습니다. 문서는 그대로 열립니다.'), { kind: 'error' });
    return null;
  }
}
// 저장한 내용을 보관함 사본에 반영한다(기기 파일 저장이 성공한 뒤에만 부른다). 사본이 지워졌으면 새로 둔다.
async function syncLibraryStrict(tab, bytes) {
  if (tab.libP) await tab.libP;
  if (tab.libId && lib.get(tab.libId)) await lib.updateBytes(tab.libId, bytes);
  else {
    const m = await lib.add({ name: tab.name, bytes: bytes.slice(), folderId: null, type: tab.type });
    tab.libId = m.id;
  }
}
async function syncLibrary(tab, bytes) {
  if (!libOk) return;
  try {
    await syncLibraryStrict(tab, bytes);
  } catch (e) {
    showToast((e && e.userMessage) || t('보관함 사본을 갱신하지 못했습니다. 저장한 파일은 그대로입니다.'), { kind: 'error' });
  }
}
async function openLibItem(m) {
  const exist = T.tabs.find((x) => x.libId === m.id);
  if (exist) { activateTab(exist.id); return; }
  if (!VIEWERS[m.type]) { downloadLibItem(m); return; } // 내보내기 결과(png, svg)처럼 편집기로 열 수 없는 파일은 내려받는다
  const bytes = await lib.getBytes(m.id).catch(() => null);
  if (!bytes) { showToast(t('보관함에서 파일을 읽지 못했습니다.'), { kind: 'error' }); return; }
  requestOpen(new File([bytes], m.name), { libId: m.id });
}
async function downloadLibItem(m) {
  const bytes = await lib.getBytes(m.id).catch(() => null);
  if (!bytes) { showToast(t('보관함에서 파일을 읽지 못했습니다.'), { kind: 'error' }); return; }
  try { await deliver(m.name, bytes, 'application/octet-stream'); } catch (e) { showToast(t('저장하지 못했습니다: {msg}', { msg: (e && e.message) || t('알 수 없는 오류') }), { kind: 'error' }); }
}
async function clearLibrary() {
  if (!libOk) return;
  if (!(await askConfirm(t('이 기기 보관함의 파일과 폴더를 모두 지웁니다. 열려 있는 문서와 이미 저장한 파일은 그대로입니다. 되돌릴 수 없습니다.'), { okLabel: t('모두 지우기'), title: t('보관함 모두 지우기') }))) return;
  try {
    await lib.clearAll();
    for (const x of T.tabs) { x.libId = null; x.libP = null; }
    try { localStorage.removeItem(SESSION_KEY); } catch { /* 무시 */ }
    shell.set({ view: 'all', folderId: null });
    showToast(t('보관함을 비웠습니다.'));
  } catch (e) {
    showToast(t('보관함을 비우지 못했습니다.'), { kind: 'error' });
  }
}

// 사이드바: 넓은 화면은 접고 펼치기, 좁은 화면(≤800px)은 서랍
const narrowMq = window.matchMedia ? window.matchMedia('(max-width: 800px)') : { matches: false };
function drawerOpen() { return appEl.classList.contains('sb-drawer'); }
function closeDrawer() {
  appEl.classList.remove('sb-drawer');
  backdrop.hidden = true;
  btnSidebar.setAttribute('aria-expanded', String(!appEl.classList.contains('sb-collapsed') && !narrowMq.matches));
}
let sbDocOpen = false; // 문서 화면에서 사용자가 사이드바를 펼쳤는지(저장하지 않음)
function toggleSidebar() {
  if (!narrowMq.matches && appEl.dataset.mode === 'doc') {
    sbDocOpen = !sbDocOpen;
    appEl.classList.toggle('sb-doc-hide', !sbDocOpen);
    btnSidebar.setAttribute('aria-expanded', String(sbDocOpen));
    return;
  }
  if (narrowMq.matches) {
    const open = !drawerOpen();
    appEl.classList.toggle('sb-drawer', open);
    backdrop.hidden = !open;
    btnSidebar.setAttribute('aria-expanded', String(open));
  } else {
    const collapsed = appEl.classList.toggle('sb-collapsed');
    btnSidebar.setAttribute('aria-expanded', String(!collapsed));
    try { localStorage.setItem('alldoc-sidebar', collapsed ? 'closed' : 'open'); } catch { /* 저장 실패는 무시 */ }
  }
}
btnSidebar.appendChild(menuIcon());
btnSidebar.addEventListener('click', toggleSidebar);
backdrop.addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawerOpen()) closeDrawer(); });
try { if (localStorage.getItem('alldoc-sidebar') === 'closed') { appEl.classList.add('sb-collapsed'); btnSidebar.setAttribute('aria-expanded', 'false'); } } catch { /* 무시 */ }
if (narrowMq.matches) btnSidebar.setAttribute('aria-expanded', 'false');

// 16단계: 선택 기능 AI 도우미(기본 꺼짐). 글자 문서 탭에서만 켜진다.
const ai = initAi({
  getViewer: () => { const a = activeTab(T); return a ? a.viewer : null; },
  hasUnsaved: () => anyDirty(T),
  // @ 참고 문서: 지금 탭 말고 글을 꺼낼 수 있는 열린 문서
  getRefDocs: () => { const a = activeTab(T); return T.tabs.filter((x) => x !== a && x.viewer && typeof x.viewer.getText === 'function').map((x) => ({ id: x.id, name: x.name, getText: () => x.viewer.getText() })); },
  // 41단계 글쓰기 스킬: 지금 문서를 자료로 쓰기, 완성된 글을 새 탭으로 열기
  getCurrentDoc: () => { const a = activeTab(T); const v = a && a.viewer; const f = v && (v.getText || v.readText); return f ? { name: a.name, getText: () => f.call(v) } : null; },
  openDoc: async (base, ext, bytes, mime) => {
    const taken = new Set(T.tabs.map((x) => x.name));
    let name = base + '.' + ext;
    for (let i = 2; taken.has(name); i++) name = base + ' (' + i + ').' + ext;
    await requestOpen(new File([bytes], name, { type: mime }), { isNew: true });
  },
  // 42단계: 무료 AI 로그인, 채팅 사이트 열기, Claude 데스크톱용 플러그인 받기(PC 에서만)
  openExternal: (u) => { if (isNative || isDesktop) Promise.resolve(nativeOpenExternal(u)).catch(() => showToast(t('브라우저를 열지 못했습니다.'), { kind: 'error' })); else window.open(u, '_blank', 'noopener,noreferrer'); },
  appLogin: isNative || isDesktop,
  savePlugin: isNative || /Android|iPhone|iPad/i.test(navigator.userAgent) ? null : async () => {
    const r = await fetch('./plugin/alldoc-writer.mcpb');
    const b = new Uint8Array(await r.arrayBuffer());
    if (!r.ok || b[0] !== 0x50 || b[1] !== 0x4b) throw new Error('plugin');
    await deliver('alldoc-writer.mcpb', b, 'application/octet-stream');
  },
  extendSettings: (sheet) => {
    const box = document.createElement('div');
    box.className = 'set-lib';
    const h = document.createElement('h3');
    h.textContent = t('보관함(이 기기)');
    const p = document.createElement('p');
    p.className = 'tm';
    p.textContent = t('열거나 만든 문서는 이 기기의 보관함(브라우저 저장소)에 사본이 남습니다. 어디로도 전송되지 않습니다.');
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'set-clear-lib';
    b.textContent = t('보관함 모두 지우기');
    b.disabled = !libOk;
    b.addEventListener('click', () => { clearLibrary(); });
    box.append(h, p, b);
    sheet.appendChild(box);
  },
});

// 23단계 내보내기: 결과 파일은 내려받고(데스크톱은 저장 대화상자) 이 기기 보관함에도 사본을 둔다(보관함 실패는 내려받기를 막지 않는다)
const exportEnv = {
  isNative,
  toast: (m, isErr) => showToast(m, { kind: isErr ? 'error' : 'ok' }),
  deliver: async (name, bytes, mime, libType) => {
    const r = await deliver(name, bytes, mime);
    if (r && r.canceled) return;
    await libAdd(name, bytes, libType);
  },
};

ribbon = mountRibbon({
  host: ribbonEl,
  quick: quickbar,
  getTab: () => activeTab(T),
  download: downloadTab,
  askAi: () => ai.ask(),
  setAutosave,
  autosaveAvailable: () => libOk,
  exportGroups: (tab) => exportGroups(tab, exportEnv),
});

homeEl = document.createElement('div');
homeEl.id = 'home';
homeEl.className = 'home';
view.appendChild(homeEl);
mountHome(homeEl, { lib, shell, libOk: () => libOk, openItem: openLibItem, createCard: createFromCard, download: downloadLibItem });
mountSidebar(sidebarEl, {
  lib,
  shell,
  libOk: () => libOk,
  goHome: () => activateHome(),
  askAi: () => { closeDrawer(); ai.ask(); },
  clearLibrary,
});
lib.init().then(() => { libOk = true; shell.set({}); offerRecovery().catch(() => { sessionGuard = true; }); }).catch(() => { libOk = false; shell.set({}); });

applyStaticText();
applyVisibility();
refreshState();

// 공유로 열기(Web Share Target): 서비스 워커가 받아 둔 파일을 꺼내 연다. 꺼낸 뒤에는 보관분을 지운다.
async function consumeShared() {
  const q = new URLSearchParams(location.search);
  const id = q.get('shared');
  const flag = q.get('share');
  // 열리지 못하고 남은 공유 보관분 정리: 이번 id 를 뺀 항목 중 10분이 지났거나 시각이 없는 것을 지운다
  try {
    if ('caches' in window) {
      const cache = await caches.open('doc-editor-share');
      for (const req of await cache.keys()) {
        if (id && req.url.endsWith('/shared/' + id)) continue;
        const r = await cache.match(req);
        const at = Number(r && r.headers.get('X-Saved-At'));
        if (!at || Date.now() - at > 10 * 60 * 1000) await cache.delete(req);
      }
    }
  } catch { /* 정리 실패는 무시 */ }
  if (!id && !flag) return;
  history.replaceState(null, '', location.pathname);
  if (flag) {
    const why = { toobig: t('파일이 너무 큽니다(최대 {max}).', { max: formatSize(DEFAULT_MAX_BYTES) }), multi: t('파일은 한 번에 1개만 열 수 있습니다.'), empty: t('공유로 받은 파일이 없습니다.') }[flag] || t('받는 중 오류가 났습니다.');
    showError(t('공유한 파일을 받지 못했습니다'), why + ' ' + t('열기 버튼으로 직접 선택해 주세요.'));
    return;
  }
  try {
    const cache = await caches.open('doc-editor-share');
    const key = new URL('./shared/' + id, location.href).href;
    const res = await cache.match(key);
    if (!res) throw new Error('없음');
    const name = decodeURIComponent(res.headers.get('X-File-Name') || 'shared');
    const blob = await res.blob();
    await cache.delete(key);
    await requestOpen(new File([blob], name));
  } catch {
    showError(t('공유한 파일을 받지 못했습니다'), t('공유로 받은 파일을 찾지 못했습니다. 열기 버튼으로 직접 선택해 주세요.'));
  }
}
consumeShared();

// 서비스 워커 등록(빌드한 앱에서만). 개발 서버에서는 등록하지 않는다.
if ('serviceWorker' in navigator && import.meta.env.PROD && !isNative && !isDesktop) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(import.meta.env.BASE_URL + 'sw.js')
      .then((reg) => watchWebUpdate(reg, { isDirty: () => anyDirty(T), saveCurrent: saveAll }))
      .catch(() => { /* 등록 실패해도 앱은 동작 */ });
  });
}

// 안드로이드 앱: 연결 프로그램, 공유로 들어온 파일 열기
initIncoming(requestOpen, (code) => {
  const why = { toobig: t('파일이 너무 큽니다(최대 {max}).', { max: formatSize(DEFAULT_MAX_BYTES) }), unsupported: t('이 방식으로 보낸 파일은 열 수 없습니다.') }[code] || t('파일을 읽지 못했습니다.');
  showError(t('받은 파일을 열 수 없습니다'), why + ' ' + t('열기 버튼으로 직접 선택해 주세요.'));
}).catch(() => {});

// 안드로이드 앱: 시작할 때 하루 1회 새 버전 확인(실패와 오프라인은 조용히 무시)
if (isNative || isDesktop) {
  setTimeout(() => { runNativeUpdateCheck(nativeOpenExternal, { desktop: isDesktop }).catch(() => {}); }, 3000);
}
