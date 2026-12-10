// 마크다운, HTML 뷰어가 함께 쓰는 틀: 정보 줄 + [미리보기 | 편집] 분할 버튼 + 편집 글상자 + 미리보기 영역.
// 저장은 txt 뷰어와 같다(원본 인코딩 해석, 줄바꿈 유지, UTF-8 로 저장).
import { decodeText, encodeText } from '../txt/txt.js';
import { formatSize } from './fileio.js';
import { t } from './i18n.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

// renderPreview(text, previewBox) 가 미리보기 영역을 채운다. 반환값(선택)은 정리 함수.
export function mountSourceView(container, { name, bytes, setSaveEnabled, ribbonChanged }, { prefix, mime, label, renderPreview }) {
  const info = decodeText(bytes);
  const line = el('div', { class: 'fileinfo', id: prefix + '-info' });
  const eolLabel = info.eol === '\r\n' ? 'CRLF' : 'LF';
  line.textContent = name + ' | ' + label + ' | ' + t('인코딩 {enc}', { enc: info.encoding.toUpperCase() }) + ' | ' + t('줄바꿈 {eol}', { eol: eolLabel }) + ' | ' + formatSize(bytes.length);
  container.appendChild(line);
  if (info.note) container.appendChild(el('div', { class: 'notice', id: prefix + '-note' }, info.note));

  const seg = el('div', { class: 'segmented', role: 'tablist', 'aria-label': t('보기 방식') });
  const bPrev = el('button', { type: 'button', role: 'tab', id: prefix + '-btn-preview', class: 'seg-btn' }, t('미리보기'));
  const bEdit = el('button', { type: 'button', role: 'tab', id: prefix + '-btn-edit', class: 'seg-btn' }, t('편집'));
  seg.append(bPrev, bEdit);
  container.appendChild(seg);

  const area = el('textarea', { id: prefix + '-editor', class: 'src-editor', 'aria-label': t('{label} 원본 편집', { label }), spellcheck: 'false' });
  area.value = info.text;
  const preview = el('div', { class: 'src-preview', id: prefix + '-preview' });
  container.append(area, preview);

  let base = info.text; // 마지막으로 저장했거나 연 시점의 내용
  let cleanup = null;
  let mode = '';
  function show(next) {
    if (next === mode) return;
    mode = next;
    const isPrev = next === 'preview';
    bPrev.setAttribute('aria-selected', String(isPrev));
    bEdit.setAttribute('aria-selected', String(!isPrev));
    bPrev.classList.toggle('on', isPrev);
    bEdit.classList.toggle('on', !isPrev);
    if (ribbonChanged) ribbonChanged();
    area.hidden = isPrev;
    preview.hidden = !isPrev;
    if (isPrev) {
      if (cleanup) { try { cleanup(); } catch { /* 무시 */ } cleanup = null; }
      preview.textContent = '';
      cleanup = renderPreview(area.value, preview) || null;
    } else {
      if (cleanup) { try { cleanup(); } catch { /* 무시 */ } cleanup = null; }
      preview.textContent = ''; // 편집 중에는 미리보기를 비워 둔다(HTML 은 iframe 도 제거)
    }
  }
  bPrev.addEventListener('click', () => show('preview'));
  bEdit.addEventListener('click', () => show('edit'));
  area.addEventListener('input', () => setSaveEnabled && setSaveEnabled(area.value !== base));
  show('preview');

  // 실행취소/다시실행: 편집 글상자의 기본 기록을 쓴다(브라우저가 글자 입력을 기록한다). 미리보기 중이면 편집으로 돌아가서 한다.
  function editCmd(cmd) {
    show('edit');
    area.focus();
    try { document.execCommand(cmd); } catch { /* 지원하지 않는 환경 */ }
    setSaveEnabled && setSaveEnabled(area.value !== base);
  }

  return {
    canSave: true,
    undo: () => editCmd('undo'),
    redo: () => editCmd('redo'),
    // 21단계 리본: 보기 방식 전환(기존 분할 버튼과 같은 동작). 리본이 있으면 분할 버튼은 CSS 로 숨긴다.
    ribbon: () => [
      { tab: t('홈'), group: t('보기 방식'), items: [
        { label: t('미리보기'), icon: '👁', run: () => show('preview'), active: () => mode === 'preview' },
        { label: t('편집'), icon: '✏️', run: () => show('edit'), active: () => mode === 'edit' },
      ] },
    ],
    // 16단계 AI 도우미용 선택 계약: 원본 글 읽기와 바꾸기(미리보기 중이면 다시 그린다)
    getText: () => area.value,
    setText(t) {
      area.value = String(t);
      setSaveEnabled && setSaveEnabled(area.value !== base);
      const m = mode;
      if (m === 'preview') { mode = ''; show(m); }
    },
    getSave() {
      base = area.value;
      return { bytes: encodeText(area.value, info.eol), mime };
    },
    dispose() {
      if (cleanup) { try { cleanup(); } catch { /* 무시 */ } cleanup = null; }
    },
  };
}
