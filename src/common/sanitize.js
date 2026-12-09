// 문서 변환기(mammoth, rhwp)가 만든 HTML 을 화면에 넣기 전에 걸러낸다(문서 내용은 믿지 않는다). 허용한 태그와 속성만 남긴다.
// docx 보기와 한글 흐름 보기가 함께 쓴다. { style: true } 이면 안전한 글자 모양 속성(굵게, 기울임, 밑줄, 정렬. 색은 대비를 해칠 수 있어 버린다)만 style 로 남긴다.
// 반환: DocumentFragment. 링크는 http, https, mailto 만 남기고 새 창으로 열게 한다. 그림은 data:image 만 허용한다.
const ALLOWED = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'STRONG', 'EM', 'B', 'I', 'U', 'S', 'SUB', 'SUP', 'BR', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'A', 'IMG', 'BLOCKQUOTE', 'SPAN', 'DIV']);
const KEEP_ATTR = { A: ['href'], IMG: ['src', 'alt'], TD: ['colspan', 'rowspan'], TH: ['colspan', 'rowspan'] };

const STYLE_RULES = {
  'font-weight': /^(normal|bold|[1-9]00)$/i,
  'font-style': /^(normal|italic)$/i,
  'text-decoration': /^(none|underline|line-through|underline line-through|line-through underline)$/i,
  'text-align': /^(left|right|center|justify)$/i,
  'vertical-align': /^(top|middle|bottom)$/i,
};
export function cleanStyle(v) {
  const out = [];
  for (const decl of String(v || '').split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const k = decl.slice(0, i).trim().toLowerCase();
    const val = decl.slice(i + 1).trim();
    const rule = STYLE_RULES[k];
    if (rule && rule.test(val)) out.push(k + ':' + val);
  }
  return out.join(';');
}

export function sanitizeHtml(html, { style = false } = {}) {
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
        if (style) {
          const cs = cleanStyle(n.getAttribute('style'));
          if (cs) c.setAttribute('style', cs);
        }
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
