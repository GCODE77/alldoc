// PDF 편집 항목을 pdf-lib 로 PDF 에 기록한다. DOM 에 의존하지 않아 Node 시험에서도 쓴다.
// 좌표는 모두 PDF 사용자 공간(포인트, 원점 왼쪽 아래)이며, y 는 항목의 "위쪽 가장자리"다.
//
// 편집 항목 모델
//   { type:'text',      page, x, yTop, size, text }                   글자 (페이지 내용으로 기록, 나눔고딕 임베딩)
//   { type:'highlight', page, rect:[x1,y1,x2,y2], color? }            형광펜 (Highlight 주석 + 외형 스트림). color: 'yellow'(기본) | 'green' | 'sky'
//   { type:'underline', page, rect:[x1,y1,x2,y2], color? }            밑줄(color: red|blue|black) (Underline 주석 + 외형 스트림, 사각형 아래 가장자리에 선)
//   { type:'memo',      page, x, yTop, text }                         메모 (Text 주석 + 외형 스트림, 내용은 UTF-16)
//   { type:'signature', page, x, yTop, width, height, png:Uint8Array }  손글씨 서명 (PNG 이미지 삽입)
//   { type:'replace',   page, cover:[x1,y1,x2,y2], x, y, size, text, orig }   글 고치기: 35C 부터 옛 글(orig)을 내용 흐름에서 지우고(textremove.js),
//                       지울 수 없을 때만 흰 사각형으로 덮는다. 새 글은 기준선(y)에 그린다. 어느 방식이었는지는 opts.report 에 쌓인다
//   { type:'image',     page, x, yTop, width, height, bytes, format }   34B 그림 넣기. format: 'png' | 'jpg'
//                       35C 회전된 쪽: matrix:[a,b,c,d,e,f] 가 있으면 그림 단위 사각형을 그 행렬로 그린다(edit34.imageMatrix)
//   { type:'ocrtext',   page, words:[{text, x, y, size, width, rot?}] }  34B 글자 인식 결과를 보이지 않는 글자(Tr 3)로 기록. rot 는 회전된 쪽에서 글 방향(도, 반시계)
//
// 36C 회전된 쪽: text, memo, signature, highlight, underline 항목에 rot(쪽 회전 0|90|180|270)이 있으면
//   (x, yTop) 은 "화면에서 왼쪽 위"에 해당하는 사용자 공간 점이고, 글과 서명, 메모 아이콘은 화면에서 똑바로 보이게 돌려 그린다.
//   형광펜, 밑줄의 rect 는 사용자 공간 사각형 그대로이며 rot 는 QuadPoints 순서와 밑줄을 그을 가장자리(화면 아래)를 정한다.
//   replace 의 rot 는 글 방향(edit34.editableRuns 의 run.rot)이다.
//   38C: replace 에 mat(글 행렬 [a,b,c,d], edit34 의 run.mat)이 있으면 기울어진 글로 보고 그 행렬 그대로 새 글을 쓴다.
//
// page 는 0부터 시작한다.
import { t } from '../common/i18n.js';
import { PDFDocument, PDFHexString, PDFOperator, PDFNumber, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject, degrees, setTextRenderingMode, TextRenderingMode, beginText, endText, setFontAndSize, setTextMatrix, showText, setFillingColor } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { removeRun } from './textremove.js';
import { dirs, normRot, textFrame, REPLACE_LINE_HEIGHT } from './edit34.js';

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

// 사각형 네 모서리를 화면 기준 왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래 순서로(QuadPoints 순서)
export function visualCorners([x1, y1, x2, y2], rot = 0) {
  const { r, dn } = dirs(rot);
  const cs = [[x1, y1], [x2, y1], [x1, y2], [x2, y2]];
  const u = (p) => p[0] * r[0] + p[1] * r[1];
  const v = (p) => -(p[0] * dn[0] + p[1] * dn[1]);
  const pick = (su, sv) => cs.reduce((best, p) => (su * u(p) + sv * v(p) > su * u(best) + sv * v(best) ? p : best));
  return { ul: pick(-1, 1), ur: pick(1, 1), ll: pick(-1, -1), lr: pick(1, -1), up: [-dn[0], -dn[1]] };
}
const quad = (rect, rot) => {
  const q = visualCorners(rect, rot);
  return [...q.ul, ...q.ur, ...q.ll, ...q.lr];
};

function addHighlight(doc, page, [ax, ay, bx, by], colorName = 'yellow', rot = 0) {
  const c = HL_COLORS[colorName] || HL_COLORS.yellow;
  const x1 = Math.min(ax, bx), x2 = Math.max(ax, bx), y1 = Math.min(ay, by), y2 = Math.max(ay, by);
  const gs = doc.context.obj({ Type: 'ExtGState', ca: 0.4, CA: 0.4, BM: 'Multiply' });
  const ap = doc.context.stream(`/GS0 gs ${c.map(num).join(' ')} rg ${x1} ${y1} ${x2 - x1} ${y2 - y1} re f`, {
    Type: 'XObject', Subtype: 'Form', BBox: [x1, y1, x2, y2], Resources: { ExtGState: { GS0: gs } },
  });
  addAnnot(doc, page, {
    Type: 'Annot', Subtype: 'Highlight', Rect: [x1, y1, x2, y2],
    QuadPoints: normRot(rot) ? quad([x1, y1, x2, y2], rot) : [x1, y2, x2, y2, x1, y1, x2, y1], C: c, CA: 0.4, F: 4,
    AP: { N: doc.context.register(ap) },
  });
}

function addUnderline(doc, page, [ax, ay, bx, by], colorName = 'red', rot = 0) {
  const x1 = Math.min(ax, bx), x2 = Math.max(ax, bx), y1 = Math.min(ay, by), y2 = Math.max(ay, by);
  const c = UL_COLORS[colorName] || UNDERLINE_COLOR;
  let line;
  if (normRot(rot)) {
    // 36C 회전된 쪽: 화면 아래 가장자리(사용자 공간에서는 다른 변)에서 화면 위쪽으로 1 안쪽
    const q = visualCorners([x1, y1, x2, y2], rot);
    line = `${num(q.ll[0] + q.up[0])} ${num(q.ll[1] + q.up[1])} m ${num(q.lr[0] + q.up[0])} ${num(q.lr[1] + q.up[1])} l`;
  } else {
    const ly = y1 + 1; // 사각형 아래 가장자리 바로 위
    line = `${x1} ${ly} m ${x2} ${ly} l`;
  }
  const ap = doc.context.stream(`${c.map(num).join(' ')} RG 1 w ${line} S`, {
    Type: 'XObject', Subtype: 'Form', BBox: [x1, y1, x2, y2],
  });
  addAnnot(doc, page, {
    Type: 'Annot', Subtype: 'Underline', Rect: [x1, y1, x2, y2],
    QuadPoints: normRot(rot) ? quad([x1, y1, x2, y2], rot) : [x1, y2, x2, y2, x1, y1, x2, y1], C: c, F: 4,
    AP: { N: doc.context.register(ap) },
  });
}

// 36C 회전된 쪽 메모: 아이콘을 지역 좌표(0..s)로 그리고 외형 흐름의 Matrix 로 돌려 화면에서 똑바로 보이게 한다.
// Rect 는 화면 왼쪽 위가 (x, yTop) 인 한 변 s 사각형을 사용자 공간으로 옮긴 것.
export function memoRect(x, yTop, rot = 0) {
  const s = MEMO_ICON;
  const { r, dn } = dirs(rot);
  const xs = [x, x + s * r[0], x + s * dn[0], x + s * (r[0] + dn[0])];
  const ys = [yTop, yTop + s * r[1], yTop + s * dn[1], yTop + s * (r[1] + dn[1])];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
function memoIcon(x1, y1, x2) {
  return `1 0.9 0.2 rg 0 0 0 RG 1 w ${x1 + 0.5} ${y1 + 0.5} ${MEMO_ICON - 1} ${MEMO_ICON - 1} re B ` +
    `${x1 + 4} ${y1 + 13} m ${x2 - 4} ${y1 + 13} l S ${x1 + 4} ${y1 + 9} m ${x2 - 4} ${y1 + 9} l S ${x1 + 4} ${y1 + 5} m ${x2 - 9} ${y1 + 5} l S`;
}

function addMemo(doc, page, x, yTop, text, rot = 0) {
  const s = MEMO_ICON;
  if (normRot(rot)) {
    const { r } = dirs(rot);
    const ap = doc.context.stream(memoIcon(0, 0, s), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, s, s], Matrix: [r[0], r[1], -r[1], r[0], 0, 0] });
    addAnnot(doc, page, {
      Type: 'Annot', Subtype: 'Text', Rect: memoRect(x, yTop, rot), Contents: PDFHexString.fromText(text),
      Name: 'Note', C: [1, 0.9, 0.2], F: 28, Open: false, AP: { N: doc.context.register(ap) },
    });
    return;
  }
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
export async function applyEdits(pdfBytes, items, { fontBytes, subset = false, report = null }) {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
  doc.registerFontkit(fontkit);
  const pages = doc.getPages();
  let font = null;
  // 35C: 글을 그리기 전에 원래 내용 흐름에서 고친 글을 먼저 지운다(새로 그린 흐름과 섞이지 않게)
  const removed = new Set();
  for (const it of items) {
    if (it.type !== 'replace' || !pages[it.page]) continue;
    let r = { removed: false, why: 'mode' };
    if (it.mode !== 'cover' && it.orig) {
      try { r = removeRun(doc, it.page, { str: it.orig, x: it.x, y: it.y, size: it.size, rot: normRot(it.rot), mat: it.mat }); } catch { r = { removed: false, why: 'error' }; }
    }
    if (r.removed) removed.add(it);
    if (report) report.push({ page: it.page, orig: it.orig, method: r.removed ? 'removed' : 'covered', why: r.why || '' });
  }
  for (const it of items) {
    const page = pages[it.page];
    if (!page) throw new Error(t('없는 페이지입니다: {n}', { n: it.page + 1 }));
    if (it.type === 'text') {
      if (!font) font = await doc.embedFont(fontBytes, { subset });
      const lines = String(it.text).split('\n');
      const asc = font.heightAtSize(it.size, { descender: false });
      const rot = normRot(it.rot);
      const { dn } = dirs(rot);
      lines.forEach((line, i) => {
        if (!line) return;
        if (!rot) page.drawText(line, { x: it.x, y: it.yTop - asc - i * it.size * TEXT_LINE_HEIGHT, size: it.size, font, color: rgb(0, 0, 0) });
        else {
          // 36C: 화면 아래 방향으로 기준선만큼 내려가 쪽 회전만큼 돌려 그린다(화면에서 똑바로)
          const k = asc + i * it.size * TEXT_LINE_HEIGHT;
          page.drawText(line, { x: it.x + k * dn[0], y: it.yTop + k * dn[1], size: it.size, font, color: rgb(0, 0, 0), rotate: degrees(rot) });
        }
      });
    } else if (it.type === 'highlight') {
      addHighlight(doc, page, it.rect, it.color, it.rot);
    } else if (it.type === 'underline') {
      addUnderline(doc, page, it.rect, it.color, it.rot);
    } else if (it.type === 'memo') {
      addMemo(doc, page, it.x, it.yTop, it.text, it.rot);
    } else if (it.type === 'signature') {
      const img = await doc.embedPng(it.png);
      if (normRot(it.rot)) {
        // 36C: 화면에서 똑바른 서명 사각형 -> 그림 단위 사각형 행렬(왼쪽 아래 원점, 가로 r*w, 세로 위쪽*h)
        const { r, dn } = dirs(it.rot);
        const ox = it.x + it.height * dn[0], oy = it.yTop + it.height * dn[1];
        const m = [r[0] * it.width, r[1] * it.width, -dn[0] * it.height, -dn[1] * it.height, ox, oy];
        const name = page.node.newXObject('Image', img.ref);
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m.map(num)), drawObject(name), popGraphicsState());
      } else page.drawImage(img, { x: it.x, y: it.yTop - it.height, width: it.width, height: it.height });
    } else if (it.type === 'replace') {
      if (!font) font = await doc.embedFont(fontBytes, { subset });
      const [ax, ay, bx, by] = it.cover;
      if (Array.isArray(it.mat) && it.mat.length === 4 && it.mat.every(Number.isFinite)) {
        // 38C 기울어진, 비스듬한 글: 옛 글 행렬 그대로(글자 크기 1, Tm = [a b c d x y]) 새 글을 쓴다.
        // 덮을 때는 경계 사각형 대신 글 틀 안의 평행사변형만 흰색으로 칠한다(이웃 글을 덜 가리게).
        // 39C: 거울 행렬(행렬식 음수)도 같은 길로 쓴다. 여러 줄이면 줄마다 글자 아래 방향(-V)으로 REPLACE_LINE_HEIGHT 줄 간격만큼 내린다.
        const fr = textFrame([...it.mat, it.x, it.y], { mirror: true });
        if (fr) {
          if (!removed.has(it)) {
            const pad = Math.max(0.5, fr.size * 0.06);
            page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...[fr.U[0], fr.U[1], fr.V[0], fr.V[1], it.x, it.y].map(num)), setFillingColor(rgb(1, 1, 1)),
              PDFOperator.of('re', [-pad, -fr.size * 0.25 - pad, it.width + 2 * pad, fr.size * 1.2 + 2 * pad].map((v) => PDFNumber.of(num(v)))), PDFOperator.of('f'), popGraphicsState());
          }
          const lines = String(it.text).split(/\r\n?|\n/);
          if (lines.some((x) => x)) {
            const key = page.node.newFontDictionary(font.name, font.ref);
            const [, , c, d] = it.mat;
            lines.forEach((line, i) => {
              if (!line) return;
              const k = i * REPLACE_LINE_HEIGHT;
              page.pushOperators(pushGraphicsState(), beginText(), setFillingColor(rgb(0, 0, 0)), setFontAndSize(key, 1),
                setTextMatrix(...[...it.mat, it.x - k * c, it.y - k * d].map(num)), showText(font.encodeText(line)), endText(), popGraphicsState());
            });
          }
          continue;
        }
      }
      if (!removed.has(it)) page.drawRectangle({ x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay), color: rgb(1, 1, 1) });
      // 40B: 여러 줄이면 줄마다 글자 아래 방향으로 REPLACE_LINE_HEIGHT 줄 간격만큼 내린다
      const rot = normRot(it.rot);
      const { dn } = dirs(rot);
      String(it.text).split(/\r\n?|\n/).forEach((line, i) => {
        if (!line) return;
        const k = i * it.size * REPLACE_LINE_HEIGHT;
        page.drawText(line, { x: it.x + k * dn[0], y: it.y + k * dn[1], size: it.size, font, color: rgb(0, 0, 0), ...(rot ? { rotate: degrees(rot) } : {}) });
      });
    } else if (it.type === 'image') {
      const img = it.format === 'jpg' ? await doc.embedJpg(it.bytes) : await doc.embedPng(it.bytes);
      if (Array.isArray(it.matrix) && it.matrix.length === 6) {
        const name = page.node.newXObject('Image', img.ref);
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...it.matrix.map(num)), drawObject(name), popGraphicsState());
      } else page.drawImage(img, { x: it.x, y: it.yTop - it.height, width: it.width, height: it.height });
    } else if (it.type === 'ocrtext') {
      if (!font) font = await doc.embedFont(fontBytes, { subset });
      for (const w of it.words || []) {
        const text = String(w.text || '').replace(/[\r\n]+/g, ' ');
        if (!text.trim() || !(w.size > 0)) continue;
        const natural = font.widthOfTextAtSize(text, w.size);
        const hs = natural > 0 && w.width > 0 ? Math.max(10, Math.min(400, (100 * w.width) / natural)) : 100;
        page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible), PDFOperator.of('Tz', [PDFNumber.of(num(hs))]));
        page.drawText(text, { x: w.x, y: w.y, size: w.size, font, rotate: degrees(w.rot || 0) });
        page.pushOperators(popGraphicsState());
      }
    } else {
      throw new Error(t('알 수 없는 편집 항목: {type}', { type: it.type }));
    }
  }
  return await doc.save();
}
