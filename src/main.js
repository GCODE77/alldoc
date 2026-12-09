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
initButtonIcons();

const view = document.getElementById('view');
const input = document.getElementById('file-input');
const btnOpen = document.getElementById('btn-open');
const btnSave = document.getElementById('btn-save');
const btnLicense = document.getElementById('btn-license');

let current = null; // { name, viewer }
let dirty = false; // 저장하지 않은 변경이 있는가(뷰어가 setSaveEnabled 로 알린다)

// 상태(열린 문서, 변경 여부)가 바뀌면 버튼 모양과 업데이트 배너가 따라 바뀐다
function refreshState() {
  btnSave.disabled = !dirty;
  // 문서를 연 뒤에는 저장이 주 버튼, 열기는 보조 버튼이다
  btnSave.classList.toggle('primary', !!current);
  btnOpen.classList.toggle('primary', !current);
  window.dispatchEvent(new CustomEvent('alldoc:state'));
}
function setDirty(v) {
  const was = dirty;
  dirty = !!v;
  if (dirty && !was) pushGuardState();
  refreshState();
}

function clearView() {
  view.replaceChildren();
}

function showEmpty() {
  clearView();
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
  hint.textContent = '워드(docx)는 글자 수정까지, 텍스트(txt) 파일도 열 수 있습니다. 한글은 HWP 보기와 HWPX 보기·글자 수정(본문과 표 칸)을 지원하며 HWPX 수정은 시험 중입니다.';
  const priv = document.createElement('p');
  priv.textContent = '문서는 이 기기 안에서만 처리되고 밖으로 나가지 않습니다.';
  box.append(big, icons, hint, first, priv);
  if (isNative) {
    const u = document.createElement('p');
    u.className = 'tm';
    u.textContent = '새 버전 확인을 위해 하루 한 번 GitHub에 버전만 조회합니다.';
    box.appendChild(u);
  }
  view.appendChild(box);
}

function showError(title, message) {
  clearView();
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
  current = null;
  dirty = false;
  refreshState();
}

// 뷰어가 쓰는 공통 기능(PDF 쪽 관리의 파일 내보내기, 오류 알림, 새 PDF 로 화면 교체)
const viewerHooks = {
  exportFile: async (name, bytes, mime) => {
    try {
      await deliver(name, bytes, mime);
    } catch (e) {
      showToast('저장하지 못했습니다: ' + ((e && e.message) || '알 수 없는 오류'), { kind: 'error' });
    }
  },
  toast: (m, isError) => showToast(m, { kind: isError ? 'error' : 'ok' }),
  // 쪽 관리에서 "적용": 새 PDF 로 화면을 다시 만든다. 아직 저장하지 않았으면 변경 있음 상태로 둔다.
  remount: async (newBytes, unsaved) => {
    const name = current.name;
    clearView();
    try {
      const viewer = await VIEWERS.pdf(view, { name, bytes: newBytes, setSaveEnabled: (v) => setDirty(v), startedAt: performance.now(), ...viewerHooks });
      current = { name, viewer };
      dirty = false;
      setDirty(!!unsaved);
    } catch (e) {
      showError('파일을 열 수 없습니다', (e && e.userMessage) || '화면을 만드는 중 오류가 났습니다.');
    }
  },
};

async function openFile(file) {
  const startedAt = performance.now();
  const maxBytes = DEFAULT_MAX_BYTES;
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
  if (r.format === 'xlsx' || r.format === 'pptx' || r.format === 'docx' || r.format === 'hwpx') {
    try {
      await assertZipSafe(bytes);
    } catch (e) {
      showError('파일을 열 수 없습니다', (e && e.userMessage) || '파일 구조를 확인하지 못했습니다.');
      return;
    }
  }
  clearView();
  try {
    dirty = false;
    const setSaveEnabled = (v) => setDirty(v);
    const viewer = await VIEWERS[r.format](view, { name: file.name, bytes, setSaveEnabled, startedAt, ...viewerHooks });
    current = { name: file.name, viewer };
    dirty = false; // 연 직후에는 변경 없음
    refreshState();
  } catch (e) {
    showError('파일을 열 수 없습니다', (e && e.userMessage) || '화면을 만드는 중 오류가 났습니다.');
  }
}

btnOpen.addEventListener('click', () => {
  input.value = ''; // 같은 파일을 다시 골라도 change 가 일어나게 한다
  input.click();
});
input.addEventListener('change', () => {
  const f = input.files && input.files[0];
  if (f) requestOpen(f);
});

// 저장하지 않은 변경이 있으면 묻고 나서 연다(저장, 버리기, 취소)
async function requestOpen(file) {
  if (dirty) {
    const a = await askUnsaved('다른 파일을 열면 현재 문서의 변경이 사라집니다.');
    if (a === 'cancel') return;
    if (a === 'save') {
      try {
        await doSave();
      } catch {
        return; // 저장 실패: 문서를 그대로 둔다
      }
    }
  }
  await openFile(file);
}

// 새로고침, 창 닫기: 변경이 있으면 브라우저 확인창
window.addEventListener('beforeunload', (e) => {
  if (!dirty) return;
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
  if (!dirty) return;
  const a = await askUnsaved('뒤로 가면 현재 문서의 변경이 사라집니다.');
  if (a === 'cancel') {
    pushGuardState();
    return;
  }
  if (a === 'save') {
    try {
      await doSave();
    } catch {
      pushGuardState();
      return;
    }
  }
  setDirty(false);
  history.back();
});

// 저장 실행(저장 버튼, "저장 후 업데이트", 확인창의 "저장" 이 함께 쓴다). 성공하면 변경 없음 상태가 되고 토스트로 알린다. 실패하면 오류 토스트를 띄우고 던진다.
let saving = false;
// 파일 하나를 기기에 내보내고 결과를 토스트로 알린다(저장, 쪽 추출, 분할이 함께 쓴다)
async function deliver(outName, bytes, mime) {
  if (isNative) {
    const r = await nativeSave(outName, bytes, mime);
    showToast('저장됨: ' + (r.name || outName) + ' (다운로드 폴더)', { action: { label: '공유', onClick: () => nativeShare(r.uri, mime).catch(() => {}) } });
  } else {
    saveBytes(outName, bytes, mime);
    showToast('저장됨: ' + outName + ' (다운로드 폴더)');
  }
}
async function doSave() {
  if (!current || !dirty || saving || !current.viewer.getSave) return;
  saving = true;
  btnSave.disabled = true;
  try {
    const { bytes, mime } = await current.viewer.getSave();
    await deliver(makeEditedName(current.name), bytes, mime);
    dirty = false;
  } catch (e) {
    showToast('저장하지 못했습니다: ' + ((e && e.message) || '알 수 없는 오류'), { kind: 'error' });
    throw e;
  } finally {
    saving = false;
    refreshState();
  }
}
btnSave.addEventListener('click', () => { doSave().catch(() => {}); });

// 데스크톱 보조: 드래그 앤 드롭
view.addEventListener('dragover', (e) => e.preventDefault());
view.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) requestOpen(f);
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
      .then((reg) => watchWebUpdate(reg, { isDirty: () => dirty, saveCurrent: doSave }))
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
