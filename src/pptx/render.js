// 슬라이드 그리기(27단계): 슬라이드 XML 을 DOM(절대 위치 div, svg, table)으로 그린다. 레이아웃, 마스터, 테마를 따라 글자 서식과 위치를 상속한다.
// 문서 내용은 createElement/textContent/검증한 style 값으로만 넣는다(innerHTML 미사용). 그림은 deck.mediaUrl(blob) 만 쓴다.
import { getAttr, elChildren, localName, textOf } from '../mindmap/xmlmini.js';
import { child, findDesc, T, resolvePath, relsPathOf, EMU_PX } from './deck.js';
import { parseTheme, parseClrMap, colorOf, cssColor, fillOf, lineOf, dashArray, presetPath, custGeomPath, adjOf, parseHex } from './dml.js';
import { parseTxBody, readRPr } from './text.js';
import { topShapes, shapeKind, phOf, effectiveXfrm, findPlaceholder, treeOf, SHAPE_TAGS } from './shapes.js';
import { t } from '../common/i18n.js';

const kids = (el, n) => (el ? elChildren(el, n) : []);
const first = (el, n) => kids(el, n)[0] || null;
const num = (v, d = 0) => (v == null || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const px = (emu) => emu / EMU_PX;
const SVGNS = 'http://www.w3.org/2000/svg';
const PT = 96 / 72;

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const S = (tag, attrs) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v));
  return e;
};
const safeCss = (v) => (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s]+\)|[a-z]+)$/i.test(v) ? v : '');
const safeBg = (v) => (typeof v === 'string' && /^(linear|radial)-gradient\([#\w\s.,()%-]+\)$/.test(v) ? v : '');
const safeFont = (n) => (typeof n === 'string' && /^[\w\s\-가-힣.()]{1,60}$/.test(n) ? n : '');

// ---- 컨텍스트(테마, 색 지도)는 부품 버전이 같으면 다시 만들지 않는다
const cache = new Map();
function memo(part, tag, fn) {
  if (!part) return fn();
  const k = tag + ':' + part.path;
  const c = cache.get(k);
  if (c && c.ver === part.ver && c.part === part) return c.v;
  const v = fn();
  cache.set(k, { ver: part.ver, part, v });
  return v;
}
export function slideCtx(deck, slidePart) {
  const { layout, master, theme } = deck.chainOf(slidePart.path);
  const th = memo(theme, 'theme', () => parseTheme(theme));
  const map = memo(master, 'map', () => parseClrMap(master));
  return { deck, slidePart, layout, master, theme: th, map };
}

// ---- 글자 서식 상속
function spcOf(e) {
  const p = e && first(e, 'spcPct');
  if (p) return { pct: num(getAttr(p, 'val')) / 100000 };
  const q = e && first(e, 'spcPts');
  return q ? { pts: num(getAttr(q, 'val')) / 100 } : null;
}
function rprFull(rPr) {
  const o = {};
  if (!rPr) return o;
  const r = readRPr(rPr);
  for (const k of ['sz', 'b', 'i', 'u', 'strike', 'baseline', 'font', 'fontEa', 'highlight']) if (r[k] !== undefined) o[k] = r[k];
  const sf = first(rPr, 'solidFill');
  if (sf && kids(sf)[0]) o.fillEl = kids(sf)[0];
  return o;
}
function extractLvl(e) {
  const o = { pPr: {}, rpr: {} };
  for (const k of ['marL', 'indent', 'algn']) { const v = getAttr(e, k); if (v != null) o.pPr[k] = v; }
  const ls = spcOf(first(e, 'lnSpc'));
  if (ls) o.pPr.lnSpc = ls;
  const sb = spcOf(first(e, 'spcBef'));
  if (sb) o.pPr.spcBef = sb;
  const sa = spcOf(first(e, 'spcAft'));
  if (sa) o.pPr.spcAft = sa;
  for (const c of e.children) {
    if (c.type !== 'el') continue;
    const n = localName(c.name);
    if (n === 'buNone') o.pPr.bu = { t: 'none' };
    else if (n === 'buChar') o.pPr.bu = { t: 'char', ch: getAttr(c, 'char') || '•' };
    else if (n === 'buAutoNum') o.pPr.bu = { t: 'num', type: getAttr(c, 'type') || 'arabicPeriod', start: num(getAttr(c, 'startAt'), 1) };
    else if (n === 'buFont') o.pPr.buFont = getAttr(c, 'typeface');
    else if (n === 'buClr' && kids(c)[0]) o.pPr.buClr = kids(c)[0];
    else if (n === 'buSzPct') o.pPr.buSz = num(getAttr(c, 'val')) / 100000;
  }
  o.rpr = rprFull(first(e, 'defRPr'));
  return o;
}
const lvlOf = (lst, lvl) => { const e = lst && first(lst, 'lvl' + (lvl + 1) + 'pPr'); return e ? extractLvl(e) : null; };
const mergeLvl = (a, b) => (b ? { pPr: { ...a.pPr, ...b.pPr }, rpr: { ...a.rpr, ...b.rpr } } : a);

function styleSources(ctx, ph, ownLst) {
  const { deck, layout, master } = ctx;
  const list = [];
  const defTs = child(deck.pres.root, 'defaultTextStyle');
  if (defTs) list.push(defTs);
  if (ph) {
    const tx = master && child(master.root, 'txStyles');
    const ty = ph.type;
    const key = ty === 'title' || ty === 'ctrTitle' ? 'titleStyle' : ['dt', 'ftr', 'sldNum'].includes(ty) ? 'otherStyle' : 'bodyStyle';
    const st = tx && child(tx, key);
    if (st) list.push(st);
    for (const [p, strict] of [[master, true], [layout, false]]) {
      const e = findPlaceholder(p, ph, strict);
      const tb = e && child(e, 'txBody');
      const ls = tb && child(tb, 'lstStyle');
      if (ls) list.push(ls);
    }
  }
  if (ownLst) list.push(ownLst);
  return list;
}
function bodyPrOf(ctx, ph, own) {
  const attrs = {};
  const apply = (bp) => { if (bp) for (const a of bp.attrs) attrs[a.name] = a.value; };
  if (ph) for (const [p, strict] of [[ctx.master, true], [ctx.layout, false]]) { const e = findPlaceholder(p, ph, strict); const tb = e && child(e, 'txBody'); apply(tb && child(tb, 'bodyPr')); }
  apply(own);
  return attrs;
}

// ---- 번호 매기기
function numText(type, n) {
  const alpha = (k) => { let s = ''; k = Math.max(1, k); while (k > 0) { s = String.fromCharCode(97 + ((k - 1) % 26)) + s; k = Math.floor((k - 1) / 26); } return s; };
  const roman = (k) => { const m = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]; let s = ''; for (const [v, r] of m) while (k >= v) { s += r; k -= v; } return s; };
  if (/^alpha/.test(type)) { const s = alpha(n); const u = /Uc/.test(type) ? s.toUpperCase() : s; return /ParenBoth/.test(type) ? '(' + u + ')' : /ParenR/.test(type) ? u + ')' : u + '.'; }
  if (/^roman/.test(type)) { const s = roman(n); const u = /Uc/.test(type) ? s.toUpperCase() : s; return /ParenBoth/.test(type) ? '(' + u + ')' : /ParenR/.test(type) ? u + ')' : u + '.'; }
  return /ParenBoth/.test(type) ? '(' + n + ')' : /ParenR/.test(type) ? n + ')' : n + '.';
}

function fontFamily(ctx, r) {
  const th = ctx.theme;
  const rs = (n, ea) => {
    if (!n) return '';
    if (n === '+mn-lt') return th.minor.latin;
    if (n === '+mj-lt') return th.major.latin;
    if (n === '+mn-ea') return th.minor.ea;
    if (n === '+mj-ea') return th.major.ea;
    if (n.startsWith('+')) return '';
    void ea;
    return n;
  };
  const names = [rs(r.font), rs(r.fontEa, true)].map(safeFont).filter(Boolean);
  if (!names.length) { const m = [safeFont(th.minor.latin), safeFont(th.minor.ea)].filter(Boolean); names.push(...m); }
  return [...new Set(names)].map((n) => '"' + n + '"').concat(['"Malgun Gothic"', '"Noto Sans KR"', 'sans-serif']).join(', ');
}

// 글 몸통을 그린다. 반환: { root, model }. opts: { slideNo, fontScale, defColor(css), ph, ownLst, hint, tableCell }
export function renderText(ctx, txBody, opts = {}) {
  const model = parseTxBody(txBody);
  const root = h('div', 'pp-tx-in');
  const ownLst = child(txBody, 'lstStyle');
  const sources = styleSources(ctx, opts.ph, ownLst);
  const scale = opts.fontScale || 1;
  const counters = [];
  let prevLvl = 0;
  const anyText = model.paras.some((p) => p.items.length);
  if (!anyText && opts.hint) root.dataset.empty = '1';
  model.paras.forEach((para, pi) => {
    const lvl = para.pPr && getAttr(para.pPr, 'lvl') ? Math.min(8, num(getAttr(para.pPr, 'lvl'))) : 0;
    let st = { pPr: {}, rpr: {} };
    for (const s of sources) st = mergeLvl(st, lvlOf(s, lvl));
    if (para.pPr) st = mergeLvl(st, { pPr: extractLvl(para.pPr).pPr, rpr: {} });
    const p = h('div', 'pp-p');
    p.dataset.p = String(pi);
    const marL = px(num(st.pPr.marL, 0));
    const indent = px(num(st.pPr.indent, 0));
    const baseSz = (st.rpr.sz || 18) * scale;
    p.style.marginLeft = marL + 'px';
    p.style.textIndent = indent + 'px';
    const algn = st.pPr.algn;
    p.style.textAlign = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' || algn === 'dist' ? 'justify' : 'left';
    const ls = st.pPr.lnSpc;
    p.style.lineHeight = String(ls ? (ls.pct ? ls.pct * 1.2 : (ls.pts * PT) / (baseSz * PT)) : 1.2);
    const sb = st.pPr.spcBef;
    const sa = st.pPr.spcAft;
    if (sb) p.style.marginTop = (sb.pts != null ? sb.pts * PT : sb.pct * baseSz * PT * 1.2) + 'px';
    if (sa) p.style.marginBottom = (sa.pts != null ? sa.pts * PT : sa.pct * baseSz * PT * 1.2) + 'px';
    const runStyle = (item, endOnly) => {
      const own = item && item.rPr ? rprFull(item.rPr) : endOnly || {};
      const r = { ...st.rpr, ...own };
      return r;
    };
    const apply = (el, r) => {
      const sz = (r.sz || 18) * scale;
      el.style.fontSize = sz * PT + 'px';
      el.style.fontFamily = fontFamily(ctx, r);
      if (r.b) el.style.fontWeight = '700';
      if (r.i) el.style.fontStyle = 'italic';
      const deco = [r.u ? 'underline' : '', r.strike ? 'line-through' : ''].filter(Boolean).join(' ');
      if (deco) el.style.textDecoration = deco;
      const col = r.fillEl ? cssColor(colorOf(r.fillEl, ctx)) : opts.defColor || '';
      if (safeCss(col)) el.style.color = col;
      if (r.baseline === 'sup') { el.style.verticalAlign = 'super'; el.style.fontSize = sz * PT * 0.7 + 'px'; }
      if (r.baseline === 'sub') { el.style.verticalAlign = 'sub'; el.style.fontSize = sz * PT * 0.7 + 'px'; }
      if (r.highlight && safeCss(r.highlight)) el.style.backgroundColor = r.highlight;
    };
    // 글머리
    const bu = st.pPr.bu;
    const hasText = para.items.some((i) => (i.k === 'r' && i.text) || i.k === 'fld');
    if (bu && bu.t !== 'none' && hasText) {
      let text = '';
      if (bu.t === 'char') text = bu.ch;
      else {
        counters.length = Math.min(counters.length, lvl + 1);
        if (counters[lvl] == null || lvl < prevLvl) counters[lvl] = bu.start - 1;
        counters[lvl] = (counters[lvl] ?? bu.start - 1) + 1;
        text = numText(bu.type, counters[lvl]);
      }
      const b = h('span', 'pp-bu', text);
      b.style.display = 'inline-block';
      b.style.minWidth = Math.max(0, -indent) + 'px';
      b.style.textIndent = '0';
      const r0 = runStyle(para.items[0] || null, para.endRPr ? rprFull(para.endRPr) : null);
      apply(b, { ...r0, font: st.pPr.buFont && !/^\+/.test(st.pPr.buFont) ? st.pPr.buFont : r0.font });
      if (st.pPr.buClr) { const c = cssColor(colorOf(st.pPr.buClr, ctx)); if (safeCss(c)) b.style.color = c; }
      if (st.pPr.buSz) b.style.fontSize = (r0.sz || 18) * scale * PT * st.pPr.buSz + 'px';
      p.appendChild(b);
    } else if (!bu || bu.t === 'none') {
      if (lvl <= prevLvl) { /* 번호 이어짐 유지 */ }
    }
    if (!(bu && bu.t === 'num')) { counters.length = 0; }
    prevLvl = lvl;
    // 글자 조각
    for (const it of para.items) {
      if (it.k === 'br') { p.appendChild(document.createElement('br')); continue; }
      const sp = h('span', 'pp-r');
      sp.dataset.id = it.id;
      let txt = it.text;
      if (it.k === 'fld') {
        sp.dataset.fld = '1';
        const ty = getAttr(it.el, 'type') || '';
        if (/^slidenum/i.test(ty) && opts.slideNo) txt = String(opts.slideNo);
      }
      sp.textContent = txt;
      apply(sp, runStyle(it));
      p.appendChild(sp);
    }
    if (!para.items.length || !hasText) {
      const e = rprFull(para.endRPr);
      const sp = h('span', 'pp-r pp-end');
      sp.appendChild(document.createElement('br'));
      apply(sp, { ...st.rpr, ...e });
      p.appendChild(sp);
    }
    root.appendChild(p);
  });
  return { root, model };
}

// ---- 도형
function mapFrame(x, map) {
  return { left: (x.x - map.ox) * map.sx, top: (x.y - map.oy) * map.sy, width: x.cx * map.sx, height: x.cy * map.sy };
}
function styleRefs(sh, ctx) {
  const st = child(sh, 'style');
  if (!st) return {};
  const out = {};
  const th = ctx.theme;
  const fr = child(st, 'fillRef');
  if (fr && num(getAttr(fr, 'idx')) > 0 && kids(fr)[0]) {
    const base = colorOf(kids(fr)[0], ctx);
    const style = th.fills[num(getAttr(fr, 'idx')) - 1];
    out.fill = style ? fillOf({ children: [style] }, { ...ctx, phClr: base ? base.hex : '#4472c4' }) : { type: 'solid', css: cssColor(base), color: base };
    if (out.fill.type === null) out.fill = { type: 'solid', css: cssColor(base), color: base };
  }
  const lr = child(st, 'lnRef');
  if (lr && num(getAttr(lr, 'idx')) > 0 && kids(lr)[0]) {
    const c = colorOf(kids(lr)[0], ctx);
    out.line = { w: num(getAttr(lr, 'idx')) === 1 ? 0.75 * PT : num(getAttr(lr, 'idx')) === 2 ? 1.5 * PT : 3 * PT, css: cssColor(c), has: true };
  }
  const fo = child(st, 'fontRef');
  if (fo && kids(fo)[0]) out.fontColor = cssColor(colorOf(kids(fo)[0], ctx));
  return out;
}

function blipUrl(scope, blip) {
  if (!blip) return null;
  const rid = getAttr(blip, 'r:embed');
  if (!rid) return null;
  const rels = scope.ctx.deck.parts.get(relsPathOf(scope.part.path));
  const r = rels && scope.ctx.deck.relList(rels).find((x) => x.id === rid);
  return r && r.mode !== 'External' ? scope.ctx.deck.mediaUrl(resolvePath(scope.part.path, r.target)) : null;
}
function fillUrl(scope, fill) {
  if (!fill || fill.type !== 'blip' || !fill.rId) return null;
  const rels = scope.ctx.deck.parts.get(relsPathOf(scope.part.path));
  const r = rels && scope.ctx.deck.relList(rels).find((x) => x.id === fill.rId);
  return r ? scope.ctx.deck.mediaUrl(resolvePath(scope.part.path, r.target)) : null;
}

// scope: { ctx, part(이 도형이 있는 부품), slideNo, hints, map }
export function renderShape(sh, scope, map) {
  const kind = shapeKind(sh);
  const ctx = scope.ctx;
  const ph = phOf(sh);
  let xf = effectiveXfrm(ctx.deck, scope.part, sh);
  const node = h('div', 'pp-sh pp-' + kind);
  if (!xf) {
    // 위치를 알 수 없는 개체(상속 실패): 그리지 않는다
    node.hidden = true;
    return node;
  }
  const f = mapFrame(xf, map);
  node.style.left = f.left + 'px';
  node.style.top = f.top + 'px';
  node.style.width = f.width + 'px';
  node.style.height = f.height + 'px';
  if (xf.rot) node.style.transform = 'rotate(' + xf.rot + 'deg)';
  const refs = styleRefs(sh, ctx);
  const W = f.width;
  const H = f.height;

  if (kind === 'grp') {
    const gx = child(sh, 'grpSpPr') && child(child(sh, 'grpSpPr'), 'xfrm');
    const co = gx && child(gx, 'chOff');
    const ce = gx && child(gx, 'chExt');
    const sx = ce && num(getAttr(ce, 'cx')) ? xf.cx / num(getAttr(ce, 'cx')) : 1;
    const sy = ce && num(getAttr(ce, 'cy')) ? xf.cy / num(getAttr(ce, 'cy')) : 1;
    const m2 = { ox: co ? num(getAttr(co, 'x')) : 0, oy: co ? num(getAttr(co, 'y')) : 0, sx: sx / EMU_PX, sy: sy / EMU_PX };
    for (const c of sh.children) if (c.type === 'el' && SHAPE_TAGS.includes(localName(c.name))) node.appendChild(renderShape(c, scope, m2));
    return node;
  }
  if (kind === 'pic') {
    const url = blipUrl(scope, findDesc(sh, 'blip'));
    const bf = child(sh, 'blipFill');
    const sr = bf && child(bf, 'srcRect');
    const l = sr ? num(getAttr(sr, 'l')) / 100000 : 0;
    const tp = sr ? num(getAttr(sr, 't')) / 100000 : 0;
    const r = sr ? num(getAttr(sr, 'r')) / 100000 : 0;
    const b = sr ? num(getAttr(sr, 'b')) / 100000 : 0;
    node.style.overflow = 'hidden';
    if (url) {
      const img = document.createElement('img');
      img.src = url;
      img.alt = getAttr(child(child(sh, 'nvPicPr'), 'cNvPr') || sh, 'descr') || '';
      img.draggable = false;
      img.style.position = 'absolute';
      const iw = 1 - l - r || 1;
      const ih = 1 - tp - b || 1;
      img.style.width = 100 / iw + '%';
      img.style.height = 100 / ih + '%';
      img.style.left = (-l / iw) * 100 + '%';
      img.style.top = (-tp / ih) * 100 + '%';
      const tf = (xf.flipH ? 'scaleX(-1) ' : '') + (xf.flipV ? 'scaleY(-1)' : '');
      if (tf) img.style.transform = tf;
      node.appendChild(img);
    } else {
      node.classList.add('pp-missing');
      node.appendChild(h('span', 'pp-ph-label', t('[그림]')));
    }
    const lnEl = lineOf(child(child(sh, 'spPr'), 'ln'), ctx);
    if (lnEl && !lnEl.none && lnEl.css) node.style.outline = Math.max(1, lnEl.w || 1) + 'px solid ' + lnEl.css;
    return node;
  }
  if (kind === 'tbl') { renderTable(sh, node, scope, W); return node; }
  if (kind === 'chart' || kind === 'diagram' || kind === 'other') {
    node.classList.add('pp-missing');
    node.appendChild(h('span', 'pp-ph-label', kind === 'chart' ? t('[차트]') : kind === 'diagram' ? t('[다이어그램]') : t('[개체]')));
    return node;
  }
  // sp, cxn
  const spPr = child(sh, 'spPr');
  let fill = spPr ? fillOf(spPr, ctx) : { type: null };
  if (fill.type === null && refs.fill) fill = refs.fill;
  if (fill.type === 'group') fill = { type: 'none' };
  let ln = spPr ? lineOf(child(spPr, 'ln'), ctx) : null;
  if (!ln || (!ln.none && !ln.css)) ln = refs.line ? { ...refs.line, ...(ln ? { w: ln.w != null ? ln.w : refs.line.w, dash: ln.dash, head: ln.head, tail: ln.tail } : {}) } : ln;
  const cg = spPr && child(spPr, 'custGeom');
  const pg = spPr && child(spPr, 'prstGeom');
  const prst = pg ? getAttr(pg, 'prst') : kind === 'cxn' ? 'line' : cg ? null : 'rect';
  const lineW = ln && !ln.none && ln.css ? Math.max(0.5, ln.w != null ? ln.w : 1.33) : 0;
  const filled = fill.type === 'solid' || fill.type === 'grad' || fill.type === 'patt';
  const url = fillUrl(scope, fill);
  if (url) { node.style.backgroundImage = 'url("' + url + '")'; node.style.backgroundSize = '100% 100%'; }
  const shapes = [];
  if (cg) {
    for (const p of custGeomPath(cg, W, H)) shapes.push({ d: p.d, fill: !p.noFill, stroke: !p.noStroke });
  } else if (prst) {
    const g = presetPath(prst, W, H, pg);
    if (g) shapes.push({ d: g.d, fill: !g.open, stroke: true, open: g.open });
    else shapes.push({ d: 'M0 0H' + W + 'V' + H + 'H0Z', fill: true, stroke: true });
  }
  const needSvg = shapes.length && (filled || lineW > 0);
  if (needSvg) {
    const svg = S('svg', { width: Math.max(W, 0.01), height: Math.max(H, 0.01), viewBox: '0 0 ' + Math.max(W, 0.01) + ' ' + Math.max(H, 0.01), class: 'pp-geo' });
    svg.style.overflow = 'visible';
    svg.setAttribute('aria-hidden', 'true');
    const flip = (xf.flipH ? 'translate(' + W + ' 0) scale(-1 1) ' : '') + (xf.flipV ? 'translate(0 ' + H + ') scale(1 -1)' : '');
    const g = S('g', flip ? { transform: flip.trim() } : {});
    const defs = S('defs');
    const markers = [];
    let n = 0;
    for (const s of shapes) {
      const p = S('path', { d: s.d });
      p.setAttribute('fill', s.fill && filled && !url ? (fill.type === 'grad' ? 'none' : safeCss(fill.css) || 'none') : 'none');
      if (s.fill && fill.type === 'grad' && !url) {
        // 그라데이션: 사각형/둥근 사각형/타원은 바탕 div 에 실제 그라데이션, 나머지는 첫 정지점 색으로 단순화
        if (['rect', 'roundRect', 'ellipse'].includes(prst)) {
          p.setAttribute('fill', 'none');
          const css = safeBg(fill.css);
          if (css) node.style.background = css;
          if (prst === 'ellipse') node.style.borderRadius = '50%';
          else if (prst === 'roundRect') node.style.borderRadius = Math.min(W, H) * (adjOf(pg, 'adj', 16667) / 100000) + 'px';
        } else p.setAttribute('fill', safeCss(cssColor(fill.color)) || 'none');
      }
      if (lineW > 0 && s.stroke) {
        p.setAttribute('stroke', safeCss(ln.css) || '#000');
        p.setAttribute('stroke-width', String(lineW));
        const da = dashArray(ln.dash, lineW);
        if (da) p.setAttribute('stroke-dasharray', da);
        p.setAttribute('stroke-linejoin', 'round');
        if (s.open || kind === 'cxn') {
          for (const [end, type] of [['start', ln.head], ['end', ln.tail]]) {
            if (!type) continue;
            const id = 'm' + scope.uid + '_' + n++;
            const mk = S('marker', { id, viewBox: '0 0 10 10', refX: type === 'arrow' ? 8 : 5, refY: 5, markerWidth: 4 + lineW, markerHeight: 4 + lineW, orient: 'auto-start-reverse', markerUnits: 'userSpaceOnUse' });
            mk.setAttribute('markerWidth', String(Math.max(6, lineW * 3)));
            mk.setAttribute('markerHeight', String(Math.max(6, lineW * 3)));
            mk.appendChild(type === 'oval' ? S('circle', { cx: 5, cy: 5, r: 4, fill: safeCss(ln.css) || '#000' }) : S('path', { d: type === 'arrow' ? 'M0 0L10 5L0 10' : 'M0 0L10 5L0 10Z', fill: type === 'arrow' ? 'none' : safeCss(ln.css) || '#000', stroke: safeCss(ln.css) || '#000', 'stroke-width': type === 'arrow' ? 1.5 : 0 }));
            markers.push(mk);
            p.setAttribute(end === 'start' ? 'marker-start' : 'marker-end', 'url(#' + id + ')');
          }
        }
      }
      g.appendChild(p);
    }
    if (markers.length) { for (const m of markers) defs.appendChild(m); svg.appendChild(defs); }
    svg.appendChild(g);
    node.appendChild(svg);
  }
  // 글자
  const tb = child(sh, 'txBody');
  if (tb) {
    const bpOwn = child(tb, 'bodyPr');
    const bp = bodyPrOf(ctx, ph, bpOwn);
    const fs = bpOwn && child(bpOwn, 'normAutofit');
    const fontScale = fs && getAttr(fs, 'fontScale') ? num(getAttr(fs, 'fontScale')) / 100000 : 1;
    const box = h('div', 'pp-tx');
    const ins = (k, d) => px(num(bp[k], d));
    box.style.left = ins('lIns', 91440) + 'px';
    box.style.right = ins('rIns', 91440) + 'px';
    box.style.top = ins('tIns', 45720) + 'px';
    box.style.bottom = ins('bIns', 45720) + 'px';
    box.style.justifyContent = bp.anchor === 'ctr' ? 'center' : bp.anchor === 'b' ? 'flex-end' : 'flex-start';
    if (bp.wrap === 'none') box.style.whiteSpace = 'pre';
    const defColor = refs.fontColor && safeCss(refs.fontColor) ? refs.fontColor : '';
    const r = renderText(ctx, tb, { ph, slideNo: scope.slideNo, fontScale, defColor, hint: scope.hints });
    box.appendChild(r.root);
    node.appendChild(box);
    node._tx = { model: r.model, el: sh, scope, ph, defColor, fontScale };
    if (ph && scope.hints && r.root.dataset.empty) {
      node.classList.add('pp-empty-ph');
      node.dataset.hint = ph.type === 'title' || ph.type === 'ctrTitle' ? t('제목을 입력하려면 두 번 누르세요') : t('내용을 입력하려면 두 번 누르세요');
    }
  } else if (ph && scope.hints && kind === 'sp') {
    node.classList.add('pp-empty-ph');
  }
  return node;
}

// ---- 표
function renderTable(gf, node, scope, W) {
  const ctx = scope.ctx;
  const tbl = findDesc(gf, 'tbl');
  if (!tbl) return;
  const tp = child(tbl, 'tblPr');
  const styled = tp && (child(tp, 'tableStyleId') || getAttr(tp, 'firstRow') === '1' || getAttr(tp, 'bandRow') === '1') && !!(tp && child(tp, 'tableStyleId'));
  const firstRow = tp && getAttr(tp, 'firstRow') === '1';
  const bandRow = tp && getAttr(tp, 'bandRow') === '1';
  const cols = kids(child(tbl, 'tblGrid'), 'gridCol').map((c) => px(num(getAttr(c, 'w'))));
  const table = document.createElement('table');
  table.className = 'pp-table';
  table.style.width = (cols.reduce((a, b) => a + b, 0) || W) + 'px';
  const cg = document.createElement('colgroup');
  for (const w of cols) { const c = document.createElement('col'); c.style.width = w + 'px'; cg.appendChild(c); }
  table.appendChild(cg);
  const accent = colorOf({ name: 'a:schemeClr', attrs: [{ name: 'val', value: 'accent1' }], children: [] }, ctx);
  const lnCss = (tcPr, n) => {
    const e = tcPr && child(tcPr, n);
    if (!e) return null;
    const l = lineOf(e, ctx);
    if (!l || l.none || !l.css) return 'none';
    return Math.max(1, l.w || 1) + 'px solid ' + l.css;
  };
  kids(tbl, 'tr').forEach((tr, ri) => {
    const row = document.createElement('tr');
    row.style.height = px(num(getAttr(tr, 'h'))) + 'px';
    for (const tc of kids(tr, 'tc')) {
      if (getAttr(tc, 'hMerge') === '1' || getAttr(tc, 'vMerge') === '1') continue;
      const td = document.createElement('td');
      const gs = num(getAttr(tc, 'gridSpan'), 1);
      const rs = num(getAttr(tc, 'rowSpan'), 1);
      if (gs > 1) td.colSpan = gs;
      if (rs > 1) td.rowSpan = rs;
      const tcPr = child(tc, 'tcPr');
      let fill = tcPr ? fillOf(tcPr, ctx) : { type: null };
      let color = '';
      let bold = false;
      if (fill.type === null && styled) {
        if (firstRow && ri === 0) { fill = { type: 'solid', css: cssColor(accent) }; color = '#ffffff'; bold = true; } else if (bandRow) {
          const rgb = parseHex(accent.hex);
          const mixv = ri % 2 ? 0.8 : 0.9;
          fill = { type: 'solid', css: 'rgb(' + rgb.map((c) => Math.round(c + (255 - c) * mixv)).join(',') + ')' };
        }
      }
      if (fill.type === 'solid' || fill.type === 'grad') { const bg = fill.type === 'solid' ? safeCss(fill.css) : safeBg(fill.css); if (bg) td.style.background = bg; }
      const bs = { Left: lnCss(tcPr, 'lnL'), Right: lnCss(tcPr, 'lnR'), Top: lnCss(tcPr, 'lnT'), Bottom: lnCss(tcPr, 'lnB') };
      for (const [k, v] of Object.entries(bs)) { if (v) td.style['border' + k] = v; else if (styled) td.style['border' + k] = '1px solid #ffffff'; }
      td.style.padding = px(num(tcPr && getAttr(tcPr, 'marT'), 45720)) + 'px ' + px(num(tcPr && getAttr(tcPr, 'marR'), 91440)) + 'px ' + px(num(tcPr && getAttr(tcPr, 'marB'), 45720)) + 'px ' + px(num(tcPr && getAttr(tcPr, 'marL'), 91440)) + 'px';
      const an = tcPr && getAttr(tcPr, 'anchor');
      td.style.verticalAlign = an === 'ctr' ? 'middle' : an === 'b' ? 'bottom' : 'top';
      const txb = child(tc, 'txBody');
      if (txb) {
        const r = renderText(ctx, txb, { slideNo: scope.slideNo, defColor: color });
        if (bold) for (const sp of r.root.querySelectorAll('.pp-r')) if (!sp.style.fontWeight) sp.style.fontWeight = '700';
        td.appendChild(r.root);
        td._tx = { model: r.model, el: tc, scope, ph: null, defColor: color, fontScale: 1, cell: true };
      }
      row.appendChild(td);
    }
    table.appendChild(row);
  });
  node.appendChild(table);
}

// ---- 배경
function bgOf(ctx, slidePart) {
  for (const p of [slidePart, ctx.layout, ctx.master]) {
    const bg = p && child(child(p.root, 'cSld'), 'bg');
    if (!bg) continue;
    const pr = child(bg, 'bgPr');
    if (pr) return { part: p, fill: fillOf(pr, ctx) };
    const ref = child(bg, 'bgRef');
    if (ref) {
      const idx = num(getAttr(ref, 'idx'));
      const base = kids(ref)[0] ? colorOf(kids(ref)[0], ctx) : null;
      const st = idx >= 1001 ? ctx.theme.bgFills[idx - 1001] : ctx.theme.fills[idx - 1];
      if (st) return { part: p, fill: fillOf({ children: [st] }, { ...ctx, phClr: base ? base.hex : '#ffffff' }) };
      if (base) return { part: p, fill: { type: 'solid', css: cssColor(base) } };
    }
  }
  return { part: null, fill: { type: 'solid', css: '#ffffff' } };
}

let uidSeq = 0;
// 슬라이드 하나를 그린다. 반환: .pp-slide(크기는 px, 화면 배율은 호출한 쪽이 CSS transform 으로). opts: { slideNo, hints, noMaster }
export function renderSlide(deck, slidePart, opts = {}) {
  const ctx = slideCtx(deck, slidePart);
  const sz = deck.size;
  const root = h('div', 'pp-slide');
  root.style.width = px(sz.cx) + 'px';
  root.style.height = px(sz.cy) + 'px';
  const bg = bgOf(ctx, slidePart);
  const scope0 = { ctx, part: bg.part || slidePart, slideNo: opts.slideNo, hints: false, uid: ++uidSeq };
  if (bg.fill.type === 'solid') root.style.background = safeCss(bg.fill.css) || '#fff';
  else if (bg.fill.type === 'grad') root.style.background = safeBg(bg.fill.css) || '#fff';
  else if (bg.fill.type === 'blip') {
    const u = fillUrl(scope0, bg.fill);
    root.style.background = '#fff';
    if (u) { root.style.backgroundImage = 'url("' + u + '")'; root.style.backgroundSize = '100% 100%'; }
  } else root.style.background = '#fff';
  const map = { ox: 0, oy: 0, sx: 1 / EMU_PX, sy: 1 / EMU_PX };
  const showMaster = getAttr(slidePart.root, 'showMasterSp') !== '0';
  const layer = (part, cls, force) => {
    if (!part) return;
    const tree = treeOf(part);
    if (!tree) return;
    const wrap = h('div', 'pp-layer ' + cls);
    for (const sh of tree.children) {
      if (sh.type !== 'el' || !SHAPE_TAGS.includes(localName(sh.name))) continue;
      if (phOf(sh) && !force) continue;
      wrap.appendChild(renderShape(sh, { ctx, part, slideNo: opts.slideNo, hints: false, uid: ++uidSeq }, map));
    }
    root.appendChild(wrap);
  };
  if (!opts.noMaster && showMaster) {
    const lay = ctx.layout;
    const layShow = !lay || getAttr(lay.root, 'showMasterSp') !== '0';
    if (layShow) layer(ctx.master, 'pp-master');
    layer(lay, 'pp-layout');
  }
  const wrap = h('div', 'pp-layer pp-shapes');
  const scope = { ctx, part: slidePart, slideNo: opts.slideNo, hints: !!opts.hints, uid: ++uidSeq };
  topShapes(slidePart).forEach((sh, i) => {
    const n = renderShape(sh, scope, map);
    n.dataset.i = String(i);
    n._sh = sh;
    wrap.appendChild(n);
  });
  root.appendChild(wrap);
  return root;
}
// 이 슬라이드(와 레이아웃, 마스터)가 쓰는 그림 경로를 모두 읽어 둔다
export async function prepareMedia(deck, slidePart) {
  const { layout, master } = deck.chainOf(slidePart.path);
  const paths = deck.imagePathsOf([slidePart.path, layout && layout.path, master && master.path].filter(Boolean));
  await deck.ensureMedia([...paths]);
}
export { T, textOf };
