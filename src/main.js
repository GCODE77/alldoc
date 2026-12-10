import './style.css';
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
import { openNewSheet } from './newdoc/newui.js';
initButtonIcons();

const view = document.getElementById('view');
const tabbar = document.getElementById('tabbar');
const input = document.getElementById('file-input');
const btnOpen = document.getElementById('btn-open');
const btnSave = document.getElementById('btn-save');
const btnLicense = document.getElementById('btn-license');

// 열린 문서(탭) 목록. 탭마다 { id, name, size, dirty, pane(문서 컨테이너), viewer, shown, saving } 를 가진다.
// 순수 상태 논리(한도, 활성, 변경 여부)는 common/tabs.js 에 있다.
const T = createTabState();
let transient = null; // 탭이 없을 때 보이는 첫 화면 또는 오류 화면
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
  renderTabs();
  window.dispatchEvent(new CustomEvent('alldoc:state'));
}
function setTabDirty(tab, v) {
  const was = anyDirty(T);
  if (!setTabDirtyState(T, tab.id, v)) return; // 이미 닫힌 탭
  if (!was && anyDirty(T)) pushGuardState();
  refreshState();
}

// 탭 줄: 파일 이름 + 저장하지 않은 변경 표시(●) + 닫기. 좁은 화면에서는 가로로 스크롤한다.
function renderTabs() {
  tabbar.hidden = T.tabs.length === 0;
  tabbar.replaceChildren();
  let activeEl = null;
  let focusEl = null;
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
    main.textContent = tabLabel(tab);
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
  if (T.tabs.length) clearTransient();
}

function activateTab(id) {
  if (pendingPane) pendingHidden = true;
  if (!setActive(T, id)) return;
  applyVisibility();
  refreshState();
}

function clearTransient() {
  if (transient) transient.remove();
  transient = null;
}

function showEmpty() {
  clearTransient();
  const box = document.createElement('div');
  box.className = 'empty';
  box.id = 'empty-state';
  const big = document.createElement('button');
  big.type = 'button';
  big.id = 'btn-open-big';
  big.className = 'primary big-open';
  big.textContent = t('파일 열기');
  big.addEventListener('click', () => btnOpen.click());
  const bigNew = document.createElement('button');
  bigNew.type = 'button';
  bigNew.id = 'btn-new-big';
  bigNew.className = 'big-new';
  bigNew.textContent = t('＋ 새로 만들기');
  bigNew.addEventListener('click', () => openNewMenu());
  // 지원 형식 카드: 아이콘 + 이름 + 한 줄 설명(긴 설명 문단 대신 한눈에 보이게)
  const icons = document.createElement('ul');
  icons.className = 'format-grid';
  icons.id = 'format-icons';
  const FORMATS = [
    ['📕', N_('PDF'), N_('보기·메모·서명·쪽 관리')],
    ['📊', N_('엑셀'), N_('셀 수정·수식 계산')],
    ['📽️', N_('PPT'), N_('슬라이드 글 수정')],
    ['📘', N_('워드'), N_('본문·표 글 수정')],
    ['📗', N_('한글'), N_('HWP 보기, HWPX 수정')],
    ['📝', N_('텍스트·마크다운'), N_('편집·미리보기')],
    ['🌐', N_('HTML'), N_('편집·안전 미리보기')],
    ['📚', N_('EPUB'), N_('장별 읽기·글 수정')],
    ['🧠', N_('마인드맵'), N_('가지 고치기·추가')],
    ['🔷', N_('다이어그램'), N_('drawio·Mermaid')],
    ['🖍️', N_('화이트보드'), N_('이동·펜·글 수정')],
  ];
  for (const [emo, name, desc] of FORMATS) {
    const li = document.createElement('li');
    li.className = 'fcard';
    const ic = document.createElement('span');
    ic.className = 'fcard-ico';
    ic.setAttribute('aria-hidden', 'true');
    ic.textContent = emo;
    const nm = document.createElement('strong');
    nm.textContent = t(name);
    const ds = document.createElement('span');
    ds.className = 'fcard-desc';
    ds.textContent = t(desc);
    li.append(ic, nm, ds);
    icons.appendChild(li);
  }
  const tips = document.createElement('ul');
  tips.className = 'home-tips';
  for (const [emo, txt] of [
    ['🗂️', N_('여러 문서를 탭으로 함께 열 수 있습니다(최대 6개).')],
    ['🔒', N_('문서는 이 기기 안에서만 처리됩니다. AI 도우미는 켜고 확인할 때만 보냅니다.')],
    ['📶', N_('한글 파일은 처음 한 번은 인터넷이 필요합니다(약 11MB).')],
  ]) {
    const li = document.createElement('li');
    const i = document.createElement('span');
    i.setAttribute('aria-hidden', 'true');
    i.textContent = emo;
    const tx = document.createElement('span');
    tx.textContent = t(txt);
    li.append(i, tx);
    tips.appendChild(li);
  }
  const cap = document.createElement('h2');
  cap.className = 'home-cap';
  cap.textContent = t('열 수 있는 문서');
  box.append(big, bigNew, cap, icons, tips);
  if (isNative || isDesktop) {
    const u = document.createElement('p');
    u.className = 'tm';
    u.textContent = t('새 버전 확인을 위해 하루 한 번 GitHub에 버전만 조회합니다.');
    box.appendChild(u);
  }
  view.appendChild(box);
  transient = box;
}

// 오류 알림. 열려 있는 문서가 없으면 오류 화면을, 있으면 그 문서를 그대로 둔 채 알림(토스트)만 띄운다.
function showError(title, message) {
  if (T.tabs.length) {
    showToast(title + ': ' + message, { kind: 'error' });
    return;
  }
  clearTransient();
  const box = document.createElement('div');
  box.className = 'error';
  box.id = 'error-screen';
  box.setAttribute('role', 'alert');
  const h = document.createElement('h2');
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = message;
  const again = document.createElement('button');
  again.type = 'button';
  again.id = 'btn-error-open';
  again.className = 'primary';
  again.textContent = t('다른 파일 열기');
  again.addEventListener('click', () => btnOpen.click());
  box.append(h, p, again);
  view.appendChild(box);
  transient = box;
  refreshState();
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
  if (r.format === 'xlsx' || r.format === 'pptx' || r.format === 'docx' || r.format === 'epub' || r.format === 'xmind' || r.format === 'hwpx') {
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
  clearTransient();
  pendingPane = pane;
  pendingHidden = false;
  view.appendChild(pane);
  let tab = null;
  try {
    const viewer = await VIEWERS[r.format](pane, { name: file.name, bytes, setSaveEnabled: (v) => { if (tab) setTabDirty(tab, v); }, startedAt, ...makeHooks(() => tab) });
    tab = addTab(T, { name: file.name, size: bytes.length, pane, viewer, shown: false, saving: false, isNew: !!opts.isNew });
    pendingPane = null;
    applyVisibility();
    refreshState(); // 연 직후에는 변경 없음
    if (opts.isNew) setTabDirty(tab, true); // 새 문서는 저장하기 전까지 변경 있음
  } catch (e) {
    pendingPane = null;
    pane.remove();
    if (activeTab(T)) applyVisibility();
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
  if (tab.viewer && typeof tab.viewer.dispose === 'function') safeCall(() => tab.viewer.dispose());
  if (tab.shown && tab.viewer && typeof tab.viewer.onHide === 'function') safeCall(() => tab.viewer.onHide());
  tab.shown = false;
  tab.viewer = null;
  tab.pane.remove();
  if (pendingPane) pendingHidden = true;
  removeTab(T, id);
  if (!T.tabs.length) showEmpty();
  applyVisibility();
  refreshState();
}

// 새로 만들기: 템플릿을 고르면 새 탭(변경 있음)으로 연다
async function createNew(id) {
  try {
    const r = await buildTemplate(id, T.tabs.map((x) => x.name));
    await requestOpen(new File([r.bytes], r.name, { type: r.mime }), { isNew: true });
  } catch (e) {
    showToast(t('새 문서를 만들지 못했습니다: {msg}', { msg: (e && e.message) || t('알 수 없는 오류') }), { kind: 'error' });
  }
}
function openNewMenu() {
  openNewSheet({ onPick: (id) => { createNew(id); } });
}
document.getElementById('btn-new').addEventListener('click', () => openNewMenu());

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
  for (const t of T.tabs) setTabDirtyState(T, t.id, false);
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
    const { bytes, mime } = await tab.viewer.getSave();
    // 새 문서의 첫 저장은 이름 그대로("새 문서.md"), 그 뒤로는 평소처럼 _edited 이름
    const r = await deliver(tab.isNew ? tab.name : makeEditedName(tab.name), bytes, mime, { quiet });
    if (r && r.canceled) throw Object.assign(new Error('canceled'), { canceled: true }); // 저장 대화상자를 닫음: 변경 상태 유지, 닫기/업데이트 흐름은 멈춘다
    tab.isNew = false;
    setTabDirty(tab, false);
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
  for (const t of list) await saveTab(t, { quiet: true });
  showToast(t('{n}개 문서를 저장했습니다 (다운로드 폴더)', { n: list.length }));
}
btnSave.addEventListener('click', () => { doSave().catch(() => {}); });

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

applyStaticText();
showEmpty();
refreshState();
// 16단계: 선택 기능 AI 도우미(기본 꺼짐). 글자 문서 탭에서만 켜진다.
initAi({ getViewer: () => { const a = activeTab(T); return a ? a.viewer : null; }, hasUnsaved: () => anyDirty(T) });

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
