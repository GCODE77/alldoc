// EPUB 장 문서(XHTML)를 화면에 넣을 안전한 DOM 으로 바꾼다(전용 허용 목록). 책 안의 CSS, 스크립트, 외부 주소는 모두 버린다.
// - 태그는 허용 목록만 새로 만들어 넣는다(속성은 복사하지 않고 아래 몇 개만 직접 설정).
// - 그림은 zip 안 항목을 resolveImage(path) 가 돌려주는 blob:/data: 주소로만 쓴다. 외부 주소 그림은 대체 글자로 바꾼다.
// - 링크: 책 안 다른 장 -> data-ep-path/data-ep-frag(눌러서 이동), http/https/mailto -> 새 창, 그 외는 글자만.
// - 문단 목록(epubmodel 의 scanChapter 와 같은 규칙)을 같이 만들어 눌러서 수정할 문단을 연결한다.
import { BLOCK, SKIP, normalizeText, resolveHref } from './epubmodel.js';
import { t } from '../common/i18n.js';

const ALLOWED = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'em', 'b', 'i', 'u', 's', 'sub', 'sup', 'small', 'cite', 'q', 'abbr', 'code', 'kbd', 'samp', 'var', 'mark', 'del', 'ins',
  'ruby', 'rt', 'rp', 'br', 'hr', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'a', 'img', 'blockquote', 'pre',
  'span', 'div', 'section', 'article', 'aside', 'figure', 'figcaption', 'header', 'footer', 'nav', 'main', 'address']);

const safeId = (v) => 'epid-' + String(v).replace(/[^\w.\-\u00a0-\uffff]/g, '_').slice(0, 120);

// opts: { chapterPath, resolveImage(path) -> url|null, hasChapter(path) -> bool }
// 반환 { fragment, domParas: [{ el, text }] }
export function renderChapter(xhtml, opts) {
  const doc = new DOMParser().parseFromString(xhtml, 'text/html');
  const root = document.createElement('div');
  const domParas = [];
  let cur = null;
  const finalize = () => {
    if (!cur) return;
    const text = normalizeText(cur.text);
    if (text) domParas.push({ el: cur.el, text });
    cur = null;
  };
  const addText = (s, blockOut) => {
    if (!cur) {
      if (/^[ \t\r\n\f]*$/.test(s)) return;
      cur = { el: blockOut, text: '' };
    }
    cur.text += s;
  };
  const walk = (src, dst, blockOut) => {
    for (const n of Array.from(src.childNodes)) {
      if (n.nodeType === 3) {
        addText(n.nodeValue, blockOut);
        dst.appendChild(document.createTextNode(n.nodeValue));
        continue;
      }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toLowerCase();
      if (SKIP.has(tag)) continue;
      if (tag === 'br') {
        if (cur) cur.text += ' ';
        dst.appendChild(document.createElement('br'));
        continue;
      }
      const isBlock = BLOCK.has(tag);
      if (isBlock) finalize();
      if (tag === 'img') {
        const r = resolveHref(opts.chapterPath, n.getAttribute('src') || '');
        const url = r ? opts.resolveImage(r.path) : null;
        if (url) {
          const im = document.createElement('img');
          im.setAttribute('src', url);
          im.setAttribute('alt', String(n.getAttribute('alt') || '').slice(0, 200));
          im.setAttribute('loading', 'lazy');
          dst.appendChild(im);
        } else {
          const sp = document.createElement('span');
          sp.className = 'ep-noimg';
          sp.textContent = (n.getAttribute('alt') ? t('[그림: {alt}]', { alt: String(n.getAttribute('alt')).slice(0, 80) }) : t('[그림]'));
          dst.appendChild(sp);
        }
        continue;
      }
      let out = null;
      if (ALLOWED.has(tag)) {
        out = document.createElement(tag);
        if (n.hasAttribute('id')) out.setAttribute('id', safeId(n.getAttribute('id')));
        if (tag === 'td' || tag === 'th') {
          for (const a of ['colspan', 'rowspan']) {
            const v = n.getAttribute(a);
            if (v && /^\d{1,3}$/.test(v)) out.setAttribute(a, v);
          }
        } else if (tag === 'ol') {
          const v = n.getAttribute('start');
          if (v && /^\d{1,6}$/.test(v)) out.setAttribute('start', v);
        } else if (tag === 'a') {
          const href = (n.getAttribute('href') || '').trim();
          if (/^(https?:|mailto:)/i.test(href)) {
            out.setAttribute('href', href);
            out.setAttribute('target', '_blank');
            out.setAttribute('rel', 'noopener noreferrer');
          } else {
            const r = resolveHref(opts.chapterPath, href);
            if (r && (r.path === opts.chapterPath || opts.hasChapter(r.path))) {
              out.setAttribute('href', '#');
              out.setAttribute('data-ep-path', r.path);
              out.setAttribute('data-ep-frag', r.frag);
            }
          }
        }
        dst.appendChild(out);
      }
      walk(n, out || dst, out && isBlock ? out : blockOut);
      if (isBlock) finalize();
    }
  };
  walk(doc.body || doc.documentElement, root, root);
  finalize();
  return { fragment: root, domParas };
}

// 화면 문단과 모델 문단을 차례로 맞춘다(글자가 같을 때만). 반환: el 마다 data-ep 지정. 연결한 수.
export function bindParagraphs(domParas, modelParas, rootEl) {
  let j = 0;
  let bound = 0;
  for (const d of domParas) {
    let k = -1;
    for (let q = j; q < Math.min(modelParas.length, j + 4); q++) {
      if (modelParas[q].text === d.text) { k = q; break; }
    }
    if (k < 0) continue;
    j = k + 1;
    if (d.el === rootEl || d.el.hasAttribute('data-ep') || modelParas[k].locked) continue;
    d.el.setAttribute('data-ep', String(k));
    bound++;
  }
  return bound;
}
