// 23단계(브라우저 전용): 인쇄. 인쇄 전용 컨테이너(#print-root)에 내용을 만들고 window.print() 를 부른다.
// 화면에서는 컨테이너가 숨겨져 있고(shell.css), 인쇄할 때만 앱 화면을 숨기고 컨테이너만 보인다. 내용은 createElement + textContent 로만 만든다(innerHTML 없음).
const SAFE_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'blockquote', 'pre', 'code', 'strong', 'b', 'em', 'i', 's', 'del', 'br', 'hr', 'a', 'img', 'div', 'section', 'article']);

// 트리(core.htmlToTree) -> DOM 조각. 허용하지 않는 태그는 안의 글만 남긴다. 링크는 http, https, mailto 만, 그림은 data:image 만(트리 단계에서 이미 걸렀다).
export function treeToDom(nodes, doc = document) {
  const frag = doc.createDocumentFragment();
  const build = (list, parent) => {
    for (const n of list) {
      if (typeof n === 'string') { parent.appendChild(doc.createTextNode(n)); continue; }
      if (n.tag === 'line') {
        const d = doc.createElement('div');
        d.className = 'pr-line';
        build(n.children, d);
        parent.appendChild(d);
        continue;
      }
      if (!SAFE_TAGS.has(n.tag)) { build(n.children, parent); continue; }
      const e = doc.createElement(n.tag);
      if (n.tag === 'a' && n.attrs.href) e.setAttribute('href', n.attrs.href);
      if (n.tag === 'img') {
        if (!n.attrs.src) continue;
        e.setAttribute('src', n.attrs.src);
        e.setAttribute('alt', n.attrs.alt || '');
      }
      if ((n.tag === 'td' || n.tag === 'th') && n.attrs.colspan) e.setAttribute('colspan', n.attrs.colspan);
      if (n.tag === 'ol' && n.attrs.start) e.setAttribute('start', n.attrs.start);
      build(n.children, e);
      parent.appendChild(e);
    }
  };
  build(nodes, frag);
  return frag;
}

// 표(2차원 글 배열) -> <table>
export function rowsToTable(rows, doc = document) {
  const table = doc.createElement('table');
  table.className = 'pr-table';
  const body = doc.createElement('tbody');
  for (const r of rows) {
    const tr = doc.createElement('tr');
    for (const v of r) {
      const td = doc.createElement('td');
      td.textContent = v === null || v === undefined ? '' : String(v);
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
  table.appendChild(body);
  return table;
}

let current = null;
function cleanup() {
  if (!current) return;
  const c = current;
  current = null;
  clearTimeout(c.timer);
  window.removeEventListener('afterprint', c.done);
  c.root.remove();
  document.documentElement.classList.remove('printing');
  document.title = c.title;
  for (const u of c.urls) URL.revokeObjectURL(u);
}

// content: 인쇄할 노드(조각 가능). urls: 인쇄 뒤에 해제할 blob 주소들. mode: 'doc'(기본) | 'screen'(화면 그대로: 앱 화면에서 활성 탭만)
export async function printContent(content, { title = '', urls = [], cls = 'print-doc' } = {}) {
  cleanup();
  const root = document.createElement('div');
  root.id = 'print-root';
  root.className = cls;
  root.appendChild(content);
  document.body.appendChild(root);
  const done = () => cleanup();
  current = { root, urls, title: document.title, done, timer: setTimeout(done, 10 * 60 * 1000) };
  if (title) document.title = title; // 인쇄 대화상자의 "PDF 로 저장" 기본 이름
  document.documentElement.classList.add('printing');
  window.addEventListener('afterprint', done);
  // 그림이 다 불러와진 뒤에 인쇄 대화상자를 연다
  const imgs = [...root.querySelectorAll('img')];
  await Promise.all(imgs.map((im) => (im.decode ? im.decode().catch(() => {}) : Promise.resolve())));
  await new Promise((r) => setTimeout(r, 60));
  window.print();
}

// 화면 그대로 인쇄(앱의 바깥 장식을 숨기고 열려 있는 문서만): 쪽을 직접 만들지 못하는 형식(발표 자료, 한글, 전자책)용
export async function printScreen(title = '') {
  cleanup();
  const prevTitle = document.title;
  if (title) document.title = title;
  document.documentElement.classList.add('print-screen');
  const done = () => {
    window.removeEventListener('afterprint', done);
    document.documentElement.classList.remove('print-screen');
    document.title = prevTitle;
  };
  window.addEventListener('afterprint', done);
  setTimeout(done, 10 * 60 * 1000);
  await new Promise((r) => setTimeout(r, 60));
  window.print();
}

export function printAvailable() {
  return typeof window !== 'undefined' && typeof window.print === 'function';
}
