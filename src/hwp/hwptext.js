// 문단 글자 수정을 "바뀐 가운데 부분만" 지우고 넣는 범위로 바꾼다. 앞과 뒤의 같은 글자는 건드리지 않아
// 한글 문서 안의 글자 서식이 최대한 유지된다. DOM 에 의존하지 않는다.
// 반환: { at: 시작 위치(UTF-16 단위), del: 지울 길이, ins: 넣을 글자 }
export function replaceMiddle(oldText, newText) {
  const a = oldText;
  const b = newText;
  let pre = 0;
  const max = Math.min(a.length, b.length);
  while (pre < max && a.charCodeAt(pre) === b.charCodeAt(pre)) pre++;
  // 서로게이트 쌍 한가운데를 자르지 않는다
  if (pre > 0 && pre < max + 1) {
    const c = a.charCodeAt(pre - 1);
    if (c >= 0xd800 && c <= 0xdbff) pre--;
  }
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a.charCodeAt(a.length - 1 - suf) === b.charCodeAt(b.length - 1 - suf)) suf++;
  if (suf > 0) {
    const c = a.charCodeAt(a.length - suf);
    if (c >= 0xdc00 && c <= 0xdfff) suf--;
  }
  return { at: pre, del: a.length - pre - suf, ins: b.slice(pre, b.length - suf) };
}
