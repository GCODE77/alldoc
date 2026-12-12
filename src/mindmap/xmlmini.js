// 아주 작은 XML 읽기·쓰기 (마인드맵 .mm, .opml, 구형 .xmind 용). DOM 에 의존하지 않아 node 시험에서도 그대로 쓴다.
// 원본 보존이 목적이다: 요소는 시작 태그의 속성마다 원문(raw)을 들고 있고, 글·주석·CDATA 등은 원문 그대로 둔다.
// 그래서 바꾼 속성과 넣은 요소만 달라지고 나머지는 한 글자도 바뀌지 않는다(모르는 속성 보존).
// 거절: DOCTYPE/ENTITY(내부 엔티티 폭발 방지), 닫히지 않은 태그, 너무 깊은 중첩(300), 입력 상한은 호출하는 쪽에서 건다.
// 이름 있는 엔티티는 XML 기본 5개와 숫자 참조, 흔한 HTML 몇 개(nbsp 등)만 풀고 그 밖은 오류로 거절한다.
import { t } from '../common/i18n.js';

export class XmlError extends Error {
  constructor(msg) {
    super('xml: ' + msg);
    this.userMessage = t('파일 구조(XML)를 읽지 못했습니다: {msg}', { msg });
  }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', copy: '©', reg: '®', trade: '™', middot: '·', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
const MAX_DEPTH = 300;

export function decodeEntities(s) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]*);/g, (m, g) => {
    if (g[0] === '#') {
      const cp = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff || (cp < 32 && cp !== 9 && cp !== 10 && cp !== 13)) throw new XmlError(t('잘못된 문자 참조 {m}', { m }));
      return String.fromCodePoint(cp);
    }
    if (Object.prototype.hasOwnProperty.call(NAMED, g)) return NAMED[g];
    throw new XmlError(t('알 수 없는 엔티티 {m}', { m }));
  });
}

// XML 에서 쓸 수 없는 제어 문자를 지우고 줄바꿈을 \n 으로 통일
export function cleanXmlText(s) {
  // eslint-disable-next-line no-control-regex
  return String(s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}

export function escapeAttr(s) {
  return cleanXmlText(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;');
}
export function escapeText(s) {
  return cleanXmlText(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const NAME_END = /[\s/>=]/;

export function parseXml(src) {
  const n = src.length;
  let i = 0;
  // 머리말(xml 선언, 주석, 공백)은 원문으로 보존
  let prolog = '';
  const stack = [];
  let root = null;
  let epilog = '';
  const isWs = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

  while (i < n) {
    const lt = src.indexOf('<', i);
    const textEnd = lt < 0 ? n : lt;
    if (textEnd > i) {
      const raw = src.slice(i, textEnd);
      if (stack.length) {
        decodeEntities(raw); // 검증만
        stack[stack.length - 1].children.push({ type: 'text', raw });
      } else if (!/^\s*$/.test(raw)) throw new XmlError(t('루트 밖에 글자가 있음'));
      else if (root) epilog += raw;
      else prolog += raw;
      i = textEnd;
      if (lt < 0) break;
    }
    // src[i] === '<'
    if (src.startsWith('<!--', i)) {
      const e = src.indexOf('-->', i + 4);
      if (e < 0) throw new XmlError(t('닫히지 않은 주석'));
      const raw = src.slice(i, e + 3);
      if (stack.length) stack[stack.length - 1].children.push({ type: 'other', raw });
      else if (root) epilog += raw;
      else prolog += raw;
      i = e + 3;
    } else if (src.startsWith('<![CDATA[', i)) {
      const e = src.indexOf(']]>', i + 9);
      if (e < 0 || !stack.length) throw new XmlError(t('잘못된 CDATA'));
      stack[stack.length - 1].children.push({ type: 'cdata', raw: src.slice(i, e + 3), text: src.slice(i + 9, e) });
      i = e + 3;
    } else if (src.startsWith('<?', i)) {
      const e = src.indexOf('?>', i + 2);
      if (e < 0) throw new XmlError(t('닫히지 않은 처리 명령'));
      const raw = src.slice(i, e + 2);
      if (stack.length) stack[stack.length - 1].children.push({ type: 'other', raw });
      else if (root) epilog += raw;
      else prolog += raw;
      i = e + 2;
    } else if (src.startsWith('<!', i)) {
      throw new XmlError(t('DOCTYPE/ENTITY 선언이 있는 파일은 안전을 위해 열지 않습니다'));
    } else if (src.startsWith('</', i)) {
      const e = src.indexOf('>', i);
      if (e < 0) throw new XmlError(t('닫히지 않은 닫는 태그'));
      const name = src.slice(i + 2, e).trim();
      const top = stack.pop();
      if (!top || top.name !== name) throw new XmlError(t('태그가 맞지 않음: {name}', { name }));
      top.closeRaw = src.slice(i, e + 1);
      i = e + 1;
    } else {
      // 여는 태그
      let p = i + 1;
      let q = p;
      while (q < n && !NAME_END.test(src[q])) q++;
      const name = src.slice(p, q);
      if (!name || !/^[A-Za-z_:][\w:.-]*$/.test(name)) throw new XmlError(t('잘못된 태그 이름'));
      const el = { type: 'el', name, attrs: [], tailWs: '', selfClosing: false, children: [], closeRaw: null };
      p = q;
      for (;;) {
        const wsStart = p;
        while (p < n && isWs(src[p])) p++;
        if (p >= n) throw new XmlError(t('닫히지 않은 태그'));
        if (src[p] === '>') {
          el.tailWs = src.slice(wsStart, p);
          p++;
          break;
        }
        if (src[p] === '/' && src[p + 1] === '>') {
          el.tailWs = src.slice(wsStart, p);
          el.selfClosing = true;
          p += 2;
          break;
        }
        const ns = p;
        while (p < n && !NAME_END.test(src[p])) p++;
        const an = src.slice(ns, p);
        if (!an || !/^[A-Za-z_:][\w:.-]*$/.test(an)) throw new XmlError(t('잘못된 속성 이름'));
        let k = p;
        while (k < n && isWs(src[k])) k++;
        if (src[k] !== '=') throw new XmlError(t('속성 값이 없음: {name}', { name: an }));
        k++;
        while (k < n && isWs(src[k])) k++;
        const quote = src[k];
        if (quote !== '"' && quote !== "'") throw new XmlError(t('속성 값에 따옴표가 없음: {name}', { name: an }));
        const ve = src.indexOf(quote, k + 1);
        if (ve < 0) throw new XmlError(t('닫히지 않은 속성 값'));
        const rawVal = src.slice(k + 1, ve);
        if (rawVal.indexOf('<') >= 0) throw new XmlError(t('속성 값 안의 <'));
        if (el.attrs.some((a) => a.name === an)) throw new XmlError(t('속성 중복: {name}', { name: an }));
        // 속성 안의 실제 줄바꿈·탭은 공백으로 정규화되지만 문자 참조(&#10;)로 쓴 줄바꿈은 남는다
        el.attrs.push({ name: an, value: decodeEntities(rawVal.replace(/[\x09\x0a\x0d]/g, ' ')), ws: src.slice(wsStart, ns), raw: src.slice(ns, ve + 1) });
        p = ve + 1;
      }
      if (stack.length) stack[stack.length - 1].children.push(el);
      else {
        if (root) throw new XmlError(t('루트 요소가 둘 이상'));
        root = el;
      }
      if (!el.selfClosing) {
        stack.push(el);
        if (stack.length > MAX_DEPTH) throw new XmlError(t('중첩이 너무 깊음'));
      }
      i = p;
    }
  }
  if (stack.length) throw new XmlError(t('닫히지 않은 태그: {name}', { name: stack[stack.length - 1].name }));
  if (!root) throw new XmlError(t('루트 요소가 없음'));
  return { prolog, root, epilog };
}

export function serializeXml(doc) {
  return doc.prolog + serEl(doc.root) + doc.epilog;
}
function serEl(el) {
  if (el.type !== 'el') return el.raw;
  let s = '<' + el.name;
  for (const a of el.attrs) s += a.ws + a.raw;
  s += el.tailWs;
  if (!el.children.length && el.selfClosing) return s + '/>';
  s += '>';
  for (const c of el.children) s += c.type === 'el' ? serEl(c) : c.raw;
  return s + (el.closeRaw || '</' + el.name + '>');
}

export const localName = (name) => name.slice(name.indexOf(':') + 1);
export function elChildren(el, name) {
  return el.children.filter((c) => c.type === 'el' && (name == null || localName(c.name) === name));
}
export function getAttr(el, name) {
  const a = el.attrs.find((x) => x.name === name);
  return a ? a.value : null;
}
export function setAttr(el, name, value) {
  const raw = name + '="' + escapeAttr(value) + '"';
  const a = el.attrs.find((x) => x.name === name);
  if (a) {
    a.raw = raw;
    a.value = cleanXmlText(value);
  } else el.attrs.push({ name, value: cleanXmlText(value), ws: ' ', raw });
}
// 속성 하나를 지운다(없으면 아무 일 없음). 28단계.
export function delAttr(el, name) {
  const i = el.attrs.findIndex((x) => x.name === name);
  if (i >= 0) el.attrs.splice(i, 1);
}
// beforeEl 바로 앞에 child 를 넣는다(들여쓰기는 앞 공백 글을 따라 한다). beforeEl 이 없으면 맨 끝. 28단계.
export function insertBeforeEl(parent, child, beforeEl) {
  if (parent.selfClosing) parent._sc = true;
  parent.selfClosing = false;
  const idx = beforeEl ? parent.children.indexOf(beforeEl) : -1;
  if (idx < 0) { parent.children.push(child); return; }
  const prev = parent.children[idx - 1];
  const ins = [child];
  if (prev && prev.type === 'text' && /^\s+$/.test(prev.raw)) ins.push({ type: 'text', raw: prev.raw });
  parent.children.splice(idx, 0, ...ins);
}
export function textOf(el) {
  let s = '';
  for (const c of el.children) {
    if (c.type === 'text') s += decodeEntities(c.raw);
    else if (c.type === 'cdata') s += c.text;
    else if (c.type === 'el') s += textOf(c);
  }
  return s;
}
export function newEl(name, attrs) {
  const el = { type: 'el', name, attrs: [], tailWs: '', selfClosing: true, children: [], closeRaw: null };
  for (const [k, v] of attrs) setAttr(el, k, v);
  return el;
}
// parent 의 자식 목록에서 afterEl(요소) 바로 뒤에 넣는다. afterEl 이 null 이면 마지막 요소 자식 뒤, 요소 자식이 없으면 맨 끝.
// 들여쓰기는 앞 형제 앞의 공백 글을 그대로 따라 한다.
export function insertChildEl(parent, child, afterEl, siblingName) {
  if (parent.selfClosing) parent._sc = true;
  parent.selfClosing = false;
  let idx;
  if (afterEl) idx = parent.children.indexOf(afterEl);
  else {
    idx = -1;
    for (let k = parent.children.length - 1; k >= 0; k--) {
      const c = parent.children[k];
      if (c.type === 'el' && (siblingName == null || localName(c.name) === siblingName)) {
        idx = k;
        break;
      }
    }
  }
  if (idx < 0) {
    parent.children.push(child);
    return;
  }
  const ref = parent.children[idx];
  const prev = parent.children[idx - 1];
  const ins = [];
  if (prev && prev.type === 'text' && /^\s+$/.test(prev.raw)) ins.push({ type: 'text', raw: prev.raw });
  ins.push(child);
  parent.children.splice(idx + 1, 0, ...ins);
  void ref;
}
export function removeChildEl(parent, child) {
  const idx = parent.children.indexOf(child);
  if (idx < 0) return false;
  let from = idx;
  const prev = parent.children[idx - 1];
  if (prev && prev.type === 'text' && /^\s+$/.test(prev.raw)) from = idx - 1;
  parent.children.splice(from, idx - from + 1);
  // 요소를 넣을 때 <a/> 가 <a></a> 로 바뀌었던 부모는, 다시 비면 원래대로 <a/> 로 돌려 놓는다(29단계)
  if (parent._sc && !parent.children.length) { parent.selfClosing = true; parent._sc = false; }
  return true;
}
