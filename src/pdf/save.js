// PDF 편집 항목을 pdf-lib 로 PDF 에 기록한다. DOM 에 의존하지 않아 Node 시험에서도 쓴다.
// 좌표는 모두 PDF 사용자 공간(포인트, 원점 왼쪽 아래)이며, y 는 항목의 "위쪽 가장자리"다.
//
// 편집 항목 모델
//   { type:'text',      page, x, yTop, size, text }                   글자 (페이지 내용으로 기록, 나눔고딕 임베딩)
//   { type:'highlight', page, rect:[x1,y1,x2,y2], color? }            형광펜 (Highlight 주석 + 외형 스트림). color: 'yellow'(기본) | 'green' | 'sky'
//   { type:'underline', page, rect:[x1,y1,x2,y2], color? }            밑줄(color: red|blue|black) (Underline 주석 + 외형 스트림, 사각형 아래 가장자리에 선)
//   { type:'memo',      page, x, yTop, text }                         메모 (Text 주석 + 외형 스트림, 내용은 UTF-16)
//   { type:'signature', page, x, yTop, width, height, png:Uint8Array }  손글씨 서명 (PNG 이미지 삽입)
//   { type:'replace',   page, cover:[x1,y1,x2,y2], x, y, size, text }   34B 글 고치기: 옛 글을 흰 사각형으로 덮고 새 글을 기준선(y)에 그린다(덮어쓰기 방식)
//   { type:'image',     page, x, yTop, width, height, bytes, format }   34B 그림 넣기. format: 'png' | 'jpg'
//   { type:'ocrtext',   page, words:[{text, x, y, size, width}] }       34B 글자 인식 결과를 보이지 않는 글자(Tr 3)로 기록해 찾기, 선택, 복사가 되게 한다
//
// page 는 0부터 시작한다.
import { t } from '../common/i18n.js';
import { PDFDocument, PDFHexString, PDFOperator, PDFNumber, rgb, pushGraphicsState, popGraphicsState, setTextRenderingMode, TextRenderingMode } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

export const MEMO_ICON = 20; // 메모 아이콘 한 변(포인트)
export const TEXT_LINE_HEIGHT = 1.3;

function addAnnot(doc, page, dict) {
  const ref = doc.context.register(doc.context.obj(dict));
  page.node.addAnnot(ref);
  return ref;
}

// 형광펜 색(RGB 0~1). 화면의 겹침 층(CSS)도 같은 값에서 만든다(cssColor).
export const HL_COLORS = {
  yellow: [1, 1, 0],
  green: [0.4, 0.9, 0.3],
  sky: [0.35, 0.75, 1],
};
export const UNDERLINE_COLOR = [0.85, 0.1, 0.1];
// 밑줄 색(기본 빨강). 저장된 항목에 color 가 없으면 빨강.
export const UL_COLORS = {
  red: UNDERLINE_COLOR,
  blue: [0.1, 0.3, 0.9],
  black: [0, 0, 0],
};
export const cssColor = ([r, g, b]) => `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
const num = (v) => Math.round(v * 1000) / 1000;

function addHighlight(doc, page, [ax, ay, bx, by], colorName = 'yellow') {
  const c = HL_COLORS[colorName] || HL_COLORS.yellow;
  const x1 = Math.min(ax, bx), x2 = Math.max(ax, bx), y1 = Math.min(ay, by), y2 = Math.max(ay, by);
  const gs = doc.context.obj({ Type: 'ExtGState', ca: 0.4, CA: 0.4, BM: 'Multiply' });
  const ap = doc.context.stream(`/GS0 gs ${c.map(num).join(' ')} rg ${x1} ${y1} ${x2 - x1} ${y2 - y1} re f`, {
    Type: 'XObject', Subtype: 'Form', BBox: [x1, y1, x2, y2], Resources: { ExtGState: { GS0: gs } },
  });
  addAnnot(doc, page, {
    Type: 'Annot', Subtype: 'Highlight', Rect: [x1, y1, x2, y2],
    QuadPoints: [x1, y2, x2, y2, x1, y1, x2, y1], C: c, CA: 0.4, F: 4,
    AP: { N: doc.context.register(ap) },
  });
}

function addUnderline(doc, page, [ax, ay, bx, by], colorName = 'red') {
  const x1 = Math.min(ax, bx), x2 = Math.max(ax, bx), y1 = Math.min(ay, by), y2 = Math.max(ay, by);
  const c = UL_COLORS[colorName] || UNDERLINE_COLOR;
  const ly = y1 + 1; // 사각형 아래 가장자리 바로 위
  const ap = doc.context.stream(`${c.map(num).join(' ')} RG 1 w ${x1} ${ly} m ${x2} ${ly} l S`, {
    Type: 'XObject', Subtype: 'Form', BBox: [x1, y1, x2, y2],
  });
  addAnnot(doc, page, {
    Type: 'Annot', Subtype: 'Underline', Rect: [x1, y1, x2, y2],
    QuadPoints: [x1, y2, x2, y2, x1, y1, x2, y1], C: c, F: 4,
    AP: { N: doc.context.register(ap) },
  });
}

function addMemo(doc, page, x, yTop, text) {
  const s = MEMO_ICON;
  const x1 = x, x2 = x + s, y2 = yTop, y1 = yTop - s;
  const ap = doc.context.stream(
    `1 0.9 0.2 rg 0 0 0 RG 1 w ${x1 + 0.5} ${y1 + 0.5} ${s - 1} ${s - 1} re B ` +
      `${x1 + 4} ${y1 + 13} m ${x2 - 4} ${y1 + 13} l S ${x1 + 4} ${y1 + 9} m ${x2 - 4} ${y1 + 9} l S ${x1 + 4} ${y1 + 5} m ${x2 - 9} ${y1 + 5} l S`,
    { Type: 'XObject', Subtype: 'Form', BBox: [x1, y1, x2, y2] },
  );
  addAnnot(doc, page, {
    Type: 'Annot', Subtype: 'Text', Rect: [x1, y1, x2, y2], Contents: PDFHexString.fromText(text),
    Name: 'Note', C: [1, 0.9, 0.2], F: 28, Open: false, AP: { N: doc.context.register(ap) },
  });
}

// 반환: 저장한 PDF 바이트
// subset 기본값 false: pdf-lib 의 글꼴 서브셋(subset:true)은 나눔고딕에서 일부 글자 모양을 빠뜨린다
// (2026-12-09 렌더링 캡처로 확인. 글자 추출은 정상이어서 추출 시험만으로는 걸러지지 않는다). 시험용 음성 대조에서만 true 로 쓴다.
export async function applyEdits(pdfBytes, items, { fontBytes, subset = false }) {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
  doc.registerFontkit(fontkit);
  const pages = doc.getPages();
  let font = null;
  for (const it of items) {
    const page = pages[it.page];
    if (!page) throw new Error(t('없는 페이지입니다: {n}', { n: it.page + 1 }));
    if (it.type === 'text') {
      if (!font) font = await doc.embedFont(fontBytes, { subset });
      const lines = String(it.text).split('\n');
      const asc = font.heightAtSize(it.size, { descender: false });
      lines.forEach((line, i) => {
        if (!line) return;
        page.drawText(line, { x: it.x, y: it.yTop - asc - i * it.size * TEXT_LINE_HEIGHT, size: it.size, font, color: rgb(0, 0, 0) });
      });
    } else if (it.type === 'highlight') {
      addHighlight(doc, page, it.rect, it.color);
    } else if (it.type === 'underline') {
      addUnderline(doc, page, it.rect, it.color);
    } else if (it.type === 'memo') {
      addMemo(doc, page, it.x, it.yTop, it.text);
    } else if (it.type === 'signature') {
      const img = await doc.embedPng(it.png);
      page.drawImage(img, { x: it.x, y: it.yTop - it.height, width: it.width, height: it.height });
    } else if (it.type === 'replace') {
      if (!font) font = await doc.embedFont(fontBytes, { subset });
      const [ax, ay, bx, by] = it.cover;
      page.drawRectangle({ x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay), color: rgb(1, 1, 1) });
      const line = String(it.text).replace(/[\r\n]+/g, ' ');
      if (line) page.drawText(line, { x: it.x, y: it.y, size: it.size, font, color: rgb(0, 0, 0) });
    } else if (it.type === 'image') {
      const img = it.format === 'jpg' ? await doc.embedJpg(it.bytes) : await doc.embedPng(it.bytes);
      page.drawImage(img, { x: it.x, y: it.yTop - it.height, width: it.width, height: it.height });
    } else if (it.type === 'ocrtext') {
      if (!font) font = await doc.embedFont(fontBytes, { subset });
      for (const w of it.words || []) {
        const text = String(w.text || '').replace(/[\r\n]+/g, ' ');
        if (!text.trim() || !(w.size > 0)) continue;
        const natural = font.widthOfTextAtSize(text, w.size);
        const hs = natural > 0 && w.width > 0 ? Math.max(10, Math.min(400, (100 * w.width) / natural)) : 100;
        page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible), PDFOperator.of('Tz', [PDFNumber.of(num(hs))]));
        page.drawText(text, { x: w.x, y: w.y, size: w.size, font });
        page.pushOperators(popGraphicsState());
      }
    } else {
      throw new Error(t('알 수 없는 편집 항목: {type}', { type: it.type }));
    }
  }
  return await doc.save();
}
