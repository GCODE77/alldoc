// 형식별 뷰어 레지스트리.
// 각 뷰어는 mount(container, ctx)를 구현하고 { canSave, getSave() } 를 돌려준다.
import { decodeText, encodeText } from '../txt/txt.js';
import { formatSize } from './fileio.js';
import { t } from './i18n.js';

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
  line.textContent = name + ' | ' + t('인코딩 {enc}', { enc: info.encoding.toUpperCase() }) + ' | ' + t('줄바꿈 {eol}', { eol: eolLabel }) + ' | ' + formatSize(bytes.length);
  container.appendChild(line);
  if (info.note) container.appendChild(el('div', { class: 'notice', id: 'txt-note' }, info.note));
  const area = el('textarea', { id: 'txt-editor', 'aria-label': t('텍스트 편집'), spellcheck: 'false' });
  area.value = info.text;
  let base = info.text; // 마지막으로 저장했거나 연 시점의 내용. 같은 내용으로 돌아오면 변경 없음으로 본다
  area.addEventListener('input', () => setSaveEnabled && setSaveEnabled(area.value !== base));
  container.appendChild(area);
  // 실행취소/다시실행: 글상자의 기본 기록을 쓴다
  const editCmd = (cmd) => {
    area.focus();
    try { document.execCommand(cmd); } catch { /* 지원하지 않는 환경 */ }
    setSaveEnabled && setSaveEnabled(area.value !== base);
  };
  return {
    canSave: true,
    undo: () => editCmd('undo'),
    redo: () => editCmd('redo'),
    ribbon: () => [
      { tab: t('홈'), group: t('편집'), items: [
        { label: t('실행취소'), icon: '↶', run: () => editCmd('undo') },
        { label: t('다시실행'), icon: '↷', run: () => editCmd('redo') },
      ] },
    ],
    // 16단계 AI 도우미용 선택 계약: 전체 글 읽기와 바꾸기(바꾼 뒤 변경 여부를 다시 계산한다)
    getText: () => area.value,
    setText(t) {
      area.value = String(t);
      setSaveEnabled && setSaveEnabled(area.value !== base);
    },
    getSave() {
      base = area.value;
      return { bytes: encodeText(area.value, info.eol), mime: 'text/plain;charset=utf-8' };
    },
  };
}

export const VIEWERS = {
  txt: mountTxt,
  // 형식별 동적 import: 엑셀 화면에서 PDF 코드를 내려받지 않고, 그 반대도 마찬가지다
  md: async (container, ctx) => (await import('../md/mdview.js')).mountMd(container, ctx),
  html: async (container, ctx) => (await import('../html/htmlview.js')).mountHtml(container, ctx),
  pdf: async (container, ctx) => (await import('../pdf/pdfview.js')).mountPdf(container, ctx),
  xlsx: async (container, ctx) => (await import('../xlsx/sheetview.js')).mountXlsx(container, ctx),
  csv: async (container, ctx) => (await import('../xlsx/sheetview.js')).mountCsv(container, ctx),
  tsv: async (container, ctx) => (await import('../xlsx/sheetview.js')).mountTsv(container, ctx),
  // 한글은 rhwp(WASM)라서 한글 파일을 열 때만 내려받는다
  hwpx: async (container, ctx) => (await import('../hwp/hwpview.js')).mountHwp(container, ctx, 'hwpx'),
  hwp: async (container, ctx) => (await import('../hwp/hwpview.js')).mountHwp(container, ctx, 'hwp'),
  docx: async (container, ctx) => (await import('../docx/docxview.js')).mountDocx(container, ctx), // 26단계: 워드 편집기(읽을 수 없는 구조는 docxlegacy.js 로)
  epub: async (container, ctx) => (await import('../epub/epubview.js')).mountEpub(container, ctx),
  xmind: async (container, ctx) => (await import('../mindmap/mmview.js')).mountMindmap(container, ctx),
  mm: async (container, ctx) => (await import('../mindmap/mmview.js')).mountMindmap(container, ctx),
  opml: async (container, ctx) => (await import('../mindmap/mmview.js')).mountMindmap(container, ctx),
  drawio: async (container, ctx) => (await import('../diagram/drawioview.js')).mountDrawio(container, ctx),
  mermaid: async (container, ctx) => (await import('../diagram/mermaidview.js')).mountMermaid(container, ctx),
  excalidraw: async (container, ctx) => (await import('../whiteboard/wbview.js')).mountWhiteboard(container, ctx),
  pptx: async (container, ctx) => (await import('../pptx/pptxedit.js')).mountPptx(container, ctx), // 27단계: 슬라이드 편집기(읽을 수 없는 구조는 pptxview.js 로)
};
