// SVG 를 안전하게 만드는 공통 도구. 문서 안의 글·색·링크는 모두 신뢰하지 않는다.
// 규칙: 문자열 조립과 innerHTML 을 쓰지 않고, createElementNS + setAttribute + textContent 만 쓴다.
export const SVG_NS = 'http://www.w3.org/2000/svg';

// 허용하는 SVG 요소(이 밖의 태그는 만들지 않는다: script, foreignObject, image, use, style, a 등)
const TAGS = new Set(['svg', 'g', 'defs', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan', 'title', 'desc', 'marker']);

// 허용하는 속성(on* 과 href 계열, style 은 허용하지 않는다)
const ATTRS = new Set([
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'd', 'points', 'transform', 'viewBox', 'preserveAspectRatio',
  'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'fill-opacity', 'stroke-opacity', 'opacity',
  'font-size', 'font-family', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline', 'text-decoration',
  'id', 'class', 'role', 'aria-label', 'tabindex', 'data-id', 'data-kind', 'data-handle', 'data-extra', 'paint-order', 'marker-end', 'marker-start', 'markerWidth', 'markerHeight', 'refX', 'refY', 'orient', 'markerUnits',
  'xmlns', 'pointer-events', 'vector-effect', 'fill-rule', 'clip-rule',
]);
const COLOR_ATTRS = new Set(['fill', 'stroke']);

const NAMED = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent none currentcolor').split(' '));

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const NUM = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)`;
const RGB = new RegExp(String.raw`^rgba?\(\s*` + NUM + String.raw`%?\s*(?:,\s*|\s+)` + NUM + String.raw`%?\s*(?:,\s*|\s+)` + NUM + String.raw`%?\s*(?:(?:,|/)\s*` + NUM + String.raw`%?\s*)?\)$`, 'i');

// 안전한 색이면 그 문자열(앞뒤 공백 제거)을, 아니면 fallback 을 돌려준다. url(, var(, expression, 따옴표, 세미콜론 등은 모두 거부.
export function safeColor(value, fallback = 'none') {
  if (typeof value !== 'string') return fallback;
  const v = value.trim();
  if (!v || v.length > 64) return fallback;
  if (HEX.test(v)) return v;
  if (RGB.test(v)) return v;
  if (NAMED.has(v.toLowerCase())) return v;
  return fallback;
}

// 화면에 글로 넣을 문자열: 문자열이 아니면 빈 문자열, 제어문자(탭·줄바꿈 제외)와 양방향 제어 문자를 제거, 길이 제한.
export function safeText(value, maxLen = 5000) {
  if (value == null) return '';
  let s = typeof value === 'string' ? value : String(value);
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '');
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

// 유한한 숫자만 받는다(아니면 fallback)
export function safeNum(value, fallback = 0) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*$/i.test(value) ? parseFloat(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

// 링크는 http, https, mailto 만 허용한다(그 밖에는 null)
export function safeLink(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  return /^(?:https?:\/\/|mailto:)[^\s<>"'`]*$/i.test(v) ? v : null;
}

// 요소 만들기: 허용 태그와 허용 속성만. 허용하지 않는 태그는 던지고, 허용하지 않는 속성은 조용히 버린다.
// attrs 의 fill/stroke 값은 safeColor 를 거친다. text 는 textContent 로만 넣는다.
export function svgEl(tag, attrs = {}, text, doc = globalThis.document) {
  if (!TAGS.has(tag)) throw new Error('허용하지 않는 SVG 요소: ' + tag);
  const e = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) setSvgAttr(e, k, v);
  if (text != null) e.textContent = safeText(text);
  return e;
}

export function setSvgAttr(e, name, value) {
  if (!ATTRS.has(name) || /^on/i.test(name) || value == null) return false;
  let v = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : null) : safeText(value, 4000);
  if (v == null) return false;
  if (COLOR_ATTRS.has(name)) v = safeColor(v, 'none');
  else if (/url\s*\(|javascript:|data:|expression\s*\(/i.test(v) && !(name === 'marker-end' || name === 'marker-start')) return false;
  else if ((name === 'marker-end' || name === 'marker-start') && !/^url\(#[A-Za-z0-9_-]+\)$/.test(v)) return false;
  e.setAttribute(name, v);
  return true;
}

// 그림(image) 요소: 일반 svgEl 로는 만들 수 없다. 오직 이 함수만, data:image/(png|jpeg|webp|gif);base64 한 가지 형태일 때만 만든다
// (외부 URL, svg, 그 밖의 data: 는 null). 크기와 위치 속성은 숫자만 받는다.
const IMG_DATA = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
export const MAX_IMAGE_DATA = 8 * 1024 * 1024;
export function safeImageData(value) {
  return typeof value === 'string' && value.length <= MAX_IMAGE_DATA && IMG_DATA.test(value) ? value : null;
}
export function svgImage(dataUrl, { x = 0, y = 0, width = 0, height = 0 } = {}, doc = globalThis.document) {
  const href = safeImageData(dataUrl);
  if (!href) return null;
  const e = doc.createElementNS(SVG_NS, 'image');
  e.setAttribute('x', String(safeNum(x)));
  e.setAttribute('y', String(safeNum(y)));
  e.setAttribute('width', String(safeNum(width)));
  e.setAttribute('height', String(safeNum(height)));
  e.setAttribute('preserveAspectRatio', 'none');
  e.setAttribute('href', href);
  return e;
}
