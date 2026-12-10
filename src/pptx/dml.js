// DrawingML 해석(27단계): 테마 색/글꼴, 색 변환, 채움, 선, 도형 기하(SVG 경로). DOM 에 의존하지 않아 Node 시험에서 그대로 쓴다.
import { getAttr, elChildren, localName } from '../mindmap/xmlmini.js';
import { N_ } from '../common/i18n.js';

const kids = (el, n) => (el ? elChildren(el, n) : []);
const first = (el, n) => kids(el, n)[0] || null;

const SYS = { windowText: '#000000', window: '#ffffff', menuText: '#000000', menu: '#ffffff' };
const PRST = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', grey: '#808080',
  darkBlue: '#00008b', darkRed: '#8b0000', darkGreen: '#006400', orange: '#ffa500', purple: '#800080', lightGray: '#d3d3d3', silver: '#c0c0c0', cyan: '#00ffff', magenta: '#ff00ff',
};
const DEFAULT_THEME = { dk1: '#000000', lt1: '#ffffff', dk2: '#44546a', lt2: '#e7e6e6', accent1: '#4472c4', accent2: '#ed7d31', accent3: '#a5a5a5', accent4: '#ffc000', accent5: '#5b9bd5', accent6: '#70ad47', hlink: '#0563c1', folHlink: '#954f72' };
const DEFAULT_MAP = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4', accent5: 'accent5', accent6: 'accent6', hlink: 'hlink', folHlink: 'folHlink' };

const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
export function parseHex(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h || ''));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const toHex = (r, g, b) => '#' + hex2(r) + hex2(g) + hex2(b);

function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
function hsl2rgb(h, s, l) {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

// 테마 부품 -> { colors, major, minor }
export function parseTheme(part) {
  const out = { colors: { ...DEFAULT_THEME }, major: { latin: '', ea: '' }, minor: { latin: '', ea: '' }, bgFills: [], fills: [] };
  if (!part) return out;
  const te = first(part.root, 'themeElements');
  const cs = first(te, 'clrScheme');
  for (const c of cs ? cs.children.filter((x) => x.type === 'el') : []) {
    const key = localName(c.name);
    const v = first(c, 'srgbClr') ? getAttr(first(c, 'srgbClr'), 'val') : first(c, 'sysClr') ? getAttr(first(c, 'sysClr'), 'lastClr') || SYS[getAttr(first(c, 'sysClr'), 'val')] : null;
    const h = parseHex(v);
    if (h) out.colors[key] = toHex(...h);
  }
  const fs = first(te, 'fontScheme');
  for (const [k, n] of [['major', 'majorFont'], ['minor', 'minorFont']]) {
    const f = first(fs, n);
    out[k] = { latin: (first(f, 'latin') && getAttr(first(f, 'latin'), 'typeface')) || '', ea: (first(f, 'ea') && getAttr(first(f, 'ea'), 'typeface')) || '' };
  }
  const fmt = first(te, 'fmtScheme');
  out.fills = kids(first(fmt, 'fillStyleLst'));
  out.bgFills = kids(first(fmt, 'bgFillStyleLst'));
  return out;
}
export function parseClrMap(masterPart) {
  const m = masterPart && first(masterPart.root, 'clrMap');
  const map = { ...DEFAULT_MAP };
  if (m) for (const a of m.attrs) map[a.name] = a.value;
  return map;
}

// 색 선택 요소(srgbClr, schemeClr, sysClr, prstClr, scrgbClr, hslClr) -> { hex, alpha } | null. ctx: { theme, map, phClr }
export function colorOf(el, ctx) {
  if (!el) return null;
  const n = localName(el.name);
  let rgb = null;
  if (n === 'srgbClr') rgb = parseHex(getAttr(el, 'val'));
  else if (n === 'sysClr') rgb = parseHex(getAttr(el, 'lastClr') || SYS[getAttr(el, 'val')] || '#000000');
  else if (n === 'prstClr') rgb = parseHex(PRST[getAttr(el, 'val')] || '#000000');
  else if (n === 'scrgbClr') rgb = ['r', 'g', 'b'].map((k) => Math.round((Number(getAttr(el, k)) || 0) / 100000 * 255));
  else if (n === 'schemeClr') {
    const v = getAttr(el, 'val');
    if (v === 'phClr') rgb = parseHex(ctx && ctx.phClr) || [0, 0, 0];
    else {
      const map = (ctx && ctx.map) || DEFAULT_MAP;
      const th = (ctx && ctx.theme && ctx.theme.colors) || DEFAULT_THEME;
      rgb = parseHex(th[map[v] || v] || th[v]);
    }
  } else return null;
  if (!rgb) return null;
  let alpha = 1;
  for (const m of kids(el)) {
    const k = localName(m.name);
    const val = Number(getAttr(m, 'val')) / 100000;
    if (k === 'alpha') alpha = val;
    else if (k === 'lumMod' || k === 'lumOff' || k === 'satMod' || k === 'satOff') {
      const [h, s, l] = rgb2hsl(...rgb);
      const nl = k === 'lumMod' ? l * val : k === 'lumOff' ? l + val : l;
      const ns = k === 'satMod' ? s * val : k === 'satOff' ? s + val : s;
      rgb = hsl2rgb(h, Math.max(0, Math.min(1, ns)), Math.max(0, Math.min(1, nl)));
    } else if (k === 'tint') rgb = rgb.map((c) => 255 - (255 - c) * val);
    else if (k === 'shade') rgb = rgb.map((c) => c * val);
  }
  return { hex: toHex(...rgb), alpha };
}
export const cssColor = (c) => (c ? (c.alpha < 1 ? 'rgba(' + parseHex(c.hex).join(',') + ',' + Math.round(c.alpha * 1000) / 1000 + ')' : c.hex) : '');

const FILLS = ['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'];
export const isFillEl = (e) => e.type === 'el' && FILLS.includes(localName(e.name));
// spPr(또는 a:ln, 셀 속성 등) 안의 채움 -> { type: 'none'|'solid'|'grad'|'blip'|'patt'|'group'|null(지정 없음), css, rId }
export function fillOf(parent, ctx) {
  if (!parent) return { type: null };
  const f = parent.children.find(isFillEl);
  if (!f) return { type: null };
  const n = localName(f.name);
  if (n === 'noFill') return { type: 'none' };
  if (n === 'grpFill') return { type: 'group' };
  if (n === 'solidFill') {
    const c = colorOf(first(f, 'srgbClr') || kids(f)[0], ctx);
    return c ? { type: 'solid', css: cssColor(c), color: c } : { type: 'none' };
  }
  if (n === 'gradFill') {
    const stops = kids(first(f, 'gsLst'), 'gs').map((gs) => ({ pos: Number(getAttr(gs, 'pos')) / 1000, c: colorOf(kids(gs)[0], ctx) })).filter((s) => s.c);
    if (!stops.length) return { type: 'none' };
    const lst = stops.map((s) => cssColor(s.c) + ' ' + s.pos + '%').join(', ');
    const lin = first(f, 'lin');
    const path = first(f, 'path');
    const css = path ? 'radial-gradient(circle at center, ' + lst + ')' : 'linear-gradient(' + Math.round(((lin ? Number(getAttr(lin, 'ang')) / 60000 : 0) + 90) % 360) + 'deg, ' + lst + ')';
    return { type: 'grad', css, color: stops[0].c };
  }
  if (n === 'pattFill') {
    const c = colorOf(kids(first(f, 'fgClr'))[0], ctx);
    return c ? { type: 'patt', css: cssColor(c), color: c } : { type: 'none' };
  }
  const blip = first(f, 'blip');
  return { type: 'blip', rId: blip ? getAttr(blip, 'r:embed') : null, tile: !!first(f, 'tile') };
}
// a:ln -> { w(px), css, none, dash, head, tail } | null
export function lineOf(ln, ctx) {
  if (!ln) return null;
  const w = getAttr(ln, 'w');
  const fill = fillOf(ln, ctx);
  const dash = first(ln, 'prstDash') ? getAttr(first(ln, 'prstDash'), 'val') : null;
  const he = first(ln, 'headEnd');
  const te = first(ln, 'tailEnd');
  return {
    w: w != null ? Number(w) / 9525 : null,
    none: fill.type === 'none',
    css: fill.type === 'solid' ? fill.css : fill.color ? cssColor(fill.color) : null,
    dash,
    head: he && getAttr(he, 'type') && getAttr(he, 'type') !== 'none' ? getAttr(he, 'type') : null,
    tail: te && getAttr(te, 'type') && getAttr(te, 'type') !== 'none' ? getAttr(te, 'type') : null,
    has: true,
  };
}
export function dashArray(d, w) {
  const u = Math.max(1, w || 1);
  switch (d) {
    case 'dot': case 'sysDot': return [u, u * 2].join(' ');
    case 'dash': case 'sysDash': return [u * 4, u * 3].join(' ');
    case 'lgDash': return [u * 8, u * 3].join(' ');
    case 'dashDot': return [u * 4, u * 3, u, u * 3].join(' ');
    default: return '';
  }
}

// ---- 도형 기하. 좌표는 도형의 실제 크기(px) 기준.
const num = (v, d) => (v == null || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
export function adjOf(sp, name, dflt) {
  const av = first(sp, 'avLst');
  for (const g of kids(av, 'gd')) {
    if (getAttr(g, 'name') === name) {
      const m = /^val\s+(-?\d+)/.exec(getAttr(g, 'fmla') || '');
      if (m) return Number(m[1]);
    }
  }
  return dflt;
}
const f2 = (x) => Math.round(x * 100) / 100;
const P = (...a) => a.map(f2).join(' ');
function rrect(w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  return 'M' + P(r, 0) + 'H' + f2(w - r) + 'A' + P(r, r) + ' 0 0 1 ' + P(w, r) + 'V' + f2(h - r) + 'A' + P(r, r) + ' 0 0 1 ' + P(w - r, h) + 'H' + f2(r) + 'A' + P(r, r) + ' 0 0 1 ' + P(0, h - r) + 'V' + f2(r) + 'A' + P(r, r) + ' 0 0 1 ' + P(r, 0) + 'Z';
}
function star(w, h, n, inner) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 ? inner : 1;
    pts.push([w / 2 + Math.cos(a) * r * (w / 2), h / 2 + Math.sin(a) * r * (h / 2)]);
  }
  return 'M' + pts.map((p) => P(...p)).join('L') + 'Z';
}
// 100 x 100 단위 경로(M, L, C, Z 만)를 w x h 로 늘린다
function unit(d, w, h) {
  let i = 0;
  return d.replace(/-?\d+(\.\d+)?/g, (m) => f2(Number(m) * (i++ % 2 ? h : w) / 100));
}
const HEART = 'M50 92C8 58 0 30 22 12C38 0 50 14 50 26C50 14 62 0 78 12C100 30 92 58 50 92Z';
const BOLT = 'M58 0L18 56H44L36 100L82 38H54Z';

// 반환: { d, closed, fillable } | null(= 그리기 없는 도형)
export function presetPath(prst, w, h, sp) {
  const ss = Math.min(w, h);
  const a = (n, d) => adjOf(sp, n, d);
  switch (prst) {
    case 'rect': case 'flowChartProcess': case 'flowChartPredefinedProcess': case 'flowChartInternalStorage': case 'frame': case 'snip1Rect': case 'snipRoundRect': case 'round1Rect': case 'round2SameRect':
      return { d: 'M0 0H' + f2(w) + 'V' + f2(h) + 'H0Z' };
    case 'roundRect': case 'flowChartAlternateProcess': return { d: rrect(w, h, (ss * a('adj', 16667)) / 100000) };
    case 'flowChartTerminator': return { d: rrect(w, h, h / 2) };
    case 'ellipse': case 'flowChartConnector': case 'smileyFace': case 'cloud': case 'donut': case 'noSmoking': case 'flowChartSummingJunction': case 'flowChartOr':
      return { d: 'M0 ' + f2(h / 2) + 'A' + P(w / 2, h / 2) + ' 0 1 0 ' + P(w, h / 2) + 'A' + P(w / 2, h / 2) + ' 0 1 0 ' + P(0, h / 2) + 'Z' };
    case 'triangle': { const x = (w * a('adj', 50000)) / 100000; return { d: 'M0 ' + f2(h) + 'L' + P(x, 0) + 'L' + P(w, h) + 'Z' }; }
    case 'rtTriangle': return { d: 'M0 0L' + P(0, h) + 'L' + P(w, h) + 'Z' };
    case 'diamond': case 'flowChartDecision': return { d: 'M' + P(w / 2, 0) + 'L' + P(w, h / 2) + 'L' + P(w / 2, h) + 'L' + P(0, h / 2) + 'Z' };
    case 'parallelogram': case 'flowChartData': { const x = Math.min((ss * a('adj', 25000)) / 100000, w); return { d: 'M0 ' + f2(h) + 'L' + P(x, 0) + 'L' + P(w, 0) + 'L' + P(w - x, h) + 'Z' }; }
    case 'trapezoid': case 'flowChartManualOperation': { const x = Math.min((ss * a('adj', 25000)) / 100000, w / 2); return { d: 'M0 ' + f2(h) + 'L' + P(x, 0) + 'L' + P(w - x, 0) + 'L' + P(w, h) + 'Z' }; }
    case 'pentagon': return { d: 'M' + P(w / 2, 0) + 'L' + P(w, h * 0.38) + 'L' + P(w * 0.81, h) + 'L' + P(w * 0.19, h) + 'L' + P(0, h * 0.38) + 'Z' };
    case 'homePlate': { const x = w - Math.min((ss * a('adj', 50000)) / 100000, w); return { d: 'M0 0L' + P(x, 0) + 'L' + P(w, h / 2) + 'L' + P(x, h) + 'L' + P(0, h) + 'Z' }; }
    case 'chevron': { const x = Math.min((ss * a('adj', 50000)) / 100000, w); return { d: 'M0 0L' + P(w - x, 0) + 'L' + P(w, h / 2) + 'L' + P(w - x, h) + 'L' + P(0, h) + 'L' + P(x, h / 2) + 'Z' }; }
    case 'hexagon': { const x = Math.min((ss * a('adj', 25000)) / 100000, w / 2); return { d: 'M' + P(0, h / 2) + 'L' + P(x, 0) + 'L' + P(w - x, 0) + 'L' + P(w, h / 2) + 'L' + P(w - x, h) + 'L' + P(x, h) + 'Z' }; }
    case 'octagon': { const x = Math.min((ss * a('adj', 29289)) / 100000, w / 2, h / 2); return { d: 'M' + P(0, x) + 'L' + P(x, 0) + 'L' + P(w - x, 0) + 'L' + P(w, x) + 'L' + P(w, h - x) + 'L' + P(w - x, h) + 'L' + P(x, h) + 'L' + P(0, h - x) + 'Z' }; }
    case 'rightArrow': case 'leftArrow': {
      const th = a('adj1', 50000) / 100000;
      const dx = Math.min((ss * a('adj2', 50000)) / 100000, w);
      const y1 = (h * (1 - th)) / 2;
      const y2 = h - y1;
      const pts = [[0, y1], [w - dx, y1], [w - dx, 0], [w, h / 2], [w - dx, h], [w - dx, y2], [0, y2]];
      const m = prst === 'leftArrow' ? pts.map(([x, y]) => [w - x, y]) : pts;
      return { d: 'M' + m.map((p) => P(...p)).join('L') + 'Z' };
    }
    case 'upArrow': case 'downArrow': {
      const th = a('adj1', 50000) / 100000;
      const dy = Math.min((ss * a('adj2', 50000)) / 100000, h);
      const x1 = (w * (1 - th)) / 2;
      const x2 = w - x1;
      const pts = [[x1, h], [x1, dy], [0, dy], [w / 2, 0], [w, dy], [x2, dy], [x2, h]];
      const m = prst === 'downArrow' ? pts.map(([x, y]) => [x, h - y]) : pts;
      return { d: 'M' + m.map((p) => P(...p)).join('L') + 'Z' };
    }
    case 'plus': case 'mathPlus': { const x = (ss * a('adj', 25000)) / 100000; return { d: 'M' + P(x, 0) + 'H' + f2(w - x) + 'V' + f2(x) + 'H' + f2(w) + 'V' + f2(h - x) + 'H' + f2(w - x) + 'V' + f2(h) + 'H' + f2(x) + 'V' + f2(h - x) + 'H0V' + f2(x) + 'H' + f2(x) + 'Z' }; }
    case 'star4': return { d: star(w, h, 4, 0.38) };
    case 'star5': return { d: star(w, h, 5, 0.382) };
    case 'star6': return { d: star(w, h, 6, 0.577) };
    case 'star8': return { d: star(w, h, 8, 0.7) };
    case 'heart': return { d: unit(HEART, w, h) };
    case 'lightningBolt': return { d: unit(BOLT, w, h) };
    case 'wedgeRectCallout': case 'wedgeRoundRectCallout': case 'wedgeEllipseCallout': {
      const tx = w / 2 + (w * a('adj1', -20833)) / 100000;
      const ty = h / 2 + (h * a('adj2', 62500)) / 100000;
      return { d: 'M0 0H' + f2(w) + 'V' + f2(h) + 'H' + f2(w * 0.62) + 'L' + P(tx, ty) + 'L' + P(w * 0.3, h) + 'H0Z' };
    }
    case 'line': case 'straightConnector1': case 'bentConnector1': return { d: 'M0 0L' + P(w, h), open: true };
    case 'bentConnector2': return { d: 'M0 0H' + f2(w) + 'V' + f2(h), open: true };
    case 'bentConnector3': case 'bentConnector4': case 'bentConnector5': { const x = (w * a('adj1', 50000)) / 100000; return { d: 'M0 0H' + f2(x) + 'V' + f2(h) + 'H' + f2(w), open: true }; }
    case 'curvedConnector2': case 'curvedConnector3': case 'curvedConnector4': case 'curvedConnector5':
      return { d: 'M0 0C' + P(w / 2, 0) + ' ' + P(w / 2, h) + ' ' + P(w, h), open: true };
    default: return null;
  }
}
// 사용자 지정 기하(a:custGeom) -> 경로
export function custGeomPath(cg, w, h) {
  const out = [];
  for (const p of kids(first(cg, 'pathLst'), 'path')) {
    const pw = num(getAttr(p, 'w'), 0) || w;
    const ph = num(getAttr(p, 'h'), 0) || h;
    const X = (v) => f2((Number(v) / pw) * w);
    const Y = (v) => f2((Number(v) / ph) * h);
    const pt = (e) => X(getAttr(e, 'x')) + ' ' + Y(getAttr(e, 'y'));
    let d = '';
    for (const c of kids(p)) {
      const k = localName(c.name);
      const pts = kids(c, 'pt');
      if (k === 'moveTo' && pts[0]) d += 'M' + pt(pts[0]);
      else if (k === 'lnTo' && pts[0]) d += 'L' + pt(pts[0]);
      else if (k === 'cubicBezTo' && pts.length >= 3) d += 'C' + pts.map(pt).join(' ');
      else if (k === 'quadBezTo' && pts.length >= 2) d += 'Q' + pts.map(pt).join(' ');
      else if (k === 'close') d += 'Z';
    }
    if (d) out.push({ d, noFill: getAttr(p, 'fill') === 'none', noStroke: getAttr(p, 'stroke') === '0' });
  }
  return out;
}

export const INSERT_SHAPES = [
  { prst: 'rect', label: N_('사각형') }, { prst: 'roundRect', label: N_('둥근 사각형') }, { prst: 'ellipse', label: N_('타원') },
  { prst: 'triangle', label: N_('이등변 삼각형') }, { prst: 'rtTriangle', label: N_('직각 삼각형') }, { prst: 'diamond', label: N_('마름모') },
  { prst: 'parallelogram', label: N_('평행 사변형') }, { prst: 'trapezoid', label: N_('사다리꼴') }, { prst: 'pentagon', label: N_('오각형') },
  { prst: 'hexagon', label: N_('육각형') }, { prst: 'octagon', label: N_('팔각형') }, { prst: 'rightArrow', label: N_('오른쪽 화살표') },
  { prst: 'leftArrow', label: N_('왼쪽 화살표') }, { prst: 'upArrow', label: N_('위쪽 화살표') }, { prst: 'downArrow', label: N_('아래쪽 화살표') },
  { prst: 'chevron', label: N_('갈매기형 수장') }, { prst: 'homePlate', label: N_('오각형 화살표') }, { prst: 'plus', label: N_('더하기') },
  { prst: 'star5', label: N_('별 5개') }, { prst: 'star4', label: N_('별 4개') }, { prst: 'heart', label: N_('하트') },
  { prst: 'lightningBolt', label: N_('번개') }, { prst: 'wedgeRectCallout', label: N_('말풍선') }, { prst: 'line', label: N_('선') },
];
