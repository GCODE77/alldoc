// 34B PDF 편집 보강의 계산 부분(DOM, pdf.js, tesseract 에 의존하지 않아 Node 시험 가능).
// 글 고치기(글 조각 -> 덮고 새 글 항목), 그림 형식 판별과 크기 맞춤, 글자 인식 결과 -> 보이지 않는 글자 단어 목록.

// pdf.js getTextContent().items -> 고칠 수 있는 글 조각. 회전, 기울임이 없는 가로 글만 고른다.
// 좌표는 PDF 사용자 공간(포인트). y 는 기준선, cover 는 덮을 사각형 [x1,y1,x2,y2].
export function editableRuns(items) {
  const out = [];
  (items || []).forEach((it, idx) => {
    if (!it || typeof it.str !== 'string' || !it.transform) return;
    if (!it.str.trim()) return;
    const [a, b, c, d, e, f] = it.transform;
    if (Math.abs(b) > 1e-3 || Math.abs(c) > 1e-3 || !(a > 0) || !(d > 0)) return;
    const size = Math.abs(d) || Math.abs(it.height) || 10;
    const width = Math.abs(it.width) || size * it.str.length * 0.5;
    const desc = size * 0.25;
    const pad = Math.max(0.5, size * 0.06);
    out.push({ idx, str: it.str, x: e, y: f, size, width, cover: [e - pad, f - desc - pad, e + width + pad, f + size * 0.95 + pad] });
  });
  return out;
}

// 글 조각과 새 글 -> 저장 항목(save.js 의 'replace')
export function replaceItem(page, run, text) {
  return { type: 'replace', page, cover: run.cover.slice(), x: run.x, y: run.y, size: Math.round(run.size * 100) / 100, text: String(text).replace(/[\r\n]+/g, ' '), orig: run.str };
}

// 그림 형식 판별(머리 바이트). 'png' | 'jpg' | 'webp' | 'gif' | 'bmp' | null
export function sniffImage(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'bmp';
  return null;
}
export const IMAGE_ACCEPT = '.jpg,.jpeg,.png,.webp,.gif,.bmp,image/jpeg,image/png,image/webp,image/gif,image/bmp';
export const MAX_IMAGE_BYTES = 30 * 1024 * 1024;

// 그림 픽셀 크기 -> 쪽 위 크기(포인트). 1px = 0.75pt 로 보되 쪽 너비, 높이의 60% 를 넘지 않게 줄인다.
export function fitImage(wPx, hPx, pageW, pageH, maxRatio = 0.6) {
  let w = Math.max(1, wPx) * 0.75;
  let h = Math.max(1, hPx) * 0.75;
  const k = Math.min(1, (pageW * maxRatio) / w, (pageH * maxRatio) / h);
  w *= k;
  h *= k;
  return { width: Math.round(w * 100) / 100, height: Math.round(h * 100) / 100 };
}

// tesseract.js 결과(blocks -> paragraphs -> lines -> words, bbox 는 그림 픽셀) -> 쪽 좌표 단어 목록과 줄 글.
// scale: 그림 1px 이 몇 포인트의 몇 배인지(그림 px = 포인트 * scale). view: 쪽 [x0,y0,x1,y1].
export function ocrWords(blocks, { scale, view, minConfidence = 30 }) {
  const words = [];
  const lines = [];
  for (const bl of blocks || []) {
    for (const pa of bl.paragraphs || []) {
      for (const ln of pa.lines || []) {
        const lineWords = [];
        const lh = ln.bbox ? (ln.bbox.y1 - ln.bbox.y0) / scale : 0;
        for (const w of ln.words || []) {
          const text = String(w.text || '').trim();
          if (!text || !w.bbox) continue;
          if (typeof w.confidence === 'number' && w.confidence < minConfidence) continue;
          const x = w.bbox.x0 / scale + view[0];
          const top = view[3] - w.bbox.y0 / scale;
          const bottom = view[3] - w.bbox.y1 / scale;
          const h = Math.max(top - bottom, lh * 0.7, 1);
          const size = Math.round(h * 0.9 * 100) / 100;
          words.push({ text, x: Math.round(x * 100) / 100, y: Math.round((bottom + h * 0.15) * 100) / 100, size, width: Math.round(((w.bbox.x1 - w.bbox.x0) / scale) * 100) / 100 });
          lineWords.push(text);
        }
        if (lineWords.length) lines.push(lineWords.join(' '));
      }
    }
  }
  return { words, text: lines.join('\n') };
}

// 글자 인식 단어 -> pdf.js 글 조각과 같은 모양(변환기가 함께 쓰도록)
export function wordsAsTextItems(words) {
  return (words || []).map((w) => ({ str: w.text, transform: [w.size, 0, 0, w.size, w.x, w.y], width: w.width, height: w.size, hasEOL: false }));
}
