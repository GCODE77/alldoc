// 49단계: xlsx 의 도형, 글상자, 선 읽기와 다시 쓰기(DOM 없음). 원본 XML 조각을 들고 있다가 저장 때 돌려놓고, 화면에는 look 만으로 비슷하게 그린다.
// 도형 하나: { sheet, from, to 또는 size(px), box, data: { xml, look, link, rot, thin } }. 자리는 파일의 앵커 그대로다(45~135도 돌린 것은 가로세로가 바뀌어 있다)
import JSZip from 'jszip';
import { EMU, parseRef, readRels, refText, resolvePart, sheetPaths } from './chartxml.js';
import { ANCHOR, attr, flatten, inner, okLink, quarter, swap } from './images.js';
import { placeAt, placeOf } from './place.js';
import { decodeEntities, escapeAttr } from '../../mindmap/xmlmini.js';
import { hexToHsl, hslToHex, parseThemeColors } from '../univer/convert.js';

export const MAX_SHAPES = 500;
const MAX_XML = 200_000;
const MIN = 12; // 가는 선도 고를 수 있게 하는 화면의 최소 크기(px)
const SCHEME = { lt1: 0, bg1: 0, dk1: 1, tx1: 1, lt2: 2, bg2: 2, dk2: 3, tx2: 3, accent1: 4, accent2: 5, accent3: 6, accent4: 7, accent5: 8, accent6: 9, hlink: 10, folHlink: 11 };
const PRST = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', orange: 'FFA500' };

const tagOf = (s, t) => (new RegExp('<' + t + '(?=[\\s/>])[^>]*>').exec(s || '') || [])[0] || '';
const num = (s, k) => Number(attr(s, k)) || 0;

// 색 요소가 든 XML -> '#RRGGBB' 또는 rgba(). 없으면 null
export function colorOf(x, theme) {
  const m = /<a:(srgbClr|schemeClr|sysClr|scrgbClr|prstClr)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:\1>)/.exec(x || '');
  if (!m) return null;
  const v = attr(m[2], 'val') || '';
  let hex = m[1] === 'srgbClr' ? v : m[1] === 'schemeClr' ? theme[SCHEME[v]] : m[1] === 'sysClr' ? attr(m[2], 'lastClr') : m[1] === 'prstClr' ? PRST[v]
    : ['r', 'g', 'b'].map((k) => Math.round(Math.min(1, Math.max(0, num(m[2], k) / 100000)) * 255).toString(16).padStart(2, '0')).join('');
  if (!/^[0-9a-f]{6}$/i.test(hex || '')) return null;
  let alpha = 1;
  for (const k of (m[3] || '').matchAll(/<a:(\w+)\b[^>]*\bval="(-?\d+)"/g)) {
    const p = Number(k[2]) / 100000;
    const mix = (f) => { hex = hex.match(/../g).map((c) => Math.round(Math.min(255, Math.max(0, f(parseInt(c, 16))))).toString(16).padStart(2, '0')).join(''); };
    if (k[1] === 'alpha') alpha = p;
    else if (k[1] === 'shade') mix((c) => c * p);
    else if (k[1] === 'tint') mix((c) => c * p + 255 * (1 - p));
    else if (k[1] === 'lumMod' || k[1] === 'lumOff') { const [h, s, l] = hexToHsl(hex); hex = hslToHex(h, s, Math.min(1, Math.max(0, k[1] === 'lumMod' ? l * p : l + p))); }
  }
  return alpha >= 1 ? '#' + hex.toUpperCase() : 'rgba(' + hex.match(/../g).map((c) => parseInt(c, 16)).join(',') + ',' + Math.max(0, alpha) + ')';
}

// 화면에 그릴 때 쓰는 모양
export function lookOf(xml, themeXml) {
  const theme = parseThemeColors(themeXml);
  const sp = inner(xml, 'xdr:spPr');
  const ln = inner(sp, 'a:ln');
  const lnTag = tagOf(sp, 'a:ln');
  const body = sp.replace(/<a:ln\b[^>]*\/>|<a:ln\b[\s\S]*?<\/a:ln>/, '');
  const st = inner(xml, 'xdr:style');
  const ref = (t) => ({ idx: num(tagOf(st, 'a:' + t), 'idx'), color: colorOf(inner(st, 'a:' + t), theme) });
  const paint = (x, r) => (/<a:noFill\b/.test(x) ? null : /<a:(solid|grad|patt)Fill\b/.test(x) ? colorOf(x, theme) : r.idx > 0 ? r.color : null);
  const lr = ref('lnRef');
  const widths = [...inner(themeXml || '', 'a:lnStyleLst').matchAll(/<a:ln\b[^>]*\bw="(\d+)"/g)].map((m) => Number(m[1]));
  const line = paint(ln, lr);
  const tx = inner(xml, 'xdr:txBody');
  const bp = tagOf(tx, 'a:bodyPr');
  const font = colorOf(inner(st, 'a:fontRef'), theme) || '#000000';
  const paras = [...tx.matchAll(/<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g)].map((p) => ({
    align: attr(tagOf(p[1], 'a:pPr'), 'algn') || 'l',
    runs: [...p[1].matchAll(/<a:(r|fld)\b[^>]*>([\s\S]*?)<\/a:\1>|<a:br\b/g)].map((r) => {
      if (!r[1]) return { t: '\n' };
      const rp = tagOf(r[2], 'a:rPr');
      const on = (k) => /^(1|true)$/.test(attr(rp, k) || '');
      return { t: decodeEntities((/<a:t>([\s\S]*?)<\/a:t>/.exec(r[2]) || [])[1] || ''), size: num(rp, 'sz') / 100 || 11, b: on('b'), i: on('i'), u: !!attr(rp, 'u') && attr(rp, 'u') !== 'none', color: colorOf(inner(inner(r[2], 'a:rPr'), 'a:solidFill'), theme) || font };
    }),
  }));
  const xf = tagOf(sp, 'a:xfrm');
  const inset = (k, d) => (attr(bp, k) == null ? d : num(bp, k) / EMU);
  return {
    geom: attr(tagOf(sp, 'a:prstGeom'), 'prst') || 'custom', fill: paint(body, ref('fillRef')), line,
    lineW: line ? Math.max(0.75, (num(lnTag, 'w') || widths[lr.idx - 1] || 9525) / EMU) : 0, dash: !!tagOf(ln, 'a:prstDash') && attr(tagOf(ln, 'a:prstDash'), 'val') !== 'solid',
    head: !['', 'none'].includes(attr(tagOf(ln, 'a:headEnd'), 'type') || ''), tail: !['', 'none'].includes(attr(tagOf(ln, 'a:tailEnd'), 'type') || ''),
    flipX: /^(1|true)$/.test(attr(xf, 'flipH') || ''), flipY: /^(1|true)$/.test(attr(xf, 'flipV') || ''),
    anchor: attr(bp, 'anchor') || 't', vert: /^(vert|eaVert|wordArtVert)$/.test(attr(bp, 'vert') || ''), pad: [inset('tIns', 4.8), inset('rIns', 9.6), inset('bIns', 4.8), inset('lIns', 9.6)], paras,
  };
}

// 52단계: 새 도형. kind: 'textBox' 나 프리셋 이름, 'arrow' 는 화살표 선. 색은 '#RRGGBB' 또는 ''(없음)
export const isLine = (xml) => xml.startsWith('<xdr:cxnSp');
export function newShape(kind, { fill, line, width }) {
  const ln = kind === 'line' || kind === 'arrow';
  const box = kind === 'textBox';
  const sp = '<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm><a:prstGeom prst="' + (ln ? (kind === 'arrow' ? 'straightConnector1' : 'line') : box ? 'rect' : kind) + '"><a:avLst/></a:prstGeom><a:ln>' + (kind === 'arrow' ? '<a:tailEnd type="triangle"/>' : '') + '</a:ln></xdr:spPr>';
  const xml = ln ? '<xdr:cxnSp macro=""><xdr:nvCxnSpPr><xdr:cNvPr id="0" name="Line"/><xdr:cNvCxnSpPr/></xdr:nvCxnSpPr>' + sp + '</xdr:cxnSp>'
    : '<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="0" name="' + (box ? 'TextBox' : 'Shape') + '"/><xdr:cNvSpPr' + (box ? ' txBox="1"' : '') + '/></xdr:nvSpPr>' + sp
      + '<xdr:txBody><a:bodyPr vertOverflow="clip" horzOverflow="clip" wrap="square" rtlCol="0" anchor="' + (box ? 't' : 'ctr') + '"/><a:lstStyle/><a:p><a:pPr algn="' + (box ? 'l' : 'ctr') + '"/><a:endParaRPr lang="ko-KR" sz="1100"><a:solidFill><a:srgbClr val="' + (fill && dark(fill) ? 'FFFFFF' : '000000') + '"/></a:solidFill></a:endParaRPr></a:p></xdr:txBody></xdr:sp>';
  return paintShape(xml, { fill: ln ? undefined : fill, line, width });
}
const dark = (hex) => { const [r, g, b] = hex.slice(1).match(/../g).map((c) => parseInt(c, 16)); return r * 0.299 + g * 0.587 + b * 0.114 < 150; };
const FILLS = /<a:(noFill|solidFill|gradFill|blipFill|pattFill|grpFill)\b(?:[^>]*\/>|[\s\S]*?<\/a:\1>)/;
const paintXml = (c) => (c ? '<a:solidFill><a:srgbClr val="' + c.slice(1).toUpperCase() + '"/></a:solidFill>' : '<a:noFill/>');
// 주지 않은(undefined) 것은 그대로 둔다. width 는 pt
export function paintShape(xml, { fill, line, width }) {
  return xml.replace(/(<xdr:spPr\b[^>]*>)([\s\S]*?)(<\/xdr:spPr>)/, (_, a, body, z) => {
    const old = (/<a:ln\b[^>]*\/>|<a:ln\b[\s\S]*?<\/a:ln>/.exec(body) || [''])[0];
    let ln = old;
    if (line !== undefined || width !== undefined) {
      const attrs = ((/^<a:ln\b([^>]*?)\/?>/.exec(old) || [])[1] || '');
      let kids = inner(old, 'a:ln');
      if (line !== undefined) kids = paintXml(line) + kids.replace(FILLS, '');
      ln = '<a:ln' + (width === undefined ? attrs : attrs.replace(/\sw="[^"]*"/, '') + ' w="' + Math.round(width * 12700) + '"') + '>' + kids + '</a:ln>';
    }
    let rest = old ? body.replace(old, () => '\u0000') : body;
    if (fill !== undefined) rest = rest.replace(FILLS, '');
    // 순서: 자리, 모양, 채우기, 선, 효과
    const at = /^[\s\S]*?(?:<\/a:(?:prst|cust)Geom>|<a:prstGeom\b[^>]*\/>)/.exec(rest);
    const cut = at ? at[0].length : (/^\s*(?:<a:xfrm\b[^>]*\/>|<a:xfrm\b[\s\S]*?<\/a:xfrm>)?/.exec(rest) || [''])[0].length;
    let tail = rest.slice(cut);
    if (!old) { const k = FILLS.exec(tail); const e = fill === undefined && k ? k.index + k[0].length : 0; tail = tail.slice(0, e) + '\u0000' + tail.slice(e); }
    return a + rest.slice(0, cut) + (fill === undefined ? '' : paintXml(fill)) + tail.replace('\u0000', () => ln) + z;
  });
}

// 다시 넣어도 안전한 조각으로 다듬는다. 다른 부품(그림 채움 등)이 필요하면 null. links 는 버린 글자 링크 수
export function cleanShape(xml) {
  let links = 0;
  let x = xml.replace(/<a:extLst>[\s\S]*?<\/a:extLst>|<a:extLst\/>/g, '');
  const head = inner(x, x.startsWith('<xdr:cxnSp') ? 'xdr:nvCxnSpPr' : 'xdr:nvSpPr');
  const link = tagOf(head, 'a:hlinkClick');
  const drop = (s, own) => s.replace(/<a:hlink(?:Click|Hover|MouseOver)\b(?:[^>]*\/>|[\s\S]*?<\/a:hlink(?:Click|Hover|MouseOver)>)/g, () => { if (!own) links++; return ''; });
  x = x.replace(head, () => drop(head, true));
  x = drop(x, false);
  x = x.replace(/<a:(?:st|end)Cxn\b[^>]*\/>/g, '').replace(/\smacro="[^"]*"/, ' macro=""').replace(/\stextlink="[^"]*\[[^"]*"/, ' textlink=""');
  if (x.length > MAX_XML || /\br:\w+=|<(?!\/?(?:a|xdr):)/.test(x)) return null;
  return { xml: x, link, links };
}

// 돌려주는 값: { shapes, lostLinks }. 담지 못한 도형은 세지 않는다(부르는 쪽이 전체 수에서 뺀다)
export async function readShapes(bytes, sidOf, themeXml) {
  const zip = await JSZip.loadAsync(bytes);
  const shapes = [];
  let lostLinks = 0;
  for (const [sheet, path] of await sheetPaths(zip)) {
    if (!path || !sidOf(sheet)) continue;
    for (const d of (await readRels(zip, path)).filter((r) => r.type === 'drawing' && !r.ext)) {
      const dp = resolvePart(path, d.target);
      const f = zip.file(dp);
      if (!f) continue;
      const rels = await readRels(zip, dp);
      for (const m of (await f.async('string')).matchAll(/<xdr:(twoCell|oneCell|absolute)Anchor\b([^>]*)>([\s\S]*?)<\/xdr:\1Anchor>/g)) {
        const [, kind, attrs, x] = m;
        if (/<mc:AlternateContent/.test(x)) continue;
        for (const { xml, box, shape } of flatten(x)) {
          if (!shape || box === null || shapes.length >= MAX_SHAPES) continue;
          const c = cleanShape(xml);
          if (!c) continue;
          lostLinks += c.links;
          const lr = c.link && rels.find((q) => q.id === attr(c.link, 'r:id') && q.type === 'hyperlink');
          if (c.link && !okLink(lr)) lostLinks++;
          const pos = (tag) => { const b = inner(x, 'xdr:' + tag); const g = (k) => Number(inner(b, 'xdr:' + k)) || 0; return { column: g('col'), columnOffset: g('colOff') / EMU, row: g('row'), rowOffset: g('rowOff') / EMU }; };
          const top = x.slice(0, x.search(/<xdr:(pic|sp|cxnSp|grpSp)\b/));
          const px = (t, k) => num(tagOf(top, 'xdr:' + t), k) / EMU;
          const tl = decodeEntities(attr(/^<xdr:sp\b[^>]*>/.exec(c.xml)?.[0], 'textlink') || '');
          shapes.push({
            sheet, hidden: /^(1|true)$/.test(attr(tagOf(c.xml, 'xdr:cNvPr'), 'hidden') || ''), ...(box ? { box } : {}),
            ...(kind === 'twoCell' ? { from: pos('from'), to: pos('to') } : { from: kind === 'oneCell' ? pos('from') : null, at: [px('pos', 'x'), px('pos', 'y')], size: [px('ext', 'cx'), px('ext', 'cy')] }),
            data: { ...(tl ? { cell: { refs: [parseRef(tl, sidOf)] } } : {}), xml: c.xml, look: lookOf(c.xml, themeXml), rot: num(tagOf(inner(c.xml, 'xdr:spPr'), 'a:xfrm'), 'rot') / 60000, editAs: kind === 'twoCell' ? attr(attrs, 'editAs') || 'twoCell' : kind, ...(okLink(lr) ? { link: { target: lr.target, ext: lr.ext, tip: attr(c.link, 'tooltip') || '' } } : {}) },
          });
        }
      }
    }
  }
  return { shapes, lostLinks };
}

const realSize = (sh, { from, to }) => { const a = placeOf(sh, from, from).transform; const b = placeOf(sh, to, to).transform; return [Math.max(0, b.left - a.left), Math.max(0, b.top - a.top)]; };
// 읽은 도형 -> Univer 떠 있는 개체의 나머지 칸
export function shapeDrawing(sh, s) {
  let p;
  if (s.size) {
    const o = s.from ? placeOf(sh, s.from, s.from).transform : { left: s.at[0], top: s.at[1] };
    p = placeAt(sh, o.left, o.top, ...s.size);
  } else p = placeOf(sh, s.from, s.to);
  if (s.box) {
    const [w, h] = realSize(sh, p.sheetTransform);
    p = placeAt(sh, p.transform.left + s.box.x * w, p.transform.top + s.box.y * h, s.box.w * w, s.box.h * h);
    if (quarter(s.data.rot)) p = swap(sh, p.sheetTransform.from, p.sheetTransform.to);
  }
  const [w, h] = realSize(sh, p.sheetTransform);
  const thin = [w < MIN ? w : null, h < MIN ? h : null];
  return { ...p, transform: { ...p.transform, width: Math.max(MIN, w), height: Math.max(MIN, h) }, data: { shape: { ...s.data, thin } } };
}
// Univer 떠 있는 개체 -> 저장할 도형. 가는 선은 옮긴 뒤에도 원래 굵기로 돌려놓는다
export function fromShapeDrawing(sh, d, nameOf) {
  const { shape } = d.data;
  let { from, to } = d.sheetTransform;
  let [w, h] = realSize(sh, { from, to });
  const { left, top } = placeOf(sh, from, from).transform;
  const back = (v, t) => (t != null && Math.abs(v - MIN) < 0.6 ? t : v);
  if (back(w, shape.thin[0]) !== w || back(h, shape.thin[1]) !== h) {
    w = back(w, shape.thin[0]); h = back(h, shape.thin[1]);
    ({ from, to } = placeAt(sh, left, top, w, h).sheetTransform);
  }
  return { from, to, editAs: shape.editAs, link: shape.link, xml: (id, _rid, lid) => shapeXml(shape, id, lid, [left, top, w, h], nameOf) };
}
export function shapeXml(shape, id, lid, [left, top, w, h], nameOf) {
  const e = (v) => Math.max(0, Math.round(v * EMU));
  const [a, b] = quarter(shape.rot) ? [h, w] : [w, h];
  const off = '<a:off x="' + e(left + (w - a) / 2) + '" y="' + e(top + (h - b) / 2) + '"/><a:ext cx="' + e(a) + '" cy="' + e(b) + '"/>';
  const hl = shape.link && lid ? '<a:hlinkClick xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="' + lid + '"' + (shape.link.tip ? ' tooltip="' + shape.link.tip + '"' : '') + '/>' : '';
  // 55단계: 칸에 이어진 글상자. 행과 열을 넣거나 시트 이름을 바꾼 뒤의 주소로 적고, 그 칸이 없어졌으면 이음을 푼다(지금 글은 남는다)
  const [ref] = (shape.cell && shape.cell.refs) || [];
  const to = ref && nameOf ? refText(ref, nameOf) : null;
  const xml = to == null ? shape.xml : shape.xml.replace(/\stextlink="[^"]+"/, () => ' textlink="' + (to.includes('#REF!') ? '' : escapeAttr(to)) + '"');
  return xml
    .replace(/<xdr:cNvPr\b([^>]*?)\s*(\/?)>/, (_, at, end) => '<xdr:cNvPr' + at.replace(/\sid="[^"]*"/, ' id="' + id + '"') + (end ? (hl ? '>' + hl + '</xdr:cNvPr>' : '/>') : '>' + hl))
    .replace(/<a:xfrm\b([^>]*?)(?:\/>|>[\s\S]*?<\/a:xfrm>)/, (_, at) => '<a:xfrm' + at + '>' + off + '</a:xfrm>');
}
