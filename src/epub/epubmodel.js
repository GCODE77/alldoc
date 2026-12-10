// EPUB(.epub) 모델 (10단계). 읽기: container.xml -> OPF(manifest, spine) -> 목차(EPUB3 nav.xhtml 또는 EPUB2 toc.ncx).
// 수정: 장(XHTML) 문서의 글자 조각(text node)만 바꾼다. 태그는 그대로 두고, 바뀐 장 파일 외의 zip 항목은 압축된 바이트까지 그대로 둔다.
// 저장: mimetype 항목을 맨 앞에 무압축(STORE)으로 둔다. DOM 에 의존하지 않는다(시험은 노드에서 돈다).
// 압축폭탄 검사(zipgate.assertZipSafe)는 호출하는 쪽(main.js)이 이 파일을 쓰기 전에 한다.
import JSZip from 'jszip';
import { replaceMiddle } from '../hwp/hwptext.js';
import { readZipParts } from '../common/zipgate.js';
import { t } from '../common/i18n.js';
const UNKNOWN_ENTITY = t('모르는 엔티티'); // 아래 함수 안에서 t 가 다른 뜻으로 쓰여 여기서 만든다

export const EPUB_MIME = 'application/epub+zip';
export const MAX_CHAPTER_BYTES = 6 * 1024 * 1024; // 장 하나가 이보다 크면 읽기만(보기 생략)
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function userError(msg, user) {
  const e = new Error(msg);
  e.userMessage = user;
  return e;
}

// ---------- 글자 처리 ----------
const NAMED = {
  nbsp: '\u00a0', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026',
  lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d', sbquo: '\u201a', bdquo: '\u201e', laquo: '\u00ab', raquo: '\u00bb',
  middot: '\u00b7', bull: '\u2022', times: '\u00d7', divide: '\u00f7', deg: '\u00b0', plusmn: '\u00b1', para: '\u00b6', sect: '\u00a7',
  euro: '\u20ac', pound: '\u00a3', yen: '\u00a5', cent: '\u00a2', larr: '\u2190', rarr: '\u2192', uarr: '\u2191', darr: '\u2193',
  ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', shy: '\u00ad', zwj: '\u200d', zwnj: '\u200c', iexcl: '\u00a1', iquest: '\u00bf',
  eacute: '\u00e9', egrave: '\u00e8', agrave: '\u00e0', aacute: '\u00e1', uuml: '\u00fc', ouml: '\u00f6', auml: '\u00e4', szlig: '\u00df',
  ccedil: '\u00e7', ntilde: '\u00f1', frac12: '\u00bd', frac14: '\u00bc', frac34: '\u00be', sup2: '\u00b2', sup3: '\u00b3', micro: '\u00b5',
};
// 글자 조각을 풀어 읽는다. 모르는 이름 엔티티가 있으면 null(그 문단은 수정 잠금).
export function decodeEntities(s) {
  if (s.indexOf('&') < 0) return s;
  let bad = false;
  const out = s.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]*);/g, (m, g) => {
    if (g[0] === '#') {
      const cp = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : Number(g.slice(1));
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) { bad = true; return m; }
      return String.fromCodePoint(cp);
    }
    if (g === 'lt') return '<';
    if (g === 'gt') return '>';
    if (g === 'amp') return '&';
    if (g === 'quot') return '"';
    if (g === 'apos') return "'";
    if (Object.prototype.hasOwnProperty.call(NAMED, g)) return NAMED[g];
    bad = true;
    return m;
  });
  return bad ? null : out;
}
export function escapeText(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
// XML 1.0 에서 허용하지 않는 제어 문자와 줄바꿈을 정리한다(입력 글자용)
export function cleanInput(s) {
  return String(s).replace(/[\r\n\t\u2028\u2029]+/g, ' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
}

// ---------- 작은 XML 토큰 읽기 ----------
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![A-Za-z][^>[]*(?:\[[\s\S]*?\])?\s*>|<(\/?)([A-Za-z_][\w:.\-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
function local(name) {
  const i = name.lastIndexOf(':');
  return (i >= 0 ? name.slice(i + 1) : name).toLowerCase();
}
function attrsOf(s) {
  const a = {};
  const re = /([A-Za-z_][\w:.\-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(s))) a[m[1].toLowerCase()] = decodeEntities(m[2] !== undefined ? m[2] : m[3]) ?? (m[2] !== undefined ? m[2] : m[3]);
  return a;
}
// 토큰 목록: { type:'open'|'close'|'self'|'text'|'other', name(local), raw attrs, start, end }
function tokenize(xml) {
  const toks = [];
  let last = 0;
  let m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(xml))) {
    if (m.index > last) toks.push({ type: 'text', start: last, end: m.index });
    if (m[2]) {
      toks.push({ type: m[1] ? 'close' : m[4] ? 'self' : 'open', name: local(m[2]), attrs: m[1] ? '' : m[3], start: m.index, end: m.index + m[0].length });
    } else {
      toks.push({ type: m[0].startsWith('<![CDATA[') ? 'cdata' : 'other', start: m.index, end: m.index + m[0].length });
    }
    last = m.index + m[0].length;
  }
  if (last < xml.length) toks.push({ type: 'text', start: last, end: xml.length });
  return toks;
}
function plainText(xml, from, to) {
  return (decodeEntities(xml.slice(from, to).replace(/<[^>]*>/g, '')) ?? '').replace(/\s+/g, ' ').trim();
}

// ---------- 경로 ----------
// base(zip 안 파일 경로) 기준 상대 href 를 zip 안 경로와 조각(#)으로 푼다. 외부 주소, 빈 값은 null.
export function resolveHref(base, href) {
  if (typeof href !== 'string') return null;
  let h = href.trim();
  if (!h || /^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith('//')) return null;
  let frag = '';
  const hi = h.indexOf('#');
  if (hi >= 0) {
    frag = h.slice(hi + 1);
    h = h.slice(0, hi);
  }
  const qi = h.indexOf('?');
  if (qi >= 0) h = h.slice(0, qi);
  let full;
  if (h === '') full = base;
  else {
    const dir = h.startsWith('/') ? '' : base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : '';
    full = dir + h.replace(/^\//, '');
  }
  const parts = [];
  for (const seg of full.split('/')) {
    let s = seg;
    try { s = decodeURIComponent(seg); } catch { /* 그대로 */ }
    if (s === '' || s === '.') continue;
    if (s === '..') parts.pop();
    else parts.push(s);
  }
  let fragD = frag;
  try { fragD = decodeURIComponent(frag); } catch { /* 그대로 */ }
  return { path: parts.join('/'), frag: fragD };
}

// ---------- OPF ----------
export function parseOpf(xml) {
  const toks = tokenize(xml);
  const manifest = new Map();
  const spine = [];
  let spineToc = null;
  let title = '';
  let lang = '';
  let version = '';
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === 'open' || t.type === 'self') {
      const a = t.attrs ? attrsOf(t.attrs) : {};
      if (t.name === 'package') version = a.version || '';
      else if (t.name === 'item' && a.id) manifest.set(a.id, { id: a.id, href: a.href || '', type: (a['media-type'] || '').toLowerCase(), props: (a.properties || '').split(/\s+/).filter(Boolean) });
      else if (t.name === 'spine') spineToc = a.toc || null;
      else if (t.name === 'itemref' && a.idref) spine.push({ idref: a.idref, linear: (a.linear || 'yes').toLowerCase() !== 'no' });
      else if ((t.name === 'title' || t.name === 'language') && t.type === 'open') {
        let j = i + 1;
        while (j < toks.length && !(toks[j].type === 'close' && toks[j].name === t.name)) j++;
        const txt = plainText(xml, t.end, toks[j] ? toks[j].start : t.end);
        if (t.name === 'title' && !title) title = txt;
        if (t.name === 'language' && !lang) lang = txt;
      }
    }
  }
  return { manifest, spine, spineToc, title, lang, version };
}

// ---------- 목차 ----------
// EPUB3 nav 문서: <nav epub:type="toc"> 안의 ol/li/a. 반환 [{title, href, depth}] (href 는 nav 문서 기준 상대)
export function parseNav(xml) {
  const toks = tokenize(xml);
  let start = -1;
  let first = -1;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === 'open' && t.name === 'nav') {
      if (first < 0) first = i;
      const a = attrsOf(t.attrs);
      const ty = a['epub:type'] || a.type || '';
      if (/(^|\s)toc(\s|$)/.test(ty)) {
        start = i;
        break;
      }
    }
  }
  if (start < 0) start = first;
  if (start < 0) return [];
  const out = [];
  let depth = 0;
  let navDepth = 0;
  for (let i = start; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === 'open' && t.name === 'nav') navDepth++;
    else if (t.type === 'close' && t.name === 'nav') {
      navDepth--;
      if (navDepth <= 0) break;
    } else if (t.type === 'open' && t.name === 'ol') depth++;
    else if (t.type === 'close' && t.name === 'ol') depth--;
    else if (t.type === 'open' && t.name === 'a') {
      const a = attrsOf(t.attrs);
      let j = i + 1;
      while (j < toks.length && !(toks[j].type === 'close' && toks[j].name === 'a')) j++;
      const title = plainText(xml, t.end, toks[j] ? toks[j].start : t.end);
      if (a.href) out.push({ title, href: a.href, depth: Math.max(0, depth - 1) });
      i = j;
    }
  }
  return out;
}
// EPUB2 toc.ncx: navPoint 중첩. 반환 [{title, href, depth}]
export function parseNcx(xml) {
  const toks = tokenize(xml);
  const out = [];
  const stack = [];
  let inLabel = false;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === 'open' && t.name === 'navpoint') {
      const e = { title: '', href: '', depth: stack.length };
      stack.push(e);
      out.push(e);
    } else if (t.type === 'close' && t.name === 'navpoint') stack.pop();
    else if (t.type === 'open' && t.name === 'navlabel') inLabel = true;
    else if (t.type === 'close' && t.name === 'navlabel') inLabel = false;
    else if (t.type === 'open' && t.name === 'text' && inLabel && stack.length) {
      let j = i + 1;
      while (j < toks.length && !(toks[j].type === 'close' && toks[j].name === 'text')) j++;
      const top = stack[stack.length - 1];
      if (!top.title) top.title = plainText(xml, t.end, toks[j] ? toks[j].start : t.end);
    } else if ((t.type === 'self' || t.type === 'open') && t.name === 'content' && stack.length) {
      const a = attrsOf(t.attrs);
      const top = stack[stack.length - 1];
      if (!top.href && a.src) top.href = a.src;
    }
  }
  return out.filter((e) => e.href);
}

// ---------- 장 문서(XHTML) 문단 읽기 ----------
const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'td', 'th', 'dt', 'dd', 'div', 'blockquote', 'figcaption', 'caption', 'pre', 'section', 'article', 'aside', 'header', 'footer', 'nav', 'main', 'figure', 'ul', 'ol', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'dl', 'body', 'html', 'address', 'hr']);
const SKIP = new Set(['script', 'style', 'svg', 'math', 'template', 'iframe', 'object', 'embed', 'noscript', 'head']);
export { BLOCK, SKIP };

// 공백을 하나로 줄이고 앞뒤를 자른 글자와, 글자마다 원본(R) 위치 범위를 만든다
export function normalizeMap(R) {
  let norm = '';
  const rs = [];
  const re = [];
  let i = 0;
  while (i < R.length) {
    if (/[ \t\r\n\f]/.test(R[i])) {
      let j = i;
      while (j < R.length && /[ \t\r\n\f]/.test(R[j])) j++;
      if (norm !== '' && j < R.length) {
        norm += ' ';
        rs.push(i);
        re.push(j);
      }
      i = j;
    } else {
      // 서로게이트 쌍은 두 칸으로 센다(UTF-16 단위, replaceMiddle 과 같은 기준)
      norm += R[i];
      rs.push(i);
      re.push(i + 1);
      i++;
    }
  }
  return { norm, rs, re };
}
export function normalizeText(s) {
  return normalizeMap(s).norm;
}

export function scanChapter(xml) {
  const toks = tokenize(xml);
  const hasBody = toks.some((t) => t.type === 'open' && t.name === 'body');
  let inBody = !hasBody;
  const paras = [];
  let cur = null;
  const finalize = () => {
    if (!cur) return;
    let R = '';
    for (const n of cur.nodes) {
      n.rs = R.length;
      R += n.text;
      n.re = R.length;
    }
    const { norm, rs, re } = normalizeMap(R);
    if (norm !== '') paras.push({ nodes: cur.nodes, R, text: norm, rs, re, locked: cur.locked, reason: cur.reason });
    cur = null;
  };
  const ensure = () => {
    if (!cur) cur = { nodes: [], locked: false, reason: '' };
    return cur;
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === 'open' || t.type === 'self' || t.type === 'close') {
      if (t.name === 'body' && t.type === 'open') {
        inBody = true;
        continue;
      }
      if (t.name === 'body' && t.type === 'close') {
        finalize();
        inBody = false;
        continue;
      }
      if (!inBody) continue;
      if (t.type !== 'close' && SKIP.has(t.name)) {
        if (t.type === 'open') {
          // 짝이 되는 닫는 태그까지 건너뛴다(같은 이름의 중첩도 센다)
          let depth = 1;
          let j = i + 1;
          for (; j < toks.length && depth > 0; j++) {
            if (toks[j].name === t.name) {
              if (toks[j].type === 'open') depth++;
              else if (toks[j].type === 'close') depth--;
            }
          }
          i = j - 1;
        }
        continue;
      }
      if (t.name === 'br') {
        if (cur && t.type !== 'close') cur.nodes.push({ virtual: true, text: ' ' });
        continue;
      }
      if (BLOCK.has(t.name)) finalize();
    } else if (t.type === 'text') {
      if (!inBody) continue;
      const raw = xml.slice(t.start, t.end);
      const dec = decodeEntities(raw);
      if (dec === null) {
        const c = ensure();
        c.locked = true;
        c.reason = UNKNOWN_ENTITY;
        c.nodes.push({ cs: t.start, ce: t.end, text: raw.replace(/&[A-Za-z][A-Za-z0-9]*;/g, '\u0001') });
        continue;
      }
      if (!cur && /^[ \t\r\n\f]*$/.test(dec)) continue;
      ensure().nodes.push({ cs: t.start, ce: t.end, text: dec });
    } else if (t.type === 'cdata') {
      if (!inBody) continue;
      const c = ensure();
      c.locked = true;
      c.reason = 'CDATA';
      c.nodes.push({ cs: t.start, ce: t.end, text: xml.slice(t.start + 9, t.end - 3) });
    }
  }
  finalize();
  return paras;
}

// idx 번째 문단의 글자를 바꾼다. 바뀐 가운데 부분만 건드리고 태그는 그대로 둔다. 새 xml 을 돌려준다.
export function replaceParagraph(xml, idx, newTextIn) {
  const paras = scanChapter(xml);
  const p = paras[idx];
  if (!p) throw userError('없는 문단: ' + idx, t('고칠 문단을 찾지 못했습니다.'));
  if (p.locked) throw userError('잠긴 문단: ' + p.reason, t('이 문단은 특수한 글자({reason})가 있어 고칠 수 없습니다.', { reason: p.reason }));
  const newText = cleanInput(newTextIn);
  if (newText === p.text) return xml;
  const r = replaceMiddle(p.text, newText);
  const nlen = p.text.length;
  let rawLo;
  let rawHi;
  if (r.del > 0) {
    rawLo = p.rs[r.at];
    rawHi = p.re[r.at + r.del - 1];
  } else {
    rawLo = rawHi = r.at > 0 ? p.re[r.at - 1] : p.rs[0];
    if (r.at >= nlen) rawLo = rawHi = p.re[nlen - 1];
  }
  for (const n of p.nodes) {
    if (n.virtual && rawHi > rawLo && n.rs < rawHi && n.re > rawLo) {
      throw userError('br 걸침', t('줄바꿈(<br>)이 들어 있는 부분을 지우는 수정은 지원하지 않습니다. 줄바꿈 앞뒤를 나누어 고쳐 주세요.'));
    }
  }
  // 넣을 글자가 들어갈 조각
  let target;
  if (r.del > 0) target = p.nodes.findIndex((n) => !n.virtual && n.rs <= rawLo && rawLo < n.re);
  else {
    target = p.nodes.findIndex((n) => !n.virtual && n.rs < rawLo && rawLo <= n.re);
    if (target < 0) target = p.nodes.findIndex((n) => !n.virtual && n.rs <= rawLo && rawLo <= n.re);
  }
  if (target < 0 && r.ins) throw userError('조각 없음', t('이 위치에는 글자를 넣을 수 없습니다.'));
  const edits = [];
  p.nodes.forEach((nd, i) => {
    if (nd.virtual) return;
    let t = nd.text;
    let changed = false;
    const a = Math.max(rawLo, nd.rs) - nd.rs;
    const b = Math.min(rawHi, nd.re) - nd.rs;
    if (rawHi > rawLo && a < b) {
      t = t.slice(0, a) + t.slice(b);
      changed = true;
    }
    if (i === target && r.ins) {
      const pos = Math.min(Math.max(rawLo - nd.rs, 0), nd.text.length);
      const removedBefore = Math.max(0, Math.min(rawHi, nd.rs + pos) - Math.max(rawLo, nd.rs));
      const ip = pos - removedBefore;
      t = t.slice(0, ip) + r.ins + t.slice(ip);
      changed = true;
    }
    if (changed) edits.push({ nd, text: t });
  });
  let out = xml;
  for (const e of edits.reverse()) out = out.slice(0, e.nd.cs) + escapeText(e.text) + out.slice(e.nd.ce);
  return out;
}

export function listParagraphs(xml) {
  return scanChapter(xml).map((p) => ({ text: p.text, locked: p.locked }));
}

// ---------- 열기 ----------
async function readText(zip, path, limit = 8 * 1024 * 1024) {
  const f = zip.file(path);
  if (!f) return null;
  const u8 = await f.async('uint8array');
  if (u8.length > limit) throw userError('너무 큰 구조 파일 ' + path, t('이 책의 구조 파일({path})이 너무 큽니다.', { path }));
  return new TextDecoder('utf-8').decode(u8);
}
function isXhtml(item) {
  return /xhtml|html/.test(item.type) || /\.(x?html?)$/i.test(item.href.split('#')[0]);
}

export async function openEpub(bytes) {
  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (e) {
    throw userError('epub zip 읽기 실패: ' + (e && e.message), t('epub 파일을 읽지 못했습니다. 파일이 손상되었을 수 있습니다.'));
  }
  // 암호화(DRM) 확인: 글꼴 난독화(IDPF, Adobe)만 허용한다
  const enc = await readText(zip, 'META-INF/encryption.xml');
  if (enc) {
    const algs = [...enc.matchAll(/Algorithm\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]);
    const ok = (a) => a === 'http://www.idpf.org/2008/embedding' || a === 'http://ns.adobe.com/pdf/enc#RC';
    if (algs.some((a) => !ok(a))) throw userError('암호화 epub', t('암호(DRM)가 걸린 전자책은 열 수 없습니다.'));
  }
  const container = await readText(zip, 'META-INF/container.xml');
  if (!container) throw userError('container.xml 없음', t('epub 구조를 찾지 못했습니다(META-INF/container.xml 없음). 파일이 손상되었거나 epub 이 아닙니다.'));
  let opfPath = null;
  for (const t of tokenize(container)) {
    if ((t.type === 'self' || t.type === 'open') && t.name === 'rootfile') {
      const a = attrsOf(t.attrs);
      if (a['full-path'] && (!a['media-type'] || /oebps-package/.test(a['media-type']) || !opfPath)) {
        opfPath = resolveHref('', a['full-path']);
        opfPath = opfPath && opfPath.path;
        if (opfPath) break;
      }
    }
  }
  if (!opfPath) throw userError('rootfile 없음', t('epub 구조를 찾지 못했습니다(OPF 위치 없음).'));
  const opfXml = await readText(zip, opfPath);
  if (opfXml === null) throw userError('OPF 없음 ' + opfPath, t('epub 구조를 찾지 못했습니다({path} 없음).', { path: opfPath }));
  const opf = parseOpf(opfXml);

  // 장 목록 = spine 순서
  const chapters = [];
  for (const ref of opf.spine) {
    const item = opf.manifest.get(ref.idref);
    if (!item || !isXhtml(item)) continue;
    const r = resolveHref(opfPath, item.href);
    if (!r || !zip.file(r.path)) continue;
    chapters.push({ index: chapters.length, path: r.path, title: '', linear: ref.linear });
  }
  if (!chapters.length) throw userError('spine 비어 있음', t('읽을 수 있는 장(본문)이 없는 epub 입니다.'));
  const byPath = new Map();
  chapters.forEach((c) => { if (!byPath.has(c.path)) byPath.set(c.path, c); });

  // 목차: EPUB3 nav 우선, 없으면 EPUB2 ncx
  let toc = [];
  let tocKind = '';
  const navItem = [...opf.manifest.values()].find((m) => m.props.includes('nav'));
  const ncxItem = opf.manifest.get(opf.spineToc || '') || [...opf.manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml');
  const build = (list, basePath) => {
    const res = [];
    for (const e of list) {
      const r = resolveHref(basePath, e.href);
      if (!r) continue;
      const ch = byPath.get(r.path);
      if (!ch) continue;
      res.push({ title: e.title || '', depth: e.depth, chapter: ch.index, frag: r.frag });
    }
    return res;
  };
  if (navItem) {
    const r = resolveHref(opfPath, navItem.href);
    const x = r && (await readText(zip, r.path));
    if (x) {
      toc = build(parseNav(x), r.path);
      if (toc.length) tocKind = 'nav';
    }
  }
  if (!toc.length && ncxItem) {
    const r = resolveHref(opfPath, ncxItem.href);
    const x = r && (await readText(zip, r.path));
    if (x) {
      toc = build(parseNcx(x), r.path);
      if (toc.length) tocKind = 'ncx';
    }
  }
  // 장 제목: 목차에서 그 장을 처음 가리키는 항목
  for (const e of toc) {
    const c = chapters[e.chapter];
    if (!c.title && e.title) c.title = e.title;
  }
  chapters.forEach((c) => { if (!c.title) c.title = t('장 {n}', { n: c.index + 1 }); });
  for (const e of toc) if (!e.title) e.title = chapters[e.chapter].title;

  return { zip, opfPath, title: opf.title, lang: opf.lang, version: opf.version, tocKind, chapters, toc, cache: new Map(), dirty: false, originalBytes: bytes };
}

// 장 문서를 읽어 문단을 만든다(한 번 읽으면 모델에 보관)
export async function loadChapter(model, i) {
  const ch = model.chapters[i];
  if (!ch) throw new Error('없는 장: ' + i);
  if (model.cache.has(i)) return model.cache.get(i);
  const f = model.zip.file(ch.path);
  const u8 = await f.async('uint8array');
  const st = { xml: '', paras: [], readOnly: false, reason: '', tooLarge: false, dirty: false };
  if (u8.length > MAX_CHAPTER_BYTES) {
    st.tooLarge = true;
    st.readOnly = true;
    st.reason = t('장이 너무 커서 보기를 생략했습니다({mb}MB).', { mb: Math.round(u8.length / 1048576) });
  } else {
    let text = null;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(u8);
    } catch { /* UTF-8 이 아님 */ }
    if (text === null) {
      st.readOnly = true;
      st.reason = t('글자 인코딩이 UTF-8 이 아니어서 보기만 가능합니다.');
      const le = u8[0] === 0xff && u8[1] === 0xfe;
      text = new TextDecoder(le ? 'utf-16le' : u8[0] === 0xfe && u8[1] === 0xff ? 'utf-16be' : 'utf-8').decode(u8);
    } else {
      const m = /^\ufeff?\s*<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(text);
      if (m && !/^utf-?8$/i.test(m[1])) {
        st.readOnly = true;
        st.reason = t('글자 인코딩({enc})이 UTF-8 이 아니어서 보기만 가능합니다.', { enc: m[1] });
      }
    }
    st.xml = text;
    st.paras = scanChapter(text);
  }
  model.cache.set(i, st);
  return st;
}

export async function setParagraph(model, i, idx, text) {
  const st = await loadChapter(model, i);
  if (st.readOnly) throw userError('읽기 전용 장', st.reason || t('이 장은 고칠 수 없습니다.'));
  const next = replaceParagraph(st.xml, idx, text);
  if (next === st.xml) return false;
  st.xml = next;
  st.paras = scanChapter(next);
  st.dirty = true;
  model.dirty = true;
  return true;
}

// 장에서 쓰는 그림을 읽는다. 한도 초과나 형식 밖이면 null.
const IMG_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
export async function readImage(model, path) {
  const f = model.zip.file(path);
  if (!f) return null;
  const ext = (/\.([A-Za-z0-9]+)$/.exec(path) || [])[1];
  const mime = IMG_MIME[(ext || '').toLowerCase()];
  if (!mime) return null;
  const known = f._data && typeof f._data.uncompressedSize === 'number' ? f._data.uncompressedSize : 0;
  if (known > MAX_IMAGE_BYTES) return null;
  const u8 = await f.async('uint8array');
  if (u8.length > MAX_IMAGE_BYTES) return null;
  return { bytes: u8, mime };
}

// ---------- 저장 ----------
export async function saveEpub(model) {
  const zip = model.zip;
  // 원본 압축 방식을 항목마다 유지한다(바뀌지 않은 항목은 압축된 바이트를 그대로 다시 쓴다)
  let methods = new Map();
  try {
    for (const p of readZipParts(model.originalBytes)) methods.set(p.name, p.method);
  } catch { methods = new Map(); }
  for (const [name, obj] of Object.entries(zip.files)) {
    if (obj.dir) continue;
    obj.options.compression = methods.get(name) === 0 ? 'STORE' : 'DEFLATE';
  }
  for (const [i, st] of model.cache) {
    if (!st.dirty) continue;
    const ch = model.chapters[i];
    const old = zip.files[ch.path];
    zip.file(ch.path, new TextEncoder().encode(st.xml), { compression: methods.get(ch.path) === 0 ? 'STORE' : 'DEFLATE', date: old ? old.date : new Date(), createFolders: false, binary: true });
  }
  // mimetype 을 맨 앞에 둔다(없으면 새로 만들지 않는다: 원본 구조 보존)
  const names = Object.keys(zip.files);
  if (zip.files.mimetype && names[0] !== 'mimetype') {
    const ordered = { mimetype: zip.files.mimetype };
    for (const n of names) if (n !== 'mimetype') ordered[n] = zip.files[n];
    zip.files = ordered;
  }
  if (zip.files.mimetype) zip.files.mimetype.options.compression = 'STORE';
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: EPUB_MIME });
}
