// Mermaid 안전 도구 (12단계, 보안 H3). DOM 에 의존하지 않아 노드 시험 가능.
//  1) stripDirectives: 문서 안의 %%{init ...}%% 지시문과 frontmatter 의 config 블록을 지운다(themeCSS 등 문서가 설정을 바꾸는 통로 차단).
//  2) sanitizeSvg: mermaid 가 돌려준 SVG 문자열을 직접 만든 작은 XML 읽기(xmlmini)로 읽어 허용 목록의 요소·속성만 남긴 트리로 바꾼다.
//     화면에는 이 트리를 createElementNS + setAttribute + textContent 로만 넣는다(innerHTML 사용 안 함).
//     script, foreignObject, image, use, a(자식만 남김), on* 속성, href(내부 #조각 외), 외부 url( , javascript:, expression(, @import 는 모두 제거.
import { parseXml, decodeEntities } from '../mindmap/xmlmini.js';

export const MERMAID_MAX_TEXT = 50000;
export const MERMAID_MAX_EDGES = 500;
export const MERMAID_RENDER_TIMEOUT_MS = 8000;

// ---- 1) 지시문 제거 ----
export function stripDirectives(src) {
  let s = String(src ?? '').replace(/\r\n?/g, '\n');
  // %%{ ... }%% (여러 줄 가능)
  s = s.replace(/%%\{[\s\S]*?\}%%/g, '');
  // frontmatter 안의 config: 블록 제거(title 등 나머지는 유지)
  const m = /^(\s*)---\n([\s\S]*?)\n---(\n|$)/.exec(s);
  if (m) {
    const lines = m[2].split('\n');
    const keep = [];
    let skipping = false;
    for (const ln of lines) {
      if (/^config\s*:/i.test(ln)) {
        skipping = true;
        continue;
      }
      if (skipping && (/^\s+/.test(ln) || ln.trim() === '')) continue;
      skipping = false;
      keep.push(ln);
    }
    const front = keep.length ? m[1] + '---\n' + keep.join('\n') + '\n---' + m[3] : '';
    s = front + s.slice(m[0].length);
  }
  return s;
}

// ---- 2) SVG 정화 ----
const TAGS = new Set(['svg', 'g', 'defs', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan', 'title', 'desc', 'marker', 'style', 'clipPath', 'linearGradient', 'radialGradient', 'stop', 'filter', 'feDropShadow', 'feGaussianBlur', 'feOffset', 'feMerge', 'feMergeNode', 'feFlood', 'feComposite', 'feColorMatrix', 'symbol']);
const UNWRAP = new Set(['a', 'switch']); // 껍데기만 벗기고 자식은 남김
// 이 요소들은 안에 든 것까지 통째로 버린다(그 밖의 모르는 요소도 자식 포함 버림)
const ATTR_NAME = /^[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?$/;
const BAD_VALUE = /javascript:|vbscript:|data:|expression\s*\(|@import|<|\\/i;

function safeUrlRefs(v) {
  // url( 은 #조각 참조만 허용
  const re = /url\s*\(\s*(['"]?)([^)]*?)\1\s*\)/gi;
  let m;
  while ((m = re.exec(v))) if (!/^#[A-Za-z0-9_:.-]+$/.test(m[2].trim())) return false;
  return !/url\s*\((?!\s*['"]?\s*#)/i.test(v);
}

const BAD_PROPS = /^(position|z-index|top|left|right|bottom|behavior|-moz-binding|content|filter|mask|clip|-webkit-.*appearance)$/i;
// style 속성 또는 CSS 선언 목록 -> 안전한 선언만 남긴 문자열
export function sanitizeDeclarations(text) {
  const out = [];
  for (const decl of String(text).split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim();
    const val = decl.slice(i + 1).trim();
    if (!/^-?[a-zA-Z][a-zA-Z-]*$/.test(prop) || BAD_PROPS.test(prop)) continue;
    if (!val || BAD_VALUE.test(val) || !safeUrlRefs(val)) continue;
    out.push(prop + ':' + val);
  }
  return out.join(';');
}

// <style> 안의 CSS: 선택자가 모두 #<svg id> 로 시작하는 규칙만 남기고(문서 전체에 번지는 규칙 차단), @keyframes 는 선언만 검사해서 남긴다.
export function sanitizeCss(css, svgId) {
  const src = String(css).replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  let i = 0;
  const n = src.length;
  const readBlock = (start) => {
    // start 는 '{' 다음 위치. 짝이 맞는 '}' 위치를 돌려준다.
    let depth = 1;
    let k = start;
    while (k < n && depth > 0) {
      if (src[k] === '{') depth++;
      else if (src[k] === '}') depth--;
      k++;
    }
    return depth === 0 ? k - 1 : -1;
  };
  const idSel = svgId ? '#' + svgId : null;
  while (i < n) {
    const ob = src.indexOf('{', i);
    if (ob < 0) break;
    const prelude = src.slice(i, ob).trim();
    const cb = readBlock(ob + 1);
    if (cb < 0) break;
    const body = src.slice(ob + 1, cb);
    i = cb + 1;
    if (!prelude) continue;
    if (/^@keyframes\s+[\w-]+$/i.test(prelude)) {
      // 안의 규칙(from/to/퍼센트)마다 선언 검사
      const inner = [];
      for (const m of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!/^[\d.%,\sfromto]+$/i.test(m[1].trim())) continue;
        const d = sanitizeDeclarations(m[2]);
        if (d) inner.push(m[1].trim() + '{' + d + '}');
      }
      if (inner.length) out.push(prelude + '{' + inner.join('') + '}');
      continue;
    }
    if (prelude[0] === '@') continue; // @import, @font-face, @media 등은 버림
    if (BAD_VALUE.test(prelude) || /[\\<]/.test(prelude)) continue;
    const sels = prelude.split(',').map((x) => x.trim());
    if (idSel && !sels.every((s) => s === idSel || s.startsWith(idSel + ' ') || s.startsWith(idSel + '.') || s.startsWith(idSel + ':') || s.startsWith(idSel + '>') || s.startsWith(idSel + '['))) continue;
    if (body.indexOf('{') >= 0) continue; // 중첩 규칙은 버림
    const d = sanitizeDeclarations(body);
    if (d) out.push(prelude + '{' + d + '}');
  }
  return out.join('\n');
}

function cleanTree(el, ctx, depth) {
  const name = el.name;
  if (depth > 200) return null;
  if (UNWRAP.has(name)) {
    const kids = [];
    for (const c of el.children) pushChild(kids, c, ctx, depth + 1);
    return { unwrap: kids };
  }
  if (!TAGS.has(name)) return null;
  const attrs = [];
  for (const a of el.attrs) {
    const k = a.name;
    const v = a.value;
    if (!ATTR_NAME.test(k) || /^on/i.test(k)) continue;
    if (k === 'xmlns') {
      if (v === 'http://www.w3.org/2000/svg') attrs.push([k, v]);
      continue;
    }
    if (k.indexOf(':') >= 0) continue; // xlink:href, xmlns:xlink 등
    if (k === 'href') continue;
    if (k === 'style') {
      const d = sanitizeDeclarations(v);
      if (d) attrs.push([k, d]);
      continue;
    }
    if (v.length > 20000) continue;
    if (BAD_VALUE.test(v) && !/^(d|points|transform)$/.test(k)) continue;
    if (/url\s*\(/i.test(v) && !safeUrlRefs(v)) continue;
    if (/javascript:|expression\s*\(/i.test(v)) continue;
    attrs.push([k, v]);
  }
  if (name === 'style') {
    let css = '';
    for (const c of el.children) css += c.type === 'text' ? decodeEntities(c.raw) : c.type === 'cdata' ? c.text : '';
    const svgId = ctx.rootId;
    const clean = sanitizeCss(css, svgId);
    return { name, attrs: attrs.filter(([k]) => k === 'type' || k === 'id'), children: clean ? [clean] : [] };
  }
  const kids = [];
  for (const c of el.children) pushChild(kids, c, ctx, depth + 1);
  return { name, attrs, children: kids };
}
function pushChild(kids, c, ctx, depth) {
  if (c.type === 'text') {
    const t = decodeEntities(c.raw);
    if (t) kids.push(t);
  } else if (c.type === 'cdata') {
    if (c.text) kids.push(c.text);
  } else if (c.type === 'el') {
    const r = cleanTree(c, ctx, depth);
    if (!r) return;
    if (r.unwrap) kids.push(...r.unwrap);
    else kids.push(r);
  }
}

// svg 문자열 -> 정화된 트리 { name, attrs:[[k,v]], children:[tree|string] }. 읽지 못하면 던진다.
export function sanitizeSvg(svgText) {
  let s = String(svgText ?? '');
  if (s.length > 8 * 1024 * 1024) throw new Error('svg too large');
  // mermaid 출력은 HTML 처럼 <br> 같은 빈 요소를 쓸 수 있다: XML 로 읽을 수 있게 맞춘다(허용 요소가 아니라 어차피 버려진다)
  s = s.replace(/<(br|hr|img|input|meta|link)\b([^>]*?)(?<!\/)>/gi, '<$1$2/>');
  const doc = parseXml(s);
  if (doc.root.name !== 'svg') throw new Error('not svg');
  const id = (doc.root.attrs.find((a) => a.name === 'id') || {}).value || '';
  const ctx = { rootId: /^[A-Za-z][\w-]*$/.test(id) ? id : '' };
  const t = cleanTree(doc.root, ctx, 0);
  if (!t || t.unwrap) throw new Error('bad svg');
  return t;
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// 시험용: 정화된 트리를 문자열로(화면에는 쓰지 않는다)
export function treeToString(t) {
  if (typeof t === 'string') return esc(t);
  return '<' + t.name + t.attrs.map(([k, v]) => ' ' + k + '="' + esc(v) + '"').join('') + '>' + t.children.map(treeToString).join('') + '</' + t.name + '>';
}

// 정화된 트리 -> DOM(createElementNS 만 사용)
export function treeToDom(t, doc = globalThis.document) {
  const NS = 'http://www.w3.org/2000/svg';
  const e = doc.createElementNS(NS, t.name);
  for (const [k, v] of t.attrs) e.setAttribute(k, v);
  for (const c of t.children) {
    if (typeof c === 'string') e.appendChild(doc.createTextNode(c));
    else e.appendChild(treeToDom(c, doc));
  }
  return e;
}
