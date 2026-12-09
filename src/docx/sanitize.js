// mammoth 가 만든 HTML 을 화면에 넣기 전에 걸러낸다(문서 내용은 믿지 않는다). 허용한 태그와 속성만 남긴다.
// 반환: DocumentFragment. 링크는 http, https, mailto 만 남기고 새 창으로 열게 한다. 그림은 data:image 만 허용한다.
const ALLOWED = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'STRONG', 'EM', 'B', 'I', 'U', 'S', 'SUB', 'SUP', 'BR', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'A', 'IMG', 'BLOCKQUOTE', 'SPAN', 'DIV']);
const KEEP_ATTR = { A: ['href'], IMG: ['src', 'alt'], TD: ['colspan', 'rowspan'], TH: ['colspan', 'rowspan'] };

export function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html');
  const out = document.createDocumentFragment();
  const walk = (src, dst) => {
    for (const n of [...src.childNodes]) {
      if (n.nodeType === 3) {
        dst.appendChild(document.createTextNode(n.nodeValue));
      } else if (n.nodeType === 1) {
        const tag = n.tagName;
        if (!ALLOWED.has(tag)) {
          // 허용하지 않는 태그는 버리되, 안의 글자는 살린다(script, style 은 글자도 버린다)
          if (tag !== 'SCRIPT' && tag !== 'STYLE') walk(n, dst);
          continue;
        }
        const c = document.createElement(tag.toLowerCase());
        for (const a of KEEP_ATTR[tag] || []) {
          const v = n.getAttribute(a);
          if (v == null) continue;
          if (a === 'href') {
            if (/^(https?:|mailto:)/i.test(v.trim())) {
              c.setAttribute('href', v.trim());
              c.setAttribute('target', '_blank');
              c.setAttribute('rel', 'noopener noreferrer');
            }
          } else if (a === 'src') {
            if (/^data:image\/(png|jpe?g|gif|bmp|webp);base64,/i.test(v.trim())) c.setAttribute('src', v.trim());
          } else if (/^\d+$/.test(v)) c.setAttribute(a, v);
          else if (a === 'alt') c.setAttribute('alt', v.slice(0, 200));
        }
        if (tag === 'IMG' && !c.getAttribute('src')) continue; // 허용하지 않는 그림 주소는 버린다
        walk(n, c);
        dst.appendChild(c);
      }
    }
  };
  walk(doc.body, out);
  return out;
}
