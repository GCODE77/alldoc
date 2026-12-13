// 형식별 뷰어 레지스트리.
// 각 뷰어는 mount(container, ctx)를 구현하고 { canSave, getSave() } 를 돌려준다.
import { mountTxt } from '../txt/txtview.js'; // 28단계: 찾기/바꾸기 리본이 있는 텍스트 편집기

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
  xmind: async (container, ctx) => (await import('../mindmap/mmimport.js')).mountXmindAny(container, ctx), // 34A: 구형 XMind 8 은 새 형식으로 바꿔 연다
  mm: async (container, ctx) => (await import('../mindmap/mmview.js')).mountMindmap(container, ctx),
  opml: async (container, ctx) => (await import('../mindmap/mmview.js')).mountMindmap(container, ctx),
  drawio: async (container, ctx) => (await import('../diagram/drawioview.js')).mountDrawio(container, ctx),
  mermaid: async (container, ctx) => (await import('../diagram/mermaidview.js')).mountMermaid(container, ctx),
  excalidraw: async (container, ctx) => (await import('../whiteboard/wbview.js')).mountWhiteboard(container, ctx),
  // 34A단계: 다른 형식을 바꿔 열거나 변형 형식을 여는 뷰어
  xls: async (container, ctx) => (await import('../xlsx/xlsimport.js')).mountXls(container, ctx),
  json: async (container, ctx) => (await import('../txt/jsonview.js')).mountJson(container, ctx),
  drawiosvg: async (container, ctx) => (await import('../diagram/drawiowrap.js')).mountDrawioImage(container, ctx, 'svg'),
  drawiopng: async (container, ctx) => (await import('../diagram/drawiowrap.js')).mountDrawioImage(container, ctx, 'png'),
  vsdx: async (container, ctx) => (await import('../diagram/drawiowrap.js')).mountVsdx(container, ctx),
  twd: async (container, ctx) => (await import('../mindmap/mmimport.js')).mountTwd(container, ctx),
  whiteboard: async (container, ctx) => (await import('../whiteboard/wbimport.js')).mountWhiteboardFile(container, ctx),
  pptx: async (container, ctx) => (await import('../pptx/pptxedit.js')).mountPptx(container, ctx), // 27단계: 슬라이드 편집기(읽을 수 없는 구조는 pptxview.js 로)
};
