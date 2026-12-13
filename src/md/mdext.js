// 35B: 마크다운 확장 문법(자체 구현, 새 의존성 없음). markdown-it 에 규칙만 더한다.
//   ==글== 형광(mark), ^글^ 위 첨자(sup), ~글~ 아래 첨자(sub, ~~취소선~~ 과 겹치지 않게 한 글자 물결만), [^이름] 각주 참조와 [^이름]: 내용 각주 정의.
// 만드는 HTML 은 mdsafe.js 의 허용 목록 통과기를 다시 거친다(허용 태그 sup, sub, mark 와 각주용 class 값만 통과).
// 각주 번호는 처음 참조한 순서대로 1, 2, 3 ... 이다. 참조하지 않은 정의와 정의가 없는 참조는 보이지 않거나 글자 그대로 남는다.

const MAX_FN = 500;

// 같은 줄 안에서 marker 로 감싼 글(빈 글 아님, 앞뒤 공백 없음)의 끝 위치. 없으면 -1
function findClose(src, from, max, marker, noSpace) {
  for (let i = from; i < max; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === '\n') return -1;
    if (noSpace && /\s/.test(c)) return -1;
    if (src.startsWith(marker, i)) {
      if (i === from) return -1;
      if (/\s/.test(src[from]) || /\s/.test(src[i - 1])) return -1;
      return i;
    }
  }
  return -1;
}

function markRule(state, silent) {
  const s = state.src;
  const p = state.pos;
  if (s.charCodeAt(p) !== 0x3d || s.charCodeAt(p + 1) !== 0x3d || s.charCodeAt(p + 2) === 0x3d) return false;
  const end = findClose(s, p + 2, state.posMax, '==', false);
  if (end < 0 || s.charCodeAt(end + 2) === 0x3d) return false;
  if (!silent) {
    const max = state.posMax;
    state.push('mark_open', 'mark', 1).markup = '==';
    state.pos = p + 2;
    state.posMax = end;
    state.md.inline.tokenize(state);
    state.posMax = max;
    state.push('mark_close', 'mark', -1).markup = '==';
  }
  state.pos = end + 2;
  return true;
}

// ^글^ 과 ~글~ : 공백 없는 한 낱말만(markdown-it-sup/sub 과 같은 규칙). 안은 글자 그대로.
function scriptRule(ch, tag) {
  return (state, silent) => {
    const s = state.src;
    const p = state.pos;
    if (s[p] !== ch) return false;
    if (ch === '~' && (s[p + 1] === '~' || s[p - 1] === '~')) return false;
    if (ch === '^' && s[p + 1] === ']') return false;
    const end = findClose(s, p + 1, state.posMax, ch, true);
    if (end < 0) return false;
    if (ch === '~' && s[end + 1] === '~') return false;
    if (!silent) {
      state.push(tag + '_open', tag, 1).markup = ch;
      const tk = state.push('text', '', 0);
      tk.content = s.slice(p + 1, end).replace(/\\([ \\!"#$%&'()*+,./:;<=>?@[\]^_`{|}~-])/g, '$1');
      state.push(tag + '_close', tag, -1).markup = ch;
    }
    state.pos = end + 1;
    return true;
  };
}

// 36B: 원시 태그 <sup>…</sup>, <sub>…</sub> 만 첨자로 인정한다(속성이 붙은 태그와 다른 태그는 지금처럼 글자). 안은 보통 인라인 문법.
function rawScriptRule(state, silent) {
  const s = state.src;
  const p = state.pos;
  if (s[p] !== '<') return false;
  const m = /^<(sup|sub)>/i.exec(s.slice(p, p + 5));
  if (!m) return false;
  const tag = m[1].toLowerCase();
  const close = '</' + tag + '>';
  const end = s.slice(p + 5, state.posMax).toLowerCase().indexOf(close);
  if (end <= 0) return false;
  const inner = s.slice(p + 5, p + 5 + end);
  if (/<\/?(sup|sub)>/i.test(inner)) return false; // 겹친 태그는 첨자로 보지 않는다
  if (!silent) {
    const max = state.posMax;
    state.push(tag + '_open', tag, 1).markup = '<' + tag + '>';
    state.pos = p + 5;
    state.posMax = p + 5 + end;
    state.md.inline.tokenize(state);
    state.posMax = max;
    state.push(tag + '_close', tag, -1).markup = close;
  }
  state.pos = p + 5 + end + close.length;
  return true;
}

const LABEL = /^\[\^([^\]\s]{1,40})\]/;

function fnRefRule(state, silent) {
  const s = state.src;
  const p = state.pos;
  if (s[p] !== '[' || s[p + 1] !== '^') return false;
  const m = LABEL.exec(s.slice(p, Math.min(state.posMax, p + 44)));
  if (!m) return false;
  const env = state.env;
  const defs = env && env.fnDefs;
  if (!defs || !defs.has(m[1])) return false;
  if (!silent) {
    if (!env.fnOrder) env.fnOrder = [];
    let n = env.fnOrder.indexOf(m[1]);
    if (n < 0) {
      if (env.fnOrder.length >= MAX_FN) return false;
      env.fnOrder.push(m[1]);
      n = env.fnOrder.length - 1;
    }
    const tk = state.push('footnote_ref', '', 0);
    tk.meta = { n: n + 1 };
  }
  state.pos = p + m[0].length;
  return true;
}

// [^이름]: 내용 (다음 줄부터 들여쓴 줄은 이어지는 내용). 토큰은 만들지 않고 env 에 담는다.
function fnDefRule(state, startLine, endLine, silent) {
  const start = state.bMarks[startLine] + state.tShift[startLine];
  const max = state.eMarks[startLine];
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const line = state.src.slice(start, max);
  const m = /^\[\^([^\]\s]{1,40})\]:[ \t]?/.exec(line);
  if (!m) return false;
  if (silent) return true;
  const parts = [line.slice(m[0].length)];
  let next = startLine + 1;
  while (next < endLine) {
    const s0 = state.bMarks[next] + state.tShift[next];
    const e0 = state.eMarks[next];
    if (s0 >= e0) break; // 빈 줄에서 끝
    if (state.sCount[next] - state.blkIndent < 2) break;
    parts.push(state.src.slice(s0, e0));
    next++;
  }
  const env = state.env;
  if (!env.fnDefs) env.fnDefs = new Map();
  if (!env.fnDefs.has(m[1])) env.fnDefs.set(m[1], { content: parts.join('\n'), map: [startLine, next] });
  state.line = next;
  return true;
}

// 문서 끝에 각주 목록 토큰을 붙인다(참조한 것만, 참조 순서대로)
function fnTail(state) {
  const env = state.env;
  if (!env || !env.fnOrder || !env.fnOrder.length) return;
  const T = state.Token;
  const push = (type, tag, nesting) => { const tk = new T(type, tag, nesting); state.tokens.push(tk); return tk; };
  push('footnote_block_open', 'ol', 1);
  env.fnOrder.forEach((label) => {
    const d = env.fnDefs.get(label);
    push('footnote_item_open', 'li', 1);
    const inl = push('inline', '', 0);
    inl.content = d.content;
    inl.map = d.map;
    inl.children = [];
    // 각주 안의 각주 참조는 다시 세지 않는다
    const sub = { fnDefs: new Map() };
    state.md.inline.parse(d.content, state.md, sub, inl.children);
    push('footnote_item_close', 'li', -1);
  });
  push('footnote_block_close', 'ol', -1);
}

export function useMdExt(md) {
  md.block.ruler.before('reference', 'footnote_def', fnDefRule, { alt: ['paragraph', 'reference'] });
  md.inline.ruler.before('link', 'footnote_ref', fnRefRule);
  md.inline.ruler.before('emphasis', 'mark', markRule);
  md.inline.ruler.before('emphasis', 'raw_script', rawScriptRule);
  md.inline.ruler.before('emphasis', 'sup', scriptRule('^', 'sup'));
  md.inline.ruler.before('strikethrough', 'sub', scriptRule('~', 'sub'));
  md.core.ruler.after('inline', 'footnote_tail', fnTail);
  md.renderer.rules.footnote_ref = (tokens, idx) => '<sup class="fn-ref">[' + tokens[idx].meta.n + ']</sup>';
  md.renderer.rules.footnote_block_open = () => '<ol class="footnotes">\n';
  md.renderer.rules.footnote_block_close = () => '</ol>\n';
  md.renderer.rules.footnote_item_open = () => '<li>';
  md.renderer.rules.footnote_item_close = () => '</li>\n';
  return md;
}
