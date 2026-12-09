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

function mountTxt(container, { name, bytes }) {
  const info = decodeText(bytes);
  const line = el('div', { class: 'fileinfo', id: 'txt-info' });
  const eolLabel = info.eol === '\r\n' ? 'CRLF' : 'LF';
  line.textContent = name + ' | 인코딩 ' + info.encoding.toUpperCase() + ' | 줄바꿈 ' + eolLabel + ' | ' + formatSize(bytes.length);
  container.appendChild(line);
  if (info.note) container.appendChild(el('div', { class: 'notice', id: 'txt-note' }, info.note));
  const area = el('textarea', { id: 'txt-editor', 'aria-label': '텍스트 편집', spellcheck: 'false' });
  area.value = info.text;
  container.appendChild(area);
  return {
    canSave: true,
    getSave() {
      return { bytes: encodeText(area.value, info.eol), mime: 'text/plain;charset=utf-8' };
    },
  };
}

function mountPlaceholder(format, stage, readOnly) {
  return (container, { name, bytes }) => {
    const label = KIND_LABEL[format] || format;
    const box = el('div', { class: 'placeholder', id: 'placeholder-' + format });
    box.appendChild(el('p', {}, name + ' (' + formatSize(bytes.length) + ')'));
    box.appendChild(el('p', {}, '형식 판별 결과: ' + label));
    box.appendChild(el('p', {}, label + ' 보기' + (readOnly ? '(보기만 지원)' : '와 편집') + '는 ' + stage + '단계에서 구현합니다. 지금은 열기 확인만 됩니다.'));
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
