// 45단계: 차트를 SVG 로 그린다. 글과 색은 svgsafe 를 거친다. 표의 칸이 곧 자료표이므로 따로 표를 두지 않는다.
import { t } from '../../common/i18n.js';
import { svgEl } from '../../common/svgsafe.js';
import { COLORS } from './chartxml.js';

const INK = '#191919';
const INK2 = '#666666';
const GRID = '#e3e3e3';
const FONT = 'sans-serif';
export const fmt = (v) => (v == null ? '' : Number(v.toPrecision(12)).toLocaleString('ko-KR', { maximumFractionDigits: 6 }));

// 보기 좋은 눈금: 0 을 항상 포함한다(막대의 길이가 값이므로)
export function niceTicks(min, max, count = 5) {
  const lo = Math.min(0, min);
  let hi = Math.max(0, max);
  if (lo === hi) hi = 1;
  const raw = (hi - lo) / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw * 0.999);
  const out = [];
  for (let i = Math.floor(lo / step + 1e-9); i <= Math.ceil(hi / step - 1e-9); i++) out.push(Number((i * step).toPrecision(12)));
  return out;
}
const width = (s, size) => [...s].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2e80 ? size : size * 0.58), 0);
function clip(s, max, size) { if (width(s, size) <= max) return s; let o = s; while (o && width(o + '…', size) > max) o = [...o].slice(0, -1).join(''); return o + '…'; }
// 기준선 쪽은 네모, 값 쪽은 둥근 막대
function barPath(x, y, w, h, side, r0) {
  const r = Math.max(0, Math.min(r0, w / 2, h / 2, side === 'l' || side === 'r' ? w : h));
  const q = (dx, dy, ex, ey) => 'q' + dx + ',' + dy + ' ' + ex + ',' + ey;
  if (side === 't') return `M${x},${y + h}V${y + r}${q(0, -r, r, -r)}H${x + w - r}${q(r, 0, r, r)}V${y + h}Z`;
  if (side === 'b') return `M${x},${y}V${y + h - r}${q(0, r, r, r)}H${x + w - r}${q(r, 0, r, -r)}V${y}Z`;
  if (side === 'r') return `M${x},${y}H${x + w - r}${q(r, 0, r, r)}V${y + h - r}${q(0, r, -r, r)}H${x}Z`;
  return `M${x + w},${y}H${x + r}${q(-r, 0, -r, r)}V${y + h - r}${q(0, r, r, r)}H${x + w}Z`;
}

// spec, data(readData 결과), 크기 -> svg 요소
export function drawChart(spec, data, W, H, doc = globalThis.document) {
  const svg = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': spec.title || t('차트') }, null, doc);
  const add = (tag, a, text, parent = svg) => { const e = svgEl(tag, a, text, doc); parent.appendChild(e); return e; };
  const txt = (x, y, s, a = {}) => add('text', { x, y, 'font-size': 11, 'font-family': FONT, fill: INK2, ...a }, s);
  const tip = (e, s) => e.appendChild(svgEl('title', {}, s, doc));
  let top = 12;
  if (spec.title) { txt(W / 2, 22, clip(spec.title, W - 60, 14), { 'font-size': 14, 'font-weight': 'bold', fill: INK, 'text-anchor': 'middle' }); top = 36; }
  const msg = (s) => { txt(W / 2, H / 2, clip(s, W - 20, 12), { 'font-size': 12, 'text-anchor': 'middle' }); return svg; };
  if (spec.type === 'other') return msg(t('이 차트는 미리보기만 없고, 저장하면 그대로 남습니다.'));
  const vals = data.series.flatMap((s) => s.values).filter((v) => v !== null);
  if (!vals.length) return msg(t('차트로 그릴 숫자가 없습니다.'));
  const color = (si) => COLORS[data.series[si].i % COLORS.length];
  const n = data.cats.length;
  const pie = spec.type === 'pie';
  // 범례: 계열이 둘 이상이거나 원 차트일 때
  const names = pie ? data.cats : data.series.map((s, i) => s.name || t('계열 {n}', { n: i + 1 }));
  let bottom = 10;
  if (pie || names.length > 1) {
    const rows = [[]]; let x = 0;
    names.slice(0, 40).forEach((nm, i) => { const s = clip(nm, 130, 11); const w = width(s, 11) + 26; if (x + w > W - 24 && rows[rows.length - 1].length) { rows.push([]); x = 0; } rows[rows.length - 1].push([s, x, w, i]); x += w; });
    const show = rows.slice(0, 3);
    show.forEach((row, k) => { const total = row.reduce((a, b) => a + b[2], 0); const y = H - 12 - (show.length - 1 - k) * 16; for (const [s, rx, , i] of row) { const lx = (W - total) / 2 + rx; add('rect', { x: lx, y: y - 9, width: 10, height: 10, rx: 2, fill: pie ? COLORS[i % COLORS.length] : color(i) }); txt(lx + 14, y, s); } });
    bottom = 14 + show.length * 16;
  }
  if (pie) {
    const v = data.series[0].values.map((x) => (x > 0 ? x : 0));
    const sum = v.reduce((a, b) => a + b, 0);
    if (!sum) return msg(t('차트로 그릴 숫자가 없습니다.'));
    const R = Math.max(10, Math.min(W / 2 - 40, (H - top - bottom) / 2 - 6));
    const cx = W / 2; const cy = top + (H - top - bottom) / 2;
    let a = -Math.PI / 2;
    v.forEach((x, i) => {
      if (!x) return;
      const f = x / sum; const b = a + f * 2 * Math.PI;
      const pt = (ang, r) => [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r];
      const at = { fill: COLORS[i % COLORS.length], stroke: '#ffffff', 'stroke-width': 2, 'stroke-linejoin': 'round' };
      const e = f > 0.9999 ? add('circle', { cx, cy, r: R, ...at }) : add('path', { d: `M${cx},${cy}L${pt(a, R).join(',')}A${R},${R} 0 ${f > 0.5 ? 1 : 0} 1 ${pt(b, R).join(',')}Z`, ...at });
      const pc = (f * 100).toFixed(f < 0.1 ? 1 : 0) + '%';
      tip(e, data.cats[i] + ': ' + fmt(x) + ' (' + pc + ')');
      // 비율은 조각 바깥에 본문색으로 적는다(좁은 조각은 설명 풍선으로)
      if (f >= 0.05) { const [px, py] = pt((a + b) / 2, R + 14); txt(px, py + 4, pc, { 'text-anchor': 'middle', fill: INK }); }
      a = b;
    });
    return svg;
  }
  const ticks = niceTicks(Math.min(...vals), Math.max(...vals), Math.max(2, Math.min(6, Math.floor((spec.type === 'bar' ? W / 90 : (H - top - bottom) / 40)))));
  const [lo, hi] = [ticks[0], ticks[ticks.length - 1]];
  const labelW = Math.max(...ticks.map((v) => width(fmt(v), 11)));
  const horiz = spec.type === 'bar';
  const catW = horiz ? Math.min(W * 0.35, Math.max(...data.cats.slice(0, 500).map((s) => width(s, 11)))) : 0;
  const L = 14 + (horiz ? catW : labelW); const Rr = W - 16; const T = top + 4; const B = H - bottom - 20;
  const len = horiz ? Rr - L : B - T;
  if (Rr - L < 20 || B - T < 20) return msg(t('차트를 더 크게 늘려 주세요.'));
  const pos = (v) => (horiz ? L + ((v - lo) / (hi - lo)) * len : B - ((v - lo) / (hi - lo)) * len);
  for (const v of ticks) {
    const p = pos(v); const zero = v === 0;
    add('line', horiz ? { x1: p, x2: p, y1: T, y2: B, stroke: zero ? '#a8a8a8' : GRID, 'stroke-width': 1 } : { x1: L, x2: Rr, y1: p, y2: p, stroke: zero ? '#a8a8a8' : GRID, 'stroke-width': 1 });
    if (horiz) txt(p, B + 15, fmt(v), { 'text-anchor': 'middle' }); else txt(L - 6, p + 4, fmt(v), { 'text-anchor': 'end' });
  }
  const band = (horiz ? B - T : Rr - L) / n;
  const every = Math.max(1, Math.ceil((horiz ? 14 : Math.min(60, Math.max(...data.cats.map((s) => width(s, 11))) + 8)) / band));
  data.cats.forEach((s, i) => {
    if (i % every) return;
    const c = (horiz ? T : L) + band * (i + 0.5);
    if (horiz) txt(L - 6, c + 4, clip(s, catW, 11), { 'text-anchor': 'end' }); else txt(c, B + 15, clip(s, band * every - 4, 11), { 'text-anchor': 'middle' });
  });
  const label = (si, i, v) => data.cats[i] + (names.length > 1 || data.series[si].name ? ' · ' + names[si] : '') + ': ' + fmt(v);
  if (spec.type === 'line') {
    const px = (i) => L + band * (i + 0.5);
    data.series.forEach((s, si) => {
      const col = color(si);
      let d = ''; let pen = false;
      s.values.forEach((v, i) => { if (v === null) { pen = false; return; } d += (pen ? 'L' : 'M') + px(i) + ',' + pos(v); pen = true; });
      add('path', { d, fill: 'none', stroke: col, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
      s.values.forEach((v, i) => {
        if (v === null) return;
        if (n <= 40) add('circle', { cx: px(i), cy: pos(v), r: 4, fill: col, stroke: '#ffffff', 'stroke-width': 2 });
        tip(add('circle', { cx: px(i), cy: pos(v), r: Math.min(12, Math.max(4, band / 2)), fill: '#ffffff', 'fill-opacity': 0 }), label(si, i, v));
      });
    });
    return svg;
  }
  const k = data.series.length;
  const gap = band / k > 6 ? 2 : 0;
  const bw = Math.max(1, Math.min(24, (band * 0.76 - gap * (k - 1)) / k));
  const group = bw * k + gap * (k - 1);
  const zero = pos(0);
  data.series.forEach((s, si) => s.values.forEach((v, i) => {
    if (v === null) return;
    const c = (horiz ? T : L) + band * (i + 0.5) - group / 2 + si * (bw + gap);
    const p = pos(v); const h = Math.abs(p - zero);
    const d = horiz ? barPath(Math.min(p, zero), c, h, bw, v < 0 ? 'l' : 'r', 4) : barPath(c, Math.min(p, zero), bw, h, v < 0 ? 'b' : 't', 4);
    tip(add('path', { d, fill: color(si) }), label(si, i, v));
    // 값은 계열이 하나이고 자리가 넉넉할 때만 막대 끝에 적는다
    if (k === 1 && n <= 12) { const s1 = fmt(v); if (horiz) { const w = width(s1, 11); if (v >= 0 && p + w + 6 < W) txt(p + 5, c + bw / 2 + 4, s1, { fill: INK }); } else if (width(s1, 11) < band && v >= 0) txt(c + bw / 2, p - 5, s1, { 'text-anchor': 'middle', fill: INK }); }
  }));
  return svg;
}
