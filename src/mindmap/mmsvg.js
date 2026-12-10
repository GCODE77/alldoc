// 배치 결과를 SVG 로 만든다. svgsafe.js 의 svgEl(createElementNS + setAttribute + textContent)만 쓰고 마크업 문자열 조립은 하지 않는다.
// 문서 안의 글과 색은 신뢰하지 않는다: 색은 safeColor 를 거치고(url( 등은 기본색으로), 글은 textContent 로만 넣는다.
import { t } from '../common/i18n.js';
import { svgEl, safeColor } from './../common/svgsafe.js';
import { PAD_X, PAD_Y, INDICATOR_W } from './mmlayout.js';

const PALETTE = ['#1e3a8a', '#dbeafe', '#dcfce7', '#fef3c7', '#fce7f3', '#ede9fe'];
const EDGE = '#8a96a8';

// 배경이 어두우면 흰 글자, 아니면 짙은 글자
function textOn(fill) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})/i.exec(fill);
  if (!m) return '#111827';
  let h = m[1];
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 140 ? '#ffffff' : '#111827';
}

// opts: { selectedIdx, zoom, doc, edgeStyle('curve'|'straight'|'elbow', 기본 curve), edgeColor(기본 회색) }
export function buildSvg(layout, opts = {}) {
  const doc = opts.doc || globalThis.document;
  const z = opts.zoom || 1;
  const W = layout.width;
  const H = layout.height;
  const svg = svgEl('svg', { xmlns: 'http://www.w3.org/2000/svg', width: Math.round(W * z), height: Math.round(H * z), viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': t('마인드맵') }, undefined, doc);
  const edges = svgEl('g', { class: 'mm-edges' }, undefined, doc);
  const nodes = svgEl('g', { class: 'mm-nodes' }, undefined, doc);
  svg.append(edges, nodes);
  const L = layout.nodes;
  const dflEdge = safeColor(opts.edgeColor, '') && safeColor(opts.edgeColor, '') !== 'none' ? safeColor(opts.edgeColor, '') : EDGE;
  const dflStyle = ['curve', 'straight', 'elbow'].includes(opts.edgeStyle) ? opts.edgeStyle : 'curve';
  for (const r of L) {
    if (r.parent >= 0) {
      const p = L[r.parent];
      const left = r.side === 'l';
      const x1 = left ? p.x : p.x + p.w;
      const y1 = p.y + p.h / 2;
      const x2 = left ? r.x + r.w : r.x;
      const y2 = r.y + r.h / 2;
      const mx = (x1 + x2) / 2 + (left ? -8 : 8);
      const st = ['curve', 'straight', 'elbow'].includes(r.node.lineStyle) ? r.node.lineStyle : dflStyle;
      const lc = safeColor(r.node.lineColor, '');
      const stroke = lc && lc !== 'none' ? lc : dflEdge;
      const d = st === 'straight' ? 'M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2 : st === 'elbow' ? 'M' + x1 + ' ' + y1 + ' H' + (x1 + x2) / 2 + ' V' + y2 + ' H' + x2 : 'M' + x1 + ' ' + y1 + ' C' + mx + ' ' + y1 + ' ' + mx + ' ' + y2 + ' ' + x2 + ' ' + y2;
      edges.appendChild(svgEl('path', { d, fill: 'none', stroke, 'stroke-width': 2, 'data-edge': r.idx }, undefined, doc));
    }
  }
  for (const r of L) {
    const n = r.node;
    const sel = r.idx === opts.selectedIdx;
    const dflt = r.depth === 0 ? PALETTE[0] : PALETTE[1 + ((r.depth - 1) % 5)];
    const fill = safeColor(n.fill, dflt) === 'none' ? dflt : safeColor(n.fill, dflt);
    const tcol = safeColor(n.color, '') && safeColor(n.color, '') !== 'none' ? safeColor(n.color, '') : textOn(fill);
    const g = svgEl('g', { 'data-id': r.idx, 'data-kind': 'node', role: 'button', tabindex: 0, 'aria-label': (n.text || t('(빈 가지)')).slice(0, 200) + (sel ? t(' (선택됨)') : '') }, undefined, doc);
    g.appendChild(svgEl('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx: 9, ry: 9, fill, stroke: sel ? '#1d4ed8' : '#64748b', 'stroke-width': sel ? 3.5 : 1 }, undefined, doc));
    const fs0 = r.fs || 14;
    const lh0 = r.lh || 19;
    const tattrs = { x: r.x + PAD_X, y: r.y + PAD_Y + fs0, 'font-size': fs0, fill: tcol, 'font-family': 'sans-serif' };
    if (n.bold) tattrs['font-weight'] = 'bold';
    const tx = svgEl('text', tattrs, undefined, doc);
    r.lines.forEach((ln, i) => tx.appendChild(svgEl('tspan', { x: r.x + PAD_X, y: r.y + PAD_Y + fs0 + i * lh0 }, ln, doc)));
    g.appendChild(tx);
    nodes.appendChild(g);
    // 메모, 링크 표시(누를 수 있음)
    let slot = 0;
    for (const [kind, on, glyph, label] of [['link', !!n.link, '↗', t('링크 열기')], ['memo', !!n.memo, '≡', t('메모 보기')]]) {
      if (!on) continue;
      const cx = r.x + r.w - 9 - slot * INDICATOR_W;
      const cy = r.y + 11;
      const ig = svgEl('g', { 'data-id': r.idx, 'data-kind': kind, role: 'button', tabindex: 0, 'aria-label': label }, undefined, doc);
      ig.appendChild(svgEl('circle', { cx, cy, r: 7, fill: '#ffffff', stroke: '#64748b', 'stroke-width': 1 }, undefined, doc));
      ig.appendChild(svgEl('text', { x: cx, y: cy + 4, 'text-anchor': 'middle', 'font-size': 11, fill: '#111827', 'font-family': 'sans-serif', 'pointer-events': 'none' }, glyph, doc));
      nodes.appendChild(ig);
      slot++;
    }
    if (r.kids) {
      const tg = svgEl('g', { 'data-id': r.idx, 'data-kind': 'toggle', role: 'button', tabindex: 0, 'aria-label': r.folded ? t('가지 펼치기') : t('가지 접기') }, undefined, doc);
      const cx = r.side === 'l' ? r.x - 15 : r.x + r.w + 15;
      const cy = r.y + r.h / 2;
      tg.appendChild(svgEl('circle', { cx, cy, r: 22, fill: 'transparent', stroke: 'none' }, undefined, doc)); // 누르기 쉬운 넓은 영역
      tg.appendChild(svgEl('circle', { cx, cy, r: 10, fill: '#ffffff', stroke: '#64748b', 'stroke-width': 1.5 }, undefined, doc));
      tg.appendChild(svgEl('text', { x: cx, y: cy + 5, 'text-anchor': 'middle', 'font-size': 15, fill: '#111827', 'font-family': 'sans-serif', 'pointer-events': 'none' }, r.folded ? '+' : '−', doc));
      nodes.appendChild(tg);
    }
  }
  return svg;
}
