import './style.css';
import { validateFile } from './common/detect.js';
import { DEFAULT_MAX_BYTES, formatSize, isTooLarge, makeEditedName, readFileBytes, saveBytes } from './common/fileio.js';
import { VIEWERS } from './common/viewers.js';
import { askUnsaved, showToast } from './common/ui.js';
import { assertZipSafe } from './common/zipgate.js';
import { initIncoming, isNative, nativeOpenExternal, nativeSave, nativeShare } from './common/native.js';
import { APP_VERSION, runNativeUpdateCheck, watchWebUpdate } from './common/update_ui.js';
import { NOTICES, PLANNED_NOTES, PRIVACY_NOTICE, TRADEMARK_NOTICE } from './common/licenses/index.js';
import { initButtonIcons } from './common/btnicons.js';
import { activeTab, addTab, anyDirty, canOpen, createTabState, dirtyTabs, getTab, neighborId, removeTab, setActive, setDirty as setTabDirtyState, tabLabel } from './common/tabs.js';
import { initAi } from './ai/aiui.js';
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
    main.title = tab.name + (tab.dirty ? ' (저장하지 않은 변경 있음)' : '');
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
    close.setAttribute('aria-label', '탭 닫기: ' + tab.name);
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
  big.textContent = '파일 열기';
  big.addEventListener('click', () => btnOpen.click());
  const icons = document.createElement('ul');
  icons.className = 'format-icons';
  icons.id = 'format-icons';
  for (const [cls, label, soon] of [['pdf', 'PDF', false], ['xlsx', '엑셀', false], ['pptx', 'PPT', false], ['docx', '워드', false], ['hwp', '한글', true]]) {
    const li = document.createElement('li');
    li.className = 'fmt fmt-' + cls;
    const ic = document.createElement('span');
    ic.className = 'fmt-icon';
    ic.setAttribute('aria-hidden', 'true');
    const tx = document.createElement('span');
    tx.className = 'fmt-label';
    tx.textContent = label;
    li.append(ic, tx);
    if (soon) {
      const s = document.createElement('span');
      s.className = 'fmt-soon';
      s.textContent = '보기 · 수정 시험 중';
      li.appendChild(s);
    }
    icons.appendChild(li);
  }
  const first = document.createElement('p');
  first.textContent = '한글 파일은 처음 한 번은 인터넷이 필요합니다(약 11MB).';
  const hint = document.createElement('p');
  hint.textContent = '워드(docx)는 글자 수정까지, 텍스트(txt), 마크다운(md), HTML 파일도 열 수 있습니다(HTML 은 안전하게 미리보기만, 스크립트는 실행하지 않음), 전자책(epub)은 장별 읽기와 글자 수정을 지원합니다(그림·서식은 바꾸지 않음), 마인드맵(xmind, mm, opml)은 가지 그림 보기와 글 고치기·가지 추가·삭제를 지원합니다, 다이어그램은 drawio(도형 보기와 글 고치기)와 Mermaid(mmd, 글을 적으면 그림으로 미리보기)를 지원합니다, 화이트보드(excalidraw)는 도형 보기와 글 고치기·이동·펜 그리기·삭제를 지원합니다. 한글은 HWP 보기와 HWPX 보기·글자 수정(본문과 표 칸)을 지원하며 HWPX 수정은 시험 중입니다.';
  const multi = document.createElement('p');
  multi.textContent = '여러 문서를 탭으로 함께 열 수 있습니다(최대 6개).';
  const priv = document.createElement('p');
  priv.textContent = '문서는 이 기기 안에서만 처리되고 밖으로 나가지 않습니다. (선택 기능인 AI 도우미를 켜고 확인한 경우만 예외)';
  box.append(big, icons, hint, multi, first, priv);
  if (isNative) {
    const u = document.createElement('p');
    u.className = 'tm';
    u.textContent = '새 버전 확인을 위해 하루 한 번 GitHub에 버전만 조회합니다.';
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
  again.textContent = '다른 파일 열기';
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
        showToast('저장하지 못했습니다: ' + ((e && e.message) || '알 수 없는 오류'), { kind: 'error' });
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
        box.textContent = (e && e.userMessage) || '화면을 만드는 중 오류가 났습니다. 이 탭을 닫고 파일을 다시 열어 주세요.';
        tab.pane.replaceChildren(box);
        setTabDirty(tab, false);
        showToast('파일을 열 수 없습니다', { kind: 'error' });
      }
    },
  };
}
function getTabById(id) {
  return getTab(T, id);
}

async function openFile(file) {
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
    showError('파일을 열 수 없습니다', r.message + ' (파일 ' + formatSize(file.size) + ', 최대 ' + formatSize(maxBytes) + ')');
    return;
  }
  let bytes;
  try {
    bytes = await readFileBytes(file);
  } catch (e) {
    showError('파일을 열 수 없습니다', '파일을 읽는 중 오류가 났습니다. 다시 선택해 주세요.');
    return;
  }
  const r = validateFile({ name: file.name, size: file.size, bytes }, { maxBytes });
  if (!r.ok) {
    showError('파일을 열 수 없습니다', r.message);
    return;
  }
  // zip 계열(xlsx, pptx, docx, hwpx)은 풀기 전에 폭탄 검사를 한다
  if (r.format === 'xlsx' || r.format === 'pptx' || r.format === 'docx' || r.format === 'epub' || r.format === 'xmind' || r.format === 'hwpx') {
    try {
      await assertZipSafe(bytes);
    } catch (e) {
      showError('파일을 열 수 없습니다', (e && e.userMessage) || '파일 구조를 확인하지 못했습니다.');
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
    tab = addTab(T, { name: file.name, size: bytes.length, pane, viewer, shown: false, saving: false });
    pendingPane = null;
    applyVisibility();
    refreshState(); // 연 직후에는 변경 없음
  } catch (e) {
    pendingPane = null;
    pane.remove();
    if (activeTab(T)) applyVisibility();
    showError('파일을 열 수 없습니다', (e && e.userMessage) || '화면을 만드는 중 오류가 났습니다.');
    refreshState();
  }
}

// 탭 닫기: 변경이 있으면 저장/버리기/취소를 묻는다
async function closeTab(id) {
  const tab = getTabById(id);
  if (!tab) return;
  if (tab.dirty) {
    const a = await askUnsaved('"' + tab.name + '" 탭을 닫으면 이 문서의 변경이 사라집니다.');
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

btnOpen.addEventListener('click', () => {
  input.value = ''; // 같은 파일을 다시 골라도 change 가 일어나게 한다
  input.click();
});
input.addEventListener('change', () => {
  for (const f of Array.from(input.files || [])) requestOpen(f);
});

// 파일 열기 요청은 순서대로 하나씩 처리한다(여러 개를 한꺼번에 받아도 한도 검사가 어긋나지 않게)
let openChain = Promise.resolve();
function requestOpen(file) {
  openChain = openChain.then(() => openFile(file)).catch(() => {});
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
  const a = await askUnsaved('뒤로 가면 저장하지 않은 문서 ' + n + '개의 변경이 사라집니다.');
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
  if (isNative) {
    const r = await nativeSave(outName, bytes, mime);
    if (!quiet) showToast('저장됨: ' + (r.name || outName) + ' (다운로드 폴더)', { action: { label: '공유', onClick: () => nativeShare(r.uri, mime).catch(() => {}) } });
    return r;
  }
  saveBytes(outName, bytes, mime);
  if (!quiet) showToast('저장됨: ' + outName + ' (다운로드 폴더)');
  return { name: outName };
}

// 탭 하나 저장. 성공하면 그 탭이 변경 없음 상태가 되고 토스트로 알린다. 실패하면 오류 토스트를 띄우고 던진다.
async function saveTab(tab, { quiet = false } = {}) {
  if (!tab || !tab.dirty || tab.saving || !tab.viewer || !tab.viewer.getSave) return null;
  tab.saving = true;
  refreshState();
  try {
    const { bytes, mime } = await tab.viewer.getSave();
    const r = await deliver(makeEditedName(tab.name), bytes, mime, { quiet });
    setTabDirty(tab, false);
    return r;
  } catch (e) {
    showToast('저장하지 못했습니다: ' + ((e && e.message) || '알 수 없는 오류'), { kind: 'error' });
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
  showToast(list.length + '개 문서를 저장했습니다 (다운로드 폴더)');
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
  ver.textContent = '모두문서 AllDoc v' + APP_VERSION;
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

showEmpty();
refreshState();
// 16단계: 선택 기능 AI 도우미(기본 꺼짐). 글자 문서 탭에서만 켜진다.
initAi({ getViewer: () => { const a = activeTab(T); return a ? a.viewer : null; } });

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
    const why = { toobig: '파일이 너무 큽니다(최대 ' + formatSize(DEFAULT_MAX_BYTES) + ').', multi: '파일은 한 번에 1개만 열 수 있습니다.', empty: '공유로 받은 파일이 없습니다.' }[flag] || '받는 중 오류가 났습니다.';
    showError('공유한 파일을 받지 못했습니다', why + ' 열기 버튼으로 직접 선택해 주세요.');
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
    showError('공유한 파일을 받지 못했습니다', '공유로 받은 파일을 찾지 못했습니다. 열기 버튼으로 직접 선택해 주세요.');
  }
}
consumeShared();

// 서비스 워커 등록(빌드한 앱에서만). 개발 서버에서는 등록하지 않는다.
if ('serviceWorker' in navigator && import.meta.env.PROD && !isNative) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(import.meta.env.BASE_URL + 'sw.js')
      .then((reg) => watchWebUpdate(reg, { isDirty: () => anyDirty(T), saveCurrent: saveAll }))
      .catch(() => { /* 등록 실패해도 앱은 동작 */ });
  });
}

// 안드로이드 앱: 연결 프로그램, 공유로 들어온 파일 열기
initIncoming(requestOpen, (code) => {
  const why = { toobig: '파일이 너무 큽니다(최대 ' + formatSize(DEFAULT_MAX_BYTES) + ').', unsupported: '이 방식으로 보낸 파일은 열 수 없습니다.' }[code] || '파일을 읽지 못했습니다.';
  showError('받은 파일을 열 수 없습니다', why + ' 열기 버튼으로 직접 선택해 주세요.');
}).catch(() => {});

// 안드로이드 앱: 시작할 때 하루 1회 새 버전 확인(실패와 오프라인은 조용히 무시)
if (isNative) {
  setTimeout(() => { runNativeUpdateCheck(nativeOpenExternal).catch(() => {}); }, 3000);
}
