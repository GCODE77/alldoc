// HTML 파일 미리보기 전처리. DOM 없이 동작한다(Node 시험 가능).
// 파일의 스크립트는 절대 실행하지 않는다. 방어는 3겹이다.
//  1) 이 모듈이 script, meta refresh, base, on* 속성, javascript: 주소 등을 미리 제거한다(최선 노력).
//  2) srcdoc 맨 앞에 CSP 메타를 넣는다(default-src 'none'; img-src data:; style-src 'unsafe-inline').
//  3) iframe sandbox="" (스크립트, 폼, 외부 이동, 같은 출처 모두 금지).
// 1번은 브라우저 파서와 100% 같을 수 없으므로 2, 3번이 최종 방어선이다.

export const PREVIEW_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";
export const CSP_META = '<meta http-equiv="Content-Security-Policy" content="' + PREVIEW_CSP + '">';
export const HTML_PREVIEW_LIMIT = 5 * 1024 * 1024;

// 태그와 안의 내용을 통째로 버린다
const DROP_WITH_CONTENT = new Set(['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'noembed', 'noframes', 'portal', 'template']);
// 태그만 버린다
const DROP_TAG = new Set(['base', 'link', 'param', 'basefont', 'bgsound']);
// 안의 글자를 태그로 해석하지 않는 요소(내용을 그대로 복사)
const RAW_TEXT = new Set(['style', 'textarea', 'title', 'xmp', 'plaintext', 'noscript']);
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'background', 'data', 'cite', 'ping', 'srcset', 'longdesc', 'manifest', 'codebase', 'profile', 'usemap', 'icon', 'lowsrc', 'dynsrc']);
const DROP_ATTRS = new Set(['srcdoc', 'is']);

const NAMED = { colon: ':', tab: '\t', newline: '\n', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lpar: '(', rpar: ')', sol: '/', period: '.', comma: ',' };
function decodeEntities(s) {
  return s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]*));?/gi, (m, hx, dc, nm) => {
    if (hx || dc) {
      const cp = hx ? parseInt(hx, 16) : parseInt(dc, 10);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    }
    const v = NAMED[nm.toLowerCase()];
    return v === undefined ? m : v;
  });
}

// 공백, 제어 문자, 보이지 않는 글자(주소 검사 전에 모두 지운다)
const INVISIBLE = new RegExp('[\u0000-\u0020\u007f-\u00a0\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u2064\u3000\ufeff]+', 'g');

// 주소가 위험한 값(javascript:, vbscript:, 그림 아닌 data:)인지. 엔티티, 공백, 제어 문자로 숨긴 것도 잡는다.
export function isDangerousUrl(value) {
  let v = String(value);
  for (let n = 0; n < 3; n++) v = decodeEntities(v);
  v = v.replace(INVISIBLE, '').toLowerCase();
  if (/^(javascript|vbscript|livescript|mocha|jscript):/.test(v)) return true;
  if (v.startsWith('data:') && !/^data:image\/(png|jpe?g|gif|bmp|webp)[;,]/.test(v)) return true;
  return false;
}

// s[start] === '<' 이고 다음이 글자인 시작 태그를 속성 문법대로 읽는다(따옴표 안의 '>' 는 건너뜀). 닫히지 않으면 null.
function parseTag(s, start) {
  let i = start + 1;
  const nm = /[A-Za-z][^\s/>]*/y;
  nm.lastIndex = i;
  const m = nm.exec(s);
  const name = m[0].toLowerCase();
  i += m[0].length;
  const attrs = [];
  let selfClose = false;
  while (i < s.length) {
    while (i < s.length && /[\s/]/.test(s[i])) {
      if (s[i] === '/' && s[i + 1] === '>') selfClose = true;
      i++;
    }
    if (i >= s.length) return null;
    if (s[i] === '>') return { name, attrs, selfClose, end: i + 1 };
    const an = /[^\s/>=]+/y;
    an.lastIndex = i;
    const am = an.exec(s);
    if (!am) { i++; continue; }
    const aname = am[0];
    i += aname.length;
    while (i < s.length && /\s/.test(s[i])) i++;
    let val = '';
    if (s[i] === '=') {
      i++;
      while (i < s.length && /\s/.test(s[i])) i++;
      if (s[i] === '"' || s[i] === "'") {
        const q = s[i];
        const close = s.indexOf(q, i + 1);
        if (close < 0) return null;
        val = s.slice(i + 1, close);
        i = close + 1;
      } else {
        const um = /[^\s>]*/y;
        um.lastIndex = i;
        const x = um.exec(s)[0];
        val = x;
        i += x.length;
      }
    }
    attrs.push([aname, val]);
  }
  return null;
}

function cleanAttrsHtml(attrs, stats) {
  let str = '';
  const kept = {};
  for (const [rawName, val] of attrs) {
    const an = rawName.toLowerCase();
    if (!an || /["'<>`=]/.test(an)) continue;
    if (an.startsWith('on')) { stats.on++; continue; }
    if (DROP_ATTRS.has(an)) continue;
    if (URL_ATTRS.has(an) && isDangerousUrl(val)) { stats.url++; continue; }
    if (an === 'style' && /expression\s*\(|javascript:|@import|behavior\s*:|-moz-binding/i.test(decodeEntities(val))) continue;
    kept[an] = val;
    str += ' ' + an + '="' + val.replace(/"/g, '&quot;') + '"';
  }
  return { str, kept };
}

// 위험 요소를 제거한 HTML 문자열을 돌려준다. { html, stats }
export function stripHtmlDetailed(html) {
  const s = String(html);
  let out = '';
  let i = 0;
  const stats = { script: 0, on: 0, url: 0, metaRefresh: 0, base: 0 };
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) { out += s.slice(i); break; }
    out += s.slice(i, lt);
    const nx = s[lt + 1];
    if (s.startsWith('<!--', lt)) {
      const e = s.indexOf('-->', lt + 4);
      i = e < 0 ? s.length : e + 3;
      continue;
    }
    if (nx === '!' || nx === '?') {
      const e = s.indexOf('>', lt);
      const decl = e < 0 ? s.slice(lt) : s.slice(lt, e + 1);
      if (/^<!doctype\s/i.test(decl) && !/[<"']/.test(decl.slice(2))) out += decl;
      i = e < 0 ? s.length : e + 1;
      continue;
    }
    if (nx === '/' && /[A-Za-z]/.test(s[lt + 2] || '')) {
      const e = s.indexOf('>', lt);
      const raw = e < 0 ? s.slice(lt) : s.slice(lt, e + 1);
      const nm = /^<\/([A-Za-z][^\s/>]*)/.exec(raw)[1].toLowerCase();
      if (!DROP_WITH_CONTENT.has(nm) && !DROP_TAG.has(nm)) out += '</' + nm + '>';
      i = e < 0 ? s.length : e + 1;
      continue;
    }
    if (!/[A-Za-z]/.test(nx || '')) { out += '&lt;'; i = lt + 1; continue; } // 태그가 아닌 '<'
    const t = parseTag(s, lt);
    if (!t) { out += '&lt;'; i = lt + 1; continue; }
    const { name } = t;
    i = t.end;
    if (DROP_WITH_CONTENT.has(name)) {
      if (name === 'script') stats.script++;
      if (!t.selfClose || name === 'script') {
        const re = new RegExp('</' + name + '[\\s/>]', 'ig');
        re.lastIndex = i;
        const m = re.exec(s);
        if (!m) i = s.length;
        else {
          const e = s.indexOf('>', m.index);
          i = e < 0 ? s.length : e + 1;
        }
      }
      continue;
    }
    if (DROP_TAG.has(name)) {
      if (name === 'base') stats.base++;
      continue;
    }
    const c = cleanAttrsHtml(t.attrs, stats);
    if (name === 'meta') {
      const he = String(c.kept['http-equiv'] || '').trim().toLowerCase();
      if (he === 'refresh') stats.metaRefresh++;
      if (he) continue; // refresh, 사용자 CSP, set-cookie 등 http-equiv 메타는 모두 버린다(charset 메타는 남는다)
    }
    out += '<' + name + c.str + (t.selfClose ? ' /' : '') + '>';
    if (RAW_TEXT.has(name) && !t.selfClose) {
      const re = new RegExp('</' + name + '[\\s/>]', 'ig');
      re.lastIndex = i;
      const m = re.exec(s);
      if (!m) { out += s.slice(i); i = s.length; } else { out += s.slice(i, m.index); i = m.index; }
    }
  }
  return { html: out, stats };
}

export function stripHtml(html) {
  return stripHtmlDetailed(html).html;
}

// 미리보기용 srcdoc. CSP 메타가 문서 맨 앞(doctype 바로 뒤)에 오므로 브라우저 파서가 head 의 첫 자식으로 만든다.
export function buildSrcdoc(html) {
  const clean = stripHtml(html);
  const m = /^\s*(<!doctype[^>]*>)/i.exec(clean);
  if (m) return m[1] + CSP_META + clean.slice(m[0].length);
  return CSP_META + clean;
}
