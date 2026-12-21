// 35A·36A·37A 도형(사각형, 타원, 오른쪽 화살표, 글상자, 별, 선, 둥근 사각형, 삼각형)과 그룹(wpg):
// 읽기(wps/wpg 도형 -> 편집용 span 속성), 화면 CSS, 쓰기(DrawingML). 회전은 a:xfrm rot(1/60000도).
// DOM 에 의존하지 않는다(노드 시험). 고치지 않은 도형은 원래 XML(w:r 전체)을 그대로 다시 쓴다.
import { getAttr, localName, textOf, escapeText, escapeAttr } from '../mindmap/xmlmini.js';

export const SHAPE_KINDS = ['rect', 'ellipse', 'arrow', 'textbox', 'star', 'line', 'roundrect', 'triangle'];
const PRST = { rect: 'rect', ellipse: 'ellipse', arrow: 'rightArrow', textbox: 'rect', star: 'star5', line: 'line', roundrect: 'roundRect', triangle: 'triangle' };
const KIND_OF = { rect: 'rect', ellipse: 'ellipse', rightArrow: 'arrow', star5: 'star', line: 'line', straightConnector1: 'line', roundRect: 'roundrect', triangle: 'triangle' };
const NAMES = { rect: 'Rectangle', ellipse: 'Oval', arrow: 'Right Arrow', textbox: 'Text Box', star: '5-Point Star', line: 'Straight Connector', roundrect: 'Rounded Rectangle', triangle: 'Isosceles Triangle', group: 'Group' };
const EMU_PX = 9525;
const DEF = { fill: { textbox: 'FFFFFF', other: '4472C4' }, line: { textbox: '000000', other: '2F528F' } };
const NS_WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape';
const NS_WPG = 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup';
const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const NS_WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';

const hex = (v) => (typeof v === 'string' && /^[0-9A-Fa-f]{6}$/.test(v) ? v.toUpperCase() : '');
const kidsOf = (el, name) => el.children.filter((c) => c.type === 'el' && (name == null || c.name === name));
const kid = (el, name) => (el ? kidsOf(el, name)[0] || null : null);
function findAll(el, name, out = []) {
  for (const c of el.children) {
    if (c.type !== 'el') continue;
    if (c.name === name) out.push(c);
    findAll(c, name, out);
  }
  return out;
}
const one = (el, name) => findAll(el, name)[0] || null;
const px = (emu) => { const n = Number(emu); return Number.isFinite(n) ? Math.round(n / EMU_PX) : NaN; };
const isOn = (v) => v === '1' || v === 'true';
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
// 각도를 0~359 정수로
export const normRot = (deg) => { const n = Math.round(num(deg, 0)) % 360; return n < 0 ? n + 360 : n; };

function colorOf(parent) {
  if (!parent) return '';
  if (kid(parent, 'a:noFill')) return 'none';
  const sf = kid(parent, 'a:solidFill');
  const c = sf && kid(sf, 'a:srgbClr');
  return c ? hex(getAttr(c, 'val')) : '';
}

// 서명: 고쳤는지 비교하는 값 모음
export function shapeSig(a) {
  return [a['data-shp'], a['data-x'], a['data-y'], a['data-w'], a['data-h'], a['data-fill'] || '', a['data-line'] || '', a['data-txt'] || '', a['data-mode'], a['data-rot'] || '0'].join('|') + (a['data-flip'] ? '|f' + a['data-flip'] : '');
}
export function groupSig(a, kids) {
  return shapeSig(a) + '#' + kids.map(shapeSig).join('#');
}

// wps:wsp 하나 -> 속성(위치·크기는 xfrm 기준, 그룹 안 도형용) 또는 null
function parseWsp(wsp, needXfrm) {
  const spPr = kid(wsp, 'wps:spPr');
  if (!spPr) return null;
  const geo = kid(spPr, 'a:prstGeom');
  if (!geo) return null;
  const xfrm = kid(spPr, 'a:xfrm');
  const rotRaw = xfrm ? Number(getAttr(xfrm, 'rot') || 0) : 0;
  if (!Number.isFinite(rotRaw)) return null;
  const prst = getAttr(geo, 'prst');
  const cnv = kid(wsp, 'wps:cNvSpPr');
  const isTb = cnv && getAttr(cnv, 'txBox') === '1';
  let kind = KIND_OF[prst];
  if (!kind) return null;
  // 38A: 뒤집기(flipH/flipV)는 모든 모양에서 읽고 고친다(37A 는 선만)
  const flip = xfrm ? (isOn(getAttr(xfrm, 'flipH')) ? 'h' : '') + (isOn(getAttr(xfrm, 'flipV')) ? 'v' : '') : '';
  if (kind === 'rect' && isTb) kind = 'textbox';
  let txt = '';
  const txbx = kid(wsp, 'wps:txbx');
  if (txbx) {
    const tc = kid(txbx, 'w:txbxContent');
    if (!tc) return null;
    if (one(tc, 'w:tbl') || one(tc, 'w:drawing') || one(tc, 'w:pict') || one(tc, 'w:fldChar')) return null;
    txt = kidsOf(tc, 'w:p').map((p) => findAll(p, 'w:t').map(textOf).join('')).join('\n');
  }
  const a = { 'data-shp': kind, 'data-fill': colorOf(spPr), 'data-line': colorOf(kid(spPr, 'a:ln')), 'data-txt': txt };
  const rot = normRot(rotRaw / 60000);
  if (rot) a['data-rot'] = String(rot);
  if (flip) a['data-flip'] = flip;
  if (needXfrm) {
    const off = kid(xfrm, 'a:off');
    const ext = kid(xfrm, 'a:ext');
    if (!off || !ext) return null;
    a.ox = Number(getAttr(off, 'x'));
    a.oy = Number(getAttr(off, 'y'));
    a.cx = Number(getAttr(ext, 'cx'));
    a.cy = Number(getAttr(ext, 'cy'));
    if (![a.ox, a.oy, a.cx, a.cy].every(Number.isFinite)) return null;
  }
  return a;
}

// wp:anchor / wp:inline -> 위치 속성 또는 null
function parseBox(run, allowZero) {
  const anchors = findAll(run, 'wp:anchor');
  const inlines = findAll(run, 'wp:inline');
  if (anchors.length + inlines.length !== 1) return null;
  const box = anchors[0] || inlines[0];
  const mode = anchors.length ? 'a' : 'i';
  const ext = kid(box, 'wp:extent');
  const w = px(ext && getAttr(ext, 'cx'));
  const h = px(ext && getAttr(ext, 'cy'));
  if (!(w >= 0 && h >= 0) || (!allowZero && !(w > 0 && h > 0)) || (allowZero && w + h <= 0)) return null;
  let x = 0;
  let y = 0;
  const a = { 'data-mode': mode };
  if (mode === 'a') {
    const ph = kid(box, 'wp:positionH');
    const pv = kid(box, 'wp:positionV');
    const oh = ph && kid(ph, 'wp:posOffset');
    const ov = pv && kid(pv, 'wp:posOffset');
    if (!oh || !ov) return null;
    x = px(textOf(oh));
    y = px(textOf(ov));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    a['data-rh'] = getAttr(ph, 'relativeFrom') || 'column';
    a['data-rv'] = getAttr(pv, 'relativeFrom') || 'paragraph';
  }
  Object.assign(a, { 'data-x': String(x), 'data-y': String(y), 'data-w': String(w), 'data-h': String(h) });
  const dp = kid(box, 'wp:docPr');
  const id = dp && getAttr(dp, 'id');
  if (id && /^\d+$/.test(id)) a['data-dpid'] = id;
  return a;
}

const ORDER = ['data-shp', 'data-x', 'data-y', 'data-w', 'data-h', 'data-fill', 'data-line', 'data-txt', 'data-mode'];
function ordered(a) {
  const o = {};
  for (const k of ORDER) if (a[k] !== undefined) o[k] = a[k];
  for (const [k, v] of Object.entries(a)) if (!(k in o)) o[k] = v;
  return o;
}

// w:r 요소 하나 -> 편집할 수 있는 도형이면 속성 묶음, 아니면 null(그룹은 parseGroupRun)
export function parseShapeRun(run) {
  const wsps = findAll(run, 'wps:wsp');
  if (wsps.length !== 1 || one(run, 'wpg:wgp') || one(run, 'pic:pic')) return null;
  const s = parseWsp(wsps[0], false);
  if (!s) return null;
  const box = parseBox(run, s['data-shp'] === 'line');
  if (!box) return null;
  const a = ordered({ 'data-shp': s['data-shp'], ...box, ...s });
  a['data-sh0'] = shapeSig(a);
  return a;
}

// 그룹 w:r -> { a: 그룹 속성, kids: [도형 속성(그룹 안 px 좌표, data-mode 'g')] } 또는 null
export function parseGroupRun(run) {
  const groups = findAll(run, 'wpg:wgp');
  if (groups.length !== 1 || one(run, 'pic:pic')) return null;
  const g = groups[0];
  if (findAll(g, 'wpg:grpSp').length) return null; // 그룹 안 그룹은 편집하지 않는다
  const box = parseBox(run, false);
  if (!box || box['data-mode'] !== 'a') return null;
  const gp = kid(g, 'wpg:grpSpPr');
  const gx = gp && kid(gp, 'a:xfrm');
  const grot = gx ? Number(getAttr(gx, 'rot') || 0) : NaN;
  if (!gx || !Number.isFinite(grot)) return null;
  // 39A: 그룹 자체 뒤집기(flipH/flipV)도 읽는다. 화면에서는 안 도형에 data-gf 로 알려 거울 위치에 그린다
  const gflip = (isOn(getAttr(gx, 'flipH')) ? 'h' : '') + (isOn(getAttr(gx, 'flipV')) ? 'v' : '');
  const ext = kid(gx, 'a:ext');
  const chOff = kid(gx, 'a:chOff');
  const chExt = kid(gx, 'a:chExt');
  if (!ext || !chOff || !chExt) return null;
  const cox = Number(getAttr(chOff, 'x'));
  const coy = Number(getAttr(chOff, 'y'));
  const sx = Number(getAttr(ext, 'cx')) / Number(getAttr(chExt, 'cx'));
  const sy = Number(getAttr(ext, 'cy')) / Number(getAttr(chExt, 'cy'));
  if (![cox, coy, sx, sy].every((v) => Number.isFinite(v)) || !(sx > 0 && sy > 0)) return null;
  const els = g.children.filter((c) => c.type === 'el' && !['wpg:cNvGrpSpPr', 'wpg:grpSpPr', 'wpg:cNvPr'].includes(c.name));
  if (!els.length || els.some((c) => c.name !== 'wps:wsp')) return null;
  const kids = [];
  for (const wsp of els) {
    const s = parseWsp(wsp, true);
    if (!s) return null;
    const k = ordered({
      'data-shp': s['data-shp'], 'data-x': String(Math.round((s.ox - cox) * sx / EMU_PX)), 'data-y': String(Math.round((s.oy - coy) * sy / EMU_PX)),
      'data-w': String(Math.round(s.cx * sx / EMU_PX)), 'data-h': String(Math.round(s.cy * sy / EMU_PX)),
      'data-fill': s['data-fill'], 'data-line': s['data-line'], 'data-txt': s['data-txt'], 'data-mode': 'g',
    });
    if (s['data-rot']) k['data-rot'] = s['data-rot'];
    if (s['data-flip']) k['data-flip'] = s['data-flip'];
    kids.push(k);
  }
  const a = ordered({ ...box, 'data-shp': 'group', 'data-fill': '', 'data-line': '', 'data-txt': '' });
  const gr = normRot(grot / 60000);
  if (gr) a['data-rot'] = String(gr);
  if (gflip) { a['data-flip'] = gflip; for (const k of kids) k['data-gf'] = gflip; }
  a['data-sh0'] = groupSig(a, kids);
  return { a, kids };
}

export const fillOf = (a) => { const f = a['data-fill']; if (a['data-shp'] === 'line') return 'none'; return f === 'none' ? 'none' : hex(f) || (a['data-shp'] === 'textbox' ? DEF.fill.textbox : DEF.fill.other); };
export const lineOf = (a) => { const f = a['data-line']; return f === 'none' ? 'none' : hex(f) || (a['data-shp'] === 'textbox' ? DEF.line.textbox : DEF.line.other); };

// 별·삼각형·화살표 꼭짓점(퍼센트)
const PTS = {
  arrow: [[0, 25], [60, 25], [60, 0], [100, 50], [60, 100], [60, 75], [0, 75]],
  star: [[50, 0], [61, 35], [98, 35], [68, 57], [79, 91], [50, 70], [21, 91], [32, 57], [2, 35], [39, 35]],
  triangle: [[50, 0], [100, 100], [0, 100]],
};
// 38A: 뒤집기를 꼭짓점에 반영(글은 뒤집지 않는다, 워드와 같음)
export function flipPts(pts, flip) {
  const f = String(flip || '');
  return pts.map(([x, y]) => [f.includes('h') ? 100 - x : x, f.includes('v') ? 100 - y : y]);
}
const pct = (pts) => 'polygon(' + pts.map(([x, y]) => x + '% ' + y + '%').join(',') + ')';
const rnd = (v) => Math.round(v * 100) / 100;
// 38A: 다각형(px 꼭짓점)을 안쪽으로 d 만큼 줄인 다각형(꼭짓점마다 이웃 두 변을 안으로 옮겨 만나는 점)
export function insetPolygon(pts, d) {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const [x1, y1] = pts[i]; const [x2, y2] = pts[(i + 1) % n]; area += x1 * y2 - x2 * y1; }
  const sgn = area >= 0 ? 1 : -1; // 화면 좌표(아래로 y 증가)에서 시계 방향이면 area > 0
  const edge = (i) => {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % n];
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const nx = (-(y2 - y1) / len) * sgn;
    const ny = ((x2 - x1) / len) * sgn;
    return { x: x1 + nx * d, y: y1 + ny * d, dx: x2 - x1, dy: y2 - y1 };
  };
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = edge((i - 1 + n) % n);
    const b = edge(i);
    const den = a.dx * b.dy - a.dy * b.dx;
    if (Math.abs(den) < 1e-9) { out.push([b.x, b.y]); continue; }
    const tt = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / den;
    out.push([a.x + a.dx * tt, a.y + a.dy * tt]);
  }
  return out;
}
// 38A: 채우기 없음일 때 윤곽선만 남기는 고리 모양 clip-path(evenodd: 바깥 다각형 - 안쪽 다각형). 안쪽은 정말로 비어 있다
export function ringClip(kind, w, h, flip, d = 1.5) {
  const p = flipPts(PTS[kind], flip).map(([x, y]) => [x * w / 100, y * h / 100]);
  const q = insetPolygon(p, d);
  const pt = ([x, y]) => rnd(x) + 'px ' + rnd(y) + 'px';
  return 'polygon(evenodd,' + [...p, p[0], ...q, q[0]].map(pt).join(',') + ')';
}

// 화면용 CSS(dom.js cleanStyle 을 통과하는 글자만 쓴다)
export function shapeCss(a) {
  // 39A: 뒤집힌 그룹 안 도형은 거울 위치(right/bottom 기준)에 뒤집기를 합쳐 그린다(저장 값은 그대로)
  if (a['data-mode'] === 'g' && /^[hv]+$/.test(a['data-gf'] || '')) {
    const gf = a['data-gf'];
    const b = { ...a, 'data-gf': '' };
    let f = String(a['data-flip'] || '');
    for (const d of ['h', 'v']) if (gf.includes(d)) f = (f.includes('h') !== (d === 'h') ? 'h' : '') + (f.includes('v') !== (d === 'v') ? 'v' : '');
    b['data-flip'] = f;
    if ((gf === 'h' || gf === 'v') && normRot(a['data-rot'])) b['data-rot'] = String(normRot(-normRot(a['data-rot'])));
    let css = shapeCss(b);
    if (gf.includes('h')) css = css.replace(/(^|;)left:/, '$1right:');
    if (gf.includes('v')) css = css.replace(/(^|;)top:/, '$1bottom:');
    return css;
  }
  const k = a['data-shp'];
  const s = [];
  const rot = normRot(a['data-rot']);
  if (k === 'group') {
    s.push('position:absolute', 'display:block', 'left:' + num(a['data-x'], 0) + 'px', 'top:' + num(a['data-y'], 0) + 'px', 'z-index:2');
    s.push('width:' + Math.max(4, num(a['data-w'], 100)) + 'px', 'height:' + Math.max(4, num(a['data-h'], 60)) + 'px', 'background:transparent', 'outline:1px dotted rgba(0,0,0,.2)');
    if (rot) s.push('transform:rotate(' + rot + 'deg)');
    return s.join(';');
  }
  const fill = fillOf(a);
  const line = lineOf(a);
  if (a['data-mode'] === 'i') s.push('position:relative', 'display:inline-flex', 'vertical-align:bottom');
  else s.push('position:absolute', 'display:flex', 'left:' + num(a['data-x'], 0) + 'px', 'top:' + num(a['data-y'], 0) + 'px', 'z-index:2');
  const w = Math.max(4, num(a['data-w'], 100));
  const hRaw = num(a['data-h'], 60);
  const thin = k === 'line' && hRaw < 6;
  s.push('width:' + w + 'px', 'height:' + (thin ? 6 : Math.max(4, hRaw)) + 'px', 'box-sizing:border-box', 'overflow:hidden', 'white-space:pre-wrap', 'line-height:1.2', 'font-size:10pt');
  if (thin) s.push('margin-top:-3px');
  if (k === 'line') {
    const c = line === 'none' ? 'rgba(0,0,0,.25)' : '#' + line;
    const rev = a['data-flip'] === 'h' || a['data-flip'] === 'v';
    s.push('border:none', thin ? 'background:linear-gradient(' + c + ',' + c + ') center/100% 2px no-repeat' : 'background:linear-gradient(' + (rev ? 'to bottom right' : 'to top right') + ',transparent calc(50% - 1px),' + c + ' calc(50% - 1px),' + c + ' calc(50% + 1px),transparent calc(50% + 1px))');
  } else {
    // 37A: 별·삼각형·화살표는 바깥 모양을 윤곽선 색으로 칠하고, 안쪽(::before, style.css)을 --dxf 채우기 색으로 덮어 윤곽선처럼 보이게 한다.
    // 38A: 채우기 없음이면 덮지 않고 고리 모양(evenodd)으로 잘라 안쪽이 투명하다. 뒤집기는 꼭짓점에 반영한다
    const ring = PTS[k] && line !== 'none' && fill === 'none';
    // 고리는 도형 span 이 아니라 ::before(style.css 38A)에 그려 안의 글이 잘리지 않는다
    if (ring) s.push('background:transparent', '--dxl:#' + line, '--dxr:' + ringClip(k, w, Math.max(4, hRaw), a['data-flip']), 'border:none');
    else {
      if (PTS[k] && line !== 'none') s.push('background:#' + line, '--dxf:#' + fill);
      else s.push('background:' + (fill === 'none' ? 'transparent' : '#' + fill));
      if (PTS[k]) s.push('clip-path:' + pct(flipPts(PTS[k], a['data-flip'])), 'border:none');
      else s.push('border:' + (line === 'none' ? '1px dashed rgba(0,0,0,.25)' : '1.5px solid #' + line));
    }
  }
  if (k === 'ellipse') s.push('border-radius:50%');
  if (k === 'roundrect') s.push('border-radius:' + Math.round(Math.min(w, hRaw) * 0.17) + 'px');
  if (k === 'textbox') s.push('align-items:flex-start', 'justify-content:flex-start', 'padding:4px 7px', 'color:#000');
  else s.push('align-items:center', 'justify-content:center', 'text-align:center', 'padding:2px', 'color:' + (fill === 'none' || fill === 'FFFFFF' ? '#000' : '#fff'));
  if (k === 'triangle' || k === 'star') s.push('padding-top:20%');
  if (rot) s.push('transform:rotate(' + rot + 'deg)');
  return s.join(';');
}

// 편집용 span 속성(새 도형 또는 읽은 도형)
export function shapeAttrs(a) {
  const out = { ...a, class: a['data-shp'] === 'group' ? 'dx-shape dx-group' : a['data-mode'] === 'g' ? 'dx-gchild' : 'dx-shape', contenteditable: 'false' };
  out.style = shapeCss(out);
  return out;
}

export function newShapeAttrs(kind, x = 0, y = 0) {
  const size = { textbox: [200, 70], arrow: [140, 60], line: [150, 0], star: [100, 100], triangle: [110, 95] }[kind] || [120, 90];
  return { 'data-shp': kind, 'data-x': String(x), 'data-y': String(y), 'data-w': String(size[0]), 'data-h': String(size[1]), 'data-fill': '', 'data-line': '', 'data-txt': '', 'data-mode': 'a' };
}

function colorXml(c) {
  if (c === 'none') return '<a:noFill/>';
  return '<a:solidFill><a:srgbClr val="' + c + '"/></a:solidFill>';
}

// wps:wsp 하나. g: 그룹 안이면 { id } (cNvPr 를 넣는다). 좌표는 EMU
function wspXml(a, xEmu, yEmu, cx, cy, g) {
  const kind = SHAPE_KINDS.includes(a['data-shp']) ? a['data-shp'] : 'rect';
  const fill = fillOf(a);
  const line = lineOf(a);
  const txt = kind === 'line' ? '' : String(a['data-txt'] || '');
  const tb = kind === 'textbox';
  const rot = normRot(a['data-rot']);
  let body = '';
  if (tb || txt) {
    body = '<wps:txbx><w:txbxContent>' + txt.split('\n').map((ln) => (ln ? '<w:p>' + (tb ? '' : '<w:pPr><w:jc w:val="center"/></w:pPr>') + '<w:r><w:t xml:space="preserve">' + escapeText(ln) + '</w:t></w:r></w:p>' : '<w:p/>')).join('') + '</w:txbxContent></wps:txbx>';
  }
  const cnv = g ? '<wps:cNvPr id="' + g.id + '" name="' + escapeAttr(NAMES[kind] + ' ' + g.id) + '"/>' : '';
  const cnvSp = kind === 'line' ? '<wps:cNvCnPr/>' : '<wps:cNvSpPr' + (tb ? ' txBox="1"' : '') + '/>';
  const flip = String(a['data-flip'] || '');
  return '<wps:wsp>' + cnv + cnvSp + '<wps:spPr><a:xfrm' + (rot ? ' rot="' + rot * 60000 + '"' : '') + (flip.includes('h') ? ' flipH="1"' : '') + (flip.includes('v') ? ' flipV="1"' : '') + '><a:off x="' + xEmu + '" y="' + yEmu + '"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="' + PRST[kind] + '"><a:avLst/></a:prstGeom>' +
    (kind === 'line' ? '' : colorXml(fill)) + '<a:ln w="' + (kind === 'line' ? 19050 : 12700) + '">' + colorXml(line) + '</a:ln></wps:spPr>' + body +
    '<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="' + (tb ? 't' : 'ctr') + '" anchorCtr="0"><a:noAutofit/></wps:bodyPr></wps:wsp>';
}

const extOf = (a, isLine) => [Math.max(isLine ? 0 : EMU_PX, Math.round(num(a['data-w'], 100) * EMU_PX)), Math.max(isLine ? 0 : EMU_PX, Math.round(num(a['data-h'], 60) * EMU_PX))];

function anchorXml(a, id, name, cx, cy, graphic) {
  const docPr = '<wp:docPr id="' + id + '" name="' + escapeAttr(name) + '"/><wp:cNvGraphicFramePr/>';
  if (a['data-mode'] === 'i') return '<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/>' + docPr + graphic + '</wp:inline>';
  const x = Math.round(num(a['data-x'], 0) * EMU_PX);
  const y = Math.round(num(a['data-y'], 0) * EMU_PX);
  const rh = /^[a-zA-Z]{1,20}$/.test(a['data-rh'] || '') ? a['data-rh'] : 'column';
  const rv = /^[a-zA-Z]{1,20}$/.test(a['data-rv'] || '') ? a['data-rv'] : 'paragraph';
  return '<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="' + (251659264 + Number(id) % 1000) + '" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="' + rh + '"><wp:posOffset>' + x + '</wp:posOffset></wp:positionH><wp:positionV relativeFrom="' + rv + '"><wp:posOffset>' + y + '</wp:posOffset></wp:positionV>' +
    '<wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>' + docPr + graphic + '</wp:anchor>';
}

// 도형 하나의 w:r. raw: 원래 XML(고치지 않았으면 그대로 돌려준다), docPrId: 새 번호
export function shapeRunXml(a, raw, docPrId) {
  if (raw && a['data-sh0'] && a['data-sh0'] === shapeSig(a)) return raw;
  const kind = SHAPE_KINDS.includes(a['data-shp']) ? a['data-shp'] : 'rect';
  const [cx, cy] = extOf(a, kind === 'line');
  const id = /^\d+$/.test(a['data-dpid'] || '') ? a['data-dpid'] : String(docPrId);
  const graphic = '<a:graphic xmlns:a="' + NS_A + '"><a:graphicData uri="' + NS_WPS + '">' + wspXml(a, 0, 0, cx, cy, null) + '</a:graphicData></a:graphic>';
  return '<w:r><mc:AlternateContent xmlns:mc="' + NS_MC + '" xmlns:wps="' + NS_WPS + '">' +
    '<mc:Choice Requires="wps"><w:drawing xmlns:wp="' + NS_WP + '">' + anchorXml(a, id, NAMES[kind] + ' ' + id, cx, cy, graphic) + '</w:drawing></mc:Choice></mc:AlternateContent></w:r>';
}

// 그룹 w:r. kids: 그룹 안 도형 속성(그룹 왼쪽 위 기준 px). nextId(): 새 번호
export function groupRunXml(a, kids, raw, nextId) {
  if (raw && a['data-sh0'] && a['data-sh0'] === groupSig(a, kids)) return raw;
  const id = /^\d+$/.test(a['data-dpid'] || '') ? a['data-dpid'] : String(nextId());
  const [cx, cy] = extOf(a, false);
  let inner = '';
  for (const k of kids) {
    const isLine = k['data-shp'] === 'line';
    const [kx, ky] = extOf(k, isLine);
    inner += wspXml(k, Math.round(num(k['data-x'], 0) * EMU_PX), Math.round(num(k['data-y'], 0) * EMU_PX), kx, ky, { id: nextId() });
  }
  const graphic = '<a:graphic xmlns:a="' + NS_A + '"><a:graphicData uri="' + NS_WPG + '"><wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm' + (normRot(a['data-rot']) ? ' rot="' + normRot(a['data-rot']) * 60000 + '"' : '') + (String(a['data-flip'] || '').includes('h') ? ' flipH="1"' : '') + (String(a['data-flip'] || '').includes('v') ? ' flipV="1"' : '') + '><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/><a:chOff x="0" y="0"/><a:chExt cx="' + cx + '" cy="' + cy + '"/></a:xfrm></wpg:grpSpPr>' + inner + '</wpg:wgp></a:graphicData></a:graphic>';
  return '<w:r><mc:AlternateContent xmlns:mc="' + NS_MC + '" xmlns:wps="' + NS_WPS + '" xmlns:wpg="' + NS_WPG + '">' +
    '<mc:Choice Requires="wpg"><w:drawing xmlns:wp="' + NS_WP + '">' + anchorXml({ ...a, 'data-mode': 'a' }, id, NAMES.group + ' ' + id, cx, cy, graphic) + '</w:drawing></mc:Choice></mc:AlternateContent></w:r>';
}

// 여러 도형(쪽 기준이 같은 px 좌표) -> 그룹 속성과 그룹 안 좌표로 바꾼 도형 목록
export function makeGroup(list) {
  const xs = list.map((a) => num(a['data-x'], 0));
  const ys = list.map((a) => num(a['data-y'], 0));
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const x1 = Math.max(...list.map((a) => num(a['data-x'], 0) + Math.max(1, num(a['data-w'], 0))));
  const y1 = Math.max(...list.map((a) => num(a['data-y'], 0) + Math.max(1, num(a['data-h'], 0))));
  const g = { 'data-shp': 'group', 'data-x': String(x0), 'data-y': String(y0), 'data-w': String(x1 - x0), 'data-h': String(y1 - y0), 'data-fill': '', 'data-line': '', 'data-txt': '', 'data-mode': 'a' };
  if (list[0]['data-rh']) { g['data-rh'] = list[0]['data-rh']; g['data-rv'] = list[0]['data-rv']; }
  const kids = list.map((a) => {
    const k = {};
    for (const key of [...ORDER, 'data-rot', 'data-flip']) if (a[key] !== undefined) k[key] = a[key];
    k['data-x'] = String(num(a['data-x'], 0) - x0);
    k['data-y'] = String(num(a['data-y'], 0) - y0);
    k['data-mode'] = 'g';
    return k;
  });
  return { a: g, kids };
}

// 37A: 그룹 크기를 바꿀 때 안 도형을 같은 비율로 늘이거나 줄인다(sx, sy: 가로·세로 배율)
export function scaleKids(kids, sx, sy) {
  const r = (v) => String(Math.round(v));
  return kids.map((k) => ({
    ...k,
    'data-x': r(num(k['data-x'], 0) * sx), 'data-y': r(num(k['data-y'], 0) * sy),
    'data-w': r(Math.max(k['data-shp'] === 'line' ? 0 : 1, num(k['data-w'], 0) * sx)), 'data-h': r(Math.max(k['data-shp'] === 'line' ? 0 : 1, num(k['data-h'], 0) * sy)),
  }));
}

// 그룹 풀기: 그룹 안 도형 -> 그룹과 같은 기준의 낱 도형 속성. 회전한 그룹이면 도형 가운데를 그룹 가운데 기준으로 돌리고 각도를 더한다
export function splitGroup(g, kids) {
  kids = bakeGroupFlip(g, kids);
  const gr = normRot(g['data-rot']);
  const rad = gr * Math.PI / 180;
  const gcx = num(g['data-w'], 0) / 2;
  const gcy = num(g['data-h'], 0) / 2;
  return kids.map((k) => {
    const a = {};
    for (const key of [...ORDER, 'data-rot', 'data-flip']) if (k[key] !== undefined) a[key] = k[key];
    let kx = num(k['data-x'], 0);
    let ky = num(k['data-y'], 0);
    if (gr) {
      const kw = num(k['data-w'], 0);
      const kh = num(k['data-h'], 0);
      const dx = kx + kw / 2 - gcx;
      const dy = ky + kh / 2 - gcy;
      kx = Math.round(gcx + dx * Math.cos(rad) - dy * Math.sin(rad) - kw / 2);
      ky = Math.round(gcy + dx * Math.sin(rad) + dy * Math.cos(rad) - kh / 2);
      const kr = normRot(num(k['data-rot'], 0) + gr);
      if (kr) a['data-rot'] = String(kr); else delete a['data-rot'];
    }
    a['data-x'] = String(num(g['data-x'], 0) + kx);
    a['data-y'] = String(num(g['data-y'], 0) + ky);
    a['data-mode'] = 'a';
    if (g['data-rh']) { a['data-rh'] = g['data-rh']; a['data-rv'] = g['data-rv']; }
    return a;
  });
}

// 39A: 그룹 뒤집기를 안 도형에 녹인다(그룹 풀기 전에): 위치는 거울, 뒤집기는 합치고, 한 방향만 뒤집으면 회전 방향도 바뀐다
export function bakeGroupFlip(g, kids) {
  const gf = String(g['data-flip'] || '');
  if (!/^[hv]+$/.test(gf)) return kids.map((k) => { const o = { ...k }; delete o['data-gf']; return o; });
  const gw = num(g['data-w'], 0);
  const gh = num(g['data-h'], 0);
  return kids.map((k) => {
    const o = { ...k };
    delete o['data-gf'];
    const kw = num(k['data-w'], 0);
    const kh = num(k['data-h'], 0);
    let f = String(k['data-flip'] || '');
    if (gf.includes('h')) { o['data-x'] = String(Math.round(gw - num(k['data-x'], 0) - kw)); f = (f.includes('h') ? '' : 'h') + (f.includes('v') ? 'v' : ''); }
    if (gf.includes('v')) { o['data-y'] = String(Math.round(gh - num(k['data-y'], 0) - kh)); f = (f.includes('h') ? 'h' : '') + (f.includes('v') ? '' : 'v'); }
    if (f) o['data-flip'] = f; else delete o['data-flip'];
    if ((gf === 'h' || gf === 'v') && normRot(k['data-rot'])) o['data-rot'] = String(normRot(-normRot(k['data-rot'])));
    return o;
  });
}

export { localName };
