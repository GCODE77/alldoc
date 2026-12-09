import './style.css';
import { validateFile } from './common/detect.js';
import { DEFAULT_MAX_BYTES, formatSize, isTooLarge, makeEditedName, readFileBytes, saveBytes } from './common/fileio.js';
import { VIEWERS } from './common/viewers.js';
import { initIncoming, isNative, nativeSave, nativeShare } from './common/native.js';
import { NOTICES, PLANNED_NOTES, TRADEMARK_NOTICE } from './common/licenses/index.js';

const view = document.getElementById('view');
const input = document.getElementById('file-input');
const btnOpen = document.getElementById('btn-open');
const btnSave = document.getElementById('btn-save');
const btnLicense = document.getElementById('btn-license');

let current = null; // { name, viewer }

function clearView() {
  view.replaceChildren();
}

function showEmpty() {
  clearView();
  const box = document.createElement('div');
  box.className = 'empty';
  box.id = 'empty-state';
  box.innerHTML = '<p>열기 버튼으로 파일을 선택하세요.</p><p>지원 형식: txt, pdf, xlsx, pptx, hwpx, hwp</p><p>문서는 이 기기 안에서만 처리되고 밖으로 나가지 않습니다.</p>';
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
  box.append(h, p);
  view.appendChild(box);
  current = null;
  btnSave.disabled = true;
}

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
  clearView();
  try {
    btnSave.disabled = true;
    const setSaveEnabled = (v) => {
      btnSave.disabled = !v;
    };
    const viewer = await VIEWERS[r.format](view, { name: file.name, bytes, setSaveEnabled, startedAt });
    current = { name: file.name, viewer };
    btnSave.disabled = !viewer.canSave && !viewer.dynamicSave;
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
  if (f) openFile(f);
});

btnSave.addEventListener('click', async () => {
  if (!current || btnSave.disabled || !current.viewer.getSave) return;
  btnSave.disabled = true;
  try {
    const { bytes, mime } = await current.viewer.getSave();
    const outName = makeEditedName(current.name);
    if (isNative) {
      // 안드로이드 앱: 다운로드 폴더에 저장하고 알림 줄에 위치와 공유 버튼을 보인다
      const r = await nativeSave(outName, bytes, mime);
      document.getElementById('save-error')?.remove();
      document.getElementById('save-done')?.remove();
      const note = document.createElement('div');
      note.className = 'notice';
      note.id = 'save-done';
      note.append('다운로드 폴더에 저장했습니다: ' + (r.name || outName) + ' ');
      const share = document.createElement('button');
      share.type = 'button';
      share.textContent = '공유';
      share.addEventListener('click', () => nativeShare(r.uri, mime).catch(() => {}));
      note.appendChild(share);
      view.prepend(note);
    } else {
      saveBytes(outName, bytes, mime);
    }
  } catch (e) {
    const note = document.createElement('div');
    note.className = 'notice';
    note.id = 'save-error';
    note.textContent = '저장하지 못했습니다: ' + ((e && e.message) || '알 수 없는 오류');
    view.prepend(note);
  } finally {
    btnSave.disabled = false;
  }
});

// 데스크톱 보조: 드래그 앤 드롭
view.addEventListener('dragover', (e) => e.preventDefault());
view.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) openFile(f);
});

// 라이선스 화면
const overlay = document.getElementById('license-overlay');
const licenseBody = document.getElementById('license-body');
function renderLicenses() {
  licenseBody.replaceChildren();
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
    await openFile(new File([blob], name));
  } catch {
    showError('공유한 파일을 받지 못했습니다', '공유로 받은 파일을 찾지 못했습니다. 열기 버튼으로 직접 선택해 주세요.');
  }
}
consumeShared();

// 서비스 워커 등록(빌드한 앱에서만). 개발 서버에서는 등록하지 않는다.
if ('serviceWorker' in navigator && import.meta.env.PROD && !isNative) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => { /* 등록 실패해도 앱은 동작 */ });
  });
}

// 안드로이드 앱: 연결 프로그램, 공유로 들어온 파일 열기
initIncoming(openFile, (code) => {
  const why = { toobig: '파일이 너무 큽니다(최대 ' + formatSize(DEFAULT_MAX_BYTES) + ').', unsupported: '이 방식으로 보낸 파일은 열 수 없습니다.' }[code] || '파일을 읽지 못했습니다.';
  showError('받은 파일을 열 수 없습니다', why + ' 열기 버튼으로 직접 선택해 주세요.');
}).catch(() => {});
