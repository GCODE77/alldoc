// 34C 리본 공통 글 명령(대/소문자 바꾸기, 날짜·시간 글, 특수문자 목록). 워드, PPT, 한글, 마크다운, HTML 편집기가 함께 쓴다.
// changeCase 와 dateStrings 는 DOM 이 없어 Node 시험 가능. changeCaseInRange 는 고른 범위의 글자 노드만 제자리에서 고쳐 서식을 그대로 둔다.
import { N_, t } from '../common/i18n.js';

export const CASE_MODES = [
  ['sentence', N_('문장 첫 글자만 대문자')],
  ['lower', N_('모두 소문자')],
  ['upper', N_('모두 대문자')],
  ['title', N_('단어 첫 글자 대문자')],
  ['toggle', N_('대/소문자 뒤집기')],
];

// 글자 수가 바뀌지 않는 변환만 한다(독일어 ß 처럼 길이가 바뀌는 글자는 그대로 둔다). 그래야 범위 안 노드를 제자리에서 고칠 수 있다.
const up1 = (c) => { const u = c.toUpperCase(); return u.length === c.length ? u : c; };
const lo1 = (c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; };
const isLetter = (c) => up1(c) !== lo1(c);

// prevChar: 고른 범위 바로 앞 글자(문장, 단어 시작 판단용). 없으면 '' 로 시작으로 본다.
export function changeCase(text, mode, prevChar = '') {
  const s = String(text == null ? '' : text);
  let out = '';
  let prev = prevChar || '';
  let sentenceStart = !prev || /[.!?\n]\s*$/.test(prev) || prev === '\n';
  for (const c of s) {
    let r = c;
    if (mode === 'upper') r = up1(c);
    else if (mode === 'lower') r = lo1(c);
    else if (mode === 'toggle') r = c === up1(c) ? lo1(c) : up1(c);
    else if (mode === 'title') r = (!prev || /[\s\-("'“‘[]/.test(prev)) ? up1(c) : lo1(c);
    else if (mode === 'sentence') {
      if (isLetter(c)) { r = sentenceStart ? up1(c) : lo1(c); sentenceStart = false; }
      else if (/[.!?]/.test(c)) sentenceStart = true;
      else if (c === '\n') sentenceStart = true;
    }
    out += r;
    prev = c;
  }
  return out;
}

// DOM 범위(Range)의 글자 노드를 제자리에서 바꾼다. 바뀐 글자 노드 수를 돌려준다.
export function changeCaseInRange(range, mode) {
  if (!range || range.collapsed) return 0;
  const root = range.commonAncestorContainer;
  const doc = (root.ownerDocument || root);
  const nodes = [];
  if (root.nodeType === 3) nodes.push(root);
  else {
    const w = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (range.intersectsNode(n)) nodes.push(n);
  }
  let count = 0;
  let prev = '';
  // 범위 앞 글자 한 자(문장 시작 판단)
  if (range.startContainer.nodeType === 3 && range.startOffset > 0) prev = range.startContainer.nodeValue[range.startOffset - 1];
  for (const n of nodes) {
    const v = n.nodeValue || '';
    const a = n === range.startContainer ? range.startOffset : 0;
    const b = n === range.endContainer ? range.endOffset : v.length;
    if (b <= a) continue;
    const mid = changeCase(v.slice(a, b), mode, prev);
    prev = v.slice(a, b).slice(-1) || prev;
    if (mid === v.slice(a, b)) continue;
    n.nodeValue = v.slice(0, a) + mid + v.slice(b);
    count++;
  }
  return count;
}

const pad = (n) => String(n).padStart(2, '0');
// 넣을 수 있는 날짜·시간 글 목록(같은 시각을 여러 모양으로)
export function dateStrings(d = new Date()) {
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const wd = [N_('일'), N_('월'), N_('화'), N_('수'), N_('목'), N_('금'), N_('토')][d.getDay()];
  const hh = d.getHours();
  const mm = pad(d.getMinutes());
  return [
    y + '-' + pad(m) + '-' + pad(day),
    y + '. ' + m + '. ' + day + '.',
    t('{y}년 {m}월 {d}일', { y, m, d: day }),
    t('{y}년 {m}월 {d}일 {w}요일', { y, m, d: day, w: t(wd) }),
    pad(hh) + ':' + mm,
    y + '-' + pad(m) + '-' + pad(day) + ' ' + pad(hh) + ':' + mm,
  ];
}

// 리본 특수문자 판(자주 쓰는 것만)
export const SYMBOLS = ['©', '®', '™', '°', '±', '×', '÷', '≠', '≤', '≥', '≈', '∞', '√', '∑', 'π', 'μ', 'Ω', '€', '£', '¥', '₩', '←', '↑', '→', '↓', '↔', '⇒', '★', '☆', '●', '○', '■', '□', '▲', '△', '◆', '◇', '※', '§', '¶', '•', '…', '·', '①', '②', '③', '④', '⑤', '✓', '✗', '♥', '☎'];

// 리본 메뉴 항목 만들기 도우미
export const caseMenuItems = (run) => CASE_MODES.map(([m, l]) => ({ label: t(l), run: () => run(m) }));
export const dateMenuItems = (run) => () => dateStrings().map((s) => ({ label: s, run: () => run(s) }));
export const symbolMenuItems = (run) => SYMBOLS.map((c) => ({ label: c, run: () => run(c) }));
