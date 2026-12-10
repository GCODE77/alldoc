// pptx 뷰어와 글자 수정 (4단계). 보기는 PptxViewJS(MIT, Canvas), 글자 수정과 저장은 zip 안 slide XML 직접 수정(pptxmodel.js).
import { PPTXViewer } from 'pptxviewjs';
import { openPptx, setParagraph, savePptx } from './pptxmodel.js';
import { formatSize } from '../common/fileio.js';
import { t } from '../common/i18n.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

export async function mountPptx(container, { name, bytes, setSaveEnabled, startedAt }) {
  const model = await openPptx(bytes);
  const n = model.slides.length;
  let cur = 0;
  let sel = -1; // 선택한 문단
  let renderFailed = 0;
  let renderSeq = 0;

  const root = el('div', { class: 'pp-root', id: 'pp-root' });
  const info = el('div', { class: 'fileinfo', id: 'pp-info' });
  info.textContent = name + ' | ' + t('슬라이드 {n}장', { n }) + ' | ' + t('이미지 {n}개', { n: model.media }) + ' | ' + formatSize(bytes.length);
  const notice = el('div', { class: 'notice', id: 'pp-notice' });
  notice.textContent = t('글자만 수정할 수 있습니다. 도형, 이미지, 배치는 바꾸지 않습니다. 여러 서식이 섞인 문단을 고치면 첫 부분의 서식으로 통일됩니다. 미리보기는 원본과 다르게 보일 수 있습니다.');
  const nav = el('div', { class: 'pp-nav' });
  const btnPrev = el('button', { type: 'button', id: 'pp-prev', 'aria-label': t('이전 슬라이드') }, t('이전'));
  const label = el('span', { class: 'pp-label', id: 'pp-label', 'aria-live': 'polite' });
  const btnNext = el('button', { type: 'button', id: 'pp-next', 'aria-label': t('다음 슬라이드') }, t('다음'));
  nav.append(btnPrev, label, btnNext);
  const strip = el('div', { class: 'pp-strip', id: 'pp-strip', role: 'tablist', 'aria-label': t('슬라이드 목록') });
  const stage = el('div', { class: 'pp-stage' });
  const canvas = el('canvas', { class: 'pp-canvas', id: 'pp-canvas', 'aria-label': t('슬라이드 미리보기') });
  stage.appendChild(canvas);
  const warn = el('div', { class: 'notice', id: 'pp-warn', hidden: '' }, t('이 슬라이드를 그리지 못했습니다. 아래 글자 목록으로 수정할 수 있습니다.'));
  const listTitle = el('div', { class: 'pp-title' }, t('이 슬라이드의 글자 (눌러서 수정)'));
  const list = el('div', { class: 'pp-list', id: 'pp-list' });
  const fbar = el('div', { class: 'pp-edit' });
  const input = el('input', { class: 'pp-input', id: 'pp-input', type: 'text', 'aria-label': t('문단 글자'), autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done' });
  const btnOk = el('button', { type: 'button', id: 'pp-ok', class: 'primary' }, t('확인'));
  const btnCancel = el('button', { type: 'button', id: 'pp-cancel' }, t('취소'));
  fbar.append(input, btnOk, btnCancel);
  const status = el('div', { class: 'xl-status', id: 'pp-status', role: 'status' });
  root.append(info, notice, nav, strip, stage, warn, listTitle, list, fbar, status);
  container.appendChild(root);

  let viewer = null;
  async function loadViewer(buf) {
    if (viewer) {
      try { viewer.destroy(); } catch { /* 무시 */ }
    }
    viewer = new PPTXViewer({ canvas, debug: false });
    await viewer.loadFile(buf);
  }

  async function renderSlide() {
    const seq = ++renderSeq;
    const w = Math.max(200, Math.floor(stage.clientWidth || 320));
    try {
      // PptxViewJS 는 캔버스의 화면(CSS) 크기를 읽어 고해상도 버퍼를 스스로 만든다. 크기는 CSS 로만 지정한다.
      canvas.style.width = w + 'px';
      canvas.style.height = Math.round(w / model.aspect) + 'px';
      viewer.setCanvas(canvas);
      await viewer.renderSlide(cur, canvas);
      if (seq === renderSeq) warn.hidden = true;
    } catch (e) {
      if (seq === renderSeq) {
        renderFailed++;
        warn.hidden = false;
      }
    }
  }

  function buildStrip() {
    strip.replaceChildren();
    for (let i = 0; i < n; i++) {
      const b = el('button', { type: 'button', class: 'pp-thumb', role: 'tab', 'aria-selected': String(i === cur), 'data-i': String(i), 'aria-label': t('슬라이드 {n}', { n: i + 1 }) }, String(i + 1));
      b.addEventListener('click', () => go(i));
      strip.appendChild(b);
    }
  }
  function renderList() {
    list.replaceChildren();
    const paras = model.slides[cur].paras;
    if (!paras.length) list.appendChild(el('div', { class: 'pp-empty' }, t('이 슬라이드에는 수정할 글자가 없습니다.')));
    paras.forEach((t, i) => {
      const b = el('button', { type: 'button', class: 'pp-item', 'data-i': String(i), 'aria-pressed': String(i === sel) });
      b.textContent = t;
      b.addEventListener('click', () => selectPara(i));
      list.appendChild(b);
    });
  }
  function selectPara(i) {
    sel = i;
    input.value = model.slides[cur].paras[i] || '';
    input.disabled = false;
    btnOk.disabled = false;
    btnCancel.disabled = false;
    status.textContent = t('문단 {n} 선택. 글자를 고치고 확인을 누르세요.', { n: i + 1 });
    renderList();
    input.focus();
  }
  function updateNav() {
    label.textContent = cur + 1 + ' / ' + n;
    btnPrev.disabled = cur === 0;
    btnNext.disabled = cur === n - 1;
    for (const b of strip.children) b.setAttribute('aria-selected', String(Number(b.dataset.i) === cur));
  }
  async function go(i) {
    if (i < 0 || i >= n) return;
    cur = i;
    sel = -1;
    input.value = '';
    input.disabled = true;
    btnOk.disabled = true;
    btnCancel.disabled = true;
    status.textContent = '';
    updateNav();
    renderList();
    await renderSlide();
  }
  btnPrev.addEventListener('click', () => go(cur - 1));
  btnNext.addEventListener('click', () => go(cur + 1));

  async function commit() {
    if (sel < 0) return;
    const old = model.slides[cur].paras[sel];
    const text = input.value;
    if (text === old) {
      status.textContent = t('바뀐 내용이 없습니다.');
      return;
    }
    setParagraph(model, cur, sel, text);
    setSaveEnabled(true);
    const idx = sel;
    // 미리보기는 수정한 파일로 다시 읽어 그린다
    try {
      await loadViewer(await savePptx(model));
    } catch { /* 미리보기만 실패, 수정은 유지 */ }
    sel = -1;
    input.value = '';
    input.disabled = true;
    btnOk.disabled = true;
    btnCancel.disabled = true;
    status.textContent = t('문단 {n} 수정됨.', { n: idx + 1 });
    renderList();
    await renderSlide();
  }
  // 방어 수정(원인 미확인): 확인, 취소를 누르는 순간 입력칸이 포커스를 잃어 키보드가 접히고 배치가 밀리면
  // 첫 누름이 버튼을 빗나갈 수 있다. 누르는 동안 입력칸 포커스를 유지한다(click 은 그대로 발생).
  for (const b of [btnOk, btnCancel]) b.addEventListener('mousedown', (e) => e.preventDefault());
  btnOk.addEventListener('click', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      cancel();
    }
  });
  function cancel() {
    sel = -1;
    input.value = '';
    input.disabled = true;
    btnOk.disabled = true;
    btnCancel.disabled = true;
    status.textContent = t('편집을 취소했습니다.');
    renderList();
  }
  btnCancel.addEventListener('click', cancel);

  buildStrip();
  input.disabled = true;
  btnOk.disabled = true;
  btnCancel.disabled = true;
  updateNav();
  renderList();
  try {
    await loadViewer(bytes);
    await renderSlide();
  } catch {
    warn.hidden = false;
    renderFailed++;
  }
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  return {
    canSave: false,
    dynamicSave: true,
    async getSave() {
      return { bytes: await savePptx(model), mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
    },
    info() {
      return { slides: n, cur, openMs, renderFailed, media: model.media };
    },
  };
}
