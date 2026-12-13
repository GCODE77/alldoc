// 35A 기본 도형(사각형, 타원, 오른쪽 화살표, 글상자): 읽기(wps 도형 -> 편집용 span 속성), 화면 CSS, 쓰기(DrawingML wps).
// DOM 에 의존하지 않는다(노드 시험). 고치지 않은 도형은 원래 XML(w:r 전체)을 그대로 다시 쓴다.
import { getAttr, localName, textOf, escapeText, escapeAttr } from '../mindmap/xmlmini.js';

export const SHAPE_KINDS = ['rect', 'ellipse', 'arrow', 'textbox'];
const PRST = { rect: 'rect', ellipse: 'ellipse', arrow: 'rightArrow', textbox: 'rect' };
const EMU_PX = 9525;
const DEF = { fill: { textbox: 'FFFFFF', other: '4472C4' }, line: { textbox: '000000', other: '2F528F' } };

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

function colorOf(parent) {
  if (!parent) return '';
  if (kid(parent, 'a:noFill')) return 'none';
  const sf = kid(parent, 'a:solidFill');
  const c = sf && kid(sf, 'a:srgbClr');
  return c ? hex(getAttr(c, 'val')) : '';
}

// 서명: 고쳤는지 비교하는 값 모음
export function shapeSig(a) {
  return [a['data-shp'], a['data-x'], a['data-y'], a['data-w'], a['data-h'], a['data-fill'] || '', a['data-line'] || '', a['data-txt'] || '', a['data-mode']].join('|');
}

// w:r 요소 하나 -> 편집할 수 있는 도형이면 속성 묶음, 아니면 null
export function parseShapeRun(run) {
  const wsps = findAll(run, 'wps:wsp');
  if (wsps.length !== 1 || one(run, 'wpg:wgp') || one(run, 'pic:pic')) return null;
  // mc:AlternateContent 는 Choice 쪽만 본다
  const anchors = findAll(run, 'wp:anchor');
  const inlines = findAll(run, 'wp:inline');
  if (anchors.length + inlines.length !== 1) return null;
  const box = anchors[0] || inlines[0];
  const mode = anchors.length ? 'a' : 'i';
  const ext = kid(box, 'wp:extent');
  const w = px(ext && getAttr(ext, 'cx'));
  const h = px(ext && getAttr(ext, 'cy'));
  if (!(w > 0 && h > 0)) return null;
  let x = 0;
  let y = 0;
  let rh = '';
  let rv = '';
  if (mode === 'a') {
    const ph = kid(box, 'wp:positionH');
    const pv = kid(box, 'wp:positionV');
    const oh = ph && kid(ph, 'wp:posOffset');
    const ov = pv && kid(pv, 'wp:posOffset');
    if (!oh || !ov) return null;
    x = px(textOf(oh));
    y = px(textOf(ov));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    rh = getAttr(ph, 'relativeFrom') || 'column';
    rv = getAttr(pv, 'relativeFrom') || 'paragraph';
  }
  const wsp = wsps[0];
  const spPr = kid(wsp, 'wps:spPr');
  if (!spPr) return null;
  const geo = kid(spPr, 'a:prstGeom');
  if (!geo) return null;
  const xfrm = kid(spPr, 'a:xfrm');
  if (xfrm && (Number(getAttr(xfrm, 'rot')) || getAttr(xfrm, 'flipH') === '1' || getAttr(xfrm, 'flipV') === '1')) return null;
  const prst = getAttr(geo, 'prst');
  const cnv = kid(wsp, 'wps:cNvSpPr');
  const isTb = cnv && getAttr(cnv, 'txBox') === '1';
  let kind;
  if (prst === 'rect') kind = isTb ? 'textbox' : 'rect';
  else if (prst === 'ellipse') kind = 'ellipse';
  else if (prst === 'rightArrow') kind = 'arrow';
  else return null;
  let txt = '';
  const txbx = kid(wsp, 'wps:txbx');
  if (txbx) {
    const tc = kid(txbx, 'w:txbxContent');
    if (!tc) return null;
    if (one(tc, 'w:tbl') || one(tc, 'w:drawing') || one(tc, 'w:pict') || one(tc, 'w:fldChar')) return null;
    txt = kidsOf(tc, 'w:p').map((p) => findAll(p, 'w:t').map(textOf).join('')).join('\n');
  }
  const ln = kid(spPr, 'a:ln');
  const dp = kid(box, 'wp:docPr');
  const a = {
    'data-shp': kind, 'data-x': String(x), 'data-y': String(y), 'data-w': String(w), 'data-h': String(h),
    'data-fill': colorOf(spPr), 'data-line': colorOf(ln), 'data-txt': txt, 'data-mode': mode,
  };
  if (rh) { a['data-rh'] = rh; a['data-rv'] = rv; }
  const id = dp && getAttr(dp, 'id');
  if (id && /^\d+$/.test(id)) a['data-dpid'] = id;
  a['data-sh0'] = shapeSig(a);
  return a;
}

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
export const fillOf = (a) => { const f = a['data-fill']; return f === 'none' ? 'none' : hex(f) || (a['data-shp'] === 'textbox' ? DEF.fill.textbox : DEF.fill.other); };
export const lineOf = (a) => { const f = a['data-line']; return f === 'none' ? 'none' : hex(f) || (a['data-shp'] === 'textbox' ? DEF.line.textbox : DEF.line.other); };

// 화면용 CSS(dom.js cleanStyle 을 통과하는 글자만 쓴다)
export function shapeCss(a) {
  const k = a['data-shp'];
  const fill = fillOf(a);
  const line = lineOf(a);
  const s = [];
  if (a['data-mode'] === 'i') s.push('position:relative', 'display:inline-flex', 'vertical-align:bottom');
  else s.push('position:absolute', 'display:flex', 'left:' + num(a['data-x'], 0) + 'px', 'top:' + num(a['data-y'], 0) + 'px', 'z-index:2');
  s.push('width:' + Math.max(4, num(a['data-w'], 100)) + 'px', 'height:' + Math.max(4, num(a['data-h'], 60)) + 'px', 'box-sizing:border-box', 'overflow:hidden', 'white-space:pre-wrap', 'line-height:1.2', 'font-size:10pt');
  s.push('background:' + (fill === 'none' ? 'transparent' : '#' + fill));
  if (k === 'arrow') s.push('clip-path:polygon(0 25%,60% 25%,60% 0,100% 50%,60% 100%,60% 75%,0 75%)', 'border:none');
  else s.push('border:' + (line === 'none' ? '1px dashed rgba(0,0,0,.25)' : '1.5px solid #' + line));
  if (k === 'ellipse') s.push('border-radius:50%');
  if (k === 'textbox') s.push('align-items:flex-start', 'justify-content:flex-start', 'padding:4px 7px', 'color:#000');
  else s.push('align-items:center', 'justify-content:center', 'text-align:center', 'padding:2px', 'color:' + (fill === 'none' || fill === 'FFFFFF' ? '#000' : '#fff'));
  return s.join(';');
}

// 편집용 span 속성(새 도형 또는 읽은 도형)
export function shapeAttrs(a) {
  const out = { ...a, class: 'dx-shape', contenteditable: 'false' };
  out.style = shapeCss(out);
  return out;
}

export function newShapeAttrs(kind, x = 0, y = 0) {
  const tb = kind === 'textbox';
  return { 'data-shp': kind, 'data-x': String(x), 'data-y': String(y), 'data-w': tb ? '200' : kind === 'arrow' ? '140' : '120', 'data-h': tb ? '70' : kind === 'arrow' ? '60' : '90', 'data-fill': '', 'data-line': '', 'data-txt': '', 'data-mode': 'a' };
}

function colorXml(c, isLine) {
  if (c === 'none') return '<a:noFill/>';
  return '<a:solidFill><a:srgbClr val="' + c + '"/></a:solidFill>';
  void isLine;
}

// 도형 하나의 w:r. raw: 원래 XML(고치지 않았으면 그대로 돌려준다), docPrId: 새 번호
export function shapeRunXml(a, raw, docPrId) {
  if (raw && a['data-sh0'] && a['data-sh0'] === shapeSig(a)) return raw;
  const kind = SHAPE_KINDS.includes(a['data-shp']) ? a['data-shp'] : 'rect';
  const cx = Math.max(EMU_PX, Math.round(num(a['data-w'], 100) * EMU_PX));
  const cy = Math.max(EMU_PX, Math.round(num(a['data-h'], 60) * EMU_PX));
  const x = Math.round(num(a['data-x'], 0) * EMU_PX);
  const y = Math.round(num(a['data-y'], 0) * EMU_PX);
  const id = /^\d+$/.test(a['data-dpid'] || '') ? a['data-dpid'] : String(docPrId);
  const names = { rect: 'Rectangle', ellipse: 'Oval', arrow: 'Right Arrow', textbox: 'Text Box' };
  const name = names[kind] + ' ' + id;
  const fill = fillOf(a);
  const line = lineOf(a);
  const txt = String(a['data-txt'] || '');
  const tb = kind === 'textbox';
  let body = '';
  if (tb || txt) {
    body = '<wps:txbx><w:txbxContent>' + txt.split('\n').map((ln) => (ln ? '<w:p>' + (tb ? '' : '<w:pPr><w:jc w:val="center"/></w:pPr>') + '<w:r><w:t xml:space="preserve">' + escapeText(ln) + '</w:t></w:r></w:p>' : '<w:p/>')).join('') + '</w:txbxContent></wps:txbx>';
  }
  const wsp = '<wps:wsp><wps:cNvSpPr' + (tb ? ' txBox="1"' : '') + '/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="' + PRST[kind] + '"><a:avLst/></a:prstGeom>' +
    colorXml(fill) + '<a:ln w="12700">' + colorXml(line, true) + '</a:ln></wps:spPr>' + body +
    '<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="' + (tb ? 't' : 'ctr') + '" anchorCtr="0"><a:noAutofit/></wps:bodyPr></wps:wsp>';
  const graphic = '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' + wsp + '</a:graphicData></a:graphic>';
  const docPr = '<wp:docPr id="' + id + '" name="' + escapeAttr(name) + '"/><wp:cNvGraphicFramePr/>';
  let drawing;
  if (a['data-mode'] === 'i') {
    drawing = '<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/>' + docPr + graphic + '</wp:inline>';
  } else {
    const rh = /^[a-zA-Z]{1,20}$/.test(a['data-rh'] || '') ? a['data-rh'] : 'column';
    const rv = /^[a-zA-Z]{1,20}$/.test(a['data-rv'] || '') ? a['data-rv'] : 'paragraph';
    drawing = '<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="' + (251659264 + Number(id) % 1000) + '" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
      '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="' + rh + '"><wp:posOffset>' + x + '</wp:posOffset></wp:positionH><wp:positionV relativeFrom="' + rv + '"><wp:posOffset>' + y + '</wp:posOffset></wp:positionV>' +
      '<wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>' + docPr + graphic + '</wp:anchor>';
  }
  return '<w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
    '<mc:Choice Requires="wps"><w:drawing xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' + drawing + '</w:drawing></mc:Choice></mc:AlternateContent></w:r>';
}

export { localName };
