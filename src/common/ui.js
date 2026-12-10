// 공통 화면 부품: 토스트(저장 결과 등)와 "저장하지 않은 변경" 확인창.
import { t } from './i18n.js';

function el(tag, props = {}, text) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  if (text != null) e.textContent = text;
  return e;
}

let toastTimer = null;
// kind: 'ok' | 'error'. action: { label, onClick } 선택. 오류 토스트는 더 오래 보인다.
export function showToast(message, { kind = 'ok', action = null, id = null } = {}) {
  document.getElementById('toast')?.remove();
  clearTimeout(toastTimer);
  const box = el('div', { id: 'toast', className: 'toast toast-' + kind, role: kind === 'error' ? 'alert' : 'status' });
  if (id) box.dataset.kind = id;
  box.appendChild(el('span', { className: 'toast-msg' }, message));
  if (action) {
    const b = el('button', { type: 'button', className: 'toast-action' }, action.label);
    b.addEventListener('click', () => action.onClick());
    box.appendChild(b);
  }
  const close = el('button', { type: 'button', className: 'toast-close', ariaLabel: t('닫기') }, t('닫기'));
  close.addEventListener('click', () => box.remove());
  box.appendChild(close);
  document.body.appendChild(box);
  toastTimer = setTimeout(() => box.remove(), kind === 'error' ? 12000 : 6000);
  return box;
}

// 저장하지 않은 변경이 있을 때 묻는다. 'save' | 'discard' | 'cancel' 로 풀린다.
export function askUnsaved(message = t('저장하지 않은 변경이 있습니다.'), { saveLabel = t('저장'), discardLabel = t('버리기') } = {}) {
  return new Promise((resolve) => {
    document.getElementById('unsaved-dialog')?.remove();
    const ov = el('div', { id: 'unsaved-dialog', className: 'overlay', role: 'alertdialog' });
    ov.setAttribute('aria-label', t('저장하지 않은 변경'));
    const sheet = el('section', { className: 'sheet update-sheet' });
    sheet.append(el('h2', {}, t('저장하지 않은 변경')), el('p', {}, message + ' ' + t('어떻게 할까요?')));
    const row = el('div', { className: 'update-actions' });
    const done = (v) => { ov.remove(); resolve(v); };
    const save = el('button', { type: 'button', id: 'unsaved-save', className: 'primary' }, saveLabel);
    const discard = el('button', { type: 'button', id: 'unsaved-discard' }, discardLabel);
    const cancel = el('button', { type: 'button', id: 'unsaved-cancel' }, t('취소'));
    save.addEventListener('click', () => done('save'));
    discard.addEventListener('click', () => done('discard'));
    cancel.addEventListener('click', () => done('cancel'));
    row.append(save, discard, cancel);
    sheet.appendChild(row);
    ov.appendChild(sheet);
    document.body.appendChild(ov);
    save.focus();
  });
}

// 삭제 등 되돌리기 어려운 동작 전에 묻는다. 확인하면 true, 취소하면 false 로 풀린다.
export function askConfirm(message, { okLabel = t('확인'), cancelLabel = t('취소'), title = t('확인') } = {}) {
  return new Promise((resolve) => {
    document.getElementById('confirm-dialog')?.remove();
    const ov = el('div', { id: 'confirm-dialog', className: 'overlay', role: 'alertdialog' });
    ov.setAttribute('aria-label', title);
    const sheet = el('section', { className: 'sheet update-sheet' });
    sheet.append(el('h2', {}, title), el('p', {}, message));
    const row = el('div', { className: 'update-actions' });
    const done = (v) => { ov.remove(); resolve(v); };
    const ok = el('button', { type: 'button', id: 'confirm-ok', className: 'primary' }, okLabel);
    const cancel = el('button', { type: 'button', id: 'confirm-cancel' }, cancelLabel);
    ok.addEventListener('click', () => done(true));
    cancel.addEventListener('click', () => done(false));
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(false); });
    row.append(ok, cancel);
    sheet.appendChild(row);
    ov.appendChild(sheet);
    document.body.appendChild(ov);
    cancel.focus();
  });
}
