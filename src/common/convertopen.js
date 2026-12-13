// 34A단계: 다른 형식으로 바꿔서 여는 문서(xls -> xlsx, twd -> xmind, vsdx -> drawio, whiteboard -> excalidraw 등)의 공통 도우미.
// 뷰어 결과에 saveName(저장할 새 이름)과 saveType(새 형식)을 붙이고, 첫 저장 전에 한 번 알린다.
import { t } from './i18n.js';

// "보고서.xls" -> "보고서.xlsx". 두 단계 확장자(.drawio.png 등)도 처리한다.
export function renameExt(name, newExt) {
  const base = String(name || 'document').replace(/\.(drawio|excalidraw)\.(svg|png|json)$/i, '').replace(/\.[^./\\]+$/, '');
  return (base || 'document') + '.' + newExt;
}

// 열 때 화면 위에 알림 한 줄을 둔다(textContent 만 쓴다)
export function addNotice(container, message, id) {
  const d = document.createElement('div');
  d.className = 'notice';
  if (id) d.id = id;
  d.textContent = message;
  container.appendChild(d);
  return d;
}

// viewer 에 바꾼 저장 이름과 저장 전 확인(한 번)을 붙인다. ask 는 시험에서 바꿔 끼울 수 있다.
export function asConverted(viewer, { saveName, saveType, warn }, ask) {
  if (saveName) viewer.saveName = saveName;
  if (saveType) viewer.saveType = saveType;
  const prev = typeof viewer.confirmSave === 'function' ? viewer.confirmSave.bind(viewer) : null;
  let told = false;
  viewer.confirmSave = async () => {
    if (!told && warn) {
      const confirmFn = ask || (await import('./ui.js')).askConfirm;
      const ok = await confirmFn(warn, { okLabel: t('저장'), cancelLabel: t('취소'), title: t('다른 형식으로 저장합니다') });
      if (!ok) return false;
      told = true;
    }
    return prev ? prev() : true;
  };
  return viewer;
}
