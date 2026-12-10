// 텍스트 찾기/바꾸기 순수 함수(28단계). DOM 없음, Node 시험 가능.
const MAX_HITS = 200000;

function esc(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function makeRe(query, { matchCase = false } = {}) {
  if (!query) return null;
  return new RegExp(esc(query), matchCase ? 'g' : 'gi');
}

// 모든 일치의 시작 위치(겹치지 않게)
export function findAll(text, query, opts) {
  const re = makeRe(query, opts);
  if (!re) return [];
  const out = [];
  let m;
  const s = String(text);
  while ((m = re.exec(s)) && out.length < MAX_HITS) {
    out.push(m.index);
    if (m[0].length === 0) re.lastIndex++;
  }
  return out;
}

// from 위치 이후(뒤로면 이전)의 가장 가까운 일치. 끝에 닿으면 처음부터 한 바퀴 돈다. 없으면 -1.
export function nextMatch(text, query, from, { matchCase = false, backward = false } = {}) {
  const hits = findAll(text, query, { matchCase });
  if (!hits.length) return -1;
  if (!backward) {
    const h = hits.find((p) => p >= from);
    return h === undefined ? hits[0] : h;
  }
  let prev = -1;
  for (const p of hits) if (p < from) prev = p;
  return prev < 0 ? hits[hits.length - 1] : prev;
}

// 모두 바꾸기. 바꿀 글은 글자 그대로($ 패턴 없음). { text, count }
export function replaceAll(text, query, repl, opts) {
  const re = makeRe(query, opts);
  if (!re) return { text: String(text), count: 0 };
  let count = 0;
  const out = String(text).replace(re, () => { count++; return repl; });
  return { text: out, count };
}

// 위치 -> { line, col }(1부터)
export function lineCol(text, pos) {
  const s = String(text).slice(0, Math.max(0, pos));
  const i = s.lastIndexOf('\n');
  let line = 1;
  for (let k = 0; k < s.length; k++) if (s.charCodeAt(k) === 10) line++;
  return { line, col: s.length - i };
}

// 줄 번호(1부터) -> 그 줄 시작 위치. 범위를 벗어나면 마지막 줄.
export function lineStart(text, line) {
  const s = String(text);
  let pos = 0;
  for (let n = 1; n < line; n++) {
    const i = s.indexOf('\n', pos);
    if (i < 0) return pos;
    pos = i + 1;
  }
  return pos;
}
