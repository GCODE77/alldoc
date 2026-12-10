// 편집용 가상 노드. DOM 과 같은 모양({t: 태그, a: 속성, c: 자식(글자 또는 노드)})이라 브라우저 없이도 읽기·쓰기·표 연산을 시험할 수 있다.
export function h(t, a, c) {
  return { t, a: a || {}, c: c || [] };
}
export const isEl = (n) => n !== null && typeof n === 'object';

// 서명: 구조가 같으면 같은 글자열. 화면에서만 쓰는 속성(data-ui-*, data-num)은 뺀다.
// 원문 보관 칩(data-raw)은 안쪽(보이기 위한 글자·그림)을 보지 않는다.
export function sig(n) {
  if (!isEl(n)) return '\u0001' + n;
  let s = '<' + n.t;
  const keys = Object.keys(n.a).filter((k) => !k.startsWith('data-ui-') && k !== 'data-num').sort();
  for (const k of keys) s += ' ' + k + '=' + JSON.stringify(String(n.a[k]));
  s += '>';
  if (n.a['data-raw'] === undefined) for (const c of n.c) s += sig(c);
  return s + '</>';
}

// 인접한 글자 노드를 합치고 빈 글자는 버린다
export function normalizeChildren(list) {
  const out = [];
  for (const c of list) {
    if (typeof c === 'string') {
      if (c === '') continue;
      if (typeof out[out.length - 1] === 'string') out[out.length - 1] += c;
      else out.push(c);
    } else out.push(c);
  }
  return out;
}

// 화면에 보이는 글자(원문 보관 칩은 data-text, 줄바꿈은 \n)
export function textOfNode(n) {
  if (!isEl(n)) return n;
  if (n.a['data-raw'] !== undefined) return n.a['data-text'] || '';
  if (n.t === 'br') return '\n';
  let s = '';
  for (const c of n.c) s += textOfNode(c);
  return s;
}
