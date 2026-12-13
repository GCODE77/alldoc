// 마크다운 원본 편집 순수 함수(28단계). DOM 이 없어 Node 시험에서 그대로 쓴다.
// 모든 함수는 (text, s, e, ...) -> 편집 서술자 { from, to, insert, selStart, selEnd } 를 돌려준다.
//   from..to 는 원래 글에서 바꿀 범위, insert 는 그 자리에 들어갈 글, selStart/selEnd 는 바꾼 뒤 글에서의 선택 범위.
// 화면 쪽은 글상자 전체를 다시 쓰지 않고 이 범위만 execCommand('insertText') 로 바꾼다(브라우저의 실행취소 기록 유지).
// 원본의 건드리지 않은 부분은 한 글자도 바뀌지 않는다.
import { t } from '../common/i18n.js';
import { changeCase } from '../ribbon/textops.js';

export function applyEdit(text, ed) {
  return text.slice(0, ed.from) + ed.insert + text.slice(ed.to);
}

const clampSel = (text, s, e) => {
  let a = Math.max(0, Math.min(text.length, Number.isFinite(s) ? s : 0));
  let b = Math.max(0, Math.min(text.length, Number.isFinite(e) ? e : a));
  if (a > b) [a, b] = [b, a];
  return [a, b];
};

// ---- 글자 서식(감싸기, 이미 감싼 글이면 풀기) ----
export function wrapInline(text, s, e, left, right = left, placeholder = '') {
  [s, e] = clampSel(text, s, e);
  const sel = text.slice(s, e);
  const ll = left.length;
  const rl = right.length;
  // 선택 바깥이 이미 감싸져 있으면 푼다. 한 글자 표지(* _)는 두 글자 표지(** __)의 일부일 때 건드리지 않는다.
  const single = ll === 1 && left === right;
  const outsideOk = text.slice(s - ll, s) === left && text.slice(e, e + rl) === right && s - ll >= 0
    && !(single && (text[s - ll - 1] === left || text[e + rl] === left));
  if (outsideOk) return { from: s - ll, to: e + rl, insert: sel, selStart: s - ll, selEnd: s - ll + sel.length };
  if (sel.length >= ll + rl && sel.startsWith(left) && sel.endsWith(right) && !(single && (sel[1] === left || sel[sel.length - 2] === left))) {
    const inner = sel.slice(ll, sel.length - rl);
    return { from: s, to: e, insert: inner, selStart: s, selEnd: s + inner.length };
  }
  const body = sel || placeholder;
  return { from: s, to: e, insert: left + body + right, selStart: s + ll, selEnd: s + ll + body.length };
}

// ---- 줄 단위 도우미 ----
function lineRange(text, s, e) {
  [s, e] = clampSel(text, s, e);
  const from = text.lastIndexOf('\n', s - 1) + 1;
  let endPos = e;
  if (e > s && text[e - 1] === '\n') endPos = e - 1; // 줄 끝 줄바꿈까지 끌어 선택한 경우 다음 줄은 포함하지 않는다
  let to = text.indexOf('\n', endPos);
  if (to < 0) to = text.length;
  return { from, to };
}

function mapLines(text, s, e, fn) {
  const { from, to } = lineRange(text, s, e);
  const lines = text.slice(from, to).split('\n');
  const out = fn(lines);
  const insert = out.join('\n');
  return { from, to, insert, selStart: from, selEnd: from + insert.length };
}

const HEAD_RE = /^( {0,3})#{1,6}(?:[ \t]+|$)/;
// level 1~6: 그 수준의 제목으로(이미 같은 수준이면 보통 글로), 0: 제목 해제
export function setHeading(text, s, e, level) {
  return mapLines(text, s, e, (lines) => {
    const target = level > 0 ? '#'.repeat(level) + ' ' : '';
    const nonBlank = lines.filter((l) => l.trim());
    const all = level > 0 && nonBlank.length > 0 && nonBlank.every((l) => { const m = HEAD_RE.exec(l); return !!m && m[0].trim().length === level; });
    return lines.map((l) => {
      if (!l.trim() && lines.length > 1) return l;
      const bare = l.replace(HEAD_RE, '');
      return all || level === 0 ? bare : target + bare;
    });
  });
}
export function headingLevelAt(text, pos) {
  const { from, to } = lineRange(text, pos, pos);
  const m = /^ {0,3}(#{1,6})(?:[ \t]|$)/.exec(text.slice(from, to));
  return m ? m[1].length : 0;
}

const KINDS = {
  ul: { re: /^(\s*)[-*+][ \t]+(?!\[[ xX]\][ \t])/, strip: true },
  task: { re: /^(\s*)[-*+][ \t]+\[[ xX]\][ \t]+/, strip: true },
  ol: { re: /^(\s*)\d{1,9}[.)][ \t]+/, strip: true },
  quote: { re: /^(\s*)>[ \t]?/, strip: false },
};
const LIST_KINDS = ['ul', 'task', 'ol'];

// kind: ul | ol | task | quote. 모든 (빈 줄 아닌) 줄에 이미 있으면 걷어 내고, 아니면 붙인다(목록끼리는 서로 바꿈)
export function toggleLinePrefix(text, s, e, kind) {
  const K = KINDS[kind];
  return mapLines(text, s, e, (lines) => {
    const idx = lines.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) {
      const only = lines.slice();
      only[0] = (kind === 'ol' ? '1. ' : kind === 'task' ? '- [ ] ' : kind === 'quote' ? '> ' : '- ') + (only[0] || '');
      return only;
    }
    const has = idx.every((i) => K.re.test(lines[i]));
    let n = 0;
    return lines.map((l) => {
      if (!l.trim()) return l;
      if (has) return l.replace(K.re, '$1');
      let body = l;
      if (kind !== 'quote') for (const k of LIST_KINDS) body = body.replace(KINDS[k].re, '$1');
      const indent = /^\s*/.exec(body)[0];
      body = body.slice(indent.length);
      n++;
      const pre = kind === 'ol' ? n + '. ' : kind === 'task' ? '- [ ] ' : kind === 'quote' ? '> ' : '- ';
      return indent + pre + body;
    });
  });
}

// 줄 앞 목록 종류(리본의 눌림 표시용)
export function lineKindAt(text, pos) {
  const { from, to } = lineRange(text, pos, pos);
  const l = text.slice(from, to);
  if (KINDS.task.re.test(l)) return 'task';
  if (KINDS.ul.re.test(l)) return 'ul';
  if (KINDS.ol.re.test(l)) return 'ol';
  if (KINDS.quote.re.test(l)) return 'quote';
  return '';
}

// 체크리스트 한 줄의 체크 표시를 뒤집는다
export function toggleTaskCheck(text, pos) {
  const { from, to } = lineRange(text, pos, pos);
  const line = text.slice(from, to);
  const m = /^(\s*[-*+][ \t]+\[)([ xX])(\][ \t])/.exec(line);
  if (!m) return null;
  const at = from + m[1].length;
  const nx = m[2] === ' ' ? 'x' : ' ';
  return { from: at, to: at + 1, insert: nx, selStart: pos, selEnd: pos };
}

// ---- 블록 삽입 ----
// 지금 줄 끝 뒤에 빈 줄을 두고 블록을 넣는다. 선택이 있으면 그 줄들 뒤에 넣는다.
function insertBlock(text, s, e, block, caretInBlock) {
  const { to } = lineRange(text, s, e);
  const before = text.slice(0, to);
  const after = text.slice(to);
  const lead = before.length === 0 || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const tail = after.startsWith('\n\n') || after.length === 0 ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const insert = lead + block + tail;
  const base = to + lead.length;
  const c = caretInBlock || [block.length, block.length];
  return { from: to, to, insert, selStart: base + c[0], selEnd: base + c[1] };
}

export function insertHr(text, s, e) {
  return insertBlock(text, s, e, '---');
}

export function insertTable(text, s, e, rows, cols) {
  rows = Math.max(1, Math.min(50, rows | 0));
  cols = Math.max(1, Math.min(20, cols | 0));
  const head = Array.from({ length: cols }, (_, i) => t('열 {n}', { n: i + 1 }));
  const line = (cells) => '| ' + cells.join(' | ') + ' |';
  const body = Array.from({ length: Math.max(0, rows - 1) }, () => line(Array.from({ length: cols }, () => '   ')));
  const block = [line(head), line(Array.from({ length: cols }, () => '---')), ...body].join('\n');
  const first = block.indexOf(head[0]);
  return insertBlock(text, s, e, block, [first, first + head[0].length]);
}

export function insertCodeBlock(text, s, e, lang = '') {
  [s, e] = clampSel(text, s, e);
  const { from, to } = lineRange(text, s, e);
  const lines = text.slice(from, to).split('\n');
  const fence = /^\s*(```|~~~)/;
  // 선택한 줄이 이미 코드 블록 전체(맨 위와 맨 아래가 울타리)면 울타리만 걷어 낸다
  if (lines.length >= 2 && fence.test(lines[0]) && fence.test(lines[lines.length - 1])) {
    const inner = lines.slice(1, -1).join('\n');
    return { from, to, insert: inner, selStart: from, selEnd: from + inner.length };
  }
  if (e === s) {
    const ins = '```' + lang + '\n\n```';
    const nonEmpty = !!text.slice(from, to).trim();
    const base = nonEmpty ? to : from;
    const pre = nonEmpty ? '\n' : '';
    return { from: base, to: base, insert: pre + ins, selStart: base + pre.length + 4 + lang.length, selEnd: base + pre.length + 4 + lang.length };
  }
  const ins = '```' + lang + '\n' + lines.join('\n') + '\n```';
  return { from, to, insert: ins, selStart: from + 4 + lang.length, selEnd: from + 4 + lang.length + lines.join('\n').length };
}

// ---- 링크, 그림 ----
// http, https, mailto, 쪽 안 이동(#), 상대 경로만. 그 밖의 방식(javascript:, data:, file: ...)은 null.
export function normalizeUrl(u) {
  let v = String(u == null ? '' : u).trim();
  if (!v || /[\u0000-\u001f<>]/.test(v)) return null;
  const compact = v.replace(/[\s\u0000- \u007f- ]+/g, '').toLowerCase();
  if (/^(javascript|vbscript|livescript|data|file|blob):/.test(compact)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) {
    if (!/^(https?:|mailto:)/i.test(v)) return null;
  } else if (!/^[#/.]/.test(v)) {
    v = 'https://' + v;
  }
  return v.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
}

export function insertLink(text, s, e, url) {
  [s, e] = clampSel(text, s, e);
  const href = normalizeUrl(url);
  if (!href) return null;
  const label = (text.slice(s, e) || t('링크 글자')).replace(/[\[\]]/g, '');
  const ins = '[' + label + '](' + href + ')';
  return { from: s, to: e, insert: ins, selStart: s + 1, selEnd: s + 1 + label.length };
}

export const MD_IMG_MAX = 3 * 1024 * 1024; // 글 안에 넣는 그림 한 장의 상한(data 주소 길이가 아니라 원본 바이트)
export const SAFE_DATA_IMG = /^data:image\/(png|jpe?g|gif|bmp|webp);base64,[a-z0-9+/=]+$/i;
export function insertImage(text, s, e, dataUri, alt = '') {
  [s, e] = clampSel(text, s, e);
  const u = String(dataUri || '').trim();
  if (!SAFE_DATA_IMG.test(u)) return null;
  const a = String(alt || text.slice(s, e) || t('그림')).replace(/[\[\]\n\r]/g, ' ').slice(0, 100);
  const ins = '![' + a + '](' + u + ')';
  return { from: s, to: e, insert: ins, selStart: s + 2, selEnd: s + 2 + a.length };
}

// ---- 개요 ----
// 코드 울타리 안은 건너뛰고 ATX 제목(# ~ ######)과 밑줄 제목(=== / ---)을 모은다.
export function outline(text) {
  const out = [];
  const lines = String(text).split('\n');
  let fence = null;
  let off = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const l = raw.replace(/\r$/, '');
    const m = /^ {0,3}(`{3,}|~{3,})/.exec(l);
    if (m) {
      if (!fence) fence = m[1][0];
      else if (m[1][0] === fence) fence = null;
    } else if (!fence) {
      const h = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(l);
      if (h) out.push({ level: h[1].length, text: plainHeading(h[2]), line: i, offset: off });
      else if (i + 1 < lines.length && l.trim() && !/^\s*([-*+>]|\d+[.)])\s/.test(l) && /^ {0,3}(=+|-{2,})[ \t]*$/.test(lines[i + 1].replace(/\r$/, '')) && (i === 0 || !lines[i - 1].trim() || /^ {0,3}#{1,6}[ \t]/.test(lines[i - 1]))) {
        out.push({ level: lines[i + 1].trim()[0] === '=' ? 1 : 2, text: plainHeading(l.trim()), line: i, offset: off });
      }
    }
    off += raw.length + 1;
  }
  return out;
}
function plainHeading(s) {
  return s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '').trim();
}

// 글 통계(상태 줄)
export function stats(text) {
  const s = String(text);
  const words = (s.match(/[\p{L}\p{N}_]+/gu) || []).length;
  return { chars: [...s.replace(/\s/g, '')].length, words, lines: s ? s.split('\n').length : 0 };
}

// ---- 34C 리본 보강 ----
// 커서 자리(고른 글이 있으면 그 자리)에 글 넣기
export function insertAt(text, s, e, str) {
  [s, e] = clampSel(text, s, e);
  const ins = String(str == null ? '' : str);
  return { from: s, to: e, insert: ins, selStart: s + ins.length, selEnd: s + ins.length };
}
// 줄 들여쓰기(dir 1: 줄 앞에 공백 2칸, -1: 줄 앞 공백 최대 2칸 또는 탭 1개 빼기). 빈 줄은 그대로.
export function indentLines(text, s, e, dir) {
  return mapLines(text, s, e, (lines) => lines.map((l) => {
    if (!l.trim()) return l;
    if (dir > 0) return '  ' + l;
    return l.replace(/^(\t| {1,2})/, '');
  }));
}
// 고른 글의 대/소문자 바꾸기(고른 글이 없으면 null)
export function changeCaseEdit(text, s, e, mode) {
  [s, e] = clampSel(text, s, e);
  if (e <= s) return null;
  const ins = changeCase(text.slice(s, e), mode, s > 0 ? text[s - 1] : '');
  return { from: s, to: e, insert: ins, selStart: s, selEnd: e };
}
// 모두 바꾸기: 첫 일치부터 마지막 일치까지만 바꾸는 편집 서술자(바깥 글은 그대로). 일치가 없으면 null. count 도 돌려준다.
export function replaceAllEdit(text, find, rep) {
  if (!find) return null;
  const first = text.indexOf(find);
  if (first < 0) return null;
  const last = text.lastIndexOf(find) + find.length;
  const mid = text.slice(first, last);
  const parts = mid.split(find);
  const insert = parts.join(String(rep == null ? '' : rep));
  return { from: first, to: last, insert, selStart: first, selEnd: first + insert.length, count: parts.length - 1 };
}

// ---- 35B 각주 ----
// 커서 자리에 [^n] 참조를 넣고 문서 끝에 [^n]: 정의 줄을 붙인다. n 은 이미 쓴 숫자 이름의 다음 수.
// 편집 서술자 하나로 만들기 위해 커서부터 문서 끝까지를 한 범위로 바꾼다(그 사이 글은 그대로 다시 넣는다).
export function insertFootnote(text, s, e, body) {
  [s, e] = clampSel(text, s, e);
  let n = 0;
  for (const m of text.matchAll(/\[\^(\d{1,6})\]/g)) n = Math.max(n, Number(m[1]));
  n++;
  const ref = '[^' + n + ']';
  const tail = text.slice(e);
  const sep = tail.endsWith('\n\n') || (!tail && text.slice(0, s).endsWith('\n\n')) ? '' : tail.endsWith('\n') ? '\n' : '\n\n';
  const note = String(body == null || body === '' ? t('각주 내용') : body).replace(/[\r\n]+/g, ' ');
  const def = '[^' + n + ']: ' + note;
  const insert = ref + tail + sep + def + '\n';
  const defAt = s + ref.length + tail.length + sep.length + ('[^' + n + ']: ').length;
  return { from: s, to: text.length, insert, selStart: defAt, selEnd: defAt + note.length, n };
}
