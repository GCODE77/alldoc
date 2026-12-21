// 34B PDF 편집 보강의 계산 부분(DOM, pdf.js, tesseract 에 의존하지 않아 Node 시험 가능).
// 글 고치기(글 조각 -> 덮고 새 글 항목), 그림 형식 판별과 크기 맞춤, 글자 인식 결과 -> 보이지 않는 글자 단어 목록.

// pdf.js getTextContent().items -> 고칠 수 있는 글 조각. 기울임이 없고 화면에서 똑바로 보이는 글만 고른다.
// 좌표는 PDF 사용자 공간(포인트). x, y 는 글 시작 기준점, cover 는 덮을 사각형 [x1,y1,x2,y2](작은 값, 큰 값 순서).
// 36C: rot(쪽 회전)을 주면 글 방향이 쪽 회전과 같은 글(회전된 쪽에서 똑바로 보이는 글)을 고르고 run.rot 에 그 방향을 담는다.
// 37C: sideways 를 켜면 쪽 회전과 90, 270 도 어긋난 글(화면에서 옆으로 누운 글)도 고른다. 뒤집힌 글(180 도)은 그대로 제외.
// 38C: any 를 켜면 뒤집힌 글(180 도, run.flipped)과 기울어진, 비스듬한 글(run.mat = 글 행렬 [a,b,c,d])도 고른다.
// 39C: mirror 를 켜면(any 와 함께) 거울 행렬 글(행렬식 음수)도 고르고 run.mirror 를 붙인다.
// 기울어진, 거울 글(run.mat)에는 화면에 기울기대로 그릴 글 틀 run.quad 를 담는다.
export function editableRuns(items, { rot = 0, sideways = false, any = false, mirror = false } = {}) {
  const want = normRot(rot);
  const out = [];
  (items || []).forEach((it, idx) => {
    if (!it || typeof it.str !== 'string' || !it.transform) return;
    if (!it.str.trim()) return;
    const [a, b, c, d, e, f] = it.transform;
    const ang = axisAngle(a, b, c, d);
    if (ang == null) {
      if (!any) return;
      const fr = textFrame(it.transform, { mirror });
      if (!fr) return;
      const size = fr.size;
      const width = Math.abs(it.width) || fr.sx * it.str.length * 0.5;
      const desc = size * 0.25;
      const pad = Math.max(0.5, size * 0.06);
      const box = [-pad, -desc - pad, width + pad, size * 0.95 + pad];
      const run = { idx, str: it.str, x: e, y: f, size, width, mat: [a, b, c, d], cover: frameRect(it.transform, ...box, { mirror }), quad: frameQuad(it.transform, ...box, { mirror }) };
      if (fr.mirror) run.mirror = true;
      out.push(run);
      return;
    }
    const diff = (ang - want + 360) % 360;
    if (diff !== 0 && !(sideways && diff % 180 === 90) && !(any && diff === 180)) return;
    const size = Math.hypot(c, d) || Math.abs(it.height) || 10;
    const width = Math.abs(it.width) || size * it.str.length * 0.5;
    const desc = size * 0.25;
    const pad = Math.max(0.5, size * 0.06);
    const run = { idx, str: it.str, x: e, y: f, size, width, cover: localRect(ang, e, f, -pad, -desc - pad, width + pad, size * 0.95 + pad) };
    if (ang) run.rot = ang;
    if (diff % 180) run.sideways = true;
    else if (diff) run.flipped = true;
    out.push(run);
  });
  return out;
}

// 글 행렬 [a b c d] 가 0, 90, 180, 270 도 회전(뒤집기 없음, 기울임 없음)이면 그 각도, 아니면 null
export function axisAngle(a, b, c, d) {
  const s = Math.hypot(a, b);
  if (!(s > 0) || Math.abs(Math.hypot(c, d) - s) > s * 0.02) return null;
  const tol = s * 1e-3;
  if (Math.abs(b) < tol && Math.abs(c) < tol) return a > 0 && d > 0 ? 0 : a < 0 && d < 0 ? 180 : null;
  if (Math.abs(a) < tol && Math.abs(d) < tol) return b > 0 && c < 0 ? 90 : b < 0 && c > 0 ? 270 : null;
  return null;
}
// 회전 각도의 방향 단위 벡터: r 은 글 진행(화면 오른쪽), dn 은 화면 아래쪽(사용자 공간)
export function dirs(rot) {
  const r = (normRot(rot) * Math.PI) / 180;
  const c = Math.round(Math.cos(r)), s = Math.round(Math.sin(r));
  return { r: [c, s], dn: [s, -c] };
}
// 글 방향 ang 의 지역 사각형(u 는 글 진행, v 는 위쪽)을 (ox, oy) 에서 사용자 공간 사각형으로
export function localRect(ang, ox, oy, u1, v1, u2, v2) {
  const { r, dn } = dirs(ang);
  const up = [-dn[0], -dn[1]];
  const xs = [], ys = [];
  for (const u of [u1, u2]) for (const v of [v1, v2]) { xs.push(ox + u * r[0] + v * up[0]); ys.push(oy + u * r[1] + v * up[1]); }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
// 사용자 공간 사각형 -> 화면(표시) 사각형 {X, Y, w, h}(1배율)
export function displayRect(view, rot, [ax, ay, bx, by]) {
  const p = toDisplay(view, rot, ax, ay), q = toDisplay(view, rot, bx, by);
  return { X: Math.min(p.X, q.X), Y: Math.min(p.Y, q.Y), w: Math.abs(q.X - p.X), h: Math.abs(q.Y - p.Y) };
}

// 글 조각과 새 글 -> 저장 항목(save.js 의 'replace'). 36C: 회전된 글이면 rot 를 함께 넘긴다.
// 39C: 기울어진, 거울 글(run.mat)은 여러 줄을 그대로 둔다(저장과 미리 보기 모두 줄마다 글자 아래 방향으로 내려 쓴다).
// 다른 글은 저장처럼 줄바꿈을 공백으로 바꾼다.
export const REPLACE_LINE_HEIGHT = 1.3;
export function replaceText(run, text) {
  const s = String(text == null ? '' : text);
  return run && run.mat ? s.replace(/\r\n?/g, '\n') : s.replace(/[\r\n]+/g, ' ');
}
export function replaceItem(page, run, text) {
  const it = { type: 'replace', page, cover: run.cover.slice(), x: run.x, y: run.y, width: run.width, size: Math.round(run.size * 100) / 100, text: replaceText(run, text), orig: run.str };
  if (run.rot) it.rot = run.rot;
  if (run.mat) it.mat = run.mat.slice();
  return it;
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

// 35C 회전된 쪽 좌표. 화면(표시) 좌표는 1배율 포인트, 원점 왼쪽 위, y 아래로. view: 쪽 [x0,y0,x1,y1], rot: 0|90|180|270(시계 방향).
// pdf.js PageViewport 와 같은 변환이다(시험에서 대조).
export function normRot(rot) {
  return ((Math.round((rot || 0) / 90) * 90) % 360 + 360) % 360;
}
export function displaySize(view, rot) {
  const w = view[2] - view[0], h = view[3] - view[1];
  return normRot(rot) % 180 ? { width: h, height: w } : { width: w, height: h };
}
export function toDisplay(view, rot, x, y) {
  const [x0, y0, x1, y1] = view;
  switch (normRot(rot)) {
    case 90: return { X: y - y0, Y: x - x0 };
    case 180: return { X: x1 - x, Y: y - y0 };
    case 270: return { X: y1 - y, Y: x1 - x };
    default: return { X: x - x0, Y: y1 - y };
  }
}
export function fromDisplay(view, rot, X, Y) {
  const [x0, y0, x1, y1] = view;
  switch (normRot(rot)) {
    case 90: return { x: x0 + Y, y: y0 + X };
    case 180: return { x: x1 - X, y: y0 + Y };
    case 270: return { x: x1 - Y, y: y1 - X };
    default: return { x: x0 + X, y: y1 - Y };
  }
}
// 화면에서 똑바로 보이는 그림 사각형(표시 좌표 X, Y 왼쪽 위, w, h) -> 그림 단위 사각형을 사용자 공간으로 보내는 cm 행렬
export function imageMatrix(view, rot, { X, Y, w, h }) {
  const p0 = fromDisplay(view, rot, X, Y + h); // 그림 왼쪽 아래
  const p1 = fromDisplay(view, rot, X + w, Y + h); // 오른쪽 아래
  const p2 = fromDisplay(view, rot, X, Y); // 왼쪽 위
  return [p1.x - p0.x, p1.y - p0.y, p2.x - p0.x, p2.y - p0.y, p0.x, p0.y];
}

// tesseract.js 결과(blocks -> paragraphs -> lines -> words, bbox 는 그림 픽셀) -> 쪽 좌표 단어 목록과 줄 글.
// scale: 그림 1px 이 몇 포인트의 몇 배인지(그림 px = 포인트 * scale). view: 쪽 [x0,y0,x1,y1].
// rotate: 쪽 회전(35C). 회전된 쪽은 화면 방향(회전 적용)으로 그린 그림을 인식하고, 단어 기준점을 사용자 공간으로 바꾸며 rot(글 방향)을 붙인다.
export function ocrWords(blocks, { scale, view, rotate = 0, minConfidence = 30 }) {
  const rot = normRot(rotate);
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
          const X = w.bbox.x0 / scale;
          const top = w.bbox.y0 / scale;
          const bottom = w.bbox.y1 / scale;
          const h = Math.max(bottom - top, lh * 0.7, 1);
          const size = Math.round(h * 0.9 * 100) / 100;
          const p = fromDisplay(view, rot, X, bottom - h * 0.15);
          const word = { text, x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, size, width: Math.round(((w.bbox.x1 - w.bbox.x0) / scale) * 100) / 100 };
          if (rot) word.rot = rot;
          words.push(word);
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
  return (words || []).map((w) => {
    const r = ((w.rot || 0) * Math.PI) / 180;
    const c = Math.round(Math.cos(r)), s = Math.round(Math.sin(r));
    return { str: w.text, transform: [w.size * c, w.size * s, -w.size * s, w.size * c, w.x, w.y], width: w.width, height: w.size, hasEOL: false };
  });
}

// 37C: 글 방향 ang 이 쪽 회전 rot 에서 화면에 보이는 각도(CSS rotate 값, 시계 방향 도). 0 이면 똑바로.
export function screenAngle(ang, rot) {
  return (normRot(rot) - normRot(ang) + 360) % 360;
}

// 38C: 글 행렬 [a,b,c,d,...] 의 틀. U 는 글 진행 단위 벡터, V 는 글자 위쪽 단위 벡터(기울어지면 U 에 수직이 아님),
// sx 는 글 진행 배율(|a,b|), size 는 글자 크기(|c,d|). 납작하거나 뒤집힌(거울) 행렬이면 null.
// 39C: { mirror: true } 이면 거울 행렬(sin 음수)도 받아 mirror: true 를 붙인다.
export function textFrame(tr, { mirror = false } = {}) {
  if (!Array.isArray(tr) || tr.length < 4 || !tr.slice(0, 4).every(Number.isFinite)) return null;
  const [a, b, c, d] = tr;
  const sx = Math.hypot(a, b), size = Math.hypot(c, d);
  if (!(sx > 0) || !(size > 0)) return null;
  const cross = (a * d - b * c) / (sx * size); // 두 벡터 사이 sin. 0 이면 납작, 음수면 거울
  if (!(cross > 0.2) && !(mirror && cross < -0.2)) return null;
  const fr = { U: [a / sx, b / sx], V: [c / size, d / size], sx, size };
  if (cross < 0) fr.mirror = true;
  return fr;
}
// 38C: 글 지역 사각형(u 는 글 진행 길이, v 는 V 방향 길이)을 기준점 (tr[4], tr[5]) 에서 사용자 공간 경계 사각형으로
export function frameRect(tr, u1, v1, u2, v2, opts) {
  const fr = textFrame(tr, opts);
  if (!fr) return null;
  const xs = [], ys = [];
  for (const u of [u1, u2]) for (const v of [v1, v2]) { xs.push(tr[4] + u * fr.U[0] + v * fr.V[0]); ys.push(tr[5] + u * fr.U[1] + v * fr.V[1]); }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
// 38C: 사용자 공간 벡터 (vx, vy) 의 화면(표시) 방향 벡터(1배율, y 아래로)
export function displayVec(view, rot, vx, vy) {
  const o = toDisplay(view, rot, 0, 0), p = toDisplay(view, rot, vx, vy);
  return [p.X - o.X, p.Y - o.Y];
}
// 38C: 고친 글 미리 보기용 CSS 행렬. 글 기준점을 원점으로, 지역 x 는 글 진행(sx/size 배), 지역 y 는 글자 아래쪽.
// 반환 { X, Y, m:[a,b,c,d] } (X, Y 는 1배율 화면 좌표, m 은 단위 없는 행렬). 글자 크기 size 의 글을 원점 기준선에 놓으면 저장 결과와 겹친다.
export function previewMatrix(view, rot, it) {
  const tr = it.mat ? [...it.mat, it.x, it.y] : (() => {
    const { r } = dirs(it.rot || 0);
    return [r[0] * it.size, r[1] * it.size, -r[1] * it.size, r[0] * it.size, it.x, it.y];
  })();
  const fr = textFrame(tr, { mirror: true });
  if (!fr) return null;
  const k = fr.sx / fr.size;
  const u = displayVec(view, rot, fr.U[0] * k, fr.U[1] * k);
  const v = displayVec(view, rot, -fr.V[0], -fr.V[1]);
  const p = toDisplay(view, rot, it.x, it.y);
  return { X: p.X, Y: p.Y, m: [u[0], u[1], v[0], v[1]] };
}

// 39C: 글 지역 사각형의 실제 모양(평행사변형). o 는 (u1, v1) 모서리, u 는 글 진행 쪽 변, v 는 글자 위쪽 변(사용자 공간 벡터).
export function frameQuad(tr, u1, v1, u2, v2, opts) {
  const fr = textFrame(tr, opts);
  if (!fr) return null;
  return { o: [tr[4] + u1 * fr.U[0] + v1 * fr.V[0], tr[5] + u1 * fr.U[1] + v1 * fr.V[1]], u: [(u2 - u1) * fr.U[0], (u2 - u1) * fr.U[1]], v: [(v2 - v1) * fr.V[0], (v2 - v1) * fr.V[1]] };
}
// 39C: 점 (x, y) 가 글 틀 평행사변형 안에 있는지
export function inQuad(q, x, y) {
  if (!q) return false;
  const det = q.u[0] * q.v[1] - q.u[1] * q.v[0];
  if (!det) return false;
  const dx = x - q.o[0], dy = y - q.o[1];
  const s = (dx * q.v[1] - dy * q.v[0]) / det, r = (q.u[0] * dy - q.u[1] * dx) / det;
  return s >= 0 && s <= 1 && r >= 0 && r <= 1;
}
// 39C: 글 틀 평행사변형 -> 화면에 그릴 상자. 글의 왼쪽 위 모서리(X, Y, 1배율 표시 좌표)에 너비 w(글 진행), 높이 h(글자 아래쪽)인
// 상자를 놓고 transform-origin 0 0, transform: matrix(m) 로 돌리고 기울이면 실제 글 틀과 겹친다(m 의 두 열은 단위 벡터).
export function quadBox(view, rot, q) {
  if (!q) return null;
  const top = toDisplay(view, rot, q.o[0] + q.v[0], q.o[1] + q.v[1]);
  const ex = displayVec(view, rot, q.u[0], q.u[1]);
  const ey = displayVec(view, rot, -q.v[0], -q.v[1]);
  const w = Math.hypot(ex[0], ex[1]), h = Math.hypot(ey[0], ey[1]);
  if (!(w > 0) || !(h > 0)) return null;
  return { X: top.X, Y: top.Y, w, h, m: [ex[0] / w, ex[1] / w, ey[0] / h, ey[1] / h] };
}
