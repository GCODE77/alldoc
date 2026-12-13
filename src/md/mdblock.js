// 마크다운 블록 단위 보이는 대로 편집(29단계, 자체 설계). DOM 이 없어 Node 시험에서 그대로 쓴다.
// 미리보기에서 문단, 제목, 목록 항목, 인용 안의 문단 하나를 고치면, 그 블록의 "인라인 글"만 마크다운으로 되돌려 원본의 그 범위만 바꾼다.
//   되돌리는 인라인 서식은 굵게, 기울임, 취소선, 글 속 코드, 링크(제목 포함), 줄바꿈, 그림(미리보기에 보이는 data: 그림, 제목 포함)이다.
//   링크와 그림의 제목은 미리보기 HTML 에 없으므로 원본 토큰에서 기억해 두었다가(b.links, b.imgs) 같은 주소의 항목에 다시 붙인다(31단계).
//   표, 코드 블록, 미리보기에 글자로만 보이는 그림 등 되돌릴 수 없는 블록은 편집 가능으로 치지 않는다(원본 편집으로 연다).
//   바꾼 결과를 다시 변환해서 (1) 블록 구조가 같고 (2) 다른 모든 블록의 변환 결과가 그대로이고 (3) 이 블록이 사용자가 고친 모양과 같을 때만 반영한다. 아니면 거절한다.
//   고치지 않은 블록과, 고쳤어도 변환 결과가 같은 블록은 원본 글이 한 글자도 바뀌지 않는다.
import { createMd } from './mdsafe.js';

let mdInst = null;
const getMd = () => mdInst || (mdInst = createMd());

const INLINE_OK = new Set(['text', 'text_special', 'strong_open', 'strong_close', 'em_open', 'em_close', 's_open', 's_close', 'code_inline', 'link_open', 'link_close', 'softbreak', 'hardbreak', 'image']);
const SAFE_HREF = /^(https?:|mailto:)/i;
// 미리보기가 실제 그림으로 보여 주는 주소(mdsafe.js 의 SAFE_IMG 와 같되, 되돌리기 쉽게 공백 없는 것만)
const SAFE_IMG_SRC = /^data:image\/(png|jpe?g|gif|bmp|webp);base64,[a-z0-9+/=]+$/i;

// ---------------------------------------------------------------- 인라인 트리
// 노드: { t:'text', s } | { t:'br' } | { t:'code', s } | { t:'el', tag:'strong'|'em'|'s'|'a', href?, kids:[] } | { t:'el', tag:<그 밖>, kids } (그 밖은 되돌릴 수 없음)
const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decodeEnt = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENT[m]);
const TAG_ALIAS = { b: 'strong', i: 'em', del: 's', strike: 's' };

// markdown-it 이 만든 인라인 HTML(허용 목록 태그만)을 트리로
export function htmlToTree(html) {
  const root = { t: 'el', tag: 'root', kids: [] };
  const stack = [root];
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z_:][-\w:.]*(?:="[^"]*")?)*)\s*(\/?)>|([^<]+|<)/g;
  let m;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined) { top.kids.push({ t: 'text', s: decodeEnt(m[5]) }); continue; }
    let tag = m[2].toLowerCase();
    tag = TAG_ALIAS[tag] || tag;
    if (m[1]) { if (stack.length > 1 && top.tag === tag) stack.pop(); continue; }
    if (tag === 'br') { top.kids.push({ t: 'br' }); continue; }
    if (tag === 'img') {
      const at = (n) => { const r = new RegExp('\\s' + n + '="([^"]*)"').exec(m[3] || ''); return r ? decodeEnt(r[1]) : ''; };
      top.kids.push({ t: 'img', src: at('src'), alt: at('alt') });
      continue;
    }
    const node = { t: 'el', tag, kids: [] };
    if (tag === 'a') {
      const href = /\shref="([^"]*)"/.exec(m[3] || '');
      node.href = href ? decodeEnt(href[1]) : '';
    }
    top.kids.push(node);
    if (!m[4] && tag !== 'img') stack.push(node);
  }
  return finishCode(root);
}
// code 요소(임시로 el 로 쌓은 것)를 { t:'code', s } 로 바꾼다
function finishCode(n) {
  n.kids = n.kids.map((k) => {
    if (k.t === 'el' && k.tag === 'code') return { t: 'code', s: k.kids.map(textOfNode).join('') };
    if (k.t === 'el') return finishCode(k);
    return k;
  });
  return n;
}
function textOfNode(n) {
  if (n.t === 'text' || n.t === 'code') return n.s;
  if (n.t === 'br') return '\n';
  return (n.kids || []).map(textOfNode).join('');
}

// 비교용 정규형: 이웃한 글 합치기, 같은 서식 이웃 합치기, 빈 서식 지우기, 줄바꿈 뒤 \n 하나 지우기. 문자열로 돌려준다.
const KNOWN = new Set(['strong', 'em', 's', 'a']);
function normKids(kids) {
  const out = [];
  for (const k of kids) {
    if (k.t === 'text') {
      let s = k.s;
      const prev = out[out.length - 1];
      if (prev && prev.t === 'br' && s.startsWith('\n')) s = s.slice(1);
      if (!s) continue;
      if (prev && prev.t === 'text') prev.s += s;
      else out.push({ t: 'text', s });
    } else if (k.t === 'el') {
      const nk = normKids(k.kids);
      if (!nk.length && KNOWN.has(k.tag)) continue; // 모르는 태그는 빈 것도 남겨 두어 되돌릴 수 없음으로 걸린다
      const prev = out[out.length - 1];
      if (prev && prev.t === 'el' && prev.tag === k.tag && k.tag !== 'a' && prev.tag !== 'root') prev.kids = normKids([...prev.kids, ...nk]);
      else out.push({ ...k, kids: nk });
    } else if (k.t === 'code') {
      if (k.s) out.push({ t: 'code', s: k.s });
    } else out.push(k);
  }
  return out;
}
const ser = (n) => (n.t === 'text' ? 'T' + JSON.stringify(n.s) : n.t === 'br' ? '<br>' : n.t === 'img' ? 'I' + JSON.stringify([n.src, n.alt]) : n.t === 'code' ? 'C' + JSON.stringify(n.s) : '<' + n.tag + (n.href != null ? ' ' + JSON.stringify(n.href) : '') + '>' + n.kids.map(ser).join('') + '</' + n.tag + '>');
export function canonical(tree) {
  const kids = Array.isArray(tree) ? tree : tree.kids;
  return normKids(kids).map(ser).join('');
}

// ---------------------------------------------------------------- 트리 -> 마크다운
const escText = (s) => {
  let r = s.replace(/[\\`*_[\]<>~]/g, '\\$&').replace(/&(?=#?\w+;)/g, '\\&');
  r = r.replace(/[ \t]+\n/g, '\n');
  r = r.replace(/^([ \t]*)(?:(#{1,6}|\+|-|=|>)(?=[ \t]|$)|(\d{1,9})([.)])(?=[ \t]|$))/gm, (m, sp, tk, dg, pc) => (dg ? sp + dg + '\\' + pc : sp + '\\' + tk));
  r = r.replace(/^([ \t]*)([-=])(?=[-=]*[ \t]*$)/gm, '$1\\$2');
  return r;
};
const wrap = (d, inner) => {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
  return m[2] === '' ? m[1] + m[3] : m[1] + d + m[2] + d + m[3];
};
function codeMd(s) {
  const runs = s.match(/`+/g) || [];
  const n = runs.length ? Math.max(...runs.map((x) => x.length)) + 1 : 1;
  const fence = '`'.repeat(n);
  const pad = /^`|`$/.test(s) || (/^ .* $/.test(s) && s.trim()) ? ' ' : '';
  return fence + pad + s + pad + fence;
}
// 되돌릴 수 없는 노드가 있으면 null
function kidsMd(kids) {
  let out = '';
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i];
    if (k.t === 'text') out += escText(k.s);
    else if (k.t === 'br') {
      if (i === kids.length - 1) continue;
      out += '\\\n';
    } else if (k.t === 'code') {
      if (/\n/.test(k.s)) return null;
      out += codeMd(k.s);
    } else if (k.t === 'el') {
      const inner = kidsMd(k.kids);
      if (inner === null) return null;
      if (k.tag === 'strong') out += wrap('**', inner);
      else if (k.tag === 'em') out += wrap('*', inner);
      else if (k.tag === 's') out += wrap('~~', inner);
      else if (k.tag === 'a') {
        const href = String(k.href || '');
        if (!SAFE_HREF.test(href) || /[\u0000-\u001f<>]/.test(href)) return null;
        out += '[' + inner + '](' + href.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29') + titleMd(k.title) + ')';
      } else return null;
    } else if (k.t === 'img') {
      const src = String(k.src || '');
      if (!SAFE_IMG_SRC.test(src)) return null;
      if (/[\u0000-\u001f]/.test(k.alt || '')) return null;
      out += '![' + escText(String(k.alt || '')).replace(/\n/g, ' ') + '](' + src + titleMd(k.title) + ')';
    } else return null;
  }
  return out;
}
const titleMd = (s) => (s ? ' "' + String(s).replace(/[\\"]/g, '\\$&') + '"' : '');
export function treeToMarkdown(tree, kind = 'p') {
  const kids = normKids(Array.isArray(tree) ? tree : tree.kids);
  let md = kidsMd(kids);
  if (md === null) return null;
  md = md.replace(/^\s+/, '').replace(/\s+$/, '');
  if (kind === 'h') {
    if (/\n/.test(md)) return null;
    md = md.replace(/(^|\s)(#+)$/, '$1\\$2');
  }
  return md;
}

// ---------------------------------------------------------------- 블록 목록
// 반환: { ok, sig, blocks:[{ index, kind('p'|'h'|'li'|'quote'|'table'), editable, reason, srcFrom, from, to, n, pre[], canon }], inlineCount }
export function parseBlocks(text) {
  const src = String(text);
  if (/[\r\u0000]/.test(src)) return { ok: false, sig: '', blocks: [], inlineCount: 0 };
  const md = getMd();
  let tokens;
  try {
    tokens = md.parse(src, {});
  } catch {
    return { ok: false, sig: '', blocks: [], inlineCount: 0 };
  }
  const lines = src.split('\n');
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
  const stack = [];
  const blocks = [];
  for (const tok of tokens) {
    if (tok.nesting === 1) stack.push(tok.type);
    else if (tok.nesting === -1) stack.pop();
    if (tok.type !== 'inline') continue;
    const inTable = stack.includes('table_open');
    const top = stack[stack.length - 1];
    const kind = inTable ? 'table' : top === 'heading_open' ? 'h' : top === 'paragraph_open' ? (stack.includes('blockquote_open') ? 'quote' : stack.includes('list_item_open') ? 'li' : 'p') : 'other';
    const b = { index: blocks.length, kind, editable: false, reason: '', srcFrom: tok.map ? starts[tok.map[0]] || 0 : 0, from: 0, to: 0, n: 0, pre: [], canon: '', links: [], imgs: [] };
    for (const c of tok.children || []) {
      if (c.type === 'link_open') b.links.push({ href: String(c.attrGet('href') || ''), title: c.attrGet('title') || '' });
      else if (c.type === 'image') b.imgs.push({ src: String(c.attrGet('src') || '').trim(), title: c.attrGet('title') || '' });
    }
    let html = '';
    try {
      html = md.renderer.renderInline(tok.children || [], md.options, {});
    } catch {
      html = '';
    }
    b.canon = canonical(htmlToTree(html));
    blocks.push(b);
    if (kind === 'table' || kind === 'other') { b.reason = 'kind'; continue; }
    const ch = tok.children || [];
    if (ch.some((c) => !INLINE_OK.has(c.type))) { b.reason = 'inline'; continue; }
    if (ch.some((c) => c.type === 'link_open' && !SAFE_HREF.test(String(c.attrGet('href') || '').trim()))) { b.reason = 'link'; continue; }
    if (ch.some((c) => c.type === 'image' && !SAFE_IMG_SRC.test(String(c.attrGet('src') || '').trim()))) { b.reason = 'img'; continue; }
    if (!tok.map) { b.reason = 'map'; continue; }
    // 인라인 글이 원본 어디에 있는지 찾는다(블록 표지와 들여쓰기는 앞쪽 prefix 로 남긴다)
    const a = tok.map[0];
    const cl = tok.content.split('\n');
    let okLoc = true;
    const pre = [];
    for (let i = 0; i < cl.length && okLoc; i++) {
      const L = lines[a + i];
      if (L === undefined) { okLoc = false; break; }
      const at = L.lastIndexOf(cl[i]);
      if (at < 0) { okLoc = false; break; }
      const tail = L.slice(at + cl[i].length);
      if (i < cl.length - 1 ? tail !== '' : !(/^\s*$/.test(tail) || (kind === 'h' && /^[ \t]*#*[ \t]*$/.test(tail)))) { okLoc = false; break; }
      pre.push(L.slice(0, at));
    }
    if (!okLoc || !cl[0] && cl.length === 1) { b.reason = 'loc'; continue; }
    b.n = cl.length;
    b.pre = pre;
    b.from = starts[a] + pre[0].length;
    b.to = starts[a + cl.length - 1] + pre[cl.length - 1].length + cl[cl.length - 1].length;
    if (src.slice(b.from, b.to) !== tok.content && cl.length === 1) { b.reason = 'loc'; continue; }
    b.editable = true;
  }
  return { ok: true, sig: tokens.map((x) => x.type).join('|'), blocks, inlineCount: blocks.length };
}

// ---------------------------------------------------------------- 블록 하나 고치기
// text: 원본 글, index: 인라인 블록 번호, tree: 사용자가 고친 인라인 트리.
// 반환: { ok:true, changed:false } | { ok:true, changed:true, text, from, to, insert } | { ok:false, reason }
export function blockEdit(text, index, tree) {
  const cur = parseBlocks(text);
  const b = cur.ok ? cur.blocks[index] : null;
  if (!b) return { ok: false, reason: 'missing' };
  if (!b.editable) return { ok: false, reason: 'not-editable:' + b.reason };
  const want = canonical(tree);
  if (want === b.canon) return { ok: true, changed: false };
  const keep = attachTitles(tree, b);
  const mdIn = treeToMarkdown(tree, b.kind);
  if (mdIn === null) return { ok: false, reason: 'unsupported' };
  if (!mdIn.trim()) return { ok: false, reason: 'empty' };
  const nl = mdIn.split('\n');
  const prefixed = b.pre.slice(1).some((p) => p !== '');
  if (nl.length !== b.n && prefixed) return { ok: false, reason: 'lines' };
  const insert = nl.map((l, i) => (i === 0 ? l : (b.pre[i] === undefined ? '' : b.pre[i]) + l)).join('\n');
  const next = text.slice(0, b.from) + insert + text.slice(b.to);
  const after = parseBlocks(next);
  if (!after.ok || after.sig !== cur.sig || after.blocks.length !== cur.blocks.length) return { ok: false, reason: 'structure' };
  for (let i = 0; i < cur.blocks.length; i++) {
    if (after.blocks[i].kind !== cur.blocks[i].kind) return { ok: false, reason: 'structure' };
    if (i === index ? after.blocks[i].canon !== want : after.blocks[i].canon !== cur.blocks[i].canon) return { ok: false, reason: i === index ? 'mismatch' : 'neighbor' };
  }
  const titles = (x) => JSON.stringify([x.links.map((l) => l.title), x.imgs.map((g) => g.title)]);
  if (titles(after.blocks[index]) !== JSON.stringify(keep)) return { ok: false, reason: 'title' };
  return { ok: true, changed: true, text: next, from: b.from, to: b.to, insert };
}

// 미리보기에서 사라진 제목을 같은 주소의 원래 항목(앞에서부터 차례로)에서 찾아 트리에 붙인다. 붙인 제목 목록을 돌려준다.
function attachTitles(tree, b) {
  const lt = [], it = [];
  let li = 0, ii = 0;
  const walk = (kids) => {
    for (const k of kids || []) {
      if (k.t === 'el' && k.tag === 'a') {
        let j = li;
        while (j < b.links.length && b.links[j].href !== k.href) j++;
        k.title = j < b.links.length ? b.links[j].title : '';
        if (j < b.links.length) li = j + 1;
        lt.push(k.title);
        walk(k.kids);
      } else if (k.t === 'img') {
        let j = ii;
        while (j < b.imgs.length && b.imgs[j].src !== k.src) j++;
        k.title = j < b.imgs.length ? b.imgs[j].title : '';
        if (j < b.imgs.length) ii = j + 1;
        it.push(k.title);
      } else if (k.t === 'el') walk(k.kids);
    }
  };
  walk(Array.isArray(tree) ? tree : tree.kids);
  return [lt, it];
}
