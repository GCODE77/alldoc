// 가상 노드 <-> DOM 변환(브라우저 전용 함수)과 안전 검사(순수 함수). 문서 내용은 innerHTML 로 넣지 않고
// createElement/setAttribute/textContent 로만 만들며, 태그·속성·값을 허용 목록으로 걸러 낸다.
import { h, normalizeChildren } from './vnode.js';
import { safeHref } from './read.js';

export const OUT_TAGS = new Set(['p', 'span', 'a', 'br', 'img', 'table', 'tr', 'td', 'div']);
const ATTR_PLAIN = new Set(['class', 'style', 'href', 'src', 'width', 'height', 'alt', 'colspan', 'rowspan', 'contenteditable', 'title']);
const IMG_SRC = /^(blob:[\w\-./:]+|data:image\/(png|jpeg|gif|bmp|webp);base64,[A-Za-z0-9+/=]+)$/;

export function cleanStyle(s) {
  if (typeof s !== 'string') return '';
  if (s.length > 2000 || /[{}<>\\]|url\(|expression|@import|javascript|behavior|-moz-binding/i.test(s)) return '';
  return s;
}
export function cleanClass(s) {
  return String(s).split(/\s+/).filter((x) => /^dx-[\w-]+$/.test(x)).join(' ');
}
export function cleanImgSrc(s) {
  return typeof s === 'string' && s.length < 5 * 1024 * 1024 && IMG_SRC.test(s) ? s : '';
}
export function cleanHref(s) {
  if (typeof s === 'string' && /^#[\w\-.가-힣]*$/.test(s)) return s;
  return safeHref(s);
}

// 속성 하나가 DOM 에 들어가도 되는지. 돌려주는 값은 넣을 값(걸러서 빈 글자면 넣지 않음)
export function cleanAttr(tag, name, value) {
  const v = String(value);
  if (/^data-[a-z0-9-]+$/.test(name)) return v.length < 20000 ? v : null;
  if (!ATTR_PLAIN.has(name)) return null;
  switch (name) {
    case 'style': return cleanStyle(v) || null;
    case 'class': return cleanClass(v) || null;
    case 'href': return tag === 'a' ? cleanHref(v) || '#' : null;
    case 'src': return tag === 'img' ? cleanImgSrc(v) || null : null;
    case 'width': case 'height': return /^\d{1,5}$/.test(v) ? v : null;
    case 'colspan': case 'rowspan': return /^\d{1,3}$/.test(v) ? v : null;
    case 'contenteditable': return v === 'false' ? v : null;
    case 'alt': case 'title': return v.slice(0, 300);
    default: return null;
  }
}

// 가상 노드 -> DOM 노드(doc: document)
export function toDom(v, doc) {
  if (typeof v === 'string') return doc.createTextNode(v);
  const tag = OUT_TAGS.has(v.t) ? v.t : 'span';
  const e = doc.createElement(tag);
  for (const [k, val] of Object.entries(v.a)) {
    if (val === undefined || val === null) continue;
    const c = cleanAttr(tag, k, val);
    if (c !== null) e.setAttribute(k, c);
  }
  for (const c of v.c) e.appendChild(toDom(c, doc));
  return e;
}

// ---- DOM -> 가상 노드
const KEEP_INLINE = new Set(['span', 'a', 'b', 'i', 'u', 's', 'sup', 'sub', 'strong', 'em', 'strike', 'del', 'ins', 'font']);
const FLATTEN = new Set(['tbody', 'thead', 'tfoot']);
const READ_ATTR = new Set([...ATTR_PLAIN, 'face', 'size', 'color']);

function attrsOf(el) {
  const a = {};
  for (const at of el.attributes) {
    const n = at.name;
    if (/^data-[a-z0-9-]+$/.test(n) || READ_ATTR.has(n)) a[n] = at.value;
  }
  return a;
}

function inlineChildren(el) {
  const out = [];
  for (const n of el.childNodes) out.push(...inlineNode(n));
  return normalizeChildren(out);
}

function inlineNode(n) {
  if (n.nodeType === 3) return [n.nodeValue.replace(/​/g, '')];
  if (n.nodeType !== 1) return [];
  const tag = n.tagName.toLowerCase();
  if (n.hasAttribute('data-raw')) return [h(tag === 'div' ? 'span' : tag, attrsOf(n), [])];
  if (tag === 'br') return [h('br')];
  if (tag === 'img') return [h('img', attrsOf(n))];
  if (KEEP_INLINE.has(tag)) {
    const a = attrsOf(n);
    if (tag === 'a') return [h('a', a, inlineChildren(n))];
    if (tag === 'span' && (a['data-k'] === 'pb' || /(^| )dx-pb( |$)/.test(a.class || ''))) return [h('span', a, [])];
    return [h(tag, a, inlineChildren(n))];
  }
  // 알 수 없는 인라인(div, o:p 등)은 벗겨 내고 안의 것만 쓴다
  const out = [];
  for (const c of n.childNodes) out.push(...inlineNode(c));
  return out;
}

export function paraFromDom(el) {
  return h('p', attrsOf(el), inlineChildren(el));
}

export function cellFromDom(el) {
  return h('td', attrsOf(el), blocksOf(el));
}

export function tableFromDom(el) {
  const rows = [];
  const walk = (parent) => {
    for (const c of parent.children) {
      const tag = c.tagName.toLowerCase();
      if (tag === 'tr') rows.push(h('tr', attrsOf(c), [...c.children].filter((x) => /^(td|th)$/i.test(x.tagName)).map(cellFromDom)));
      else if (FLATTEN.has(tag)) walk(c);
    }
  };
  walk(el);
  return h('table', attrsOf(el), rows);
}

// 블록 컨테이너(본문 루트, 표 칸)의 자식을 블록 목록으로
export function blocksOf(parent) {
  const out = [];
  const pendingInline = [];
  const flush = () => {
    if (!pendingInline.length) return;
    const inl = normalizeChildren(pendingInline.splice(0));
    if (inl.some((x) => typeof x !== 'string' || x.trim() !== '')) out.push(h('p', {}, inl));
  };
  for (const n of parent.childNodes) {
    if (n.nodeType === 3) { pendingInline.push(n.nodeValue); continue; }
    if (n.nodeType !== 1) continue;
    const tag = n.tagName.toLowerCase();
    if (n.hasAttribute('data-raw') && tag === 'div') { flush(); out.push(h('div', attrsOf(n), [])); }
    else if (tag === 'p') { flush(); out.push(paraFromDom(n)); }
    else if (tag === 'table') { flush(); out.push(tableFromDom(n)); }
    else if (tag === 'div' || tag === 'section' || tag === 'article') {
      // 블록을 품은 div 는 안으로 풀고, 글만 있는 div 는 문단으로
      const hasBlock = [...n.children].some((c) => /^(p|table|div)$/i.test(c.tagName));
      if (hasBlock) { flush(); out.push(...blocksOf(n)); }
      else { flush(); out.push(h('p', {}, inlineChildren(n))); }
    } else { pendingInline.push(...inlineNode(n)); }
  }
  flush();
  return out;
}
