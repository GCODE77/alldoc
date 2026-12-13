// document.xml -> 편집용 가상 노드(vnode). 원문 XML 은 ctx.raw 에 보관하고, 편집기가 풀 수 없는 요소(필드, 그림, 도형, 변경 추적,
// 책갈피 등)는 "원문 보관 칩"(data-raw)으로 만들어 그대로 저장되게 한다. 이 파일은 DOM 이 없어도 돈다(node 시험).
import { parseXml, serializeXml, getAttr, localName, textOf } from '../mindmap/xmlmini.js';
import { h, normalizeChildren, sig } from './vnode.js';
import { fmtFromRpr, fmtToCss, pFromPpr, pToAttrs, pToCss, findChild } from './fmt.js';
import { tableCss, tdCss, bdToAttr } from './tableops.js';
import { t } from '../common/i18n.js';
import { parseShapeRun, shapeAttrs } from './shapes.js';

export const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MAX_BLOCKS = 40000;

export class Unsupported extends Error {}

export const serEl = (el) => serializeXml({ prolog: '', root: el, epilog: '' });

export function makeCtx() {
  const ctx = {
    raw: [],
    sigs: new Map(),
    keep(s) { ctx.raw.push(s); return String(ctx.raw.length - 1); },
    // 원래 서식 파싱 캐시
    _p: new Map(),
    _r: new Map(),
    pOrig(id) {
      if (id === undefined || id === '') return {};
      if (!ctx._p.has(id)) ctx._p.set(id, pFromPpr(parseXml(ctx.raw[Number(id)]).root));
      return ctx._p.get(id);
    },
    rOrig(id) {
      if (id === undefined || id === '') return {};
      if (!ctx._r.has(id)) ctx._r.set(id, fmtFromRpr(parseXml(ctx.raw[Number(id)]).root));
      return ctx._r.get(id);
    },
  };
  return ctx;
}

// 화면에 보이는 글(변경 추적으로 지운 글, 필드 명령은 제외)
export function previewText(el) {
  let s = '';
  const walk = (e) => {
    for (const c of e.children) {
      if (c.type !== 'el') continue;
      const n = localName(c.name);
      if (n === 't') s += textOf(c);
      else if (n === 'tab') s += '\t';
      else if (n === 'del' || n === 'delText' || n === 'instrText' || n === 'moveFrom') continue;
      else walk(c);
    }
  };
  walk(el);
  return s;
}

const kids = (el, name) => el.children.filter((c) => c.type === 'el' && (name == null || localName(c.name) === name));

export function safeHref(u) {
  if (typeof u !== 'string') return '';
  const s = u.trim();
  return /^(https?:\/\/|mailto:|tel:)/i.test(s) && s.length < 2000 && !/[\u0000-\u001f\s<>"]/.test(s) ? s : '';
}

// 번호 수준에서 오는 들여쓰기(문단이 직접 들여쓰기를 갖지 않을 때만 쓰인다)
export function paraStyleCss(p, env) {
  let lvl = null;
  if (p.il === undefined && env && env.numbering) {
    let nid = p.nid;
    let ilvl = p.ilvl;
    if (nid === undefined && env.styles) {
      const sn = env.styles.numOf(p.sid);
      if (sn) { nid = sn.nid; ilvl = ilvl === undefined ? sn.ilvl : ilvl; }
    }
    if (nid !== undefined && nid !== '0') lvl = env.numbering.levelInd(nid, ilvl || '0');
  }
  return pToCss(p, lvl);
}

function emu(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n / 9525) : 0;
}
function findDesc(el, name) {
  for (const c of el.children) {
    if (c.type !== 'el') continue;
    if (c.name === name) return c;
    const r = findDesc(c, name);
    if (r) return r;
  }
  return null;
}

// 원문 보관 칩(인라인)
function chip(ctx, rawXml, text, extra = {}) {
  const id = ctx.keep(rawXml);
  const zero = text === '' && !extra.img;
  return h('span', { class: 'dx-raw' + (zero ? ' dx-zero' : '') + (extra.img ? ' dx-img' : ''), 'data-raw': id, 'data-text': text, contenteditable: 'false', ...(extra.title ? { title: extra.title } : {}) }, extra.img ? [extra.img] : text ? [text] : []);
}

function drawingChip(run, ctx, env) {
  const raw = serEl(run);
  const blip = findDesc(run, 'a:blip');
  const vimg = findDesc(run, 'v:imagedata');
  const rid = blip ? getAttr(blip, 'r:embed') : vimg ? getAttr(vimg, 'r:id') : null;
  const target = rid && env.rels && env.rels.get(rid);
  const url = target && env.mediaUrl ? env.mediaUrl(target.target) : null;
  const ext = findDesc(run, 'wp:extent');
  const w = ext ? emu(getAttr(ext, 'cx')) : 0;
  const hh = ext ? emu(getAttr(ext, 'cy')) : 0;
  const dp = findDesc(run, 'wp:docPr');
  if (url) {
    const a = { src: url, alt: dp ? String(getAttr(dp, 'descr') || '').slice(0, 200) : '' };
    if (w && hh) { a.width = String(Math.min(w, 2000)); a.height = String(Math.min(hh, 2000)); }
    return chip(ctx, raw, '', { img: h('img', a) });
  }
  let label = t('[그림]');
  if (findDesc(run, 'c:chart')) label = t('[차트]');
  else if (findDesc(run, 'wps:wsp') || findDesc(run, 'wpg:wgp') || findDesc(run, 'wps:txbx')) label = t('[도형]');
  else if (!blip && !vimg) label = t('[개체]');
  return chip(ctx, raw, label, { title: label });
}

const TEXT_KIDS = new Set(['t', 'tab', 'br', 'cr', 'noBreakHyphen', 'lastRenderedPageBreak']);

function readRun(run, ctx, env, out) {
  const parts = kids(run).filter((c) => localName(c.name) !== 'rPr');
  const unsupported = parts.some((c) => !TEXT_KIDS.has(localName(c.name)) || (localName(c.name) === 'br' && !/^(textWrapping)?$/.test(getAttr(c, 'w:type') || '') && getAttr(c, 'w:type') !== 'page'));
  if (unsupported) {
    const hasDraw = parts.some((c) => ['drawing', 'pict', 'object'].includes(localName(c.name)));
    const shp = parseShapeRun(run);
    if (shp) {
      shp['data-shr'] = ctx.keep(serEl(run));
      const sa = shapeAttrs(shp);
      out.push(h('span', sa, shp['data-txt'] ? [shp['data-txt']] : []));
      return;
    }
    if (hasDraw) { out.push(drawingChip(run, ctx, env)); return; }
    const fn = parts.find((c) => localName(c.name) === 'footnoteReference' || localName(c.name) === 'endnoteReference');
    if (fn) { out.push(chip(ctx, serEl(run), '[' + (getAttr(fn, 'w:id') || '') + ']', { title: t('각주') })); return; }
    const sym = parts.find((c) => localName(c.name) === 'sym');
    if (sym) { out.push(chip(ctx, serEl(run), '□')); return; }
    out.push(chip(ctx, serEl(run), previewText(run)));
    return;
  }
  const rPr = findChild(run, 'rPr');
  const fmt = fmtFromRpr(rPr);
  const css = fmtToCss(fmt);
  const rid = rPr ? ctx.keep(serEl(rPr)) : null;
  const wrap = (txt) => {
    if (!css && !rid && !fmt.rs) return txt;
    const a = {};
    if (css) a.style = css;
    if (rid) a['data-ro'] = rid;
    if (fmt.rs) a['data-rs'] = fmt.rs;
    return h('span', a, [txt]);
  };
  let buf = '';
  const flush = () => { if (buf) { out.push(wrap(buf)); buf = ''; } };
  for (const c of parts) {
    const n = localName(c.name);
    if (n === 't') buf += textOf(c);
    else if (n === 'tab') buf += '\t';
    else if (n === 'noBreakHyphen') buf += '‑';
    else if (n === 'br' || n === 'cr') {
      flush();
      if (getAttr(c, 'w:type') === 'page') out.push(h('span', { class: 'dx-pb', 'data-k': 'pb', contenteditable: 'false', 'data-label': t('쪽 나눔') }, []));
      else out.push(h('br'));
    }
  }
  flush();
}

function fldType(run) {
  const f = kids(run).find((c) => localName(c.name) === 'fldChar');
  return f ? getAttr(f, 'w:fldCharType') : null;
}

function readInlines(children, ctx, env) {
  const out = [];
  const els = children.filter((c) => c.type === 'el');
  for (let i = 0; i < els.length; i++) {
    const c = els[i];
    const n = localName(c.name);
    if (n === 'pPr' || n === 'proofErr') continue;
    if (n === 'r') {
      if (fldType(c) === 'begin') {
        // 필드 전체(begin ... end, 중첩 가능)를 한 칩으로
        let depth = 0;
        let j = i;
        let showing = false;
        let text = '';
        let raw = '';
        for (; j < els.length; j++) {
          const r = els[j];
          raw += serEl(r);
          if (localName(r.name) !== 'r') continue;
          const ft = fldType(r);
          if (ft === 'begin') depth++;
          else if (ft === 'separate' && depth === 1) showing = true;
          else if (ft === 'end') { depth--; if (depth === 0) break; }
          else if (showing && depth >= 1) text += previewText(r);
        }
        // 닫히지 않은 필드는 남은 것을 모두 칩에 담는다
        out.push(chip(ctx, raw, text, { title: t('필드') }));
        i = Math.min(j, els.length - 1);
        continue;
      }
      readRun(c, ctx, env, out);
    } else if (n === 'hyperlink') {
      const rid = getAttr(c, 'r:id');
      const anchor = getAttr(c, 'w:anchor');
      const rel = rid && env.rels ? env.rels.get(rid) : null;
      let href = rel && rel.mode === 'External' ? safeHref(rel.target) : '';
      if (!href && anchor && /^[\w\-.가-힣]+$/.test(anchor)) href = '#' + anchor;
      const a = { href: href || '#', 'data-hr': rid || '', 'data-an': anchor || '', 'data-hh': href || '#' };
      out.push(h('a', a, normalizeChildren(readInlines(c.children, ctx, env))));
    } else if (n === 'fldSimple') {
      out.push(chip(ctx, serEl(c), previewText(c), { title: t('필드') }));
    } else if (n === 'bookmarkStart' || n === 'bookmarkEnd' || n === 'commentRangeStart' || n === 'commentRangeEnd' || n === 'permStart' || n === 'permEnd') {
      out.push(chip(ctx, serEl(c), ''));
    } else if (n === 'del' || n === 'moveFrom') {
      out.push(chip(ctx, serEl(c), ''));
    } else {
      out.push(chip(ctx, serEl(c), previewText(c)));
    }
  }
  return out;
}

export function readPara(el, ctx, env) {
  const pPr = findChild(el, 'pPr');
  const p = pFromPpr(pPr);
  const o = ctx.keep(serEl(el));
  const a = { 'data-o': o };
  if (pPr) a['data-pp'] = ctx.keep(serEl(pPr));
  // 원래 <w:p ...> 속성(rsid 등). paraId 는 복제될 수 있어 뺀다
  const attrs = el.attrs.filter((x) => x.name !== 'w14:paraId' && x.name !== 'w14:textId').map((x) => x.raw).join(' ');
  if (attrs) a['data-pa'] = ctx.keep(attrs);
  Object.assign(a, pToAttrs(p));
  const css = paraStyleCss(p, env);
  if (css) a.style = css;
  let inl = normalizeChildren(readInlines(el.children, ctx, env));
  // 문단 끝이 글이 아니면(빈 문단, 줄바꿈, 칩, 쪽 나눔) 커서가 들어갈 자리 표시용 <br> 하나를 둔다(저장할 때 뺀다)
  const last = inl[inl.length - 1];
  const needsBr = last === undefined || (typeof last !== 'string' && (last.t === 'br' || last.t === 'img' || (last.t === 'span' && (last.a['data-raw'] !== undefined || last.a['data-shp'] !== undefined || last.a.class === 'dx-pb'))));
  if (needsBr) inl.push(h('br'));
  const v = h('p', a, inl);
  ctx.sigs.set(o, sig(v));
  return v;
}

function rawBlock(el, ctx) {
  const text = previewText(el);
  const id = ctx.keep(serEl(el));
  const hide = text === '' && !findDesc(el, 'w:drawing');
  return h('div', { class: 'dx-rawblock' + (hide ? ' dx-hidden' : ''), 'data-raw': id, 'data-text': text, contenteditable: 'false' }, text ? [text] : []);
}

function tableSupported(tbl) {
  for (const c of kids(tbl)) if (!['tblPr', 'tblGrid', 'tr', 'tblPrChange'].includes(localName(c.name))) return false;
  for (const tr of kids(tbl, 'tr')) {
    for (const c of kids(tr)) if (!['trPr', 'tc', 'tblPrEx'].includes(localName(c.name))) return false;
    const trPr = findChild(tr, 'trPr');
    if (trPr && kids(trPr).some((x) => ['gridBefore', 'gridAfter'].includes(localName(x.name)))) return false;
    for (const tc of kids(tr, 'tc')) {
      const pr = findChild(tc, 'tcPr');
      if (pr && kids(pr).some((x) => ['hMerge'].includes(localName(x.name)))) return false;
    }
  }
  return true;
}

const SIDE = { top: 't', left: 'l', start: 'l', bottom: 'b', right: 'r', end: 'r' };

export function readTable(tbl, ctx, env, depth = 0) {
  if (!tableSupported(tbl) || depth > 6) return rawBlock(tbl, ctx);
  const o = ctx.keep(serEl(tbl));
  const tblPr = findChild(tbl, 'tblPr');
  const grid = findChild(tbl, 'tblGrid');
  let gw = grid ? kids(grid, 'gridCol').map((g) => Number(getAttr(g, 'w:w'))).filter((x) => Number.isFinite(x) && x > 0) : [];
  const trs = kids(tbl, 'tr');
  // 칸 목록(세로 병합 계산용)
  const rows = trs.map((tr) => {
    const cells = [];
    let col = 0;
    for (const tc of kids(tr, 'tc')) {
      const pr = findChild(tc, 'tcPr');
      const gs = pr && findChild(pr, 'gridSpan');
      const cs = gs ? Math.max(1, Number(getAttr(gs, 'w:val')) || 1) : 1;
      const vm = pr && findChild(pr, 'vMerge');
      cells.push({ tc, pr, col, cs, vm: vm ? (getAttr(vm, 'w:val') === 'restart' ? 'restart' : 'cont') : null });
      col += cs;
    }
    return { tr, cells, cols: col };
  });
  const cols = Math.max(gw.length, ...rows.map((r) => r.cols), 1);
  if (gw.length !== cols) {
    const total = gw.reduce((a, b) => a + b, 0) || 8000;
    gw = Array.from({ length: cols }, () => Math.round(total / cols));
  }
  // rowspan
  rows.forEach((r, ri) => {
    for (const c of r.cells) {
      c.rs = 1;
      if (c.vm === 'restart') {
        for (let k = ri + 1; k < rows.length; k++) {
          const nx = rows[k].cells.find((x) => x.col === c.col && x.vm === 'cont');
          if (!nx) break;
          nx.merged = true;
          c.rs++;
        }
      }
    }
  });
  const borders = tblPr && findChild(tblPr, 'tblBorders');
  let tb = borders ? borders.children.some((c) => c.type === 'el' && !/^(nil|none)$/.test(getAttr(c, 'w:val') || '')) : false;
  const ts = tblPr && findChild(tblPr, 'tblStyle');
  if (!borders && ts && env.styles) tb = env.styles.tableHasBorders(getAttr(ts, 'w:val'));
  const tw = tblPr && findChild(tblPr, 'tblW');
  let twv = '';
  if (tw) {
    const ty = getAttr(tw, 'w:type');
    if (ty === 'dxa' && /^\d+$/.test(getAttr(tw, 'w:w') || '')) twv = getAttr(tw, 'w:w');
    else if (ty === 'pct') twv = 'pct';
  }
  const ta = { class: 'dx-tbl', 'data-o': o, 'data-gw': gw.join(','), 'data-tb': tb ? '1' : '0', 'data-tw': twv };
  if (tblPr) ta['data-tp'] = ctx.keep(serEl(tblPr));
  ta.style = tableCss(ta);
  const trNodes = rows.map((r) => {
    const tra = {};
    const trPr = findChild(r.tr, 'trPr');
    if (trPr) tra['data-trp'] = ctx.keep(serEl(trPr));
    const trx = findChild(r.tr, 'tblPrEx');
    if (trx) tra['data-trx'] = ctx.keep(serEl(trx));
    const tds = [];
    for (const c of r.cells) {
      if (c.merged) continue;
      const a = {};
      if (c.cs > 1) a.colspan = String(c.cs);
      if (c.rs > 1) a.rowspan = String(c.rs);
      let w = 0;
      for (let j = 0; j < c.cs; j++) w += gw[c.col + j] || 0;
      a['data-w'] = String(w);
      if (c.pr) {
        a['data-tcp'] = ctx.keep(serEl(c.pr));
        const shd = findChild(c.pr, 'shd');
        const fill = shd && getAttr(shd, 'w:fill');
        if (fill && /^[0-9a-fA-F]{6}$/.test(fill)) a['data-shd'] = fill.toUpperCase();
        const bd = findChild(c.pr, 'tcBorders');
        if (bd) {
          const o2 = {};
          for (const s of kids(bd)) {
            const k = SIDE[localName(s.name)];
            if (k) o2[k] = /^(nil|none)$/.test(getAttr(s, 'w:val') || '') ? '0' : '1';
          }
          const str = bdToAttr(o2);
          if (str) a['data-bd'] = str;
        }
      }
      a.style = tdCss(a, tb);
      const blocks = [];
      for (const b of c.tc.children) {
        if (b.type !== 'el') continue;
        const bn = localName(b.name);
        if (bn === 'tcPr') continue;
        if (bn === 'p') blocks.push(readPara(b, ctx, env));
        else if (bn === 'tbl') blocks.push(readTable(b, ctx, env, depth + 1));
        else blocks.push(rawBlock(b, ctx));
      }
      if (!blocks.length || (blocks[blocks.length - 1].t !== 'p')) blocks.push(h('p', {}, [h('br')]));
      tds.push(h('td', a, blocks));
    }
    return h('tr', tra, tds);
  });
  const v = h('table', ta, trNodes);
  ctx.sigs.set(o, sig(v));
  return v;
}

export function readBlock(el, ctx, env) {
  const n = localName(el.name);
  if (n === 'p') return readPara(el, ctx, env);
  if (n === 'tbl') return readTable(el, ctx, env);
  return rawBlock(el, ctx);
}

// env: { rels: Map(id -> {target, mode}), mediaUrl(target) -> url|null, styles, numbering }
export function readDocument(xmlText, env) {
  const doc = parseXml(xmlText);
  const root = doc.root;
  if (localName(root.name) !== 'document' || !root.attrs.some((a) => a.name === 'xmlns:w' && a.value === W_NS)) throw new Unsupported('w: 이름공간이 아님');
  const body = kids(root, 'body')[0];
  if (!body) throw new Unsupported('본문 없음');
  const ctx = makeCtx();
  const blocks = [];
  let sect = null;
  const list = body.children.filter((c) => c.type === 'el');
  if (list.length > MAX_BLOCKS) throw new Unsupported('블록이 너무 많음');
  for (const c of list) {
    if (localName(c.name) === 'sectPr') { sect = c; continue; }
    blocks.push(readBlock(c, ctx, env));
  }
  return { doc, body, blocks, sect, ctx };
}
