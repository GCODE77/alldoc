// 슬라이드 글 모델(27단계): txBody(a:p, a:r, a:br, a:fld)를 편집용 모델로 읽고, 글자 서식/문단 서식 연산을 적용한 뒤 바뀐 문단만 XML 로 되돌린다.
// 바뀌지 않은 문단은 원래 요소를 그대로 둔다. 모르는 자식이 있는 문단이 있으면 editable=false(그대로 보존, 편집 안 함). DOM 에 의존하지 않는다.
import { serializeXml, getAttr, setAttr, elChildren, localName, escapeText, parseXml } from '../mindmap/xmlmini.js';
import { changeCase } from '../ribbon/textops.js';

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const kids = (el, n) => (el ? elChildren(el, n) : []);
const first = (el, n) => kids(el, n)[0] || null;
const clone = (x) => structuredClone(x);
const ser = (el) => (el ? serializeXml({ prolog: '', root: el, epilog: '' }) : '');
export function mk(name, attrs = [], children = []) {
  const el = { type: 'el', name, attrs: [], tailWs: '', selfClosing: children.length === 0, children, closeRaw: null };
  for (const [k, v] of attrs) el.attrs.push({ name: k, value: String(v), ws: ' ', raw: k + '="' + String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;') + '"' });
  return el;
}
export const frag = (xml) => {
  const r = parseXml(xml.replace(/^<([\w:]+)/, '<$1 ' + NS)).root;
  r.attrs = r.attrs.filter((a) => !a.name.startsWith('xmlns'));
  return r;
};
export const textNode = (s) => ({ type: 'text', raw: escapeText(s) });

const RPR_ORDER = ['ln', 'noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill', 'effectLst', 'effectDag', 'highlight', 'uLnTx', 'uLn', 'uFillTx', 'uFill', 'latin', 'ea', 'cs', 'sym', 'hlinkClick', 'hlinkMouseOver', 'rtl', 'extLst'];
const PPR_ORDER = ['lnSpc', 'spcBef', 'spcAft', 'buClrTx', 'buClr', 'buSzTx', 'buSzPct', 'buSzPts', 'buFontTx', 'buFont', 'buNone', 'buAutoNum', 'buChar', 'buBlip', 'tabLst', 'defRPr', 'extLst'];
const BU = ['buNone', 'buAutoNum', 'buChar', 'buBlip'];

export function orderedInsert(parent, el, order) {
  const idx = order.indexOf(localName(el.name));
  parent.selfClosing = false;
  let at = parent.children.length;
  for (let i = 0; i < parent.children.length; i++) {
    const c = parent.children[i];
    if (c.type === 'el' && order.indexOf(localName(c.name)) > idx) { at = i; break; }
  }
  parent.children.splice(at, 0, el);
}
function removeKids(parent, names) {
  parent.children = parent.children.filter((c) => !(c.type === 'el' && names.includes(localName(c.name))));
  if (!parent.children.length) parent.selfClosing = true;
}
const FILL_NAMES = ['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'];

let counter = 0;
const nid = () => 'i' + ++counter;

function parseItem(c) {
  const n = localName(c.name);
  if (n === 'r') return { k: 'r', id: nid(), rPr: first(c, 'rPr'), text: kids(c, 't').map((t) => textOfEl(t)).join('') };
  if (n === 'br') return { k: 'br', id: nid(), rPr: first(c, 'rPr'), el: c };
  return { k: 'fld', id: nid(), el: c, rPr: first(c, 'rPr'), text: kids(c, 't').map((t) => textOfEl(t)).join('') };
}
function textOfEl(el) {
  let s = '';
  for (const c of el.children) {
    if (c.type === 'text') s += c.raw.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
    else if (c.type === 'cdata') s += c.text;
  }
  return s;
}
const itemLen = (it) => (it.k === 'br' ? 1 : it.text.length);

export function parseTxBody(tb) {
  const model = { tb, paras: [], editable: true };
  for (const p of kids(tb, 'p')) {
    const para = { el: p, pPr: first(p, 'pPr'), items: [], endRPr: first(p, 'endParaRPr') };
    for (const c of p.children) {
      if (c.type !== 'el') continue;
      const n = localName(c.name);
      if (n === 'pPr' || n === 'endParaRPr') continue;
      if (n === 'r' || n === 'br' || n === 'fld') para.items.push(parseItem(c));
      else model.editable = false;
    }
    para.sig = sigOf(para);
    model.paras.push(para);
  }
  return model;
}
function sigOf(para) {
  return ser(para.pPr) + '|' + para.items.map((i) => i.k + ':' + (i.k === 'fld' ? ser(i.el) : (i.text || '') + ':' + ser(i.rPr))).join('|') + '|' + ser(para.endRPr);
}
export const paraText = (para) => para.items.map((i) => (i.k === 'br' ? '\n' : i.text)).join('');
export const paraLen = (para) => para.items.reduce((a, i) => a + itemLen(i), 0);
export const modelText = (m) => m.paras.map(paraText).join('\n');
export const hasText = (m) => m.paras.some((p) => p.items.length > 0 && paraLen(p) > 0);

// ---- 글자 속성
export const RUN_KEYS = ['b', 'i', 'u', 'strike', 'sz', 'color', 'font', 'baseline', 'highlight'];
function ensureRPr(item, para) {
  if (!item.rPr) {
    item.rPr = mk('a:rPr', [['lang', 'ko-KR']]);
    if (para && item.k === 'r') { /* 새 요소는 직렬화 때 a:r 안으로 들어간다 */ }
  }
  return item.rPr;
}
export function setRPrProp(rPr, key, value) {
  const attr = (name, v) => { if (v == null) rPr.attrs = rPr.attrs.filter((a) => a.name !== name); else setAttr(rPr, name, String(v)); };
  switch (key) {
    case 'b': attr('b', value ? '1' : '0'); break;
    case 'i': attr('i', value ? '1' : '0'); break;
    case 'u': attr('u', value ? 'sng' : 'none'); break;
    case 'strike': attr('strike', value ? 'sngStrike' : 'noStrike'); break;
    case 'sz': attr('sz', value == null ? null : Math.round(Number(value) * 100)); break;
    case 'baseline': attr('baseline', value === 'sup' ? '30000' : value === 'sub' ? '-25000' : '0'); break;
    case 'color':
      removeKids(rPr, FILL_NAMES);
      if (value) orderedInsert(rPr, frag('<a:solidFill><a:srgbClr val="' + String(value).replace('#', '').toUpperCase() + '"/></a:solidFill>'), RPR_ORDER);
      break;
    case 'highlight':
      removeKids(rPr, ['highlight']);
      if (value) orderedInsert(rPr, frag('<a:highlight><a:srgbClr val="' + String(value).replace('#', '').toUpperCase() + '"/></a:highlight>'), RPR_ORDER);
      break;
    case 'font':
      removeKids(rPr, ['latin', 'ea', 'cs']);
      if (value) {
        const v = String(value).replace(/[^\w\s\-가-힣.]/g, '');
        for (const n of ['latin', 'ea']) orderedInsert(rPr, mk('a:' + n, [['typeface', v]]), RPR_ORDER);
      }
      break;
    default: break;
  }
}
// 값 읽기(이 요소에 직접 지정된 것만): 없으면 undefined
export function readRPr(rPr) {
  const o = {};
  if (!rPr) return o;
  const g = (n) => getAttr(rPr, n);
  if (g('b') != null) o.b = g('b') === '1' || g('b') === 'true';
  if (g('i') != null) o.i = g('i') === '1' || g('i') === 'true';
  if (g('u') != null) o.u = g('u') !== 'none';
  if (g('strike') != null) o.strike = g('strike') !== 'noStrike';
  if (g('sz') != null) o.sz = Number(g('sz')) / 100;
  if (g('baseline') != null) o.baseline = Number(g('baseline')) > 0 ? 'sup' : Number(g('baseline')) < 0 ? 'sub' : null;
  const sf = first(rPr, 'solidFill');
  const c = sf && first(sf, 'srgbClr');
  if (c) o.color = '#' + getAttr(c, 'val').toLowerCase();
  else if (sf && kids(sf)[0]) o.colorEl = kids(sf)[0];
  const hl = first(rPr, 'highlight');
  if (hl && first(hl, 'srgbClr')) o.highlight = '#' + getAttr(first(hl, 'srgbClr'), 'val').toLowerCase();
  const lat = first(rPr, 'latin');
  if (lat) o.font = getAttr(lat, 'typeface');
  const ea = first(rPr, 'ea');
  if (ea) o.fontEa = getAttr(ea, 'typeface');
  return o;
}

// 범위 서식: from/to = { p, o }. props = { b, i, ... } (null 값은 지정 삭제)
export function applyRunProps(model, from, to, props) {
  const touched = [];
  for (let pi = from.p; pi <= to.p; pi++) {
    const para = model.paras[pi];
    if (!para) continue;
    const s = pi === from.p ? from.o : 0;
    const e = pi === to.p ? to.o : paraLen(para);
    const out = [];
    let pos = 0;
    for (const it of para.items) {
      const len = itemLen(it);
      const a = pos;
      const b = pos + len;
      pos = b;
      if (e <= a || s >= b || len === 0) { out.push(it); continue; }
      if (it.k === 'r' && (s > a || e < b)) {
        const cut1 = Math.max(0, s - a);
        const cut2 = Math.min(len, e - a);
        const parts = [it.text.slice(0, cut1), it.text.slice(cut1, cut2), it.text.slice(cut2)];
        parts.forEach((txt, idx) => {
          if (!txt) return;
          const n = { k: 'r', id: nid(), rPr: it.rPr ? clone(it.rPr) : null, text: txt };
          if (idx === 1) touched.push(n);
          out.push(n);
        });
      } else { out.push(it); touched.push(it); }
    }
    para.items = out;
    if (s === 0 && e >= paraLen(para)) touched.push({ endOf: para });
  }
  for (const it of touched) {
    if (it.endOf) {
      const para = it.endOf;
      if (!para.endRPr) para.endRPr = mk('a:endParaRPr', [['lang', 'ko-KR']]);
      for (const [k, v] of Object.entries(props)) setRPrProp(para.endRPr, k, v);
      continue;
    }
    const rPr = ensureRPr(it);
    for (const [k, v] of Object.entries(props)) setRPrProp(rPr, k, v);
  }
  for (const p of model.paras) normalize(p);
}
// 34C: 범위 안 글자의 대/소문자만 바꾼다(글자 수가 같아 조각을 나누지 않고 제자리에서 고친다). 바꾼 조각 수를 돌려준다.
export function changeRunCase(model, from, to, mode) {
  let n = 0;
  let prev = '';
  for (let pi = from.p; pi <= to.p; pi++) {
    const para = model.paras[pi];
    if (!para) continue;
    const s = pi === from.p ? from.o : 0;
    const e = pi === to.p ? to.o : paraLen(para);
    let pos = 0;
    for (const it of para.items) {
      const len = itemLen(it);
      const a = pos;
      pos += len;
      if (it.k !== 'r' || e <= a || s >= a + len) continue;
      const c1 = Math.max(0, s - a);
      const c2 = Math.min(len, e - a);
      const mid = changeCase(it.text.slice(c1, c2), mode, c1 > 0 ? it.text[c1 - 1] : prev);
      prev = it.text.slice(c1, c2).slice(-1) || prev;
      const next = it.text.slice(0, c1) + mid + it.text.slice(c2);
      if (next !== it.text) { it.text = next; n++; }
    }
    prev = '\n';
  }
  return n;
}
export const allRange = (model) => ({ from: { p: 0, o: 0 }, to: { p: model.paras.length - 1, o: paraLen(model.paras[model.paras.length - 1]) } });

// 같은 서식의 이웃 글자 조각을 합친다
export function normalize(para) {
  const out = [];
  for (const it of para.items) {
    const prev = out[out.length - 1];
    if (prev && prev.k === 'r' && it.k === 'r' && ser(prev.rPr) === ser(it.rPr)) { prev.text += it.text; continue; }
    if (it.k === 'r' && it.text === '') continue;
    out.push(it);
  }
  para.items = out;
}

// ---- 문단 속성
export function readPPr(pPr) {
  const o = {};
  if (!pPr) return o;
  const g = (n) => getAttr(pPr, n);
  if (g('algn')) o.algn = g('algn');
  if (g('lvl') != null) o.lvl = Number(g('lvl'));
  if (g('marL') != null) o.marL = Number(g('marL'));
  if (g('indent') != null) o.indent = Number(g('indent'));
  const ls = first(pPr, 'lnSpc');
  if (ls && first(ls, 'spcPct')) o.lnSpc = Number(getAttr(first(ls, 'spcPct'), 'val')) / 100000;
  const bn = pPr.children.find((c) => c.type === 'el' && BU.includes(localName(c.name)));
  if (bn) o.bu = localName(bn.name) === 'buNone' ? 'none' : localName(bn.name) === 'buAutoNum' ? 'number' : 'char';
  return o;
}
function ensurePPr(para) {
  if (!para.pPr) para.pPr = mk('a:pPr');
  return para.pPr;
}
export function setParaProp(para, key, value) {
  const p = ensurePPr(para);
  const attr = (name, v) => { if (v == null) p.attrs = p.attrs.filter((a) => a.name !== name); else setAttr(p, name, String(v)); };
  if (key === 'algn') attr('algn', value);
  else if (key === 'lvl') attr('lvl', value ? Math.max(0, Math.min(8, value)) : null);
  else if (key === 'marL') attr('marL', value);
  else if (key === 'indent') attr('indent', value);
  else if (key === 'lnSpc') {
    removeKids(p, ['lnSpc']);
    if (value) orderedInsert(p, frag('<a:lnSpc><a:spcPct val="' + Math.round(value * 100000) + '"/></a:lnSpc>'), PPR_ORDER);
  } else if (key === 'bullet') {
    removeKids(p, [...BU, 'buFont', 'buFontTx']);
    if (value === 'none') {
      orderedInsert(p, mk('a:buNone'), PPR_ORDER);
    } else if (value) {
      const chars = { dot: '•', dash: '–', check: '✓', arrow: '➢', square: '▪' };
      if (value === 'number') {
        orderedInsert(p, mk('a:buFont', [['typeface', '+mj-lt']]), PPR_ORDER);
        orderedInsert(p, mk('a:buAutoNum', [['type', 'arabicPeriod']]), PPR_ORDER);
      } else {
        orderedInsert(p, mk('a:buFont', [['typeface', 'Arial']]), PPR_ORDER);
        orderedInsert(p, mk('a:buChar', [['char', chars[value] || '•']]), PPR_ORDER);
      }
      if (p.attrs.every((a) => a.name !== 'marL')) { setAttr(p, 'marL', '342900'); setAttr(p, 'indent', '-342900'); }
    }
  }
  if (!p.attrs.length && !p.children.length) p.selfClosing = true;
}

// ---- 되돌리기: 편집기가 DOM 에서 읽은 문단 명세로 모델을 다시 만든다.
// spec: [{ src: 원래 문단 번호|null, runs: [{ id: 원래 항목 id|null, text } | { br: true, id? } ] }]
export function rebuild(model, spec) {
  const byId = new Map();
  for (const p of model.paras) for (const it of p.items) byId.set(it.id, it);
  const old = model.paras;
  const paras = [];
  for (const sp of spec) {
    const src = sp.src != null ? old[sp.src] : null;
    const para = { el: null, pPr: src && src.pPr ? clone(src.pPr) : null, items: [], endRPr: src && src.endRPr ? clone(src.endRPr) : null };
    let lastRPr = null;
    for (const r of sp.runs) {
      const base = r.id ? byId.get(r.id) : null;
      if (r.br) {
        para.items.push({ k: 'br', id: nid(), rPr: base && base.rPr ? clone(base.rPr) : lastRPr ? clone(lastRPr) : null, el: null });
        continue;
      }
      if (base && base.k === 'fld') { para.items.push(base); continue; }
      if (!r.text) continue;
      const rPr = base && base.rPr ? clone(base.rPr) : lastRPr ? clone(lastRPr) : para.endRPr ? toRPr(para.endRPr) : null;
      para.items.push({ k: 'r', id: nid(), rPr, text: r.text });
      lastRPr = rPr;
    }
    normalize(para);
    // 원래 문단과 같으면 원래 요소를 그대로 쓴다
    if (src) {
      para.sig = sigOf(para);
      if (para.sig === src.sig) { para.el = src.el; para.items = src.items; para.pPr = src.pPr; para.endRPr = src.endRPr; }
    }
    paras.push(para);
  }
  if (!paras.length) paras.push({ el: null, pPr: null, items: [], endRPr: null });
  model.paras = paras;
}
function toRPr(endRPr) {
  const c = clone(endRPr);
  c.name = 'a:rPr';
  c.closeRaw = null;
  return c;
}

// 모델을 txBody 에 쓴다. 바뀐 문단만 새로 만든다. 반환: 바뀌었는지.
export function commit(model) {
  const tb = model.tb;
  let changed = false;
  const prevEls = kids(tb, 'p');
  const els = model.paras.map((p) => {
    if (p.el && sigOf(p) === p.sig) return p.el;
    changed = true;
    return buildPara(p);
  });
  if (!changed && els.length === prevEls.length && els.every((e, i) => e === prevEls[i])) return false;
  const head = tb.children.filter((c) => c.type === 'el' && localName(c.name) !== 'p');
  tb.children = [...head, ...els];
  tb.selfClosing = false;
  model.paras.forEach((p, i) => { p.el = els[i]; p.sig = sigOf(p); });
  return true;
}
function buildPara(p) {
  const ch = [];
  if (p.pPr) ch.push(p.pPr);
  for (const it of p.items) {
    if (it.k === 'r') ch.push(mk('a:r', [], [...(it.rPr ? [it.rPr] : []), mk('a:t', [], [textNode(it.text)])]));
    else if (it.k === 'br') ch.push(it.el && !it.rPr ? it.el : mk('a:br', [], it.rPr ? [it.rPr] : []));
    else ch.push(it.el);
  }
  if (p.endRPr) ch.push(p.endRPr);
  return mk('a:p', [], ch);
}
export function newTxBody(text, { rPr = [], bodyPr = '<a:bodyPr wrap="square" rtlCol="0"><a:spAutoFit/></a:bodyPr>', pPr = '' } = {}) {
  const attrs = rPr.map(([k, v]) => k + '="' + v + '"').join(' ');
  const paras = String(text).split('\n').map((l) => '<a:p>' + pPr + (l ? '<a:r><a:rPr lang="ko-KR" ' + attrs + '/><a:t>' + escapeText(l) + '</a:t></a:r>' : '<a:endParaRPr lang="ko-KR" ' + attrs + '/>') + '</a:p>').join('');
  return frag('<p:txBody xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' + bodyPr + '<a:lstStyle/>' + paras + '</p:txBody>');
}
