// drawio 한 페이지를 그림으로 만든다(12단계). layoutPage 는 DOM 이 없어 노드 시험 가능, buildDrawioSvg 는 svgsafe.js 의 svgEl 만 쓴다.
// 1차 범위: 사각형, 둥근 사각형, 타원, 마름모, 글(text), 선(직선, 꺾은선 waypoints, 직각), 중앙 라벨, 부모 좌표 누적.
// 모르는 도형(shape=..., swimlane, cylinder, 그림 등)은 회색 상자 + 라벨. 색은 safeColor 를 거친다(url( 등은 기본색).
import { t } from '../common/i18n.js';
import { svgEl, safeColor, safeNum } from '../common/svgsafe.js';

export const MARGIN = 24;
const FONT_DEFAULT = 12;

function charW(cp, fs) {
  if ((cp >= 0x1100 && cp <= 0x11ff) || (cp >= 0x2e80 && cp <= 0xd7ff) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xffef) || cp >= 0x1f000) return fs;
  if (cp === 32) return fs * 0.35;
  return fs * 0.58;
}
export function wrapLabel(text, maxW, fs, maxLines = 12) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let cur = '';
    let w = 0;
    for (const ch of para) {
      const cw = charW(ch.codePointAt(0), fs);
      if (w + cw > maxW && cur) {
        out.push(cur);
        cur = '';
        w = 0;
      }
      cur += ch;
      w += cw;
    }
    out.push(cur);
    if (out.length > maxLines) break;
  }
  if (out.length > maxLines) {
    out.length = maxLines;
    out[maxLines - 1] = out[maxLines - 1].replace(/.$/u, '') + '…';
  }
  return out;
}

const KNOWN = new Set(['rect', 'rounded', 'ellipse', 'rhombus', 'text', 'triangle', 'hexagon', 'parallelogram']);
const POLY = new Set(['triangle', 'hexagon', 'parallelogram']);
function shapeOf(style) {
  const sh = style.map.get('shape');
  if (sh) return sh === 'rhombus' || sh === 'ellipse' || sh === 'text' || POLY.has(sh) ? sh : sh === 'rectangle' ? 'rect' : 'unknown';
  if (style.map.get('image')) return 'unknown';
  const bare = style.bare[0];
  if (bare === 'ellipse' || bare === 'rhombus' || bare === 'text' || bare === 'triangle') return bare;
  if (bare && !['group', 'container', 'html'].includes(bare)) return 'unknown'; // swimlane, triangle, cloud 등
  return style.map.get('rounded') === '1' ? 'rounded' : 'rect';
}

function parentChain(cell, byId, guard = 64) {
  let x = 0;
  let y = 0;
  let hidden = false;
  let p = byId.get(cell.parent);
  let n = 0;
  while (p && n++ < guard) {
    if (p.vertex) {
      x += p.geom.x;
      y += p.geom.y;
    }
    if (!p.visible) hidden = true;
    p = byId.get(p.parent);
  }
  return { x, y, hidden };
}

function boundary(rect, shape, from) {
  // 사각형 중심에서 from 으로 향하는 선과 도형 경계의 교점
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const dx = from.x - cx;
  const dy = from.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const hw = Math.max(rect.w / 2, 0.5);
  const hh = Math.max(rect.h / 2, 0.5);
  let t;
  if (shape === 'ellipse') t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
  else if (shape === 'rhombus') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  else t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return { x: cx + dx * t, y: cy + dy * t };
}

// page: drawiomodel 의 페이지. 결과 { items[], width, height }. item: { kind:'vertex'|'edge', cell, ... }
export function layoutPage(page) {
  const items = [];
  const rects = new Map(); // cell -> { x,y,w,h, shape }
  const byId = page.byId;
  for (const c of page.cells) {
    if (!c.vertex) continue;
    const off = parentChain(c, byId);
    if (off.hidden || !c.visible) continue;
    const g = c.geom;
    const r = { x: safeNum(g.x + off.x, 0), y: safeNum(g.y + off.y, 0), w: Math.max(safeNum(g.w, 0), 0), h: Math.max(safeNum(g.h, 0), 0) };
    r.shape = shapeOf(c.style);
    rects.set(c, r);
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x, y) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  // 부모가 먼저 그려지도록 원래 순서 유지(drawio 는 앞에 있는 것이 아래)
  for (const c of page.cells) {
    if (c.vertex) {
      const r = rects.get(c);
      if (!r) continue;
      grow(r.x, r.y);
      grow(r.x + r.w, r.y + r.h);
      items.push({ kind: 'vertex', cell: c, rect: r });
    } else if (c.edge) {
      const off = parentChain(c, byId);
      if (off.hidden || !c.visible) continue;
      const sc = byId.get(c.source);
      const tc = byId.get(c.target);
      const sr = sc && rects.get(sc);
      const tr = tc && rects.get(tc);
      const g = c.geom;
      const wp = g.points.map((p) => ({ x: p.x + off.x, y: p.y + off.y }));
      const sp = g.sourcePoint ? { x: g.sourcePoint.x + off.x, y: g.sourcePoint.y + off.y } : null;
      const tp = g.targetPoint ? { x: g.targetPoint.x + off.x, y: g.targetPoint.y + off.y } : null;
      const center = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
      const ortho = /orthogonal|elbow/i.test(c.style.map.get('edgeStyle') || '');
      let pts = [];
      if (sr && tr && !wp.length && ortho) {
        const a = center(sr);
        const b = center(tr);
        if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
          const sx = b.x >= a.x ? sr.x + sr.w : sr.x;
          const tx = b.x >= a.x ? tr.x : tr.x + tr.w;
          const mx = (sx + tx) / 2;
          pts = [{ x: sx, y: a.y }, { x: mx, y: a.y }, { x: mx, y: b.y }, { x: tx, y: b.y }];
        } else {
          const sy = b.y >= a.y ? sr.y + sr.h : sr.y;
          const ty = b.y >= a.y ? tr.y : tr.y + tr.h;
          const my = (sy + ty) / 2;
          pts = [{ x: a.x, y: sy }, { x: a.x, y: my }, { x: b.x, y: my }, { x: b.x, y: ty }];
        }
      } else {
        const firstToward = wp[0] || (tr ? center(tr) : tp) || null;
        const lastToward = wp[wp.length - 1] || (sr ? center(sr) : sp) || null;
        const start = sr && firstToward ? boundary(sr, sr.shape, firstToward) : sp || (sr ? center(sr) : wp[0]);
        const end = tr && lastToward ? boundary(tr, tr.shape, lastToward) : tp || (tr ? center(tr) : wp[wp.length - 1]);
        if (start && end) {
          pts = [start, ...wp, end];
          if (ortho) {
            // 직각 선: 대각선 구간에 모서리를 넣는다
            const fixed = [pts[0]];
            for (let i = 1; i < pts.length; i++) {
              const p = fixed[fixed.length - 1];
              const q = pts[i];
              if (Math.abs(p.x - q.x) > 0.5 && Math.abs(p.y - q.y) > 0.5) fixed.push({ x: q.x, y: p.y });
              fixed.push(q);
            }
            pts = fixed;
          }
        }
      }
      if (pts.length < 2) continue; // 끝점을 알 수 없는 선은 그리지 않는다
      for (const p of pts) {
        p.x = safeNum(p.x, 0);
        p.y = safeNum(p.y, 0);
        grow(p.x, p.y);
      }
      items.push({ kind: 'edge', cell: c, pts });
    }
  }
  if (!isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 200;
    maxY = 120;
  }
  const ox = MARGIN - minX;
  const oy = MARGIN - minY;
  for (const it of items) {
    if (it.kind === 'vertex') {
      it.rect = { ...it.rect, x: it.rect.x + ox, y: it.rect.y + oy };
    } else it.pts = it.pts.map((p) => ({ x: p.x + ox, y: p.y + oy }));
  }
  // ox, oy: 모델 좌표 -> 그림 좌표로 옮긴 양(편집 화면이 끌기 좌표를 되돌릴 때 쓴다)
  return { items, ox, oy, width: Math.max(80, Math.ceil(maxX - minX + MARGIN * 2)), height: Math.max(60, Math.ceil(maxY - minY + MARGIN * 2)) };
}

function pathMid(pts) {
  let total = 0;
  const seg = [];
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    seg.push(l);
    total += l;
  }
  let half = total / 2;
  for (let i = 0; i < seg.length; i++) {
    if (half <= seg[i] || i === seg.length - 1) {
      const t = seg[i] ? Math.min(1, half / seg[i]) : 0;
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t };
    }
    half -= seg[i];
  }
  return pts[0];
}

function arrowHead(tip, from, size = 9) {
  const a = Math.atan2(tip.y - from.y, tip.x - from.x);
  const p1 = { x: tip.x - size * Math.cos(a - 0.4), y: tip.y - size * Math.sin(a - 0.4) };
  const p2 = { x: tip.x - size * Math.cos(a + 0.4), y: tip.y - size * Math.sin(a + 0.4) };
  const f = (n) => Math.round(n * 100) / 100;
  return f(tip.x) + ',' + f(tip.y) + ' ' + f(p1.x) + ',' + f(p1.y) + ' ' + f(p2.x) + ',' + f(p2.y);
}

const colorOr = (v, d) => {
  const c = safeColor(v, '');
  return c && c !== 'none' ? c : d;
};

// opts: { selectedIdx, zoom, doc }
export function buildDrawioSvg(layout, opts = {}) {
  const doc = opts.doc || globalThis.document;
  const z = opts.zoom || 1;
  const W = layout.width;
  const H = layout.height;
  const svg = svgEl('svg', { xmlns: 'http://www.w3.org/2000/svg', width: Math.round(W * z), height: Math.round(H * z), viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': t('drawio 도형 그림') }, undefined, doc);
  const g0 = svgEl('g', { class: 'dx-cells' }, undefined, doc);
  svg.appendChild(g0);
  layout.items.forEach((it, idx) => {
    const c = it.cell;
    const sel = idx === opts.selectedIdx;
    const st = c.style.map;
    const fs = Math.max(6, Math.min(48, safeNum(st.get('fontSize'), FONT_DEFAULT)));
    const g = svgEl('g', { 'data-id': idx, 'data-kind': 'cell', role: 'button', tabindex: 0, 'aria-label': (c.text || (it.kind === 'edge' ? t('(빈 선)') : t('(빈 도형)'))).replace(/\s+/g, ' ').slice(0, 200) + (sel ? t(' (선택됨)') : '') }, undefined, doc);
    const strokeW = Math.max(0.5, Math.min(8, safeNum(st.get('strokeWidth'), 1)));
    const op = safeNum(st.get('opacity'), 100);
    if (op >= 0 && op < 100) g.setAttribute('opacity', String(Math.round(op) / 100));
    const bold = (safeNum(st.get('fontStyle'), 0) & 1) === 1 ? 'bold' : undefined;
    if (it.kind === 'vertex') {
      const r = it.rect;
      const shape = r.shape;
      const unknown = !KNOWN.has(shape);
      const noFill = shape === 'text';
      const fill = noFill ? 'none' : unknown ? '#e5e7eb' : st.get('fillColor') === 'none' ? 'none' : colorOr(st.get('fillColor'), '#ffffff');
      const stroke = noFill ? 'none' : unknown ? '#9ca3af' : st.get('strokeColor') === 'none' ? 'none' : colorOr(st.get('strokeColor'), '#000000');
      const sw = sel ? strokeW + 2 : strokeW;
      const sstroke = sel ? '#1d4ed8' : stroke;
      const dash = st.get('dashed') === '1' ? '6 4' : undefined;
      const common = { fill, stroke: sstroke, 'stroke-width': sw, 'stroke-dasharray': dash };
      if (shape === 'ellipse') g.appendChild(svgEl('ellipse', { cx: r.x + r.w / 2, cy: r.y + r.h / 2, rx: r.w / 2, ry: r.h / 2, ...common }, undefined, doc));
      else if (shape === 'rhombus') {
        const pts = [[r.x + r.w / 2, r.y], [r.x + r.w, r.y + r.h / 2], [r.x + r.w / 2, r.y + r.h], [r.x, r.y + r.h / 2]].map((p) => p[0] + ',' + p[1]).join(' ');
        g.appendChild(svgEl('polygon', { points: pts, ...common }, undefined, doc));
      } else if (POLY.has(shape)) {
        const X = (f) => r.x + r.w * f;
        const Y = (f) => r.y + r.h * f;
        const P = shape === 'triangle' ? [[0.5, 0], [1, 1], [0, 1]] : shape === 'hexagon' ? [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]] : [[0.25, 0], [1, 0], [0.75, 1], [0, 1]];
        g.appendChild(svgEl('polygon', { points: P.map((q) => X(q[0]) + ',' + Y(q[1])).join(' '), ...common }, undefined, doc));
      } else if (noFill && !sel) g.appendChild(svgEl('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: 'transparent', stroke: 'none' }, undefined, doc));
      else {
        const rx = shape === 'rounded' ? Math.min(14, r.w / 4, r.h / 4) : 0;
        g.appendChild(svgEl('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx, ry: rx, ...common }, undefined, doc));
      }
      const align = st.get('align') || 'center';
      const lines = wrapLabel(c.text, Math.max(20, r.w - 8), fs);
      if (c.text) {
        const lh = fs * 1.25;
        const valign = st.get('verticalAlign') || 'middle';
        const blockH = lines.length * lh;
        const top = valign === 'top' ? r.y + 4 : valign === 'bottom' ? r.y + r.h - blockH - 4 : r.y + r.h / 2 - blockH / 2;
        const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
        const tx = align === 'left' ? r.x + 4 : align === 'right' ? r.x + r.w - 4 : r.x + r.w / 2;
        const t = svgEl('text', { x: tx, y: top + fs, 'font-size': fs, 'font-weight': bold, 'text-anchor': anchor, fill: colorOr(st.get('fontColor'), '#111827'), 'font-family': 'sans-serif', 'pointer-events': 'none' }, undefined, doc);
        lines.forEach((ln, i) => t.appendChild(svgEl('tspan', { x: tx, y: top + fs + i * lh }, ln, doc)));
        g.appendChild(t);
      }
    } else {
      const pts = it.pts;
      const stroke = st.get('strokeColor') === 'none' ? 'transparent' : colorOr(st.get('strokeColor'), '#000000');
      const sstroke = sel ? '#1d4ed8' : stroke;
      const d = pts.map((p, i) => (i ? 'L' : 'M') + Math.round(p.x * 100) / 100 + ' ' + Math.round(p.y * 100) / 100).join(' ');
      g.appendChild(svgEl('path', { d, fill: 'none', stroke: 'transparent', 'stroke-width': 16, 'stroke-linejoin': 'round' }, undefined, doc)); // 누르기 쉬운 넓은 영역
      g.appendChild(svgEl('path', { d, fill: 'none', stroke: sstroke, 'stroke-width': sel ? strokeW + 1.5 : strokeW, 'stroke-dasharray': st.get('dashed') === '1' ? '6 4' : undefined, 'stroke-linejoin': 'round', 'pointer-events': 'none' }, undefined, doc));
      const endA = st.get('endArrow');
      const startA = st.get('startArrow');
      if (endA !== 'none') g.appendChild(svgEl('polygon', { points: arrowHead(pts[pts.length - 1], pts[pts.length - 2]), fill: endA === 'open' || endA === 'oval' ? 'none' : sstroke, stroke: sstroke, 'stroke-width': 1, 'pointer-events': 'none' }, undefined, doc));
      if (startA && startA !== 'none') g.appendChild(svgEl('polygon', { points: arrowHead(pts[0], pts[1]), fill: startA === 'open' ? 'none' : sstroke, stroke: sstroke, 'stroke-width': 1, 'pointer-events': 'none' }, undefined, doc));
      if (c.text) {
        const m = pathMid(pts);
        const lines = wrapLabel(c.text, 160, fs, 4);
        const lh = fs * 1.25;
        const t = svgEl('text', { x: m.x, y: m.y - (lines.length - 1) * lh * 0.5 + fs * 0.35, 'font-size': fs, 'text-anchor': 'middle', fill: colorOr(st.get('fontColor'), '#111827'), 'font-family': 'sans-serif', 'pointer-events': 'none' }, undefined, doc);
        lines.forEach((ln, i) => t.appendChild(svgEl('tspan', { x: m.x, y: m.y - (lines.length - 1) * lh * 0.5 + fs * 0.35 + i * lh }, ln, doc)));
        g.appendChild(t);
      }
    }
    g0.appendChild(g);
  });
  return svg;
}
