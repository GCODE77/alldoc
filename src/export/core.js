// 23단계 내보내기 순수 논리(DOM 없음, Node 시험 가능): 파일 이름, CSV, SVG 안전 검사·정리, 작은 HTML 트리, HTML -> 마크다운, 내보내기용 HTML 문서.
// 들어오는 HTML 은 믿지 않는다: 트리를 만들기 전에 htmlsafe.stripHtml(스크립트·on*·위험 주소 제거)을 한 번 거치고, 마크다운 결과에는 HTML 이 남지 않는다.
import { allowlistHtml, escapeText } from '../md/mdsafe.js';
import { PREVIEW_CSP, stripHtml } from '../html/htmlsafe.js';

export { allowlistHtml, escapeText, stripHtml };

// ---------- 파일 이름 ----------
// 원래 이름의 확장자(.excalidraw.json 포함)와 "_edited_날짜" 꼬리를 떼고 새 확장자를 붙인다. 이름에 쓸 수 없는 글자는 _ 로 바꾼다.
export function exportName(name, ext, suffix = '') {
  let base = String(name || 'document').replace(/\.excalidraw\.json$/i, '').replace(/\.[A-Za-z0-9]{1,12}$/, '');
  base = base.replace(/_edited_\d{8}_\d{4}$/, '');
  base = base.replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, '_').trim();
  if (suffix) base += '_' + String(suffix).replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, '_').trim();
  if (!base || base === '.' || base === '..') base = 'document';
  if (base.length > 100) base = base.slice(0, 100);
  return base + '.' + String(ext).replace(/^\./, '');
}

// ---------- CSV ----------
// 엑셀에서 열 때 수식으로 실행되는 글(=, @, +, - 로 시작하는 문자열)은 앞에 ' 를 붙여 글자로 만든다(CSV 수식 주입 방지). 숫자(-5, +3.2)는 그대로 둔다.
const NUMLIKE = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
export function csvGuard(s) {
  if (s === '') return s;
  if (/^[=@\t\r]/.test(s)) return "'" + s;
  if (/^[+-]/.test(s) && !NUMLIKE.test(s.trim())) return "'" + s;
  return s;
}
const BOM = String.fromCharCode(0xfeff); // UTF-8 BOM(EF BB BF)으로 인코딩된다
function csvField(v) {
  let s = v === null || v === undefined ? '' : String(v);
  s = csvGuard(s);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
// rows: 2차원 배열. 줄바꿈은 CRLF(엑셀 기본), bom 이면 맨 앞에 UTF-8 BOM(EF BB BF)을 붙인다(엑셀이 한글을 깨뜨리지 않게).
export function toCsv(rows, { bom = true } = {}) {
  const body = rows.map((r) => r.map(csvField).join(',')).join('\r\n') + (rows.length ? '\r\n' : '');
  return bom ? BOM + body : body;
}
export function csvBytes(rows, opts) {
  return new TextEncoder().encode(toCsv(rows, opts));
}

// ---------- SVG ----------
// 뷰어가 이미 허용 목록(svgsafe, mermaidsafe)으로 만든 SVG 문자열을 내보내기 직전에 한 번 더 검사한다. 위험하면 던진다(조용히 고치지 않는다).
export class SvgUnsafeError extends Error {}
export function assertSvgSafe(svg) {
  const s = String(svg);
  if (/<\s*(script|foreignObject|iframe|object|embed|animate|set|use|a)\b/i.test(s)) throw new SvgUnsafeError('forbidden element');
  if (/<!\s*(ENTITY|DOCTYPE)|<\?(?!xml\b)/i.test(s)) throw new SvgUnsafeError('forbidden declaration');
  if (/\son[a-z]+\s*=/i.test(s)) throw new SvgUnsafeError('event attribute');
  if (/javascript:|vbscript:|expression\s*\(|@import/i.test(s)) throw new SvgUnsafeError('script url');
  for (const m of s.matchAll(/\s(?:xlink:)?href\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    const v = (m[2] ?? m[3] ?? '').trim();
    if (!(v.startsWith('#') || /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(v))) throw new SvgUnsafeError('external reference');
  }
  for (const m of s.matchAll(/url\(\s*(['"]?)([^)]*?)\1\s*\)/gi)) {
    if (!/^#[A-Za-z0-9_:.-]+$/.test(m[2].trim())) throw new SvgUnsafeError('external url()');
  }
  if (!/<svg[\s>]/i.test(s)) throw new SvgUnsafeError('not svg');
  return s;
}

function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : NaN;
}
// 루트 <svg> 의 너비·높이(숫자). width/height 가 숫자가 아니면(100% 등) viewBox 를 쓴다.
export function svgSize(svg) {
  const m = /<svg\b[^>]*>/i.exec(String(svg));
  if (!m) return { w: 0, h: 0 };
  const attr = (n) => { const r = new RegExp('\\s' + n + '\\s*=\\s*"([^"]*)"', 'i').exec(m[0]); return r ? r[1] : null; };
  const vb = (attr('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
  const w0 = attr('width');
  const h0 = attr('height');
  let w = w0 && !/%$/.test(w0) ? num(w0) : NaN;
  let h = h0 && !/%$/.test(h0) ? num(h0) : NaN;
  if (!(w > 0) || !(h > 0)) {
    if (hasVb) { w = vb[2]; h = vb[3]; } else { w = 0; h = 0; }
  }
  return { w, h, viewBox: hasVb ? vb : null };
}

// 안전 검사 + 독립 파일로 쓸 수 있게 정리: XML 선언, xmlns, 숫자 너비·높이, (선택) 흰 배경. 문자열 하나를 돌려준다.
export function finalizeSvg(svg, { background = '#ffffff' } = {}) {
  let s = assertSvgSafe(svg).replace(/^\s*<\?xml[^>]*\?>\s*/i, '');
  const size = svgSize(s);
  if (!(size.w > 0 && size.h > 0)) throw new SvgUnsafeError('no size');
  const w = Math.round(size.w * 100) / 100;
  const h = Math.round(size.h * 100) / 100;
  s = s.replace(/<svg\b([^>]*)>/i, (all, attrs) => {
    let a = attrs.replace(/\s(width|height)\s*=\s*"[^"]*"/gi, '');
    if (!/\sxmlns\s*=/.test(a)) a += ' xmlns="http://www.w3.org/2000/svg"';
    if (!/\sviewBox\s*=/.test(a)) a += ' viewBox="0 0 ' + w + ' ' + h + '"';
    const vb = (/\sviewBox\s*=\s*"([^"]*)"/.exec(a) || [])[1];
    const [vx, vy, vw, vh] = (vb || '').split(/[\s,]+/).map(Number);
    let rect = '';
    if (background && /^#[0-9a-f]{3,8}$/i.test(background)) rect = '<rect x="' + (vx || 0) + '" y="' + (vy || 0) + '" width="' + (vw || w) + '" height="' + (vh || h) + '" fill="' + background + '"/>';
    return '<svg' + a + ' width="' + w + '" height="' + h + '">' + rect;
  });
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + s;
}

// ---------- 작은 HTML 트리 ----------
// 노드: 문자열(글) 또는 { tag, attrs, children }. 문서 HTML 은 stripHtml 을 거친 뒤에 읽는다.
const VOID = new Set(['br', 'hr', 'img', 'meta', 'link', 'input', 'col', 'wbr', 'source', 'area', 'base']);
const RAW = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'noscript', 'template']);
const DROP = new Set(['script', 'style', 'head', 'title', 'noscript', 'template', 'iframe', 'object', 'embed', 'svg', 'math', 'canvas', 'select', 'textarea', 'button', 'form', 'input']);
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', copy: '©', reg: '®', middot: '·', bull: '•', times: '×', laquo: '«', raquo: '»' };
export function decodeEntities(s) {
  return String(s).replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]*));/gi, (m, hx, dc, nm) => {
    if (hx || dc) {
      const cp = hx ? parseInt(hx, 16) : parseInt(dc, 10);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '';
    }
    const v = NAMED[nm.toLowerCase()];
    return v === undefined ? m : v;
  });
}
const ATTR_RE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
function parseAttrs(str) {
  const attrs = {};
  let m;
  ATTR_RE.lastIndex = 0;
  while ((m = ATTR_RE.exec(str))) attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  return attrs;
}
const CLOSES = {
  li: ['li'], p: ['p'], td: ['td', 'th'], th: ['td', 'th'], tr: ['tr', 'td', 'th'], dd: ['dd', 'dt'], dt: ['dd', 'dt'], tbody: ['tbody', 'thead', 'tfoot', 'tr', 'td', 'th'], thead: ['tbody', 'thead', 'tfoot', 'tr', 'td', 'th'], tfoot: ['tbody', 'thead', 'tfoot', 'tr', 'td', 'th'],
};
const BLOCK_STARTS_P = new Set(['p', 'div', 'ul', 'ol', 'table', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote', 'hr']);
const MAX_NODES = 400000;
const MAX_DEPTH = 100;

// html 문자열 -> 노드 목록. 이미 정리된(stripHtml) 문자열이어야 하지만, 아니어도 script/style/on* 은 트리에 담지 않는다(속성은 필요한 것만 남긴다).
export function htmlToTree(html) {
  const s = String(html);
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  let count = 0;
  const top = () => stack[stack.length - 1];
  const addText = (txt) => { if (txt) { top().children.push(txt); count++; } };
  const popTo = (tag) => {
    for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; return true; }
    return false;
  };
  let i = 0;
  let dropDepth = 0; // DROP 요소 안에서는 글도 버린다
  const dropStack = [];
  while (i < s.length && count < MAX_NODES) {
    const lt = s.indexOf('<', i);
    if (lt < 0) { if (!dropDepth) addText(decodeEntities(s.slice(i))); break; }
    if (lt > i && !dropDepth) addText(decodeEntities(s.slice(i, lt)));
    if (s.startsWith('<!--', lt)) { const e = s.indexOf('-->', lt + 4); i = e < 0 ? s.length : e + 3; continue; }
    const nx = s[lt + 1];
    if (nx === '!' || nx === '?') { const e = s.indexOf('>', lt); i = e < 0 ? s.length : e + 1; continue; }
    if (nx === '/') {
      const e = s.indexOf('>', lt);
      const name = (/^<\/\s*([a-zA-Z][^\s>/]*)/.exec(s.slice(lt, e < 0 ? s.length : e + 1)) || [])[1];
      i = e < 0 ? s.length : e + 1;
      if (!name) continue;
      const tag = name.toLowerCase();
      if (dropStack.length && dropStack[dropStack.length - 1] === tag) { dropStack.pop(); dropDepth--; continue; }
      if (!dropDepth) popTo(tag);
      continue;
    }
    if (!/[a-zA-Z]/.test(nx || '')) { if (!dropDepth) addText('<'); i = lt + 1; continue; }
    // 시작 태그(따옴표 안의 > 는 건너뛴다)
    let j = lt + 1;
    let q = '';
    while (j < s.length) {
      const ch = s[j];
      if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '>') break;
      j++;
    }
    if (j >= s.length) { if (!dropDepth) addText('<'); i = lt + 1; continue; }
    const inner = s.slice(lt + 1, j);
    i = j + 1;
    const nm = /^([a-zA-Z][^\s/>]*)/.exec(inner)[1];
    const tag = nm.toLowerCase();
    const selfClose = /\/\s*$/.test(inner);
    if (RAW.has(tag) && !selfClose) {
      const re = new RegExp('</' + tag + '[\\s/>]', 'ig');
      re.lastIndex = i;
      const m = re.exec(s);
      if (!m) { i = s.length; } else { const e = s.indexOf('>', m.index); i = e < 0 ? s.length : e + 1; }
      continue; // 스크립트, 스타일, 제목 등의 안쪽은 담지 않는다
    }
    if (DROP.has(tag)) {
      if (!VOID.has(tag) && !selfClose) { dropStack.push(tag); dropDepth++; }
      continue;
    }
    if (dropDepth) continue;
    // 암시적 닫힘
    if (CLOSES[tag]) {
      for (let k = stack.length - 1; k > 0; k--) {
        const st = stack[k].tag;
        if (CLOSES[tag].includes(st)) { stack.length = k; break; }
        if (['ul', 'ol', 'table', 'div', 'blockquote', 'body'].includes(st) && !(tag === 'tr' && ['tbody', 'thead', 'tfoot'].includes(st))) break;
      }
    }
    if (BLOCK_STARTS_P.has(tag) && top().tag === 'p') stack.pop();
    if (stack.length > MAX_DEPTH) continue;
    const attrs = parseAttrs(inner.slice(nm.length));
    const node = { tag, attrs: keepAttrs(tag, attrs), children: [] };
    top().children.push(node);
    count++;
    if (!VOID.has(tag) && !selfClose) stack.push(node);
  }
  return root.children;
}
// 트리에 남기는 속성: 링크 주소(http, https, mailto)와 그림(data:image)·대체 글, 표 칸 병합, 정렬 번호만.
const SAFE_HREF = /^(https?:|mailto:)/i;
const SAFE_IMG = /^data:image\/(png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i;
function keepAttrs(tag, a) {
  const o = {};
  if (tag === 'a' && a.href && SAFE_HREF.test(a.href.trim())) o.href = a.href.trim();
  if (tag === 'img') {
    if (a.src && SAFE_IMG.test(a.src.trim())) o.src = a.src.trim();
    if (a.alt) o.alt = a.alt.slice(0, 200);
  }
  if ((tag === 'td' || tag === 'th') && a.colspan && /^\d{1,3}$/.test(a.colspan)) o.colspan = a.colspan;
  if (tag === 'ol' && a.start && /^\d{1,6}$/.test(a.start)) o.start = a.start;
  return o;
}

// <body> 가 있으면 그 안만, 없으면 전체를 돌려준다
export function bodyNodes(nodes) {
  const find = (list) => {
    for (const n of list) {
      if (typeof n === 'string') continue;
      if (n.tag === 'body') return n.children;
      const r = find(n.children);
      if (r) return r;
    }
    return null;
  };
  return find(nodes) || nodes;
}

export function textOf(node) {
  if (typeof node === 'string') return node;
  if (node.tag === 'br') return '\n';
  return node.children.map(textOf).join('');
}

// ---------- 트리 -> 마크다운 ----------
const INLINE_ESC = /([\\`*_[\]<>|~])/g;
function escInline(s) {
  return s.replace(INLINE_ESC, '\\$1');
}
function escLineStart(s) {
  return s.replace(/^(\s*)([#>+-]|\d+[.)])(\s)/, (m, sp, mk, w) => sp + '\\' + mk + w);
}
const collapse = (s) => s.replace(/[ \t\r\n\f\v]+/g, ' ');

function inlineMd(nodes) {
  let out = '';
  for (const n of nodes) {
    if (typeof n === 'string') { out += escInline(collapse(n)); continue; }
    const kids = () => inlineMd(n.children);
    switch (n.tag) {
      case 'br': out += '  \n'; break;
      case 'strong': case 'b': { const k = kids().trim(); if (k) out += '**' + k + '**'; break; }
      case 'em': case 'i': { const k = kids().trim(); if (k) out += '*' + k + '*'; break; }
      case 's': case 'del': case 'strike': { const k = kids().trim(); if (k) out += '~~' + k + '~~'; break; }
      case 'code': case 'kbd': case 'samp': { const k = textOf(n).replace(/\s+/g, ' ').trim(); if (k) out += '`' + k.replace(/`/g, "'") + '`'; break; }
      case 'a': {
        const k = kids().trim();
        if (n.attrs.href && k) out += '[' + k + '](' + n.attrs.href.replace(/[()\s]/g, (c) => encodeURIComponent(c)) + ')';
        else out += k;
        break;
      }
      case 'img': {
        if (n.attrs.src && n.attrs.src.length < 1_500_000) out += '![' + escInline(n.attrs.alt || '') + '](' + n.attrs.src.replace(/\s/g, '') + ')';
        break;
      }
      case 'ul': case 'ol': case 'table': case 'pre': case 'blockquote': case 'p': case 'div': case 'li': case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
        out += ' ' + kids() + ' '; break; // 줄 안에 들어온 블록은 글만
      default: out += kids();
    }
  }
  return out;
}
const cleanInline = (s) => s.replace(/ {2,}(?!\n)/g, ' ').replace(/[ \t]+\n/g, (m) => (/ {2}\n/.test(m) ? '  \n' : '\n')).replace(/^ +| +$/gm, (m, off, str) => m).trim();

function tableMd(node) {
  const rows = [];
  const walk = (n) => {
    for (const c of n.children) {
      if (typeof c === 'string') continue;
      if (c.tag === 'tr') rows.push(c.children.filter((x) => typeof x !== 'string' && (x.tag === 'td' || x.tag === 'th')));
      else if (['thead', 'tbody', 'tfoot'].includes(c.tag)) walk(c);
    }
  };
  walk(node);
  if (!rows.length) return '';
  const cols = Math.max(1, ...rows.map((r) => r.reduce((a, c) => a + Math.max(1, Number(c.attrs.colspan) || 1), 0)));
  const lines = rows.map((r) => {
    const cells = [];
    for (const c of r) {
      const txt = cleanInline(inlineMd(c.children)).replace(/\s*\n\s*/g, ' ').trim(); // '|' 는 inlineMd 가 이미 \| 로 바꿨다
      cells.push(txt);
      for (let k = 1; k < (Number(c.attrs.colspan) || 1); k++) cells.push('');
    }
    while (cells.length < cols) cells.push('');
    return '| ' + cells.slice(0, cols).join(' | ') + ' |';
  });
  const sep = '| ' + new Array(cols).fill('---').join(' | ') + ' |';
  return [lines[0], sep, ...lines.slice(1)].join('\n');
}

function listMd(node, depth) {
  const ordered = node.tag === 'ol';
  let n = Number(node.attrs.start) || 1;
  const out = [];
  for (const li of node.children) {
    if (typeof li === 'string' || li.tag !== 'li') continue;
    const marker = ordered ? n++ + '. ' : '- ';
    const pad = ' '.repeat(marker.length);
    const inlineParts = [];
    const blocks = [];
    for (const c of li.children) {
      if (typeof c !== 'string' && (c.tag === 'ul' || c.tag === 'ol')) blocks.push(listMd(c, depth + 1));
      else if (typeof c !== 'string' && (c.tag === 'p' || c.tag === 'div')) inlineParts.push(inlineMd(c.children) + ' ');
      else inlineParts.push(typeof c === 'string' ? escInline(collapse(c)) : inlineMd([c]));
    }
    const head = cleanInline(inlineParts.join('')).replace(/\n\s*/g, ' ').trim();
    let item = marker + (head ? escLineStart(head) : '');
    for (const b of blocks) item += '\n' + b.split('\n').map((l) => (l ? pad + l : l)).join('\n');
    out.push(item);
  }
  return out.join('\n');
}

function blocksMd(nodes) {
  const out = [];
  let run = []; // 이어진 줄 안 요소
  const flush = () => {
    if (!run.length) return;
    const t = cleanInline(inlineMd(run));
    run = [];
    if (t) out.push(escLineStart(t));
  };
  for (const n of nodes) {
    if (typeof n === 'string') { run.push(n); continue; }
    switch (n.tag) {
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
        flush();
        const t = cleanInline(inlineMd(n.children)).replace(/\s*\n\s*/g, ' ');
        if (t) out.push('#'.repeat(Number(n.tag[1])) + ' ' + t);
        break;
      }
      case 'p': { flush(); const t = cleanInline(inlineMd(n.children)); if (t) out.push(escLineStart(t)); break; }
      case 'ul': case 'ol': flush(); { const t = listMd(n, 0); if (t) out.push(t); } break;
      case 'blockquote': {
        flush();
        const inner = blocksMd(n.children);
        if (inner) out.push(inner.split('\n').map((l) => '> ' + l).join('\n'));
        break;
      }
      case 'pre': {
        flush();
        const code = textOf(n).replace(/\r\n?/g, '\n').replace(/\n+$/, '');
        const fence = code.includes('```') ? '~~~' : '```';
        out.push(fence + '\n' + code + '\n' + fence);
        break;
      }
      case 'hr': flush(); out.push('---'); break;
      case 'table': { flush(); const t = tableMd(n); if (t) out.push(t); break; }
      case 'div': case 'section': case 'article': case 'main': case 'header': case 'footer': case 'body': case 'html': case 'figure': case 'nav': case 'aside': case 'center': case 'dl': case 'dd': case 'dt': case 'li': case 'thead': case 'tbody': case 'tr': case 'td': case 'th': {
        flush();
        const hasBlock = n.children.some((c) => typeof c !== 'string' && /^(h[1-6]|p|ul|ol|pre|blockquote|table|hr|div|section|article|li|dl)$/.test(c.tag));
        if (hasBlock) { const t = blocksMd(n.children); if (t) out.push(t); } else { const t = cleanInline(inlineMd(n.children)); if (t) out.push(escLineStart(t)); }
        break;
      }
      default: run.push(n);
    }
  }
  flush();
  return out.join('\n\n');
}

export function treeToMd(nodes) {
  return blocksMd(nodes).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
// 안전하지 않을 수 있는 HTML 문자열 -> 마크다운 글(HTML 은 남지 않는다)
export function htmlToMd(html) {
  return treeToMd(bodyNodes(htmlToTree(stripHtml(html))));
}
// 이미 허용 목록을 거친 HTML(docx 변환 결과 등) -> 마크다운
export function safeHtmlToMd(html) {
  return treeToMd(bodyNodes(htmlToTree(html)));
}

// ---------- 내보내기용 HTML 문서 ----------
const DOC_CSS = 'body{font-family:"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif;line-height:1.7;max-width:50em;margin:2rem auto;padding:0 1rem;color:#1a202c}' +
  'pre{background:#f4f5f7;padding:.8em;overflow:auto;border-radius:6px}code{background:#f4f5f7;padding:.1em .3em;border-radius:4px}pre code{background:none;padding:0}' +
  'table{border-collapse:collapse}th,td{border:1px solid #cbd5e0;padding:.3em .6em}blockquote{border-left:4px solid #cbd5e0;margin-left:0;padding-left:1em;color:#4a5568}img{max-width:100%}';
// bodyHtml 은 반드시 허용 목록(allowlistHtml, renderMarkdown)을 거친 문자열이어야 한다. 문서에는 스크립트를 막는 CSP 메타를 넣는다.
export function buildHtmlDocument({ title, bodyHtml, lang = 'ko' }) {
  const safeLang = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(lang) ? lang : 'ko';
  return '<!doctype html>\n<html lang="' + safeLang + '">\n<head>\n<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="' + PREVIEW_CSP + '">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + escapeText(title || '') + '</title>\n<style>' + DOC_CSS + '</style>\n</head>\n<body>\n' + bodyHtml + '\n</body>\n</html>\n';
}
