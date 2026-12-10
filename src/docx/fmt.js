// 글자·문단 서식 <-> CSS/속성 변환(순수 함수). 원본 XML 의 서식 속성 중 편집기가 다루는 것만 읽고 쓰며,
// 나머지 속성은 원문 그대로 둔다(글자 조각은 rPr, 문단은 pPr 원문을 보관해 두었다가 바뀐 속성만 고친다).
import { parseXml, serializeXml, newEl, getAttr, setAttr, localName } from '../mindmap/xmlmini.js';

export const HL = { yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF', red: 'FF0000', darkBlue: '000080', darkCyan: '008080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080', lightGray: 'C0C0C0', black: '000000' };

const NAMED_COLORS = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500', purple: '800080' };

// '#rgb' '#rrggbb' 'rgb(r,g,b)' 'rgba(...)' 몇 가지 이름 -> 'RRGGBB'(대문자) 또는 null
export function parseColor(s) {
  if (typeof s !== 'string') return null;
  const v = s.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return (m[1][0] + m[1][0] + m[1][1] + m[1][1] + m[1][2] + m[1][2]).toUpperCase();
  m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) return m[1].toUpperCase();
  m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(v);
  if (m) {
    if (m[4] !== undefined && Number(m[4]) === 0) return null; // 투명
    return [m[1], m[2], m[3]].map((x) => Math.min(255, Number(x)).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  return NAMED_COLORS[v] || null;
}
export const isHex6 = (s) => typeof s === 'string' && /^[0-9A-F]{6}$/.test(s);

export function nearestHighlight(hex) {
  if (!isHex6(hex)) return null;
  const n = parseInt(hex, 16);
  const r = n >> 16;
  const g = (n >> 8) & 255;
  const b = n & 255;
  let best = null;
  let bd = 1e9;
  for (const [name, h6] of Object.entries(HL)) {
    const k = parseInt(h6, 16);
    const d = Math.abs(r - (k >> 16)) + Math.abs(g - ((k >> 8) & 255)) + Math.abs(b - (k & 255));
    if (d < bd) { bd = d; best = name; }
  }
  return bd <= 30 ? best : null;
}

export function parseStyle(str) {
  const o = {};
  if (typeof str !== 'string') return o;
  for (const part of str.split(';')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const k = part.slice(0, i).trim().toLowerCase();
    const v = part.slice(i + 1).trim();
    if (k) o[k] = v;
  }
  return o;
}

// CSS 에 넣어도 되는 글꼴 이름(따옴표·세미콜론·중괄호 등 제거)
export function safeFontName(s) {
  if (typeof s !== 'string') return '';
  return s.replace(/[^\w\s\-.,가-힣ㄱ-ㅎㅏ-ㅣ一-鿿぀-ヿ()]/g, '').trim().slice(0, 60);
}

const SIZE_KEYWORD_PT = { 'xx-small': 7, 'x-small': 8, small: 10, medium: 12, large: 14, 'x-large': 18, 'xx-large': 24, 'xxx-large': 36 };
const FONT_TAG_PT = { 1: 8, 2: 10, 3: 12, 4: 14, 5: 18, 6: 24, 7: 36 };

function cssSizeToHalfPt(v) {
  if (!v) return undefined;
  const s = v.trim().toLowerCase();
  let pt;
  let m = /^([\d.]+)pt$/.exec(s);
  if (m) pt = Number(m[1]);
  else if ((m = /^([\d.]+)px$/.exec(s))) pt = Number(m[1]) * 0.75;
  else if (SIZE_KEYWORD_PT[s]) pt = SIZE_KEYWORD_PT[s];
  if (!pt || !Number.isFinite(pt)) return undefined;
  return Math.min(3276, Math.max(2, Math.round(pt * 2)));
}

// ---- 글자 서식 fmt: { b,i,u,s: true|false|undefined, va:'super'|'sub'|'base', color:'RRGGBB', hl:이름, font:이름, fontEa, sz:반포인트, rs:글자 스타일 id }
export const FMT_KEYS = ['b', 'i', 'u', 's', 'va', 'color', 'hl', 'font', 'sz', 'rs'];

const onVal = (el) => {
  const v = getAttr(el, 'w:val');
  return !(v === '0' || v === 'false' || v === 'off');
};

export function fmtFromRpr(rpr) {
  const f = {};
  if (!rpr) return f;
  for (const c of rpr.children) {
    if (c.type !== 'el') continue;
    const n = localName(c.name);
    const val = getAttr(c, 'w:val');
    if (n === 'b') f.b = onVal(c);
    else if (n === 'i') f.i = onVal(c);
    else if (n === 'u') f.u = val !== 'none';
    else if (n === 'strike' || n === 'dstrike') f.s = onVal(c);
    else if (n === 'vertAlign') f.va = val === 'superscript' ? 'super' : val === 'subscript' ? 'sub' : 'base';
    else if (n === 'color') { const col = val && /^[0-9a-fA-F]{6}$/.test(val) ? val.toUpperCase() : null; if (col) f.color = col; }
    else if (n === 'highlight') { if (val && HL[val]) f.hl = val; }
    else if (n === 'rFonts') {
      const name = safeFontName(getAttr(c, 'w:ascii') || getAttr(c, 'w:hAnsi') || getAttr(c, 'w:eastAsia') || getAttr(c, 'w:cs') || '');
      if (name) f.font = name;
      const ea = safeFontName(getAttr(c, 'w:eastAsia') || '');
      if (ea && ea !== name) f.fontEa = ea;
    } else if (n === 'sz') { const x = Number(val); if (Number.isInteger(x) && x > 0 && x < 3277) f.sz = x; }
    else if (n === 'rStyle') { if (val && /^[\w\-가-힣]+$/.test(val)) f.rs = val; }
  }
  return f;
}

export function fmtToCss(f) {
  const css = [];
  if (f.b !== undefined) css.push('font-weight:' + (f.b ? 'bold' : 'normal'));
  if (f.i !== undefined) css.push('font-style:' + (f.i ? 'italic' : 'normal'));
  if (f.u || f.s) {
    const d = [];
    if (f.u) d.push('underline');
    if (f.s) d.push('line-through');
    css.push('text-decoration:' + d.join(' '));
  }
  if (f.va === 'super') css.push('vertical-align:super', 'font-size:smaller');
  else if (f.va === 'sub') css.push('vertical-align:sub', 'font-size:smaller');
  else if (f.va === 'base') css.push('vertical-align:baseline');
  if (f.color) css.push('color:#' + f.color);
  if (f.hl && HL[f.hl]) css.push('background-color:#' + HL[f.hl]);
  if (f.font) css.push("font-family:'" + safeFontName(f.font) + "'" + (f.fontEa ? ",'" + safeFontName(f.fontEa) + "'" : ''));
  if (f.sz) css.push('font-size:' + f.sz / 2 + 'pt');
  return css.join(';');
}

// DOM 조상 목록(안쪽부터 바깥쪽) -> 눈에 보이는 서식. 가까운 것이 이긴다.
// chain 항목: { tag, style(속성 글자열), face, size, color, rs }
export function foldFmt(chain) {
  const f = {};
  const set = (k, v) => { if (v !== undefined && f[k] === undefined) f[k] = v; };
  for (const e of chain) {
    const tag = e.tag;
    if (tag === 'b' || tag === 'strong') set('b', true);
    else if (tag === 'i' || tag === 'em') set('i', true);
    else if (tag === 'u' || tag === 'ins') set('u', true);
    else if (tag === 's' || tag === 'strike' || tag === 'del') set('s', true);
    else if (tag === 'sup') set('va', 'super');
    else if (tag === 'sub') set('va', 'sub');
    else if (tag === 'font') {
      if (e.face) set('font', safeFontName(e.face) || undefined);
      if (e.color) set('color', parseColor(e.color) || undefined);
      if (e.size && FONT_TAG_PT[e.size]) set('sz', FONT_TAG_PT[e.size] * 2);
    }
    if (e.rs) set('rs', e.rs);
    const st = parseStyle(e.style);
    const fw = st['font-weight'];
    if (fw) { if (/^(bold|bolder|[6-9]00)$/.test(fw)) set('b', true); else if (/^(normal|lighter|[1-5]00)$/.test(fw)) set('b', false); }
    const fs = st['font-style'];
    if (fs) set('i', /italic|oblique/.test(fs) ? true : fs === 'normal' ? false : undefined);
    const td = st['text-decoration-line'] || st['text-decoration'];
    if (td) {
      if (td.trim() === 'none') { set('u', false); set('s', false); }
      else { if (/underline/.test(td)) set('u', true); if (/line-through/.test(td)) set('s', true); }
    }
    const va = st['vertical-align'];
    if (va) set('va', va === 'super' ? 'super' : va === 'sub' ? 'sub' : va === 'baseline' ? 'base' : undefined);
    if (st.color) set('color', parseColor(st.color) || undefined);
    const bg = st['background-color'] || st.background;
    if (bg) { const hx = parseColor(bg); if (hx) set('hl', nearestHighlight(hx) || undefined); }
    const ff = st['font-family'];
    if (ff) {
      const fam = ff.split(',').map((x) => safeFontName(x.replace(/['"]/g, '')));
      if (fam[0]) { set('font', fam[0]); if (fam[1]) set('fontEa', fam[1]); }
    }
    if (st['font-size']) set('sz', cssSizeToHalfPt(st['font-size']));
  }
  return f;
}

// ---- rPr / pPr 쓰기: 원문 요소를 열어 바뀐 속성만 고친다(요소 순서는 스키마 순서)
const RPR_ORDER = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath'];
export const PPR_ORDER = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];

export function orderedInsert(parent, child, order) {
  const mine = order.indexOf(localName(child.name));
  parent.selfClosing = false;
  let at = parent.children.length;
  for (let i = 0; i < parent.children.length; i++) {
    const c = parent.children[i];
    if (c.type !== 'el') continue;
    const o = order.indexOf(localName(c.name));
    if (o > mine && mine >= 0) { at = i; break; }
  }
  parent.children.splice(at, 0, child);
}
export function removeNamed(parent, name) {
  parent.children = parent.children.filter((c) => !(c.type === 'el' && localName(c.name) === name));
}
export function findChild(parent, name) {
  return parent.children.find((c) => c.type === 'el' && localName(c.name) === name) || null;
}
function setNamed(parent, name, attrs, order) {
  removeNamed(parent, name);
  if (attrs) orderedInsert(parent, newEl('w:' + name, attrs), order);
}
function emptyEl(name) {
  return { type: 'el', name, attrs: [], tailWs: '', selfClosing: true, children: [], closeRaw: null };
}

// rprXml: 원문 '<w:rPr>..</w:rPr>' 또는 ''. cur: 지금 DOM 서식, orig: 원문 서식. 바뀐 속성만 고친 새 rPr 글자열('' 이면 서식 없음)
export function applyRpr(rprXml, cur, orig) {
  const root = rprXml ? parseXml(rprXml).root : emptyEl('w:rPr');
  const changed = (k) => cur[k] !== orig[k] || (k === 'font' && cur.fontEa !== orig.fontEa);
  const flag = (k, name) => {
    if (!changed(k)) return;
    setNamed(root, name, cur[k] === undefined ? null : cur[k] ? [] : [['w:val', '0']], RPR_ORDER);
  };
  flag('b', 'b');
  flag('i', 'i');
  if (changed('u')) setNamed(root, 'u', cur.u === undefined ? null : cur.u ? [['w:val', 'single']] : [['w:val', 'none']], RPR_ORDER);
  if (changed('s')) { setNamed(root, 'dstrike', null, RPR_ORDER); flag('s', 'strike'); }
  if (changed('va')) setNamed(root, 'vertAlign', cur.va === undefined ? null : [['w:val', cur.va === 'super' ? 'superscript' : cur.va === 'sub' ? 'subscript' : 'baseline']], RPR_ORDER);
  if (changed('color')) setNamed(root, 'color', cur.color ? [['w:val', cur.color]] : null, RPR_ORDER);
  if (changed('hl')) setNamed(root, 'highlight', cur.hl && HL[cur.hl] ? [['w:val', cur.hl]] : null, RPR_ORDER);
  if (changed('font')) {
    if (cur.font) {
      const f = cur.font;
      setNamed(root, 'rFonts', [['w:ascii', f], ['w:hAnsi', f], ['w:eastAsia', cur.fontEa || f], ['w:cs', f]], RPR_ORDER);
    } else setNamed(root, 'rFonts', null, RPR_ORDER);
  }
  if (changed('sz')) {
    setNamed(root, 'sz', cur.sz ? [['w:val', String(cur.sz)]] : null, RPR_ORDER);
    setNamed(root, 'szCs', cur.sz ? [['w:val', String(cur.sz)]] : null, RPR_ORDER);
  }
  if (changed('rs')) setNamed(root, 'rStyle', cur.rs ? [['w:val', cur.rs]] : null, RPR_ORDER);
  if (!root.children.some((c) => c.type === 'el')) return '';
  root.selfClosing = false;
  return serializeXml({ prolog: '', root, epilog: '' });
}

// ---- 문단 속성 p: { sid, jc, il, fl, ls, bf, af, shd, nid, ilvl, bb }
export function pFromPpr(ppr) {
  const p = {};
  if (!ppr) return p;
  for (const c of ppr.children) {
    if (c.type !== 'el') continue;
    const n = localName(c.name);
    const val = getAttr(c, 'w:val');
    if (n === 'pStyle') { if (val && /^[\w\-가-힣]+$/.test(val)) p.sid = val; }
    else if (n === 'jc') p.jc = val === 'start' ? 'left' : val === 'end' ? 'right' : val;
    else if (n === 'ind') {
      const left = getAttr(c, 'w:left') ?? getAttr(c, 'w:start');
      if (left !== null && /^-?\d+$/.test(left)) p.il = Number(left);
      const fl = getAttr(c, 'w:firstLine');
      const hg = getAttr(c, 'w:hanging');
      if (hg !== null && /^\d+$/.test(hg)) p.fl = -Number(hg);
      else if (fl !== null && /^\d+$/.test(fl)) p.fl = Number(fl);
    } else if (n === 'spacing') {
      const rule = getAttr(c, 'w:lineRule');
      const line = getAttr(c, 'w:line');
      if (line !== null && /^\d+$/.test(line) && (!rule || rule === 'auto')) p.ls = Number(line);
      const b = getAttr(c, 'w:before');
      const a = getAttr(c, 'w:after');
      if (b !== null && /^\d+$/.test(b)) p.bf = Number(b);
      if (a !== null && /^\d+$/.test(a)) p.af = Number(a);
    } else if (n === 'shd') {
      const fill = getAttr(c, 'w:fill');
      if (fill && /^[0-9a-fA-F]{6}$/.test(fill)) p.shd = fill.toUpperCase();
    } else if (n === 'numPr') {
      const nid = findChild(c, 'numId');
      const lv = findChild(c, 'ilvl');
      if (nid && /^\d+$/.test(getAttr(nid, 'w:val') || '')) p.nid = getAttr(nid, 'w:val');
      if (lv && /^\d+$/.test(getAttr(lv, 'w:val') || '')) p.ilvl = getAttr(lv, 'w:val');
    } else if (n === 'pBdr') {
      const b = findChild(c, 'bottom');
      const v = b && getAttr(b, 'w:val');
      if (v && v !== 'nil' && v !== 'none') p.bb = '1';
    }
  }
  return p;
}

// 문단 속성(p) -> DOM 속성(data-*). 값이 없는 것은 넣지 않는다.
export function pToAttrs(p) {
  const a = {};
  if (p.sid) a['data-sid'] = p.sid;
  if (p.jc) a['data-jc'] = p.jc;
  if (p.il !== undefined) a['data-il'] = String(p.il);
  if (p.fl !== undefined) a['data-fl'] = String(p.fl);
  if (p.ls !== undefined) a['data-ls'] = String(p.ls);
  if (p.bf !== undefined) a['data-bf'] = String(p.bf);
  if (p.af !== undefined) a['data-af'] = String(p.af);
  if (p.shd) a['data-shd'] = p.shd;
  if (p.nid !== undefined) a['data-nid'] = p.nid;
  if (p.ilvl !== undefined) a['data-lvl'] = p.ilvl;
  if (p.bb) a['data-bb'] = '1';
  return a;
}
export function pFromAttrs(a) {
  const p = {};
  const num = (k) => (a[k] !== undefined && /^-?\d+$/.test(a[k]) ? Number(a[k]) : undefined);
  if (a['data-sid'] && /^[\w\-가-힣]+$/.test(a['data-sid'])) p.sid = a['data-sid'];
  if (a['data-jc'] && /^(left|center|right|both|distribute)$/.test(a['data-jc'])) p.jc = a['data-jc'];
  const il = num('data-il'); if (il !== undefined) p.il = il;
  const fl = num('data-fl'); if (fl !== undefined) p.fl = fl;
  const ls = num('data-ls'); if (ls !== undefined) p.ls = ls;
  const bf = num('data-bf'); if (bf !== undefined) p.bf = bf;
  const af = num('data-af'); if (af !== undefined) p.af = af;
  if (a['data-shd'] && /^[0-9A-F]{6}$/.test(a['data-shd'])) p.shd = a['data-shd'];
  if (a['data-nid'] !== undefined && /^\d+$/.test(a['data-nid'])) p.nid = a['data-nid'];
  if (a['data-lvl'] !== undefined && /^\d+$/.test(a['data-lvl'])) p.ilvl = a['data-lvl'];
  if (a['data-bb']) p.bb = '1';
  return p;
}

// 문단 CSS. lvl: 번호 수준에서 오는 들여쓰기 {left, hanging}(문단이 직접 들여쓰기를 갖지 않을 때)
export function pToCss(p, lvl) {
  const css = [];
  if (p.jc) css.push('text-align:' + (p.jc === 'both' || p.jc === 'distribute' ? 'justify' : p.jc));
  let il = p.il;
  let fl = p.fl;
  if (il === undefined && lvl) { il = lvl.left; if (fl === undefined) fl = -lvl.hanging; }
  if (il !== undefined) css.push('margin-left:' + il / 20 + 'pt');
  if (fl !== undefined) css.push('text-indent:' + fl / 20 + 'pt');
  if (p.ls !== undefined) css.push('line-height:' + Math.round((p.ls / 240) * 100) / 100);
  if (p.bf !== undefined) css.push('margin-top:' + p.bf / 20 + 'pt');
  if (p.af !== undefined) css.push('margin-bottom:' + p.af / 20 + 'pt');
  if (p.shd) css.push('background-color:#' + p.shd);
  if (p.bb) css.push('border-bottom:1px solid #000');
  return css.join(';');
}

// pPr 쓰기: 바뀐 속성만 고친다
export function applyPpr(pprXml, cur, orig) {
  const root = pprXml ? parseXml(pprXml).root : emptyEl('w:pPr');
  const ch = (k) => cur[k] !== orig[k];
  if (ch('sid')) setNamed(root, 'pStyle', cur.sid ? [['w:val', cur.sid]] : null, PPR_ORDER);
  if (ch('nid') || ch('ilvl')) {
    removeNamed(root, 'numPr');
    if (cur.nid !== undefined) {
      const np = newEl('w:numPr', []);
      np.selfClosing = false;
      np.children.push(newEl('w:ilvl', [['w:val', cur.ilvl || '0']]), newEl('w:numId', [['w:val', cur.nid]]));
      orderedInsert(root, np, PPR_ORDER);
    }
  }
  if (ch('bb')) {
    let bd = findChild(root, 'pBdr');
    if (cur.bb) {
      if (!bd) { bd = newEl('w:pBdr', []); bd.selfClosing = false; orderedInsert(root, bd, PPR_ORDER); }
      removeNamed(bd, 'bottom');
      bd.children.push(newEl('w:bottom', [['w:val', 'single'], ['w:sz', '6'], ['w:space', '1'], ['w:color', 'auto']]));
    } else if (bd) {
      removeNamed(bd, 'bottom');
      if (!bd.children.some((c) => c.type === 'el')) removeNamed(root, 'pBdr');
    }
  }
  if (ch('shd')) setNamed(root, 'shd', cur.shd ? [['w:val', 'clear'], ['w:color', 'auto'], ['w:fill', cur.shd]] : null, PPR_ORDER);
  if (ch('ls') || ch('bf') || ch('af')) {
    let sp = findChild(root, 'spacing');
    if (!sp) { sp = newEl('w:spacing', []); orderedInsert(root, sp, PPR_ORDER); }
    const drop = (...names) => { sp.attrs = sp.attrs.filter((x) => !names.includes(x.name)); };
    if (ch('ls')) {
      if (cur.ls !== undefined) { setAttr(sp, 'w:line', String(cur.ls)); setAttr(sp, 'w:lineRule', 'auto'); } else drop('w:line', 'w:lineRule');
    }
    if (ch('bf')) { if (cur.bf !== undefined) setAttr(sp, 'w:before', String(cur.bf)); else drop('w:before'); }
    if (ch('af')) { if (cur.af !== undefined) setAttr(sp, 'w:after', String(cur.af)); else drop('w:after'); }
    if (!sp.attrs.length) removeNamed(root, 'spacing');
  }
  if (ch('il') || ch('fl')) {
    let ind = findChild(root, 'ind');
    if (!ind) { ind = newEl('w:ind', []); orderedInsert(root, ind, PPR_ORDER); }
    const drop = (...names) => { ind.attrs = ind.attrs.filter((x) => !names.includes(x.name)); };
    if (ch('il')) {
      drop('w:start', 'w:leftChars', 'w:startChars', 'w:left');
      if (cur.il !== undefined) setAttr(ind, 'w:left', String(cur.il));
    }
    if (ch('fl')) {
      drop('w:firstLine', 'w:hanging', 'w:firstLineChars', 'w:hangingChars');
      if (cur.fl !== undefined && cur.fl > 0) setAttr(ind, 'w:firstLine', String(cur.fl));
      else if (cur.fl !== undefined && cur.fl < 0) setAttr(ind, 'w:hanging', String(-cur.fl));
    }
    if (!ind.attrs.length) removeNamed(root, 'ind');
  }
  if (ch('jc')) setNamed(root, 'jc', cur.jc ? [['w:val', cur.jc]] : null, PPR_ORDER);
  if (!root.children.some((c) => c.type === 'el')) return '';
  root.selfClosing = false;
  return serializeXml({ prolog: '', root, epilog: '' });
}
