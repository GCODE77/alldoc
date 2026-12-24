// 50단계: 시트를 모양 그대로 인쇄한다. 열 너비, 행 높이, 색, 테두리, 병합, 숫자 서식에 그림, 차트, 도형을 얹은 표를 만든다.
// 그림과 도형은 그것이 놓인 칸 안에 넣는다. 쪽이 바뀌며 행이 밀려도 함께 움직인다.
import { geometry } from './chart/place.js';

export const MAX_PRINT_CELLS = 100_000;
const PAPER = { 1: [215.9, 279.4], 5: [215.9, 355.6], 8: [297, 420], 9: [210, 297], 11: [148, 210], 12: [257, 364], 13: [182, 257] };
const PX_MM = 96 / 25.4;
const BORDER = { 1: '1px solid', 2: '1px dotted', 3: '1px dotted', 4: '1px dashed', 5: '1px dashed', 6: '1px dashed', 7: '3px double', 8: '2px solid', 9: '2px dashed', 10: '2px dashed', 11: '2px dashed', 12: '2px dashed', 13: '3px solid' };

const ref = (s) => { const m = /^\$?([A-Z]{1,3})\$?(\d{1,7})(?::\$?([A-Z]{1,3})\$?(\d{1,7}))?$/i.exec(String(s || '').trim()); if (!m) return null; const c = (x) => [...x.toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1; const r = [m[2] - 1, c(m[1]), (m[4] || m[2]) - 1, c(m[3] || m[1])]; return { r0: Math.min(r[0], r[2]), c0: Math.min(r[1], r[3]), r1: Math.max(r[0], r[2]), c1: Math.max(r[1], r[3]) }; };

// 무엇을 어떤 크기로 찍을지(DOM 없음). over: 떠 있는 것들의 { left, top, width, height }(px). 찍을 것이 없으면 null
export function printPlan(snap, sid, over = []) {
  const sh = snap.sheets[sid];
  const g = geometry(sh);
  const styleOf = (s) => (typeof s === 'string' ? (snap.styles || {})[s] : s) || {};
  const setup = (sh.custom && sh.custom.xl && sh.custom.xl.pageSetup) || {};
  let r1 = -1; let c1 = -1;
  const grow = (r, c) => { r1 = Math.max(r1, r); c1 = Math.max(c1, c); };
  for (const [r, row] of Object.entries(sh.cellData || {})) {
    for (const [c, x] of Object.entries(row || {})) {
      if (!x) continue;
      const st = x.s ? styleOf(x.s) : {};
      if ((x.v != null && x.v !== '') || x.p || x.f || x.si || st.bg || st.bd) grow(Number(r), Number(c));
    }
  }
  for (const m of sh.mergeData || []) if (m.startRow <= r1 && m.startColumn <= c1) grow(m.endRow, m.endColumn);
  for (const o of over) grow(g.row.at(o.top + Math.max(0, o.height - 1))[0], g.col.at(o.left + Math.max(0, o.width - 1))[0]);
  const area = ref(String(setup.printArea || '').split('&&')[0].replace(/^.*!/, ''));
  const box = area ? { ...area, r1: Math.min(area.r1, Math.max(r1, area.r0)), c1: Math.min(area.c1, Math.max(c1, area.c0)) } : { r0: 0, c0: 0, r1, c1 };
  if (r1 < 0 || box.r1 < box.r0 || box.c1 < box.c0) return null;
  const span = (ax, a, b) => { const out = []; let p = ax.pos(a); for (let i = a; i <= b; i++) { const n = p + ax.size(i); if (n - p > 0) out.push({ i, at: p, size: n - p }); p = n; } return out; };
  if ((box.r1 - box.r0 + 1) * (box.c1 - box.c0 + 1) > MAX_PRINT_CELLS) return { tooBig: true };
  const rows = span(g.row, box.r0, box.r1);
  const cols = span(g.col, box.c0, box.c1);
  if (!rows.length || !cols.length) return null;
  const width = cols.reduce((a, x) => a + x.size, 0);
  // 종이: 파일의 설정을 따르고, 설정이 없는 넓은 표는 가로로
  const [pw, ph] = PAPER[setup.paperSize] || PAPER[9];
  const mg = setup.margins || {};
  const side = (k, d) => (typeof mg[k] === 'number' && mg[k] >= 0 && mg[k] < 4 ? mg[k] * 25.4 : d);
  const margin = [side('top', 12), side('right', 10), side('bottom', 12), side('left', 10)];
  const room = (w) => Math.max(40, w - margin[1] - margin[3]) * PX_MM;
  const land = setup.orientation ? setup.orientation === 'landscape' : room(pw) / width < 0.8;
  const own = typeof setup.scale === 'number' && setup.scale >= 10 && setup.scale <= 400 && !setup.fitToPage ? setup.scale / 100 : 1;
  const [w, h] = land ? [ph, pw] : [pw, ph];
  const scale = Math.min(own, room(w) / width);
  const tm = /^\$?(\d+):\$?(\d+)$/.exec(String(setup.printTitlesRow || ''));
  const titles = tm ? rows.filter((x) => x.i >= tm[1] - 1 && x.i < Number(tm[2])) : [];
  const head = tm && Number(tm[1]) - 1 <= box.r0 && Number(tm[2]) - 1 < box.r1 ? rows.filter((x) => x.i < Number(tm[2])).length : 0;
  return { rows, cols, width, scale, head, titles, repeat: titles.length > 0 && titles[titles.length - 1].i < box.r1, grid: !!setup.showGridLines, page: { size: [w, h], margin }, merges: (sh.mergeData || []).filter((m) => m.endRow >= box.r0 && m.startRow <= box.r1 && m.endColumn >= box.c0 && m.startColumn <= box.c1) };
}
// 떠 있는 것이 들어갈 칸: 그 자리의 보이는 행과 열. 범위 밖이면 null
export function hostOf(plan, o) {
  const pick = (list, v) => list.find((x) => v < x.at + x.size && v >= x.at - 0.01);
  const r = pick(plan.rows, o.top); const c = pick(plan.cols, o.left);
  return r && c ? { r: r.i, c: c.i, dx: o.left - c.at, dy: o.top - r.at } : null;
}

// 머리글, 바닥글: "&L왼쪽&C가운데&R오른쪽" -> 자리별 조각. 조각은 글이거나 { page } 또는 { pages }. 글꼴과 색 지정, 그림은 뺀다
export function headFoot(code, { name = '', sheet = '', now = new Date() } = {}) {
  const out = { l: [], c: [], r: [] };
  let at = 'c';
  const p2 = (n) => String(n).padStart(2, '0');
  const put = (x) => { const a = out[at]; if (typeof x === 'string' && typeof a[a.length - 1] === 'string') a[a.length - 1] += x; else if (x !== '') a.push(x); };
  for (const m of String(code || '').matchAll(/&&|&"[^"]*"|&K(?:[0-9A-Fa-f]{6}|\d\d[+-]\d{3})|&\d{1,3}|&[A-Za-z]|[^&]+|&/g)) {
    const k = m[0];
    if (k[0] !== '&') put(k.replace(/\r\n?/g, '\n'));
    else if (k === '&&') put('&');
    else if (/^&[LCR]$/i.test(k)) at = k[1].toLowerCase();
    else if (k === '&P') put({ page: 1 });
    else if (k === '&N') put({ pages: 1 });
    else if (k === '&D') put(now.getFullYear() + '-' + p2(now.getMonth() + 1) + '-' + p2(now.getDate()));
    else if (k === '&T') put(p2(now.getHours()) + ':' + p2(now.getMinutes()));
    else if (k === '&F') put(name);
    else if (k === '&A') put(sheet);
  }
  return out;
}
const headFootText = (parts, page, pages) => parts.map((x) => (typeof x === 'string' ? x : String(x.page ? page : pages))).join('');
const cssText = (parts) => parts.map((x) => (typeof x === 'string' ? '"' + x.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\a ').replace(/[<\u0000-\u001f]/g, ' ') + '"' : 'counter(' + (x.page ? 'page' : 'pages') + ')')).join(' ');

// 쪽마다 찍을 행(DOM 없음). 행을 자르지 않고, 되풀이할 제목 행을 앞에 붙인다
export function pageRows(plan) {
  const [, h] = plan.page.size;
  const room = Math.max(40, h - plan.page.margin[0] - plan.page.margin[2]) * PX_MM / plan.scale;
  const out = [];
  let cur = null; let used = 0;
  for (const r of plan.rows) {
    if (!cur || (used + r.size > room && cur.rows.length)) {
      const top = plan.titles.filter((t) => t.i < r.i && r.i > plan.titles[plan.titles.length - 1].i);
      const lead = top.reduce((a, t) => a + t.size, 0);
      cur = { titles: lead < room / 2 ? top : [], rows: [] };
      used = cur.titles.length ? lead : 0;
      out.push(cur);
    }
    cur.rows.push(r);
    used += r.size;
  }
  return out;
}

const plain = (p) => String((p && p.body && p.body.dataStream) || '').replace(/\r\n$/, '').replace(/\r/g, '\n');
// shown[r][c]: 화면에 보이는 글. floats: [{ left, top, width, height, node }]. 돌려주는 값: 인쇄할 노드
// live(r, c): 조건부 서식까지 입힌 칸 { s, dataBar }. info: 머리글에 쓸 { name, sheet }
export function buildPrintSheet(snap, sid, plan, shown, floats, { live = () => null, icon = () => '', info = {}, doc = document } = {}) {
  const sh = snap.sheets[sid];
  const styleOf = (s) => (typeof s === 'string' ? (snap.styles || {})[s] : s) || {};
  const font = (snap.custom && snap.custom.xlFont) || { name: 'Arial', size: 11 };
  const quote = (n) => '"' + String(n).replace(/["\\;{}]/g, '') + '", sans-serif';
  const mk = (tag, css, text) => { const e = doc.createElement(tag); Object.assign(e.style, css); if (text != null) e.textContent = text; return e; };
  const owner = new Map(); // 병합된 칸 -> 병합
  for (const m of plan.merges) for (const r of plan.rows) if (r.i >= m.startRow && r.i <= m.endRow) for (const c of plan.cols) if (c.i >= m.startColumn && c.i <= m.endColumn) owner.set(r.i + ',' + c.i, m);
  const cellOf = (r, c) => ((sh.cellData || {})[r] || {})[c];
  const textOf = (r, c) => { const x = cellOf(r, c); if (!x) return ''; if (x.p) return plain(x.p); const s = shown[r] && shown[r][c]; return s == null ? '' : String(s); };
  const root = mk('div', { zoom: String(plan.scale), width: plan.width + 'px', fontFamily: quote(font.name), fontSize: font.size + 'pt', lineHeight: '1.2' });
  const css = doc.createElement('style');
  css.textContent = '@page { size: ' + plan.page.size.join('mm ') + 'mm; margin: ' + plan.page.margin.map((v) => Math.round(v * 10) / 10 + 'mm').join(' ') + ';' + marginBoxes(sh, info) + ' }';
  const table = mk('table', { tableLayout: 'fixed', borderCollapse: 'collapse', width: plan.width + 'px' });
  const cg = doc.createElement('colgroup');
  for (const c of plan.cols) cg.append(mk('col', { width: c.size + 'px' }));
  const tds = new Map();
  const seen = new Set();
  const head = doc.createElement('thead'); const body = doc.createElement('tbody');
  // 되풀이할 제목이 맨 위 행이 아니면 그 앞부분은 따로 된 표로 먼저 놓는다(병합이 걸치면 나누지 않는다)
  const first = doc.createElement('tbody');
  const lead = plan.head || !plan.repeat ? 0 : plan.rows.findIndex((r) => r.i === plan.titles[0].i);
  const before = lead > 0 && !plan.merges.some((m) => m.startRow < plan.titles[0].i && m.endRow >= plan.titles[0].i) ? lead : 0;
  const headRows = plan.head || (before ? plan.titles.length : 0);
  plan.rows.forEach((r, n) => {
    const tr = mk('tr', { height: r.size + 'px', breakInside: 'avoid' });
    plan.cols.forEach((c, k) => {
      const m = owner.get(r.i + ',' + c.i);
      if (m && seen.has(m)) return;
      const [mr, mc] = m ? [m.startRow, m.startColumn] : [r.i, c.i];
      const x = cellOf(mr, mc);
      const now = live(mr, mc);
      const st = { ...(typeof sh.defaultStyle === 'object' ? sh.defaultStyle : null), ...(now && now.themeStyle), ...styleOf((sh.columnData || {})[mc] && sh.columnData[mc].s), ...styleOf((sh.rowData || {})[mr] && sh.rowData[mr].s), ...styleOf(x && x.s) };
      if (now && now.s && typeof now.s === 'object') Object.assign(st, now.s);
      const inR = m ? plan.rows.filter((y) => y.i >= m.startRow && y.i <= m.endRow) : [r];
      const inC = m ? plan.cols.filter((y) => y.i >= m.startColumn && y.i <= m.endColumn) : [c];
      const h = inR.reduce((a, y) => a + y.size, 0);
      const td = mk('td', { position: 'relative', height: h + 'px', verticalAlign: { 1: 'top', 2: 'middle' }[st.vt] || 'bottom', background: (st.bg && st.bg.rgb) || '' });
      if (m) { seen.add(m); td.colSpan = inC.length; td.rowSpan = inR.length; for (const y of inR) for (const z of inC) tds.set(y.i + ',' + z.i, { td, r: inR[0].i, c: inC[0].i }); } else tds.set(r.i + ',' + c.i, { td, r: r.i, c: c.i });
      if (plan.grid) td.style.border = '1px solid #bbb';
      // 병합한 칸의 오른쪽, 아래 테두리는 끝 칸에 적혀 있다
      const last = m ? styleOf((cellOf(m.endRow, m.endColumn) || {}).s) : st;
      for (const [k2, css2, from] of [['t', 'borderTop', st], ['l', 'borderLeft', st], ['r', 'borderRight', last], ['b', 'borderBottom', last]]) { const b = from.bd && from.bd[k2]; if (b && BORDER[b.s]) td.style[css2] = BORDER[b.s] + ' ' + ((b.cl && b.cl.rgb) || '#000'); }
      const bar = now && now.dataBar;
      if (bar && bar.value) {
        const zero = Math.max(0, Math.min(100, Number(bar.startPoint) || 0));
        const len = Math.min(100, Math.abs(bar.value)) * (bar.value > 0 ? 100 - zero : zero) / 100;
        td.append(mk('div', { position: 'absolute', top: '2px', bottom: '2px', left: (bar.value > 0 ? zero : zero - len) + '%', width: len + '%', background: bar.isGradient ? 'linear-gradient(' + (bar.value > 0 ? 'to right' : 'to left') + ', ' + bar.color + ', #fff)' : bar.color }));
      }
      // 조건부 서식 아이콘은 화면처럼 왼쪽 가운데에 놓는다
      const mark = now && now.iconSet;
      const pic = mark && icon(mark.iconType, mark.iconId);
      if (pic) { const im = mk('img', { position: 'absolute', left: '2px', top: 'calc(50% - 7.5px)', width: '15px', height: '15px' }); im.src = pic; im.alt = ''; td.append(im); }
      const hide = (mark && mark.isShowValue === false) || (bar && bar.isShowValue === false);
      const text = hide ? '' : textOf(mr, mc);
      if (text) {
        const num = x && !x.p && typeof x.v === 'number' && x.t !== 3;
        const al = { 1: 'left', 2: 'center', 3: 'right', 4: 'justify' }[st.ht] || (num ? 'right' : x && x.t === 3 ? 'center' : 'left');
        const wrap = st.tb === 3 || /\n/.test(text);
        // 엑셀처럼 옆 칸이 비어 있으면 글이 옆으로 넘친다
        const near = (d) => { const z = plan.cols[k + d]; return z && !m ? !!textOf(r.i, z.i) || owner.has(r.i + ',' + z.i) : !!m; };
        const cut = (al !== 'right' && near(1)) || (al !== 'left' && near(-1));
        const box = mk('div', { position: 'relative', display: wrap ? 'block' : 'flex', justifyContent: { center: 'center', right: 'flex-end' }[al] || 'flex-start', textAlign: al, whiteSpace: wrap ? 'pre-wrap' : 'pre', overflowWrap: 'anywhere', maxHeight: h + 'px', overflowY: 'clip', overflowX: cut ? 'clip' : 'visible', padding: '0 2px', paddingLeft: 2 + ((st.pd && st.pd.l) || 0) + 'px',
          fontFamily: st.ff ? quote(st.ff) : '', fontSize: st.fs ? st.fs + 'pt' : '', fontWeight: st.bl ? '700' : '', fontStyle: st.it ? 'italic' : '', color: (st.cl && st.cl.rgb) || '', textDecoration: [st.ul && st.ul.s ? 'underline' : '', st.st && st.st.s ? 'line-through' : ''].filter(Boolean).join(' '), writingMode: st.tr && st.tr.v ? 'vertical-rl' : '' });
        const a = st.tr && !st.tr.v ? Number(st.tr.a) || 0 : 0;
        box.append(mk('span', { flex: 'none', ...(a ? { display: 'inline-block', transform: 'rotate(' + -a + 'deg)' } : {}) }, text));
        td.append(box);
      }
      tr.append(td);
    });
    (n < before ? first : n < before + headRows ? head : body).append(tr);
  });
  for (const f of floats) {
    const at = hostOf(plan, f);
    const host = at && tds.get(at.r + ',' + at.c);
    if (!host) continue;
    const r = plan.rows.find((y) => y.i === host.r); const c = plan.cols.find((y) => y.i === host.c);
    const wrap = mk('div', { position: 'absolute', left: f.left - c.at + 'px', top: f.top - r.at + 'px', width: f.width + 'px', height: f.height + 'px', zIndex: '1', lineHeight: 'normal' });
    // 칸의 세로 맞춤이 자리에 영향을 주지 않게 칸 전체를 덮는 상자에 넣는다
    let layer = host.td.querySelector(':scope > .pr-float');
    if (!layer) { layer = mk('div', { position: 'absolute', left: '0', top: '0', width: '0', height: '0' }); layer.className = 'pr-float'; host.td.append(layer); }
    wrap.append(f.node);
    layer.append(wrap);
  }
  if (before) { const top = table.cloneNode(false); top.append(cg.cloneNode(true), first); root.append(top); }
  if (headRows) table.append(cg, head, body); else table.append(cg, body);
  root.append(table);
  const out = doc.createElement('div');
  out.append(css, root);
  return out;
}
const setupOf = (sh) => (sh.custom && sh.custom.xl && sh.custom.xl.headerFooter) || {};
function marginBoxes(sh, info) {
  const hf = setupOf(sh);
  let css = '';
  for (const [side, code] of [['top', hf.oddHeader], ['bottom', hf.oddFooter]]) {
    const p = headFoot(code, info);
    for (const [k, at] of [['l', 'left'], ['c', 'center'], ['r', 'right']]) if (p[k].length) css += ' @' + side + '-' + at + ' { content: ' + cssText(p[k]) + '; font: 9pt sans-serif; white-space: pre; }';
  }
  return css;
}

// 쪽마다 SVG 글 하나(PDF 만들기용). 돌려주는 값: [{ svg, w, h }](w, h 는 px)
export function buildSheetPages(snap, sid, plan, shown, floats, { live, icon, info = {}, doc = document } = {}) {
  const sh = snap.sheets[sid];
  const [w, h] = plan.page.size.map((v) => Math.round(v * PX_MM));
  const [mt, mr, mb, ml] = plan.page.margin.map((v) => v * PX_MM);
  const hf = setupOf(sh);
  const list = pageRows(plan);
  // 54단계: 쪽이 많아도 메모리가 차지 않게 필요할 때 하나씩 만든다
  const make = (pg, n) => {
    const rows = [...pg.titles, ...pg.rows];
    const lead = pg.titles.reduce((a, r) => a + r.size, 0);
    const from = pg.rows[0].at; const last = pg.rows[pg.rows.length - 1]; const to = last.at + last.size;
    const c0 = plan.cols[0].at;
    const sheet = buildPrintSheet(snap, sid, { ...plan, rows, head: 0, repeat: false, scale: 1 }, shown, [], { live, icon, info, doc }).lastChild;
    const el = (css, text) => { const e = doc.createElement('div'); Object.assign(e.style, css); if (text != null) e.textContent = text; return e; };
    const page = el({ position: 'relative', width: w + 'px', height: h + 'px', background: '#fff', color: '#000', overflow: 'hidden' });
    const css = doc.createElement('style');
    css.textContent = '*{box-sizing:border-box}td{padding:0;border:0}';
    const area = el({ position: 'absolute', left: ml + 'px', top: mt + 'px', transformOrigin: '0 0', transform: 'scale(' + plan.scale + ')' });
    area.append(sheet);
    const layer = el({ position: 'absolute', left: '0', top: lead + 'px', width: plan.width + 'px', height: to - from + 'px', overflow: 'hidden' });
    for (const f of floats) {
      if (f.top >= to || f.top + f.height <= from || f.left >= c0 + plan.width + plan.cols.length) continue;
      const b = el({ position: 'absolute', left: f.left - c0 + 'px', top: f.top - from + 'px', width: f.width + 'px', height: f.height + 'px' });
      b.append(f.node.cloneNode(true));
      layer.append(b);
    }
    area.append(layer);
    page.append(css, area);
    for (const [code, box] of [[hf.oddHeader, { top: '0', height: mt + 'px' }], [hf.oddFooter, { bottom: '0', height: mb + 'px' }]]) {
      const p = headFoot(code, info);
      for (const [k, al] of [['l', 'flex-start'], ['c', 'center'], ['r', 'flex-end']]) if (p[k].length) page.append(el({ position: 'absolute', left: ml + 'px', right: mr + 'px', ...box, display: 'flex', alignItems: 'center', justifyContent: al, whiteSpace: 'pre', font: '9pt sans-serif' }, headFootText(p[k], n + 1, list.length)));
    }
    const texts = measureTexts(page, layer, doc);
    const xml = new XMLSerializer().serializeToString(page).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><foreignObject x="0" y="0" width="' + w + '" height="' + h + '">' + xml + '</foreignObject></svg>', w, h, texts };
  };
  return { length: list.length, * [Symbol.iterator]() { for (let n = 0; n < list.length; n++) yield make(list[n], n); } };
}
// 53단계: 쪽 안의 글자가 놓인 자리 [{ t, x, y, w, h }](px). 화면 밖에 잠깐 붙여서 잰다. 앱의 스타일이 섞이지 않게 섀도 안에 둔다
function measureTexts(page, layer, doc) {
  const host = doc.createElement('div');
  Object.assign(host.style, { all: 'initial', position: 'fixed', left: '0', top: '0', width: '0', height: '0', visibility: 'hidden', pointerEvents: 'none' });
  host.attachShadow({ mode: 'open' }).append(page);
  doc.body.append(host);
  const out = [];
  try {
    const box = page.getBoundingClientRect();
    const clip = layer.getBoundingClientRect();
    const walk = doc.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    const g = doc.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.data.trim() || n.parentNode.localName === 'style') continue;
      const inLayer = layer.contains(n);
      const add = (t, a) => {
        const mid = a.top + a.height / 2;
        if (!t.trim() || !a.width || mid < box.top || mid > box.bottom || a.left > box.right || (inLayer && (mid < clip.top || mid > clip.bottom))) return;
        out.push({ t, x: a.left - box.left, y: a.top - box.top, w: a.width, h: a.height });
      };
      g.selectNodeContents(n);
      const rects = g.getClientRects();
      if (rects.length < 2) { if (rects.length) add(n.data, rects[0]); continue; }
      // 여러 줄: 글자마다 줄을 가려 모은다
      let cur = null;
      for (let i = 0; i < n.length;) {
        const len = n.data.codePointAt(i) > 0xffff ? 2 : 1;
        g.setStart(n, i); g.setEnd(n, i + len);
        const a = g.getBoundingClientRect();
        const ch = n.data.slice(i, i + len);
        i += len;
        if (!a.width) continue;
        if (cur && Math.abs(cur.top - a.top) < a.height / 2) { cur.t += ch; cur.right = Math.max(cur.right, a.right); } else { if (cur) add(cur.t, { ...cur, width: cur.right - cur.left }); cur = { t: ch, top: a.top, left: a.left, right: a.right, height: a.height }; }
      }
      if (cur) add(cur.t, { ...cur, width: cur.right - cur.left });
    }
  } finally { page.remove(); host.remove(); }
  return out;
}
// 시트 위 그림 -> 인쇄용 노드
export function imageNode(d, doc = document) {
  const { width, height, angle = 0, flipX, flipY } = d.transform;
  const box = doc.createElement('div');
  Object.assign(box.style, { position: 'relative', width: width + 'px', height: height + 'px', overflow: 'hidden', transform: 'rotate(' + angle + 'deg) scale(' + (flipX ? -1 : 1) + ',' + (flipY ? -1 : 1) + ')' });
  const { left = 0, right = 0, top = 0, bottom = 0 } = d.srcRect || {};
  const img = doc.createElement('img');
  img.src = d.source;
  img.alt = '';
  Object.assign(img.style, { position: 'absolute', maxWidth: 'none', left: -left + 'px', top: -top + 'px', width: width + left + right + 'px', height: height + top + bottom + 'px' });
  box.append(img);
  return box;
}
