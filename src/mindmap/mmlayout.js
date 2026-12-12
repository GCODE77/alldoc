// 마인드맵 배치(왼쪽 루트, 가지는 오른쪽으로). DOM 이 없고 글 폭은 추정값으로 계산해서 숨은 탭에서도 같은 결과가 나온다.
import { t } from '../common/i18n.js';
export const FONT = 14;
export const LINE_H = 19;
export const PAD_X = 12;
export const PAD_Y = 8;
export const MAX_LINE_W = 240;
export const MAX_LINES = 5;
export const H_GAP = 58;
export const V_GAP = 12;
export const MARGIN = 28;
export const MIN_W = 56;

function charW(cp) {
  // 한글, 한자, 가나, 전각 기호는 한 글자 폭, 나머지는 약 0.58
  if ((cp >= 0x1100 && cp <= 0x11ff) || (cp >= 0x2e80 && cp <= 0xd7ff) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xffef) || cp >= 0x1f000) return FONT;
  if (cp === 32) return FONT * 0.35;
  return FONT * 0.58;
}

// 글을 줄로 나눈다. 줄바꿈 문자와 폭 한도(MAX_LINE_W)로 나누고 MAX_LINES 를 넘으면 마지막 줄 끝에 … 를 붙인다.
export function wrapText(text) {
  const out = [];
  let truncated = false;
  const paras = String(text || '').split('\n');
  for (const para of paras) {
    let cur = '';
    let w = 0;
    for (const ch of para) {
      const cw = charW(ch.codePointAt(0));
      if (w + cw > MAX_LINE_W && cur) {
        out.push(cur);
        cur = '';
        w = 0;
      }
      cur += ch;
      w += cw;
    }
    out.push(cur);
    if (out.length > MAX_LINES) break;
  }
  if (out.length > MAX_LINES) {
    out.length = MAX_LINES;
    truncated = true;
  }
  if (truncated) out[MAX_LINES - 1] = out[MAX_LINES - 1].replace(/.$/u, '') + '…';
  if (out.length === 1 && out[0] === '') out[0] = t('(빈 가지)');
  return out;
}
export function lineWidth(s) {
  let w = 0;
  for (const ch of s) w += charW(ch.codePointAt(0));
  return w;
}

export const INDICATOR_W = 16; // 메모/링크 표시가 차지하는 폭

// 한 가지의 글자 크기 배율(글자 크기 pt 가 있으면 그 크기, 없으면 기본)
export function scaleOf(n) {
  return n.size ? (n.size * 4) / 3 / FONT : 1;
}

// root: 공통 가지, isFolded(node): 접힘 여부, opts.dir: 'right'(기본) | 'left' | 'both'(양쪽).
// 결과 { nodes:[{node,idx,parent(idx),x,y,w,h,depth,lines,kids,folded,side('r'|'l'),fs,lh}], width, height, byNode, dir }
export function layoutTree(root, isFolded, opts = {}) {
  const dir = opts.dir === 'left' || opts.dir === 'both' ? opts.dir : 'right';
  if (dir === 'both' && root.children.length >= 2 && !(root.children.length > 0 && isFolded(root))) return layoutBoth(root, isFolded);
  const r = layoutRight(root, isFolded, null);
  if (dir === 'left') return mirror(r, 'left');
  return { ...r, dir: 'right' };
}

// 오른쪽으로만 펼치는 기본 배치. rootKids 가 있으면 루트의 자식을 그 목록으로 바꿔 계산한다(양쪽 배치용).
function layoutRight(root, isFolded, rootKids) {
  const list = [];
  const info = new Map();
  const kidsOf = (n) => (n === root && rootKids ? rootKids : n.children);
  // 1) 크기와 깊이
  const walk = (n, depth, parentIdx) => {
    const lines = wrapText(n.text);
    const f = scaleOf(n);
    const extra = (n.memo ? INDICATOR_W : 0) + (n.link ? INDICATOR_W : 0);
    const im = n.image && n.image.w > 0 && n.image.h > 0 ? n.image : null; // 29단계: 토픽 그림은 글 위에
    const imgH = im ? im.h + 6 : 0;
    const w = Math.max(MIN_W, Math.ceil(Math.max(...lines.map(lineWidth)) * f * (n.bold ? 1.06 : 1)) + PAD_X * 2 + extra, im ? im.w + PAD_X * 2 : 0);
    const h = Math.max(36, Math.ceil(lines.length * LINE_H * f) + PAD_Y * 2 + imgH);
    const folded = n.children.length > 0 && !!isFolded(n);
    const rec = { node: n, idx: list.length, parent: parentIdx, x: 0, y: 0, w, h, depth, lines, kids: n.children.length, folded, sub: 0, kidIdx: [], side: 'r', fs: Math.round(FONT * f * 100) / 100, lh: Math.round(LINE_H * f * 100) / 100, imgH };
    list.push(rec);
    info.set(n, rec);
    if (!folded) {
      for (const c of kidsOf(n)) {
        const r = walk(c, depth + 1, rec.idx);
        rec.kidIdx.push(r.idx);
      }
    }
    return rec;
  };
  walk(root, 0, -1);
  // 2) 열 폭
  const colW = [];
  for (const r of list) colW[r.depth] = Math.max(colW[r.depth] || 0, r.w);
  const colX = [];
  let x = MARGIN;
  for (let d = 0; d < colW.length; d++) {
    colX[d] = x;
    x += colW[d] + H_GAP;
  }
  // 3) 세로: 하위 가지 높이 합(뒤에서 앞으로 계산하면 자식이 먼저 끝난다)
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i];
    if (!r.kidIdx.length) r.sub = r.h;
    else {
      let s = 0;
      for (const k of r.kidIdx) s += list[k].sub;
      s += V_GAP * (r.kidIdx.length - 1);
      r.sub = Math.max(r.h, s);
    }
  }
  const place = (r, top) => {
    r.x = colX[r.depth];
    if (!r.kidIdx.length) {
      r.y = top + (r.sub - r.h) / 2;
      return;
    }
    let cy = top;
    let kidsSum = 0;
    for (const k of r.kidIdx) kidsSum += list[k].sub;
    kidsSum += V_GAP * (r.kidIdx.length - 1);
    cy = top + (r.sub - kidsSum) / 2;
    for (const k of r.kidIdx) {
      place(list[k], cy);
      cy += list[k].sub + V_GAP;
    }
    const f = list[r.kidIdx[0]];
    const l = list[r.kidIdx[r.kidIdx.length - 1]];
    r.y = (f.y + f.h / 2 + l.y + l.h / 2) / 2 - r.h / 2;
  };
  place(list[0], MARGIN);
  const last = colW.length - 1;
  const width = colX[last] + colW[last] + MARGIN + 24;
  const height = list[0].sub + MARGIN * 2;
  return { nodes: list, width: Math.ceil(width), height: Math.ceil(height), byNode: info };
}

// 좌우를 뒤집는다(루트가 오른쪽, 가지가 왼쪽으로)
function mirror(r, dir) {
  for (const rec of r.nodes) {
    rec.x = r.width - rec.x - rec.w;
    rec.side = 'l';
  }
  return { ...r, dir };
}

// 양쪽: 루트 자식의 앞 절반은 오른쪽, 나머지는 왼쪽(루트 가운데에 맞춤)
function layoutBoth(root, isFolded) {
  const kids = root.children;
  const k = Math.ceil(kids.length / 2);
  const R = layoutRight(root, isFolded, kids.slice(0, k));
  const L = mirror(layoutRight(root, isFolded, kids.slice(k)), 'left');
  const rr = R.nodes[0];
  const lr = L.nodes[0];
  const dx = rr.x - lr.x;
  const dy = rr.y - lr.y;
  const nodes = R.nodes.slice();
  const base = nodes.length;
  for (const rec of L.nodes) {
    if (rec.idx === 0) continue;
    rec.x += dx;
    rec.y += dy;
    rec.idx = base + rec.idx - 1;
    rec.parent = rec.parent === 0 ? 0 : base + rec.parent - 1;
    nodes.push(rec);
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const rec of nodes) {
    minX = Math.min(minX, rec.x);
    minY = Math.min(minY, rec.y);
    maxX = Math.max(maxX, rec.x + rec.w);
    maxY = Math.max(maxY, rec.y + rec.h);
  }
  const sx = MARGIN - minX;
  const sy = MARGIN - minY;
  const byNode = new Map();
  for (const rec of nodes) {
    rec.x += sx;
    rec.y += sy;
    byNode.set(rec.node, rec);
  }
  rr.side = 'r';
  return { nodes, width: Math.ceil(maxX - minX + MARGIN * 2 + 24), height: Math.ceil(maxY - minY + MARGIN * 2), byNode, dir: 'both' };
}
