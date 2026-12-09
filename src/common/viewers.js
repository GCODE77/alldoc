// 형식별 뷰어 레지스트리. TXT, PDF, xlsx 는 실제 구현이고 나머지는 자리 표시만 둔다.
// 각 뷰어는 mount(container, ctx)를 구현하고 { canSave, getSave() } 를 돌려준다.
import { decodeText, encodeText } from '../txt/txt.js';
import { KIND_LABEL } from './detect.js';
import { formatSize } from './fileio.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

function mountTxt(container, { name, bytes, setSaveEnabled }) {
  const info = decodeText(bytes);
  const line = el('div', { class: 'fileinfo', id: 'txt-info' });
  const eolLabel = info.eol === '\r\n' ? 'CRLF' : 'LF';
  line.textContent = name + ' | 인코딩 ' + info.encoding.toUpperCase() + ' | 줄바꿈 ' + eolLabel + ' | ' + formatSize(bytes.length);
  container.appendChild(line);
  if (info.note) container.appendChild(el('div', { class: 'notice', id: 'txt-note' }, info.note));
  const area = el('textarea', { id: 'txt-editor', 'aria-label': '텍스트 편집', spellcheck: 'false' });
  area.value = info.text;
  let base = info.text; // 마지막으로 저장했거나 연 시점의 내용. 같은 내용으로 돌아오면 변경 없음으로 본다
  area.addEventListener('input', () => setSaveEnabled && setSaveEnabled(area.value !== base));
  container.appendChild(area);
  return {
    canSave: true,
    getSave() {
      base = area.value;
      return { bytes: encodeText(area.value, info.eol), mime: 'text/plain;charset=utf-8' };
    },
  };
}

function mountPlaceholder(format, stage, readOnly) {
  return (container, { name, bytes }) => {
    const label = KIND_LABEL[format] || format;
    const box = el('div', { class: 'placeholder', id: 'placeholder-' + format });
    box.appendChild(el('p', { class: 'fileinfo' }, name + ' (' + formatSize(bytes.length) + ')'));
    box.appendChild(el('p', { class: 'placeholder-title' }, '한글 파일은 다음 버전에서 지원 예정입니다.'));
    box.appendChild(el('p', {}, label + ' 파일은 아직 열어 볼 수 없습니다. 한글에서 PDF로 저장한 파일은 지금도 열 수 있습니다.'));
    container.appendChild(box);
    return { canSave: false, getSave: null };
  };
}

export const VIEWERS = {
  txt: mountTxt,
  // 형식별 동적 import: 엑셀 화면에서 PDF 코드를 내려받지 않고, 그 반대도 마찬가지다
  pdf: async (container, ctx) => (await import('../pdf/pdfview.js')).mountPdf(container, ctx),
  xlsx: async (container, ctx) => (await import('../xlsx/xlsxview.js')).mountXlsx(container, ctx),
  hwpx: mountPlaceholder('hwpx', 3, false),
  hwp: mountPlaceholder('hwp', 3, true),
  pptx: async (container, ctx) => (await import('../pptx/pptxview.js')).mountPptx(container, ctx),
};
