// 뷰어가 만든 SVG 요소(svgsafe 의 허용 목록으로 만든 것)를 내보내기용 문자열로 바꾼다. xmlns 속성은 직렬화기가 알맞게 다시 붙이므로 먼저 뗀다(중복 선언 방지).
export function serializeSvgElement(el) {
  const c = el.cloneNode(true);
  c.removeAttribute('xmlns');
  return new XMLSerializer().serializeToString(c);
}
