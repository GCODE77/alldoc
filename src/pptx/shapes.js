// 슬라이드 도형 연산(27단계): spTree 의 최상위 개체 목록, 위치/크기(레이아웃·마스터 상속 포함), 삽입(글상자, 도형, 그림, 표), 삭제, 복제/붙여넣기, 순서, 맞춤, 채움/윤곽선.
// 고친 개체의 XML 만 바뀐다. DOM 에 의존하지 않는다.
import { getAttr, setAttr, elChildren, localName, removeChildEl, escapeAttr, serializeXml } from '../mindmap/xmlmini.js';
import { child, findDesc, T, resolvePath, relsPathOf, userError } from './deck.js';
import { frag, mk, orderedInsert, newTxBody, textNode } from './text.js';
import { t } from '../common/i18n.js';

const kids = (el, n) => (el ? elChildren(el, n) : []);
const first = (el, n) => kids(el, n)[0] || null;
const num = (v, d = 0) => (v == null || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
export const SHAPE_TAGS = ['sp', 'pic', 'graphicFrame', 'grpSp', 'cxnSp'];

export const treeOf = (part) => child(child(part.root, 'cSld'), 'spTree');
export function topShapes(part) {
  const tree = treeOf(part);
  return tree ? tree.children.filter((c) => c.type === 'el' && SHAPE_TAGS.includes(localName(c.name))) : [];
}
const nvOf = (el) => child(el, 'nvSpPr') || child(el, 'nvPicPr') || child(el, 'nvGraphicFramePr') || child(el, 'nvGrpSpPr') || child(el, 'nvCxnSpPr');
export function cNvPrOf(el) { const nv = nvOf(el); return nv ? child(nv, 'cNvPr') : null; }
export function shapeKind(el) {
  const n = localName(el.name);
  if (n === 'sp') return 'sp';
  if (n === 'pic') return 'pic';
  if (n === 'grpSp') return 'grp';
  if (n === 'cxnSp') return 'cxn';
  const gd = findDesc(el, 'graphicData');
  const uri = gd ? getAttr(gd, 'uri') || '' : '';
  if (/\/table$/.test(uri)) return 'tbl';
  if (/\/chart$/.test(uri)) return 'chart';
  if (/\/diagram$/.test(uri)) return 'diagram';
  return 'other';
}
export function shapeId(el) { const c = cNvPrOf(el); return c ? getAttr(c, 'id') : null; }
export function shapeName(el) { const c = cNvPrOf(el); return (c && getAttr(c, 'name')) || ''; }
export function phOf(el) {
  const nv = nvOf(el);
  const ph = nv && findDesc(nv, 'ph');
  return ph ? { type: getAttr(ph, 'type') || '', idx: getAttr(ph, 'idx') } : null;
}
export function nextShapeId(part) {
  let max = 1;
  const walk = (e) => { for (const c of e.children) { if (c.type !== 'el') continue; if (localName(c.name) === 'cNvPr') max = Math.max(max, num(getAttr(c, 'id'))); else walk(c); } };
  walk(part.root);
  return max + 1;
}

// ---- 위치와 크기
function xfrmEl(el) {
  const n = localName(el.name);
  if (n === 'graphicFrame') return child(el, 'xfrm');
  const pr = child(el, 'spPr') || child(el, 'grpSpPr');
  return pr ? child(pr, 'xfrm') : null;
}
function readXfrm(x) {
  if (!x) return null;
  const off = child(x, 'off');
  const ext = child(x, 'ext');
  if (!off || !ext) return null;
  return { x: num(getAttr(off, 'x')), y: num(getAttr(off, 'y')), cx: num(getAttr(ext, 'cx')), cy: num(getAttr(ext, 'cy')), rot: num(getAttr(x, 'rot')) / 60000, flipH: getAttr(x, 'flipH') === '1', flipV: getAttr(x, 'flipV') === '1' };
}
const isTitle = (t0) => t0 === 'title' || t0 === 'ctrTitle';
// 레이아웃/마스터에서 같은 자리 표시자를 찾는다
export function findPlaceholder(part, ph, strictType) {
  if (!part || !ph) return null;
  const tree = treeOf(part);
  if (!tree) return null;
  const list = kids(tree, 'sp').filter((e) => phOf(e));
  const sameType = (a, b) => (isTitle(a) && isTitle(b)) || a === b || ((a === '' || a === 'body' || a === 'obj' || a === 'subTitle') && (b === '' || b === 'body' || b === 'obj' || b === 'subTitle'));
  if (!strictType && ph.idx != null) {
    const byIdx = list.find((e) => phOf(e).idx === ph.idx && (phOf(e).type === ph.type || ph.type === '' || phOf(e).type === ''));
    if (byIdx) return byIdx;
  }
  return list.find((e) => sameType(phOf(e).type, ph.type) && (strictType || ph.idx == null || phOf(e).idx == null || phOf(e).idx === ph.idx)) || list.find((e) => sameType(phOf(e).type, ph.type)) || null;
}
// 슬라이드 개체의 실제 위치(자리 표시자는 레이아웃, 마스터에서 가져온다). 없으면 null.
export function effectiveXfrm(deck, slidePart, el) {
  const own = readXfrm(xfrmEl(el));
  if (own) return own;
  const ph = phOf(el);
  if (!ph) return null;
  const { layout, master } = deck.chainOf(slidePart.path);
  for (const [p, strict] of [[layout, false], [master, true]]) {
    const e = findPlaceholder(p, ph, strict);
    const x = e && readXfrm(xfrmEl(e));
    if (x) return x;
  }
  return null;
}
export function setXfrm(el, v) {
  const n = localName(el.name);
  let x = xfrmEl(el);
  if (!x) {
    x = mk(n === 'graphicFrame' ? 'p:xfrm' : 'a:xfrm', [], [mk('a:off', [['x', 0], ['y', 0]]), mk('a:ext', [['cx', 0], ['cy', 0]])]);
    if (n === 'graphicFrame') {
      const nv = child(el, 'nvGraphicFramePr');
      el.children.splice(el.children.indexOf(nv) + 1, 0, x);
    } else {
      let pr = child(el, 'spPr') || child(el, 'grpSpPr');
      if (!pr) {
        pr = mk(n === 'grpSp' ? 'p:grpSpPr' : 'p:spPr');
        const nv = nvOf(el);
        el.children.splice(nv ? el.children.indexOf(nv) + 1 : 0, 0, pr);
      }
      pr.selfClosing = false;
      pr.children.unshift(x);
    }
    el.selfClosing = false;
  }
  const off = child(x, 'off');
  const ext = child(x, 'ext');
  const r = (k) => String(Math.round(v[k]));
  if (v.x != null) setAttr(off, 'x', r('x'));
  if (v.y != null) setAttr(off, 'y', r('y'));
  if (v.cx != null) setAttr(ext, 'cx', String(Math.max(0, Math.round(v.cx))));
  if (v.cy != null) setAttr(ext, 'cy', String(Math.max(0, Math.round(v.cy))));
  if (v.rot != null) { if (v.rot) setAttr(x, 'rot', String(Math.round(v.rot * 60000))); else x.attrs = x.attrs.filter((a) => a.name !== 'rot'); }
  if (v.flipH != null) { if (v.flipH) setAttr(x, 'flipH', '1'); else x.attrs = x.attrs.filter((a) => a.name !== 'flipH'); }
  if (v.flipV != null) { if (v.flipV) setAttr(x, 'flipV', '1'); else x.attrs = x.attrs.filter((a) => a.name !== 'flipV'); }
}
export const moveBy = (deck, part, el, dx, dy) => { const e = effectiveXfrm(deck, part, el); if (e) setXfrm(el, { x: e.x + dx, y: e.y + dy, cx: e.cx, cy: e.cy }); };

// ---- 삽입
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function addToTree(part, el) {
  const tree = treeOf(part);
  tree.selfClosing = false;
  const ext = tree.children.findIndex((c) => c.type === 'el' && localName(c.name) === 'extLst');
  if (ext >= 0) tree.children.splice(ext, 0, el);
  else tree.children.push(el);
  part.touch();
  return el;
}
function ensureNs(part, prefix, uri) {
  const r = part.root;
  if (!r.attrs.some((a) => a.name === 'xmlns:' + prefix)) setAttr(r, 'xmlns:' + prefix, uri);
}
const centered = (deck, cx, cy, n = 0) => {
  const s = deck.size;
  return { x: Math.round((s.cx - cx) / 2 + n * 228600), y: Math.round((s.cy - cy) / 2 + n * 228600) };
};
const xf = (p, cx, cy) => '<a:xfrm><a:off x="' + p.x + '" y="' + p.y + '"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm>';

export function addTextBox(deck, part, text) {
  const id = nextShapeId(part);
  const cx = 3200400;
  const cy = 461665;
  const p = centered(deck, cx, cy, id % 5);
  const el = frag('<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="TextBox ' + id + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>' + xf(p, cx, cy) + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr></p:sp>');
  const tb = newTxBody(text || t('텍스트 상자'), { rPr: [['sz', 2400]] });
  tb.name = 'p:txBody';
  el.children.push(tb);
  return addToTree(part, el);
}
export function addShape(deck, part, prst) {
  const id = nextShapeId(part);
  const isLine = prst === 'line';
  const cx = isLine ? 2743200 : 1828800;
  const cy = isLine ? 0 : prst === 'rect' || prst === 'roundRect' ? 1097280 : 1371600;
  const p = centered(deck, cx, cy, id % 5);
  if (isLine) {
    const el = frag('<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="' + id + '" name="Line ' + id + '"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>' + xf(p, cx, cy) + '<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="19050"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:tailEnd type="none"/></a:ln></p:spPr></p:cxnSp>');
    return addToTree(part, el);
  }
  const el = frag('<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="Shape ' + id + '"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>' + xf(p, cx, cy) + '<a:prstGeom prst="' + escapeAttr(prst) + '"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"/></a:solidFill><a:ln w="12700"><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill></a:ln></p:spPr></p:sp>');
  const tb = newTxBody('', { bodyPr: '<a:bodyPr rtlCol="0" anchor="ctr"/>', pPr: '<a:pPr algn="ctr"/>' });
  // 글자색은 흰색(채움 위에서 보이도록)
  const endp = kids(first(tb, 'p'), 'endParaRPr')[0];
  endp.children = [frag('<a:solidFill><a:schemeClr val="bg1"/></a:solidFill>')];
  endp.selfClosing = false;
  tb.name = 'p:txBody';
  el.children.push(tb);
  return addToTree(part, el);
}
export function addPicture(deck, part, bytes, ext, naturalW, naturalH) {
  const mediaPath = deck.addImage(bytes, ext);
  const rid = deck.imageRel(part.path, mediaPath);
  ensureNs(part, 'r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships');
  const s = deck.size;
  const ratio = naturalW > 0 && naturalH > 0 ? naturalW / naturalH : 4 / 3;
  let cx = Math.round(s.cx * 0.6);
  let cy = Math.round(cx / ratio);
  if (cy > s.cy * 0.8) { cy = Math.round(s.cy * 0.8); cx = Math.round(cy * ratio); }
  const id = nextShapeId(part);
  const p = centered(deck, cx, cy, id % 5);
  const el = frag('<p:pic><p:nvPicPr><p:cNvPr id="' + id + '" name="Picture ' + id + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>' + xf(p, cx, cy) + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>');
  return addToTree(part, el);
}
export function addTable(deck, part, rows, cols) {
  rows = clamp(rows | 0, 1, 20);
  cols = clamp(cols | 0, 1, 20);
  const s = deck.size;
  const cx = Math.round(s.cx * 0.8);
  const rh = 370840;
  const cy = rh * rows;
  const p = centered(deck, cx, cy, 0);
  const id = nextShapeId(part);
  const w = Math.floor(cx / cols);
  const ln = (n) => '<a:' + n + ' w="12700"><a:solidFill><a:srgbClr val="808080"/></a:solidFill></a:' + n + '>';
  const borders = ln('lnL') + ln('lnR') + ln('lnT') + ln('lnB');
  let trs = '';
  for (let r = 0; r < rows; r++) {
    let tcs = '';
    for (let c = 0; c < cols; c++) {
      const head = r === 0;
      tcs += '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>' + (head ? '<a:endParaRPr lang="ko-KR" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:endParaRPr>' : '<a:endParaRPr lang="ko-KR"/>') + '</a:p></a:txBody><a:tcPr>' + borders + (head ? '<a:solidFill><a:schemeClr val="accent1"/></a:solidFill>' : '') + '</a:tcPr></a:tc>';
    }
    trs += '<a:tr h="' + rh + '">' + tcs + '</a:tr>';
  }
  const el = frag('<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="' + id + '" name="Table ' + id + '"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="' + p.x + '" y="' + p.y + '"/><a:ext cx="' + w * cols + '" cy="' + cy + '"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>' + ('<a:gridCol w="' + w + '"/>').repeat(cols) + '</a:tblGrid>' + trs + '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>');
  return addToTree(part, el);
}

export function removeShape(part, el) {
  const tree = treeOf(part);
  const ids = [];
  const collect = (e) => { if (localName(e.name) === 'cNvPr') ids.push(getAttr(e, 'id')); for (const c of e.children) if (c.type === 'el') collect(c); };
  collect(el);
  removeChildEl(tree, el);
  // 애니메이션이 지워진 개체를 가리키면 파일이 손상되므로 그 슬라이드의 애니메이션(p:timing)을 통째로 뺀다(저장 전 경고에 표시된다)
  const tm = child(part.root, 'timing');
  if (tm) {
    const x = serXml(tm);
    if (ids.some((id) => x.includes('spid="' + id + '"'))) removeChildEl(part.root, tm);
  }
  part.touch();
}
const serXml = (el) => serializeXml({ prolog: '', root: el, epilog: '' });

// ---- 순서(맨 앞/맨 뒤/앞으로/뒤로)
export function zOrder(part, el, how) {
  const tree = treeOf(part);
  const shapes = topShapes(part);
  const i = shapes.indexOf(el);
  if (i < 0) return false;
  let to = i;
  if (how === 'front') to = shapes.length - 1;
  else if (how === 'back') to = 0;
  else if (how === 'forward') to = Math.min(shapes.length - 1, i + 1);
  else if (how === 'backward') to = Math.max(0, i - 1);
  if (to === i) return false;
  tree.children.splice(tree.children.indexOf(el), 1);
  const ref = shapes.filter((s) => s !== el)[to];
  if (to >= shapes.length - 1) {
    const lastIdx = tree.children.lastIndexOf(shapes.filter((s) => s !== el).pop());
    tree.children.splice(lastIdx + 1, 0, el);
  } else tree.children.splice(tree.children.indexOf(ref), 0, el);
  part.touch();
  return true;
}

// ---- 맞춤. items: [{ el, x, y, cx, cy }], bounds: { x, y, cx, cy }. 반환: [{ el, x, y }]
export function alignPositions(items, how, bounds) {
  const out = [];
  if (how === 'distH' || how === 'distV') {
    if (items.length < 3) return out;
    const h = how === 'distH';
    const sorted = [...items].sort((a, b) => (h ? a.x - b.x : a.y - b.y));
    const start = h ? sorted[0].x : sorted[0].y;
    const last = sorted[sorted.length - 1];
    const end = h ? last.x + last.cx : last.y + last.cy;
    const total = sorted.reduce((a, b) => a + (h ? b.cx : b.cy), 0);
    const gap = (end - start - total) / (sorted.length - 1);
    let pos = start;
    for (const it of sorted) {
      out.push({ el: it.el, x: h ? Math.round(pos) : it.x, y: h ? it.y : Math.round(pos) });
      pos += (h ? it.cx : it.cy) + gap;
    }
    return out;
  }
  for (const it of items) {
    let x = it.x;
    let y = it.y;
    if (how === 'left') x = bounds.x;
    else if (how === 'center') x = bounds.x + (bounds.cx - it.cx) / 2;
    else if (how === 'right') x = bounds.x + bounds.cx - it.cx;
    else if (how === 'top') y = bounds.y;
    else if (how === 'middle') y = bounds.y + (bounds.cy - it.cy) / 2;
    else if (how === 'bottom') y = bounds.y + bounds.cy - it.cy;
    out.push({ el: it.el, x: Math.round(x), y: Math.round(y) });
  }
  return out;
}
export function boundsOf(items) {
  const x = Math.min(...items.map((i) => i.x));
  const y = Math.min(...items.map((i) => i.y));
  return { x, y, cx: Math.max(...items.map((i) => i.x + i.cx)) - x, cy: Math.max(...items.map((i) => i.y + i.cy)) - y };
}

// ---- 채움과 윤곽선
const SPPR_ORDER = ['xfrm', 'custGeom', 'prstGeom', 'noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill', 'ln', 'effectLst', 'effectDag', 'scene3d', 'sp3d', 'extLst'];
const FILLS = ['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'];
function sprOf(el, create) {
  let pr = child(el, 'spPr');
  if (!pr && create && ['sp', 'cxnSp', 'pic'].includes(localName(el.name))) {
    pr = mk('p:spPr');
    const nv = nvOf(el);
    el.children.splice(nv ? el.children.indexOf(nv) + 1 : 0, 0, pr);
    el.selfClosing = false;
  }
  return pr;
}
export function canFill(el) { return localName(el.name) === 'sp'; }
export function setFill(el, color) {
  const pr = sprOf(el, true);
  if (!pr || !canFill(el)) return false;
  pr.children = pr.children.filter((c) => !(c.type === 'el' && FILLS.includes(localName(c.name))));
  pr.selfClosing = false;
  const f = color === 'none' ? mk('a:noFill') : color ? frag('<a:solidFill><a:srgbClr val="' + color.replace('#', '').toUpperCase() + '"/></a:solidFill>') : null;
  if (f) orderedInsert(pr, f, SPPR_ORDER);
  return true;
}
// 57단계 서식 복사: 도형의 채우기, 윤곽선, 효과를 떼어 다른 도형에 입힌다. 도형끼리, 선끼리만 된다
const LOOK = [...FILLS, 'ln', 'effectLst', 'effectDag'];
const isLook = (c) => c.type === 'el' && LOOK.includes(localName(c.name));
const hasRel = (e) => e.attrs.some((a) => a.name.startsWith('r:')) || e.children.some((c) => c.type === 'el' && hasRel(c));
export function copyLook(el) {
  const kind = localName(el.name);
  if (!['sp', 'cxnSp'].includes(kind)) return null;
  const pr = child(el, 'spPr');
  const items = pr ? pr.children.filter(isLook) : [];
  if (items.some(hasRel)) return null; // 그림 채우기는 다른 슬라이드에서 연결이 끊긴다
  return structuredClone({ kind, items, style: child(el, 'style') });
}
export function pasteLook(el, look) {
  if (!look || localName(el.name) !== look.kind) return false;
  const pr = sprOf(el, true);
  if (!pr) return false;
  pr.children = pr.children.filter((c) => !isLook(c));
  if (!pr.children.length) pr.selfClosing = true;
  for (const c of structuredClone(look.items)) orderedInsert(pr, c, SPPR_ORDER);
  const old = child(el, 'style');
  if (old) el.children.splice(el.children.indexOf(old), 1);
  if (look.style) el.children.splice(el.children.indexOf(pr) + 1, 0, structuredClone(look.style));
  return true;
}
// opts: { color: '#rrggbb'|null, none: bool, widthPt, dash }
export function setLine(el, opts) {
  const pr = sprOf(el, true);
  if (!pr || localName(el.name) === 'graphicFrame') return false;
  let ln = child(pr, 'ln');
  if (!ln) { ln = mk('a:ln'); orderedInsert(pr, ln, SPPR_ORDER); }
  if (opts.widthPt != null) setAttr(ln, 'w', String(Math.round(opts.widthPt * 12700)));
  if (opts.none || opts.color) {
    ln.children = ln.children.filter((c) => !(c.type === 'el' && FILLS.includes(localName(c.name))));
    ln.selfClosing = false;
    ln.children.unshift(opts.none ? mk('a:noFill') : frag('<a:solidFill><a:srgbClr val="' + opts.color.replace('#', '').toUpperCase() + '"/></a:solidFill>'));
  }
  if (opts.dash !== undefined) {
    ln.children = ln.children.filter((c) => !(c.type === 'el' && localName(c.name) === 'prstDash'));
    if (opts.dash) {
      const at = ln.children.findIndex((c) => c.type === 'el' && !FILLS.includes(localName(c.name)));
      ln.selfClosing = false;
      ln.children.splice(at < 0 ? ln.children.length : at, 0, mk('a:prstDash', [['val', opts.dash]]));
    }
  }
  return true;
}

// ---- 복사/붙여넣기(앱 안 복사본)
const REL_ATTRS = ['r:embed', 'r:id', 'r:link', 'r:pict', 'r:dm', 'r:lo', 'r:qs', 'r:cs'];
function walkEls(el, fn) { for (const c of el.children) if (c.type === 'el') { fn(c); walkEls(c, fn); } }
// 복사본(깊은 복사)과 그림 목록을 만든다. 차트/그림 외 관계를 가진 개체는 복사하지 못한다.
export function exportShape(deck, part, el) {
  const copy = structuredClone(el);
  const rels = deck.slideRels({ path: part.path });
  const rl = rels ? deck.relList(rels) : [];
  const media = [];
  let bad = false;
  const strip = [];
  walkEls(copy, (e) => {
    const n = localName(e.name);
    if (n === 'hlinkClick' || n === 'hlinkMouseOver') strip.push(e);
  });
  const rm = (p) => { p.children = p.children.filter((c) => !strip.includes(c)); for (const c of p.children) if (c.type === 'el') rm(c); };
  rm(copy);
  walkEls(copy, (e) => {
    for (const a of e.attrs) {
      if (!REL_ATTRS.includes(a.name)) continue;
      const r = rl.find((x) => x.id === a.value);
      if (a.name === 'r:embed' && r && r.type === T.image) media.push({ rid: a.value, path: resolvePath(part.path, r.target) });
      else bad = true;
    }
  });
  if (bad) throw userError('복사 불가', t('차트, 다이어그램 등 다른 부품을 가리키는 개체는 복사하지 못합니다.'));
  return { el: copy, media };
}
export function importShape(deck, part, data, offset = 228600) {
  const el = structuredClone(data.el);
  ensureNs(part, 'r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships');
  for (const m of data.media) {
    const rid = deck.imageRel(part.path, m.path);
    walkEls(el, (e) => { for (const a of e.attrs) if (a.name === 'r:embed' && a.value === m.rid) setAttr(e, 'r:embed', rid); });
  }
  let id = nextShapeId(part);
  const renum = (e) => { if (localName(e.name) === 'cNvPr') setAttr(e, 'id', String(id++)); for (const c of e.children) if (c.type === 'el') renum(c); };
  renum(el);
  const x = xfrmEl(el);
  const v = readXfrm(x);
  if (v) setXfrm(el, { x: v.x + offset, y: v.y + offset, cx: v.cx, cy: v.cy });
  return addToTree(part, el);
}
export { textNode };
