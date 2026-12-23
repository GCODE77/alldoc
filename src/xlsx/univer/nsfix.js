// 55단계: openpyxl 등은 그림과 차트 XML 에 이름표(xdr:, c:) 없이 기본 이름공간만 쓴다. ExcelJS 는 이런 파일을 열다가 멈추므로 엑셀이 쓰는 이름표를 붙인다(DOM 없음).
const PRE = { 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing': 'xdr', 'http://schemas.openxmlformats.org/drawingml/2006/chart': 'c', 'http://schemas.openxmlformats.org/drawingml/2006/main': 'a' };
export function prefixed(xml) {
  if (!/<[\w.-]+(?=[\s>])[^>]*\sxmlns="/.test(xml)) return xml;
  const stack = [''];
  return xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w.-]+(?::[\w.-]+)?)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>/g, (m, close, name, attrs, self) => {
    if (!name) return m;
    const tag = (p) => (p && !name.includes(':') ? p + ':' + name : name);
    if (close) return '</' + tag(stack.length > 1 ? stack.pop() : '') + '>';
    let p = stack[stack.length - 1];
    let a = attrs;
    const own = /\sxmlns=(?:"([^"]*)"|'([^']*)')/.exec(attrs);
    if (own) {
      p = PRE[own[1] ?? own[2]] || '';
      if (p) a = attrs.replace(own[0], new RegExp('\\sxmlns:' + p + '=').test(attrs) ? '' : ' xmlns:' + p + '="' + (own[1] ?? own[2]) + '"');
    }
    if (!self) stack.push(p);
    return '<' + tag(p) + a + self + '>';
  });
}
