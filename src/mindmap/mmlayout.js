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

// root: 공통 가지, isFolded(node): 접힘 여부. 결과 { nodes:[{node,idx,parent(idx),x,y,w,h,depth,lines,kids,folded}], width, height }
export function layoutTree(root, isFolded) {
  const list = [];
  const info = new Map();
  // 1) 크기와 깊이
  const walk = (n, depth, parentIdx) => {
    const lines = wrapText(n.text);
    const w = Math.max(MIN_W, Math.ceil(Math.max(...lines.map(lineWidth))) + PAD_X * 2);
    const h = Math.max(36, lines.length * LINE_H + PAD_Y * 2);
    const folded = n.children.length > 0 && !!isFolded(n);
    const rec = { node: n, idx: list.length, parent: parentIdx, x: 0, y: 0, w, h, depth, lines, kids: n.children.length, folded, sub: 0, kidIdx: [] };
    list.push(rec);
    info.set(n, rec);
    if (!folded) {
      for (const c of n.children) {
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
