// 편집용 가상 노드 -> document.xml 본문. 열 때와 같은 블록은 원문 XML 을 그대로 쓰고(서명 비교), 바뀐 블록만 새로 만든다.
// 새로 만들 때도 글자 조각의 원래 rPr 와 문단의 원래 pPr 에서 바뀐 속성만 고친다(fmt.js).
import { parseXml, serializeXml, newEl, setAttr, getAttr, localName, escapeText, escapeAttr } from '../mindmap/xmlmini.js';
import { sig, isEl } from './vnode.js';
import { foldFmt, applyRpr, applyPpr, pFromAttrs, orderedInsert, removeNamed, findChild } from './fmt.js';
import { layout, gridWidths, parseBd } from './tableops.js';
import { shapeRunXml, groupRunXml } from './shapes.js';
import { pprWithSect } from './sections.js';

const TCPR_ORDER = ['cnfStyle', 'tcW', 'gridSpan', 'hMerge', 'vMerge', 'tcBorders', 'shd', 'noWrap', 'tcMar', 'textDirection', 'tcFitText', 'vAlign', 'hideMark'];
const TBLPR_ORDER = ['tblStyle', 'tblpPr', 'tblOverlap', 'bidiVisual', 'tblStyleRowBandSize', 'tblStyleColBandSize', 'tblW', 'jc', 'tblCellSpacing', 'tblInd', 'tblBorders', 'shd', 'tblLayout', 'tblCellMar', 'tblLook'];
const BORDER_ORDER = ['top', 'start', 'left', 'bottom', 'end', 'right', 'insideH', 'insideV', 'tl2br', 'tr2bl'];
const SIDE_NAME = { t: 'top', l: 'left', b: 'bottom', r: 'right' };
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';

// w: { ctx(읽기 문맥), hooks: { linkRel(url) -> rId, imageInfo(id) -> { rid, name } }, usedO:Set, used:Set(쓴 스타일 id), stats, docPrId }
export function makeWriter(ctx, hooks, startDocPr = 1000) {
  return { ctx, hooks: hooks || {}, usedO: new Set(), used: new Set(), stats: { kept: 0, regen: 0 }, docPr: startDocPr, memo: new Map() };
}

const el0 = (name) => ({ type: 'el', name, attrs: [], tailWs: '', selfClosing: true, children: [], closeRaw: null });
const ser = (root) => { root.selfClosing = !root.children.some((c) => c.type === 'el'); return serializeXml({ prolog: '', root, epilog: '' }); };

function chainInfo(n, extra) {
  return { tag: n.t, style: n.a.style, face: n.a.face, size: n.a.size, color: n.a.color, rs: n.a['data-rs'], ro: n.a['data-ro'], ...(extra || {}) };
}

// 인라인 노드 -> 항목 목록
function collect(nodes, chain, out) {
  for (const n of nodes) {
    if (typeof n === 'string') { out.push({ k: 't', text: n, chain }); continue; }
    if (!isEl(n)) continue;
    const a = n.a;
    if (a['data-shp'] !== undefined) { out.push({ k: 'shp', a, c: n.c }); continue; }
    if (a['data-raw'] !== undefined) { out.push({ k: 'x', id: a['data-raw'] }); continue; }
    if (n.t === 'br') { out.push({ k: 'br' }); continue; }
    if (n.t === 'span' && (a['data-k'] === 'pb' || /(^| )dx-pb( |$)/.test(a.class || ''))) { out.push({ k: 'pb' }); continue; }
    if (n.t === 'img') { if (a['data-new']) out.push({ k: 'img', a }); continue; }
    if (n.t === 'a') {
      const isNew = !a['data-hr'] && !a['data-an'] ? true : a.href !== a['data-hh'];
      const sub = [];
      const ch = isNew ? [...chain, { tag: 'span', style: 'color:#0563C1;text-decoration:underline' }] : chain;
      collect(n.c, ch, sub);
      out.push({ k: 'a', a, items: sub, isNew });
      continue;
    }
    collect(n.c, [chainInfo(n), ...chain], out);
  }
  return out;
}

function rprFor(chain, w) {
  const fmt = foldFmt(chain);
  const ro = (chain.find((c) => c.ro !== undefined) || {}).ro;
  const key = (ro === undefined ? '' : ro) + '|' + JSON.stringify(fmt);
  let r = w.memo.get(key);
  if (r === undefined) {
    r = applyRpr(ro !== undefined ? w.ctx.raw[Number(ro)] : '', fmt, w.ctx.rOrig(ro));
    w.memo.set(key, r);
  }
  return r;
}

function runXml(rpr, text) {
  let x = '<w:r>' + rpr;
  const parts = text.split(/(\t|\n)/);
  for (const p of parts) {
    if (p === '') continue;
    if (p === '\t') x += '<w:tab/>';
    else if (p === '\n') x += '<w:br/>';
    else x += '<w:t xml:space="preserve">' + escapeText(p) + '</w:t>';
  }
  return x + '</w:r>';
}

function drawingXml(w, a) {
  const info = w.hooks.imageInfo ? w.hooks.imageInfo(a['data-new']) : null;
  if (!info) return '';
  const cx = Math.max(9525, Math.round(Number(a.width) * 9525)) || 952500;
  const cy = Math.max(9525, Math.round(Number(a.height) * 9525)) || 952500;
  const id = w.docPr++;
  const name = escapeAttr(info.name || 'image');
  return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
    '<wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:docPr id="' + id + '" name="' + name + '" descr="' + escapeAttr(a.alt || '') + '"/>' +
    '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="' + A_NS + '" noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
    '<a:graphic xmlns:a="' + A_NS + '"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="' + id + '" name="' + name + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="' + escapeAttr(info.rid) + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
    '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
}

function itemsXml(items, w) {
  let xml = '';
  let cur = null;
  const flush = () => { if (cur && cur.text !== '') xml += runXml(cur.rpr, cur.text); cur = null; };
  for (const it of items) {
    if (it.k === 't') {
      const rpr = rprFor(it.chain, w);
      if (cur && cur.rpr === rpr) cur.text += it.text;
      else { flush(); cur = { rpr, text: it.text }; }
      continue;
    }
    flush();
    if (it.k === 'x') { const r = w.ctx.raw[Number(it.id)]; if (r !== undefined) xml += r; }
    else if (it.k === 'br') xml += '<w:r><w:br/></w:r>';
    else if (it.k === 'pb') xml += '<w:r><w:br w:type="page"/></w:r>';
    else if (it.k === 'img') xml += drawingXml(w, it.a);
    else if (it.k === 'shp' && it.a['data-shp'] === 'group') {
      const raw = it.a['data-shr'] !== undefined ? w.ctx.raw[Number(it.a['data-shr'])] : null;
      const kids = (it.c || []).filter((k) => isEl(k) && k.a['data-shp'] !== undefined && k.a['data-shp'] !== 'group').map((k) => k.a);
      if (kids.length) xml += groupRunXml(it.a, kids, raw, () => w.docPr++);
    }
    else if (it.k === 'shp') { const raw = it.a['data-shr'] !== undefined ? w.ctx.raw[Number(it.a['data-shr'])] : null; const keep = raw && it.a['data-sh0']; xml += shapeRunXml(it.a, raw, keep ? 0 : w.docPr++); }
    else if (it.k === 'a') {
      const inner = itemsXml(it.items, w);
      const a = it.a;
      if (!it.isNew && a['data-hr']) xml += '<w:hyperlink r:id="' + escapeAttr(a['data-hr']) + '" w:history="1">' + inner + '</w:hyperlink>';
      else if (!it.isNew && a['data-an']) xml += '<w:hyperlink w:anchor="' + escapeAttr(a['data-an']) + '" w:history="1">' + inner + '</w:hyperlink>';
      else if (/^#[\w\-.가-힣]+$/.test(a.href || '')) xml += '<w:hyperlink w:anchor="' + escapeAttr(a.href.slice(1)) + '" w:history="1">' + inner + '</w:hyperlink>';
      else {
        const rid = w.hooks.linkRel ? w.hooks.linkRel(a.href) : null;
        xml += rid ? '<w:hyperlink r:id="' + escapeAttr(rid) + '" w:history="1">' + inner + '</w:hyperlink>' : inner;
      }
    }
  }
  flush();
  return xml;
}

export function writePara(v, w) {
  const o = v.a['data-o'];
  if (o !== undefined && !w.usedO.has(o) && w.ctx.sigs.get(o) === sig(v)) {
    w.usedO.add(o);
    w.stats.kept++;
    return w.ctx.raw[Number(o)];
  }
  w.stats.regen++;
  const P = pFromAttrs(v.a);
  if (P.sid) w.used.add(P.sid);
  const pp = v.a['data-pp'];
  let pprXml = applyPpr(pp !== undefined ? w.ctx.raw[Number(pp)] : '', P, w.ctx.pOrig(pp));
  // 36A: 구역 끝 표시(data-sx)를 pPr 에 맞춘다. 표 칸 안 문단에는 두지 않는다.
  const sx = v.a['data-sx'] !== undefined && !w.inCell ? w.ctx.raw[Number(v.a['data-sx'])] : null;
  if (sx || /<w:sectPr\b/.test(pprXml)) pprXml = pprWithSect(pprXml, sx || null);
  const items = collect(v.c, [], []);
  if (items.length && items[items.length - 1].k === 'br') items.pop(); // 커서 자리 표시용 <br>
  const attrs = v.a['data-pa'] !== undefined ? ' ' + w.ctx.raw[Number(v.a['data-pa'])] : '';
  return '<w:p' + attrs + '>' + pprXml + itemsXml(items, w) + '</w:p>';
}

function tcPrXml(td, orig, w, cont, srcForCont) {
  const a = (cont ? srcForCont : td).a;
  const root = a['data-tcp'] !== undefined && !cont ? parseXml(w.ctx.raw[Number(a['data-tcp'])]).root : el0('w:tcPr');
  const set = (name, attrs) => { removeNamed(root, name); if (attrs) orderedInsert(root, newEl('w:' + name, attrs), TCPR_ORDER); };
  const wv = Number(a['data-w']);
  if (Number.isFinite(wv) && wv > 0) set('tcW', [['w:w', String(Math.round(wv))], ['w:type', 'dxa']]);
  const cs = Number((cont ? srcForCont : td).a.colspan) || 1;
  set('gridSpan', cs > 1 ? [['w:val', String(cs)]] : null);
  if (cont) set('vMerge', []);
  else set('vMerge', Number(td.a.rowspan) > 1 ? [['w:val', 'restart']] : null);
  if (!cont) {
    const shd = td.a['data-shd'];
    if (shd !== orig.shd) set('shd', shd ? [['w:val', 'clear'], ['w:color', 'auto'], ['w:fill', shd]] : null);
    const bd = parseBd(td.a['data-bd']);
    const changedSides = ['t', 'l', 'b', 'r'].filter((k) => bd[k] !== undefined && bd[k] !== orig.bd[k]);
    if (changedSides.length) {
      let box = findChild(root, 'tcBorders');
      if (!box) { box = newEl('w:tcBorders', []); box.selfClosing = false; orderedInsert(root, box, TCPR_ORDER); }
      for (const k of changedSides) {
        const nm = SIDE_NAME[k];
        removeNamed(box, nm);
        if (k === 'l') removeNamed(box, 'start');
        if (k === 'r') removeNamed(box, 'end');
        orderedInsert(box, newEl('w:' + nm, bd[k] === '1' ? [['w:val', 'single'], ['w:sz', '4'], ['w:space', '0'], ['w:color', 'auto']] : [['w:val', 'nil']]), BORDER_ORDER);
      }
    }
  }
  return root.children.some((c) => c.type === 'el') ? ser(root) : '';
}

function origCellProps(td, w) {
  const id = td.a['data-tcp'];
  const o = { shd: undefined, bd: {} };
  if (id === undefined) return o;
  const root = parseXml(w.ctx.raw[Number(id)]).root;
  const shd = findChild(root, 'shd');
  const fill = shd && getAttr(shd, 'w:fill');
  if (fill && /^[0-9a-fA-F]{6}$/.test(fill)) o.shd = fill.toUpperCase();
  const bd = findChild(root, 'tcBorders');
  if (bd) {
    const map = { top: 't', left: 'l', start: 'l', bottom: 'b', right: 'r', end: 'r' };
    for (const c of bd.children) if (c.type === 'el' && map[localName(c.name)]) o.bd[map[localName(c.name)]] = /^(nil|none)$/.test(getAttr(c, 'w:val') || '') ? '0' : '1';
  }
  return o;
}

const BORDER_XML = '<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:tblBorders>';

export function writeTable(v, w) {
  const o = v.a['data-o'];
  if (o !== undefined && !w.usedO.has(o) && w.ctx.sigs.get(o) === sig(v)) {
    w.usedO.add(o);
    w.stats.kept++;
    return w.ctx.raw[Number(o)];
  }
  w.stats.regen++;
  const L = layout(v);
  const widths = gridWidths(v, L.cols);
  // tblPr
  let tblPr;
  if (v.a['data-tp'] !== undefined) {
    const root = parseXml(w.ctx.raw[Number(v.a['data-tp'])]).root;
    const tw = v.a['data-tw'];
    if (/^\d+$/.test(tw || '')) { removeNamed(root, 'tblW'); orderedInsert(root, newEl('w:tblW', [['w:w', tw], ['w:type', 'dxa']]), TBLPR_ORDER); }
    tblPr = ser(root);
  } else {
    const total = widths.reduce((a, b) => a + b, 0);
    tblPr = '<w:tblPr><w:tblW w:w="' + total + '" w:type="dxa"/>' + (v.a['data-tb'] === '1' ? BORDER_XML : '') + '<w:tblLayout w:type="fixed"/></w:tblPr>';
  }
  let xml = '<w:tbl>' + tblPr + '<w:tblGrid>' + widths.map((x) => '<w:gridCol w:w="' + x + '"/>').join('') + '</w:tblGrid>';
  // 세로 병합 이어짐 칸을 행마다 끼워 넣는다
  v.c.forEach((tr, r) => {
    const items = tr.c.map((td) => ({ col: L.pos.get(td).c, td }));
    for (const [td, p] of L.pos) {
      const rs = Number(td.a.rowspan) || 1;
      if (rs > 1 && r > p.r && r < p.r + rs) items.push({ col: p.c, cont: td });
    }
    items.sort((a, b) => a.col - b.col);
    xml += '<w:tr>';
    if (tr.a['data-trx'] !== undefined) xml += w.ctx.raw[Number(tr.a['data-trx'])];
    if (tr.a['data-trp'] !== undefined) xml += w.ctx.raw[Number(tr.a['data-trp'])];
    for (const it of items) {
      if (it.cont) {
        xml += '<w:tc>' + tcPrXml(null, null, w, true, it.cont) + '<w:p/></w:tc>';
      } else {
        const td = it.td;
        const pr = tcPrXml(td, origCellProps(td, w), w, false);
        xml += '<w:tc>' + pr + writeBlocks(td.c, w, true) + '</w:tc>';
      }
    }
    xml += '</w:tr>';
  });
  return xml + '</w:tbl>';
}

export function writeBlock(v, w) {
  if (v.a['data-raw'] !== undefined) return w.ctx.raw[Number(v.a['data-raw'])] || '';
  if (v.t === 'p') return writePara(v, w);
  if (v.t === 'table') return writeTable(v, w);
  return '';
}

// inCell: 칸 안이면 마지막이 표일 때 빈 문단을 붙인다(칸은 문단으로 끝나야 함). 본문 끝이 표인 경우도 같다.
export function writeBlocks(blocks, w, inCell) {
  let xml = '';
  const prevCell = w.inCell;
  if (inCell) w.inCell = true;
  // 36A: 문단 나누기로 같은 구역 끝 표시가 둘 이상 복제되면 마지막 것만 남긴다
  const lastSx = new Map();
  if (!inCell) blocks.forEach((b, i) => { if (isEl(b) && b.t === 'p' && b.a['data-sx'] !== undefined) lastSx.set(b.a['data-sx'], i); });
  blocks.forEach((b, i) => {
    if (!isEl(b)) return;
    if (!inCell && b.t === 'p' && b.a['data-sx'] !== undefined && lastSx.get(b.a['data-sx']) !== i) {
      const a = { ...b.a };
      delete a['data-sx'];
      b = { ...b, a };
    }
    xml += writeBlock(b, w);
  });
  w.inCell = prevCell;
  const last = blocks[blocks.length - 1];
  if (!blocks.length || (isEl(last) && last.t === 'table') || (isEl(last) && last.a['data-raw'] !== undefined && inCell)) xml += '<w:p/>';
  return xml;
}

export function usedStyleIds(w) { return w.used; }
export { setAttr };
