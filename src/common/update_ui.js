// 업데이트 알림 화면. 웹(PWA)은 화면 아래 배너, 안드로이드 앱은 대화상자.
import { checkForUpdate } from './update_logic.js';
import { t } from './i18n.js';

export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

function el(tag, props = {}, text) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  if (text != null) e.textContent = text;
  return e;
}

// ---- 웹(PWA): 새 서비스 워커가 대기 상태일 때 하단 배너 ----
// hooks: { isDirty(): boolean(저장하지 않은 변경이 있는가), saveCurrent(): Promise<void> }
// 배너는 문서 상태가 바뀔 때마다(alldoc:state 이벤트) 문구와 버튼을 다시 정한다.
export function watchWebUpdate(reg, hooks) {
  let bar = null;
  let dismissed = false;
  let reloadPending = false;
  let reloading = false;
  const reload = () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  };
  // 새 서비스 워커가 넘겨받았을 때(다른 탭에서 업데이트를 눌러도 여기로 온다): 저장하지 않은 변경이 있으면 새로고침을 미룬다
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hooks.isDirty()) {
      reloadPending = true;
      render();
      return;
    }
    reload();
  });
  window.addEventListener('alldoc:state', () => {
    if (reloadPending && !hooks.isDirty()) reload();
    else render();
  });
  const activate = () => {
    const w = reg.waiting;
    if (w) w.postMessage({ type: 'SKIP_WAITING' });
  };
  function render() {
    const waiting = !!reg.waiting && !!navigator.serviceWorker.controller;
    if ((!waiting && !reloadPending) || dismissed) {
      bar?.remove();
      bar = null;
      return;
    }
    if (!bar) {
      bar = el('div', { id: 'update-banner', className: 'update-banner', role: 'status' });
      document.body.appendChild(bar);
    }
    bar.replaceChildren();
    const msg = el('span', {});
    bar.appendChild(msg);
    const dirty = hooks.isDirty();
    if (reloadPending) {
      msg.textContent = t('새 버전이 적용되었습니다. 저장하지 않은 변경이 있어 새로고침을 미뤘습니다. 저장하면 새로고침합니다.');
      const save = el('button', { type: 'button', id: 'update-save', className: 'primary' }, t('저장하고 새로고침'));
      save.addEventListener('click', async () => {
        try { await hooks.saveCurrent(); } catch { /* 저장 실패: 그대로 둔다 */ }
      });
      bar.appendChild(save);
      return;
    }
    if (dirty) {
      msg.textContent = t('새 버전이 있습니다. 저장하지 않은 변경이 있어 먼저 저장하는 것이 좋습니다.');
      const saveUpd = el('button', { type: 'button', id: 'update-save', className: 'primary' }, t('저장 후 업데이트'));
      saveUpd.addEventListener('click', async () => {
        saveUpd.disabled = true;
        try {
          await hooks.saveCurrent();
        } catch {
          saveUpd.disabled = false; // 저장 실패면 업데이트하지 않는다(오류는 저장 토스트가 알린다)
          return;
        }
        activate();
      });
      const force = el('button', { type: 'button', id: 'update-now' }, t('저장 없이 업데이트'));
      force.addEventListener('click', activate);
      bar.append(saveUpd, force);
    } else {
      msg.textContent = t('새 버전이 있습니다');
      const now = el('button', { type: 'button', id: 'update-now', className: 'primary' }, t('지금 업데이트'));
      now.addEventListener('click', activate);
      bar.appendChild(now);
    }
    const later = el('button', { type: 'button', id: 'update-later' }, t('나중에'));
    later.addEventListener('click', () => { dismissed = true; render(); });
    bar.appendChild(later);
  }
  const track = (worker) => {
    worker.addEventListener('statechange', () => { if (worker.state === 'installed') render(); });
  };
  if (reg.waiting) render();
  if (reg.installing) track(reg.installing);
  reg.addEventListener('updatefound', () => reg.installing && track(reg.installing));
  // 열 때와 화면으로 돌아올 때 새 버전이 있는지 서버에 묻는다
  const poll = () => reg.update().catch(() => {});
  poll();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') poll(); });
}

// ---- 안드로이드 앱: 하루 1회 GitHub 릴리즈 조회, 새 버전이면 대화상자 ----
export function showUpdateDialog(offer, onInstall, desktop = false) {
  document.getElementById('update-dialog')?.remove();
  const ov = el('div', { id: 'update-dialog', className: 'overlay', role: 'dialog' });
  ov.setAttribute('aria-label', t('새 버전 안내'));
  const sheet = el('section', { className: 'sheet update-sheet' });
  sheet.append(
    el('h2', {}, t('새 버전 v{v}', { v: offer.version })),
    el('p', {}, desktop ? t('설치 파일을 브라우저로 내려받습니다. 내려받은 파일을 실행하면 현재 앱 위에 설치되며 설정과 문서는 그대로 유지됩니다. 서명되지 않은 파일이라 Windows 보호 화면이 나올 수 있습니다.') : t('설치 파일을 내려받아 설치합니다. 설치는 안드로이드가 처리하며, 내려받기가 끝나면 알림이나 다운로드 폴더에서 파일을 열어 설치하세요.')),
  );
  const row = el('div', { className: 'update-actions' });
  const ok = el('button', { type: 'button', id: 'update-install', className: 'primary' }, t('새 버전 v{v} 설치', { v: offer.version }));
  ok.addEventListener('click', () => { ov.remove(); onInstall(offer.url); });
  const later = el('button', { type: 'button', id: 'update-later' }, t('나중에'));
  later.addEventListener('click', () => ov.remove());
  row.append(ok, later);
  sheet.appendChild(row);
  ov.appendChild(sheet);
  document.body.appendChild(ov);
}

export async function runNativeUpdateCheck(openExternal, deps = {}) {
  const store = deps.storage || window.localStorage;
  const offer = await checkForUpdate({
    fetchFn: deps.fetchFn || ((u, o) => fetch(u, o)),
    localVersion: APP_VERSION,
    getLast: () => store.getItem('alldoc.lastUpdateCheck'),
    setLast: (t) => store.setItem('alldoc.lastUpdateCheck', String(t)),
    now: deps.now,
    kind: deps.desktop ? 'exe' : 'apk',
  });
  if (offer) showUpdateDialog(offer, openExternal, !!deps.desktop);
  return offer;
}
