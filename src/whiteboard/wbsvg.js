// 화이트보드를 SVG 로 만든다. svgsafe.js 의 svgEl(createElementNS + setAttribute + textContent)과 svgImage 만 쓰고 마크업 문자열 조립은 하지 않는다.
// 문서 안의 색은 safeColor("transparent" 허용, url( 등은 기본색), 글은 textContent, 숫자는 safeNum 으로 걸러 낸다.
// 손그림 느낌(roughjs)은 쓰지 않고 단순한 선으로 그린다. 채우기 무늬(hachure 등)는 모두 단색 채우기로 그린다.
import { t } from '../common/i18n.js';
import { svgEl, safeColor, safeNum, svgImage } from '../common/svgsafe.js';
import { DRAWN, SHAPES, isLive, measureText, canBindText } from './wbmodel.js';

const LIM = 20000; // 화면 좌표 한계(엄청 큰 숫자가 SVG 크기를 터뜨리지 않게)
const C = (v) => Math.max(-LIM, Math.min(LIM, safeNum(v, 0)));
const MAX_PTS = 4000;
const MAX_LINES = 200;
const PLACEHOLDER_LABEL = { image: t('그림'), frame: t('틀'), magicframe: t('틀'), embeddable: t('삽입 내용'), iframe: t('삽입 내용') };

function pts(el) {
  const base = { x: C(el.x), y: C(el.y) };
  const src = Array.isArray(el.points) ? el.points : [];
  const out = [];
  const step = Math.max(1, Math.ceil(src.length / MAX_PTS));
  for (let i = 0; i < src.length; i += step) {
    const p = src[i];
    if (Array.isArray(p)) out.push([C(base.x + safeNum(p[0])), C(base.y + safeNum(p[1]))]);
  }
  if (step > 1 && src.length) {
    const p = src[src.length - 1];
    if (Array.isArray(p)) out.push([C(base.x + safeNum(p[0])), C(base.y + safeNum(p[1]))]);
  }
  return out;
}

export function elBox(el) {
  if (el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw') {
    const p = pts(el);
    if (!p.length) return { x: C(el.x), y: C(el.y), w: 0, h: 0 };
    const xs = p.map((q) => q[0]);
    const ys = p.map((q) => q[1]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  let x = C(el.x);
  let y = C(el.y);
  let w = C(el.width);
  let h = C(el.height);
  if (w < 0) {
    x += w;
    w = -w;
  }
  if (h < 0) {
    y += h;
    h = -h;
  }
  return { x, y, w, h };
}

// 선 한가운데 점(도형에 묶인 화살표 글의 위치)
function midPoint(el) {
  const p = pts(el);
  if (!p.length) return { x: C(el.x), y: C(el.y) };
  if (p.length === 1) return { x: p[0][0], y: p[0][1] };
  let total = 0;
  for (let i = 1; i < p.length; i++) total += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  let half = total / 2;
  for (let i = 1; i < p.length; i++) {
    const d = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (half <= d && d > 0) {
      const t = half / d;
      return { x: p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, y: p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t };
    }
    half -= d;
  }
  return { x: p[p.length - 1][0], y: p[p.length - 1][1] };
}

// 글 요소가 차지하는 상자와 줄 목록. 도형 안 글(containerId)은 도형 가운데(세로 정렬 top/bottom 반영)에 놓는다.
export function textLayout(model, el) {
  const fs = Math.max(4, Math.min(400, safeNum(el.fontSize, 20)));
  const lh = safeNum(el.lineHeight, 1.25) > 0 ? Math.min(5, safeNum(el.lineHeight, 1.25)) : 1.25;
  const raw = String(el.text == null ? '' : el.text);
  const lines = raw.split('\n').slice(0, MAX_LINES);
  const m = measureText(lines.join('\n'), fs, lh);
  const w = safeNum(el.width, 0) > 0 ? Math.min(LIM, safeNum(el.width)) : m.width;
  const h = m.height;
  const align = el.textAlign === 'center' || el.textAlign === 'right' ? el.textAlign : 'left';
  let x = C(el.x);
  let y = C(el.y);
  let containerIdx = -1;
  const c = el.containerId ? model.byId(el.containerId) : null;
  if (c && isLive(c) && (SHAPES.has(c.type) || c.type === 'arrow' || c.type === 'line')) {
    containerIdx = model.elements.indexOf(c);
    if (c.type === 'arrow' || (c.type === 'line' && !canBindText(c))) {
      const mp = midPoint(c);
      x = mp.x - w / 2;
      y = mp.y - h / 2;
    } else {
      const b = elBox(c);
      x = b.x + b.w / 2 - w / 2;
      const va = el.verticalAlign;
      y = va === 'top' ? b.y + 5 : va === 'bottom' ? b.y + b.h - h - 5 : b.y + b.h / 2 - h / 2;
    }
  }
  return { x, y, w, h, fs, lh, lines, align, containerIdx };
}

function strokeAttrs(el) {
  const a = {
    stroke: safeColor(el.strokeColor, '#1e1e1e'),
    'stroke-width': Math.max(0, Math.min(40, safeNum(el.strokeWidth, 1))),
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  };
  if (el.strokeStyle === 'dashed') a['stroke-dasharray'] = '10 7';
  else if (el.strokeStyle === 'dotted') a['stroke-dasharray'] = '1 7';
  const op = Math.max(0, Math.min(100, safeNum(el.opacity, 100)));
  return { a, op };
}
function fillOf(el) {
  const f = safeColor(el.backgroundColor, 'transparent');
  return f === 'none' ? 'transparent' : f;
}

function arrowhead(kind, tip, from, sw, a, doc) {
  const len = Math.max(10, 9 + sw * 2);
  let dx = tip[0] - from[0];
  let dy = tip[1] - from[1];
  const d = Math.hypot(dx, dy) || 1;
  dx /= d;
  dy /= d;
  const bx = tip[0] - dx * len;
  const by = tip[1] - dy * len;
  const nx = -dy;
  const ny = dx;
  const hw = len * 0.5;
  const f = (n) => Math.round(n * 100) / 100;
  if (kind === 'triangle') {
    return svgEl('polygon', { points: [tip, [bx + nx * hw, by + ny * hw], [bx - nx * hw, by - ny * hw]].map((p) => f(p[0]) + ',' + f(p[1])).join(' '), ...a, fill: a.stroke }, undefined, doc);
  }
  if (kind === 'dot' || kind === 'circle' || kind === 'circle_outline') {
    return svgEl('circle', { cx: f(tip[0] - dx * len * 0.4), cy: f(tip[1] - dy * len * 0.4), r: f(len * 0.4), ...a, fill: kind === 'circle_outline' ? '#ffffff' : a.stroke }, undefined, doc);
  }
  if (kind === 'bar') {
    return svgEl('path', { d: 'M' + f(tip[0] + nx * hw) + ' ' + f(tip[1] + ny * hw) + ' L' + f(tip[0] - nx * hw) + ' ' + f(tip[1] - ny * hw), ...a, fill: 'none' }, undefined, doc);
  }
  // 'arrow' 와 그 밖의 알 수 없는 머리: 열린 V 모양
  return svgEl('path', { d: 'M' + f(bx + nx * hw) + ' ' + f(by + ny * hw) + ' L' + f(tip[0]) + ' ' + f(tip[1]) + ' L' + f(bx - nx * hw) + ' ' + f(by - ny * hw), ...a, fill: 'none' }, undefined, doc);
}

const HIT = 16; // 가는 선을 손가락으로 누르기 쉽게 하는 투명 두께(장면 좌표)

function placeholder(el, box, doc, label) {
  const g = [];
  const w = Math.max(40, box.w);
  const h = Math.max(24, box.h);
  g.push(svgEl('rect', { x: box.x, y: box.y, width: w, height: h, fill: '#e5e7eb', stroke: '#9ca3af', 'stroke-width': 1.5, 'stroke-dasharray': '6 4', 'pointer-events': 'all' }, undefined, doc));
  g.push(svgEl('text', { x: box.x + w / 2, y: box.y + h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'font-size': 14, fill: '#4b5563', 'font-family': 'sans-serif', 'pointer-events': 'none' }, label, doc));
  return g;
}

// 요소 하나를 그리는 SVG 조각들(g 안에 넣을 것). 그릴 수 없으면 빈 배열.
function drawElement(model, el, doc) {
  const out = [];
  const ty = el.type;
  const { a, op } = strokeAttrs(el);
  const box = elBox(el);
  if (SHAPES.has(ty)) {
    const fill = fillOf(el);
    const filled = fill !== 'transparent';
    const common = { ...a, fill, 'pointer-events': filled ? 'all' : 'stroke' };
    let shape;
    let hit;
    if (ty === 'rectangle') {
      const r = el.roundness ? Math.min(32, Math.min(box.w, box.h) / 4) : 0;
      shape = svgEl('rect', { x: box.x, y: box.y, width: box.w, height: box.h, rx: r, ry: r, ...common }, undefined, doc);
      hit = () => svgEl('rect', { x: box.x, y: box.y, width: box.w, height: box.h, rx: r, ry: r }, undefined, doc);
    } else if (ty === 'ellipse') {
      shape = svgEl('ellipse', { cx: box.x + box.w / 2, cy: box.y + box.h / 2, rx: box.w / 2, ry: box.h / 2, ...common }, undefined, doc);
      hit = () => svgEl('ellipse', { cx: box.x + box.w / 2, cy: box.y + box.h / 2, rx: box.w / 2, ry: box.h / 2 }, undefined, doc);
    } else {
      const p = [[box.x + box.w / 2, box.y], [box.x + box.w, box.y + box.h / 2], [box.x + box.w / 2, box.y + box.h], [box.x, box.y + box.h / 2]].map((q) => q[0] + ',' + q[1]).join(' ');
      shape = svgEl('polygon', { points: p, ...common }, undefined, doc);
      hit = () => svgEl('polygon', { points: p }, undefined, doc);
    }
    out.push(shape);
    if (!filled) {
      const h = hit();
      h.setAttribute('fill', 'none');
      h.setAttribute('stroke', 'transparent');
      h.setAttribute('stroke-width', String(HIT));
      h.setAttribute('pointer-events', 'stroke');
      out.push(h);
    }
  } else if (ty === 'line' || ty === 'arrow' || ty === 'freedraw') {
    const p = pts(el);
    if (!p.length) return { out, op };
    const f = (n) => Math.round(n * 100) / 100;
    if (ty === 'freedraw' && p.length === 1) {
      out.push(svgEl('circle', { cx: p[0][0], cy: p[0][1], r: Math.max(1, safeNum(el.strokeWidth, 1) / 2), fill: a.stroke, stroke: 'none' }, undefined, doc));
    } else {
      let d = 'M' + f(p[0][0]) + ' ' + f(p[0][1]);
      for (let i = 1; i < p.length; i++) d += ' L' + f(p[i][0]) + ' ' + f(p[i][1]);
      const closed = ty === 'line' && el.polygon === true && p.length > 2;
      if (closed) d += ' Z';
      const fill = closed ? fillOf(el) : ty === 'freedraw' && fillOf(el) !== 'transparent' ? fillOf(el) : 'none';
      out.push(svgEl('path', { d, ...a, fill, 'pointer-events': 'stroke' }, undefined, doc));
      out.push(svgEl('path', { d, fill: 'none', stroke: 'transparent', 'stroke-width': HIT, 'pointer-events': 'stroke' }, undefined, doc));
    }
    if (ty === 'arrow' && p.length >= 2) {
      const sw = Math.max(1, safeNum(el.strokeWidth, 1));
      const eh = el.endArrowhead;
      const sh = el.startArrowhead;
      if (eh) out.push(arrowhead(String(eh), p[p.length - 1], p[p.length - 2], sw, a, doc));
      if (sh) out.push(arrowhead(String(sh), p[0], p[1], sw, a, doc));
    }
  } else if (ty === 'text') {
    const L = textLayout(model, el);
    const anchor = L.align === 'center' ? 'middle' : L.align === 'right' ? 'end' : 'start';
    const ax = L.align === 'center' ? L.x + L.w / 2 : L.align === 'right' ? L.x + L.w : L.x;
    const fam = Number(el.fontFamily) === 3 || Number(el.fontFamily) === 8 ? 'monospace' : 'sans-serif';
    const tx = svgEl('text', { x: ax, y: L.y, 'font-size': L.fs, fill: safeColor(el.strokeColor, '#1e1e1e'), 'font-family': fam, 'text-anchor': anchor, 'pointer-events': 'none' }, undefined, doc);
    L.lines.forEach((ln, i) => tx.appendChild(svgEl('tspan', { x: ax, y: L.y + i * L.fs * L.lh + L.fs * 0.85 }, ln, doc)));
    out.push(tx);
    out.push(svgEl('rect', { x: L.x - 3, y: L.y - 3, width: L.w + 6, height: L.h + 6, fill: 'transparent', stroke: 'none', 'pointer-events': 'all' }, undefined, doc));
  } else if (ty === 'image') {
    const f = model.files[el.fileId];
    const okMime = f && typeof f === 'object' && /^image\/(png|jpeg|webp|gif)$/.test(String(f.mimeType));
    const img = okMime ? svgImage(f.dataURL, { x: box.x, y: box.y, width: box.w, height: box.h }, doc) : null;
    if (img) {
      img.setAttribute('pointer-events', 'all');
      out.push(img);
    } else out.push(...placeholder(el, box, doc, t('그림(표시 안 함)')));
  } else {
    out.push(...placeholder(el, box, doc, PLACEHOLDER_LABEL[ty] || String(ty).slice(0, 20) || t('알 수 없는 요소')));
  }
  return { out, op };
}

// 장면 계산: 살아 있는 요소마다 { idx, el, box, target }(target = 눌렀을 때 선택될 요소의 배열 번호), 전체 경계.
export function layoutScene(model) {
  const items = [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  model.elements.forEach((el, idx) => {
    if (!isLive(el)) return;
    let box = elBox(el);
    let target = idx;
    if (el.type === 'text') {
      const L = textLayout(model, el);
      box = { x: L.x, y: L.y, w: L.w, h: L.h };
      if (L.containerIdx >= 0) target = L.containerIdx;
    } else if (!DRAWN.has(el.type)) box = { x: box.x, y: box.y, w: Math.max(40, box.w), h: Math.max(24, box.h) };
    items.push({ idx, el, box, target });
    x0 = Math.min(x0, box.x);
    y0 = Math.min(y0, box.y);
    x1 = Math.max(x1, box.x + box.w);
    y1 = Math.max(y1, box.y + box.h);
  });
  if (!items.length) {
    x0 = 0;
    y0 = 0;
    x1 = 400;
    y1 = 300;
  }
  const PAD = 30;
  return { items, minX: x0 - PAD, minY: y0 - PAD, width: Math.max(60, x1 - x0 + PAD * 2), height: Math.max(60, y1 - y0 + PAD * 2) };
}

// opts: { zoom, selectedIdx, origin: {x,y}(없으면 경계 왼쪽 위), doc }
export function buildWhiteboardSvg(model, layout, opts = {}) {
  const doc = opts.doc || globalThis.document;
  const z = opts.zoom || 1;
  const ox = opts.origin ? opts.origin.x : layout.minX;
  const oy = opts.origin ? opts.origin.y : layout.minY;
  const W = layout.width + (layout.minX - ox);
  const H = layout.height + (layout.minY - oy);
  const svg = svgEl('svg', { xmlns: 'http://www.w3.org/2000/svg', width: Math.max(1, Math.round(W * z)), height: Math.max(1, Math.round(H * z)), viewBox: ox + ' ' + oy + ' ' + W + ' ' + H, role: 'group', 'aria-label': t('화이트보드') }, undefined, doc);
  svg.appendChild(svgEl('rect', { x: ox, y: oy, width: W, height: H, fill: '#ffffff', stroke: 'none', 'data-kind': 'bg' }, undefined, doc));
  for (const it of layout.items) {
    const { out, op } = drawElement(model, it.el, doc);
    if (!out.length) continue;
    const attrs = { 'data-id': it.target, 'data-kind': 'el' };
    // 29단계: 도형 안 글은 도형의 각도와 중심을 따라 돈다. 그 밖의 요소는 자기 상자 중심 둘레로 돈다.
    let ang = safeNum(it.el.angle, 0);
    let rb = it.box;
    if (it.el.type === 'text' && it.el.containerId) {
      const ci = layout.items.find((q) => q.idx === it.target);
      ang = ci ? safeNum(ci.el.angle, 0) : 0;
      if (ci) rb = ci.box;
    }
    if (ang) attrs.transform = 'rotate(' + Math.round(((ang * 180) / Math.PI) * 100) / 100 + ' ' + (rb.x + rb.w / 2) + ' ' + (rb.y + rb.h / 2) + ')';
    if (op < 100) attrs.opacity = op / 100;
    const g = svgEl('g', attrs, undefined, doc);
    for (const n of out) g.appendChild(n);
    svg.appendChild(g);
  }
  // 선택 표시: 여러 개(selectedSet, 배열 번호 집합)면 각각 점선 상자, 하나(selectedIdx)면 기존처럼 한 상자
  const many = opts.selectedSet instanceof Set && opts.selectedSet.size ? opts.selectedSet : null;
  if (many) {
    for (const i of layout.items) {
      if (!many.has(i.idx) || (i.el.type === 'text' && i.target !== i.idx)) continue;
      const b = i.box;
      const a2 = safeNum(i.el.angle, 0);
      const ra = { x: b.x - 6, y: b.y - 6, width: b.w + 12, height: b.h + 12, fill: 'none', stroke: '#1d4ed8', 'stroke-width': 2, 'stroke-dasharray': '6 4', 'pointer-events': 'none', 'data-kind': 'selection' };
      if (a2) ra.transform = 'rotate(' + Math.round(((a2 * 180) / Math.PI) * 100) / 100 + ' ' + (b.x + b.w / 2) + ' ' + (b.y + b.h / 2) + ')';
      svg.appendChild(svgEl('rect', ra, undefined, doc));
    }
  } else {
    const sel = opts.selectedIdx >= 0 ? layout.items.filter((i) => i.target === opts.selectedIdx || i.idx === opts.selectedIdx) : [];
    const main = sel.find((i) => i.idx === opts.selectedIdx) || sel[0];
    if (main) {
      const b = main.box;
      svg.appendChild(svgEl('rect', { x: b.x - 6, y: b.y - 6, width: b.w + 12, height: b.h + 12, fill: 'none', stroke: '#1d4ed8', 'stroke-width': 2, 'stroke-dasharray': '6 4', 'pointer-events': 'none', 'data-kind': 'selection' }, undefined, doc));
    }
  }
  if (opts.marquee) {
    const m = opts.marquee;
    svg.appendChild(svgEl('rect', { x: m.x, y: m.y, width: m.w, height: m.h, fill: 'rgba(29,78,216,0.08)', stroke: '#1d4ed8', 'stroke-width': 1, 'pointer-events': 'none', 'data-kind': 'marquee' }, undefined, doc));
  }
  return svg;
}
