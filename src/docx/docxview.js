// docx 뷰어와 글자 수정 (2차 묶음). 보기는 mammoth(BSD-2-Clause, docx 를 읽기 좋은 HTML 로 변환), 글자 수정과 저장은 document.xml 직접 수정(docxmodel.js).
// 형식은 이 파일을 열 때만 동적으로 내려받는다.
import mammoth from 'mammoth';
import { openDocx, setParagraph, saveDocx } from './docxmodel.js';
import { sanitizeHtml } from '../common/sanitize.js';
import { formatSize } from '../common/fileio.js';
import { t } from '../common/i18n.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

const MAX_PARAS = 300;

export async function mountDocx(container, { name, bytes, setSaveEnabled, startedAt }) {
  const model = await openDocx(bytes);
  let sel = -1;

  const root = el('div', { class: 'dx-root', id: 'dx-root' });
  const info = el('div', { class: 'fileinfo', id: 'dx-info' }, name + ' | ' + t('문단 {n}개', { n: model.paras.length }) + ' | ' + t('그림 {n}개', { n: model.media }) + ' | ' + formatSize(bytes.length));
  const notice = el('div', { class: 'notice', id: 'dx-notice' });
  notice.textContent =
    t('글자만 수정할 수 있습니다(표 칸 글자 포함). 그림, 서식, 머리글과 바닥글, 글상자는 바꾸지 않습니다. 서식이 섞인 문단은 고친 부분만 바뀌고, 새로 넣은 글자는 바로 앞 글자의 서식을 따릅니다. 미리보기는 워드와 다르게 보일 수 있고 머리글과 바닥글은 보이지 않습니다.');
  const preview = el('div', { class: 'dx-preview', id: 'dx-preview', 'aria-label': t('문서 미리보기') });
  const warn = el('div', { class: 'notice', id: 'dx-warn', hidden: '' }, t('미리보기를 만들지 못했습니다. 아래 문단 목록으로 수정할 수 있습니다.'));
  const listTitle = el('div', { class: 'pp-title' }, t('문단 (눌러서 수정)'));
  const list = el('div', { class: 'pp-list', id: 'dx-list' });
  const fbar = el('div', { class: 'pp-edit' });
  const input = el('input', { class: 'pp-input', id: 'dx-input', type: 'text', 'aria-label': t('문단 글자'), autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done' });
  const btnOk = el('button', { type: 'button', id: 'dx-ok', class: 'accent' }, t('확인'));
  const btnCancel = el('button', { type: 'button', id: 'dx-cancel' }, t('취소'));
  fbar.append(input, btnOk, btnCancel);
  const status = el('div', { class: 'xl-status', id: 'dx-status', role: 'status' });
  root.append(info, notice, preview, warn, listTitle, list, fbar, status);
  container.appendChild(root);

  let seq = 0;
  async function renderPreview() {
    const my = ++seq;
    try {
      const u8 = await saveDocx(model); // 수정이 반영된 현재 문서
      const buf = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
      const r = await mammoth.convertToHtml({ arrayBuffer: buf });
      if (my !== seq) return;
      preview.replaceChildren(sanitizeHtml(r.value));
      warn.hidden = true;
    } catch {
      if (my === seq) warn.hidden = false;
    }
  }

  function buildList() {
    list.replaceChildren();
    model.paras.slice(0, MAX_PARAS).forEach((p, i) => {
      const b = el('button', { type: 'button', class: 'pp-item', 'data-i': String(i), 'aria-pressed': String(i === sel) });
      b.textContent = (p.inTable ? t('[표] ') : '') + p.text;
      b.addEventListener('click', () => choose(i));
      list.appendChild(b);
    });
    if (model.paras.length === 0) list.appendChild(el('div', { class: 'fileinfo', id: 'dx-empty' }, t('고칠 수 있는 글자가 없습니다.')));
    if (model.paras.length > MAX_PARAS) list.appendChild(el('div', { class: 'fileinfo' }, t('앞의 {n}개 문단만 보입니다.', { n: MAX_PARAS })));
  }
  function choose(i) {
    sel = i;
    input.value = model.paras[i].text;
    status.textContent = '';
    for (const b of list.children) if (b.dataset.i !== undefined) b.setAttribute('aria-pressed', String(Number(b.dataset.i) === i));
    input.focus();
  }
  async function commit() {
    if (sel < 0) {
      status.textContent = t('고칠 문단을 먼저 눌러 주세요.');
      return;
    }
    if (input.value === model.paras[sel].text) {
      status.textContent = t('바뀐 내용이 없습니다.');
      return;
    }
    try {
      setParagraph(model, sel, input.value);
    } catch {
      status.textContent = t('이 문단을 고치지 못했습니다.');
      status.classList.add('err');
      return;
    }
    status.classList.remove('err');
    input.value = model.paras[sel].text;
    setSaveEnabled(true);
    status.textContent = t('문단을 바꿨습니다.');
    const b = list.querySelector('[data-i="' + sel + '"]');
    if (b) b.textContent = (model.paras[sel].inTable ? t('[표] ') : '') + model.paras[sel].text;
    input.blur();
    renderPreview();
  }
  btnOk.addEventListener('click', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      input.value = sel >= 0 ? model.paras[sel].text : '';
      input.blur();
    }
  });
  btnCancel.addEventListener('click', () => {
    input.value = sel >= 0 ? model.paras[sel].text : '';
    input.blur();
    status.textContent = t('편집을 취소했습니다.');
  });

  buildList();
  await renderPreview();
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  return {
    canSave: false,
    dynamicSave: true,
    async getSave() {
      return { bytes: await saveDocx(model), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
    },
    getState() {
      return { paras: model.paras.length, openMs, dirty: model.dirty };
    },
  };
}
