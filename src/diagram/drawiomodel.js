// drawio 모델 (12단계): .drawio, .drawio.xml, mxfile 루트의 .xml. DOM 에 의존하지 않는다(노드 시험 가능).
// 구조: <mxfile><diagram name id>(압축 글 또는 <mxGraphModel>)</diagram>...</mxfile>, 또는 루트가 바로 <mxGraphModel>.
// 압축 방식: XML -> encodeURIComponent -> raw deflate(zlib 머리 없음) -> base64. 풀 때는 base64 -> raw inflate -> decodeURIComponent.
// 저장: 글을 고친 페이지만 다시 쓴다. 압축이던 페이지는 압축으로 다시 쓰고(비압축은 비압축 그대로), 고치지 않은 페이지와 다른 셀의 XML 은 원문 그대로다(xmlmini.js).
// 셀 수 정의: mxCell 중 vertex=1 또는 edge=1 인 것(루트 셀 0, 레이어, 빈 셀은 제외). 페이지가 여럿이면 모두 더한다.
import { t } from '../common/i18n.js';
import pako from 'pako';
import { cleanXmlText, elChildren, getAttr, parseXml, serializeXml, setAttr, escapeText, newEl, insertChildEl, removeChildEl, XmlError } from '../mindmap/xmlmini.js';

export const DRAWIO_MIME = 'application/vnd.jgraph.mxfile';
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_INFLATED_BYTES = 24 * 1024 * 1024; // 압축 해제 상한(압축 폭탄 방지)
export const MAX_CELLS = 20000;
export const MAX_LABEL = 5000;

function userError(msg, user) {
  const e = new Error(msg);
  e.userMessage = user;
  return e;
}

// ---------- 압축 ----------
function b64ToBytes(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function bytesToB64(u) {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
export function inflateRawLimited(u8, limit = MAX_INFLATED_BYTES) {
  const parts = [];
  let total = 0;
  const inf = new pako.Inflate({ raw: true });
  inf.onData = (chunk) => {
    total += chunk.length;
    if (total > limit) throw userError('inflate too large', t('압축을 풀면 너무 커지는 파일이라 열 수 없습니다.'));
    parts.push(chunk);
  };
  inf.push(u8, true);
  if (inf.err) throw userError('inflate error ' + inf.err, t('압축된 도형 데이터를 풀지 못했습니다.'));
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
// 압축 글 -> XML 문자열
export function decompressDiagram(b64) {
  let raw;
  try {
    raw = inflateRawLimited(b64ToBytes(b64));
  } catch (e) {
    if (e && e.userMessage) throw e;
    throw userError('bad compressed diagram', t('압축된 도형 데이터를 풀지 못했습니다.'));
  }
  let s = '';
  for (let i = 0; i < raw.length; i += 0x8000) s += String.fromCharCode.apply(null, raw.subarray(i, i + 0x8000));
  try {
    return decodeURIComponent(s);
  } catch {
    return new TextDecoder('utf-8').decode(raw); // 퍼센트 부호화가 아닌 변형
  }
}
// XML 문자열 -> 압축 글
export function compressDiagram(xml) {
  const enc = encodeURIComponent(xml);
  const bytes = new Uint8Array(enc.length);
  for (let i = 0; i < enc.length; i++) bytes[i] = enc.charCodeAt(i);
  return bytesToB64(pako.deflateRaw(bytes));
}

// ---------- 글 바꾸기 ----------
const HTML_ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', copy: '©', middot: '·', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
function decodeHtmlEntities(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);/g, (m, g) => {
    if (g[0] === '#') {
      const cp = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(cp) && cp > 31 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    }
    return Object.prototype.hasOwnProperty.call(HTML_ENT, g) ? HTML_ENT[g] : m;
  });
}
// html=1 라벨은 태그를 없앤 평문으로만 쓴다(script, style 은 안의 글까지 버림). 결과는 textContent 로만 화면에 들어간다.
export function htmlToPlain(html) {
  let s = String(html ?? '');
  s = s.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<(script|style)\b[\s\S]*$/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|li|tr|h[1-6])\s*>/gi, '\n').replace(/<(div|p|li|h[1-6])\b[^>]*>/gi, (m, t, off) => (off > 0 ? '\n' : ''));
  s = s.replace(/<[^>]*>/g, '').replace(/<[^>]*$/g, '');
  s = decodeHtmlEntities(s).replace(/\n{3,}/g, '\n\n').replace(/\n+$/g, '');
  return cleanXmlText(s).replace(/[‪-‮⁦-⁩]/g, '').slice(0, MAX_LABEL);
}
// 평문 -> html=1 라벨
function plainToHtml(t) {
  return escapeText(t).replace(/\n/g, '<br>');
}
const SIMPLE_HTML = /^(?:[^<]|<br\s*\/?>)*$/i; // 글과 <br> 만 있는 라벨

// ---------- 스타일 ----------
export function parseStyle(str) {
  const map = new Map();
  const bare = [];
  for (const tok of String(str || '').split(';')) {
    const t = tok.trim();
    if (!t) continue;
    const eq = t.indexOf('=');
    if (eq < 0) bare.push(t);
    else map.set(t.slice(0, eq), t.slice(eq + 1));
  }
  return { map, bare };
}

const num = (v, d = 0) => {
  const n = typeof v === 'string' && /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*$/i.test(v) ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : d;
};

function readGeometry(cellEl) {
  const g = elChildren(cellEl, 'mxGeometry')[0];
  const out = { x: 0, y: 0, w: 0, h: 0, relative: false, points: [], sourcePoint: null, targetPoint: null, offset: null };
  if (!g) return out;
  out.x = num(getAttr(g, 'x'));
  out.y = num(getAttr(g, 'y'));
  out.w = num(getAttr(g, 'width'));
  out.h = num(getAttr(g, 'height'));
  out.relative = getAttr(g, 'relative') === '1';
  const pt = (p) => ({ x: num(getAttr(p, 'x')), y: num(getAttr(p, 'y')) });
  for (const c of elChildren(g)) {
    const as = getAttr(c, 'as');
    if (c.name === 'mxPoint') {
      if (as === 'sourcePoint') out.sourcePoint = pt(c);
      else if (as === 'targetPoint') out.targetPoint = pt(c);
      else if (as === 'offset') out.offset = pt(c);
    } else if (c.name === 'Array' && as === 'points') for (const p of elChildren(c, 'mxPoint')) out.points.push(pt(p));
  }
  return out;
}

// ---------- 페이지 ----------
// root 바로 아래 요소 하나(mxCell, 또는 object/UserObject 로 감싼 mxCell)를 셀 기록으로 만든다. 셀이 아니면 null.
function cellFromTop(top) {
  let holder = top; // mxCell
  let wrapper = null;
  if (top.name === 'object' || top.name === 'UserObject' || top.name === 'ObjectCell') {
    wrapper = top;
    holder = elChildren(top, 'mxCell')[0] || null;
    if (!holder) return null;
  } else if (top.name !== 'mxCell') return null;
  const id = getAttr(wrapper || holder, 'id') || '';
  const vertex = getAttr(holder, 'vertex') === '1';
  const edge = getAttr(holder, 'edge') === '1';
  const valueEl = wrapper || holder;
  const valueAttr = wrapper ? 'label' : 'value';
  const rawValue = getAttr(valueEl, valueAttr) ?? (wrapper ? getAttr(wrapper, 'value') : null) ?? '';
  const style = parseStyle(getAttr(holder, 'style'));
  const html = style.map.get('html') === '1';
  const cell = { id, vertex, edge, el: top, holder, wrapper, valueEl, valueAttr, style, parent: getAttr(holder, 'parent') || '', source: getAttr(holder, 'source') || '', target: getAttr(holder, 'target') || '', visible: getAttr(holder, 'visible') !== '0', geom: readGeometry(holder), raw: rawValue, html };
  cell.text = html ? htmlToPlain(rawValue) : cleanXmlText(rawValue).slice(0, MAX_LABEL);
  // 서식 있는 html 글(글과 <br> 외의 태그)은 글자 수정을 막는다(태그를 지우지 않기 위해)
  cell.ro = html && !SIMPLE_HTML.test(rawValue);
  return cell;
}

function loadModelEl(modelEl) {
  const rootEl = elChildren(modelEl, 'root')[0];
  const cells = [];
  const byId = new Map();
  if (!rootEl) return { cells, byId, count: 0 };
  let seen = 0;
  for (const top of elChildren(rootEl)) {
    const cell = cellFromTop(top);
    if (!cell) continue;
    if (++seen > MAX_CELLS) throw userError('too many cells', t('도형이 너무 많아({max}개 초과) 열 수 없습니다.', { max: MAX_CELLS }));
    if (cell.id) byId.set(cell.id, cell);
    cells.push(cell);
  }
  const count = cells.filter((c) => c.vertex || c.edge).length;
  return { cells, byId, count };
}

function parsePages(src, bom) {
  let doc;
  try {
    doc = parseXml(src);
  } catch (e) {
    if (e instanceof XmlError) throw e;
    throw userError('xml', t('파일 구조(XML)를 읽지 못했습니다.'));
  }
  const pages = [];
  const rootName = doc.root.name;
  if (rootName === 'mxfile') {
    for (const d of elChildren(doc.root, 'diagram')) {
      const inner = elChildren(d, 'mxGraphModel')[0];
      const page = { name: getAttr(d, 'name') || t('페이지 {n}', { n: pages.length + 1 }), id: getAttr(d, 'id') || '', diagramEl: d, compressed: false, dirty: false, inner: null, modelDoc: null };
      if (inner) {
        page.modelEl = inner;
      } else {
        const b64 = d.children.map((c) => (c.type === 'text' ? c.raw : c.type === 'cdata' ? c.text : '')).join('').trim();
        if (!b64) {
          page.modelEl = null; // 빈 페이지
        } else {
          page.compressed = true;
          const xml = decompressDiagram(b64);
          page.modelDoc = parseXml(xml);
          page.modelEl = page.modelDoc.root;
        }
      }
      if (page.modelEl && page.modelEl.name !== 'mxGraphModel') throw userError('not mxGraphModel', t('drawio 도형 데이터가 아닙니다.'));
      pages.push(page);
    }
  } else if (rootName === 'mxGraphModel') {
    pages.push({ name: t('페이지 {n}', { n: 1 }), id: '', diagramEl: null, compressed: false, dirty: false, modelEl: doc.root, modelDoc: null });
  } else throw userError('not drawio', t('drawio 파일이 아닙니다(루트가 mxfile 또는 mxGraphModel 이어야 합니다).'));
  if (!pages.length) throw userError('no pages', t('이 파일에는 페이지가 없습니다.'));
  let total = 0;
  for (const p of pages) {
    const m = p.modelEl ? loadModelEl(p.modelEl) : { cells: [], byId: new Map(), count: 0 };
    p.cells = m.cells;
    p.byId = m.byId;
    p.count = m.count;
    total += m.count;
    if (total > MAX_CELLS) throw userError('too many cells', t('도형이 너무 많아({max}개 초과) 열 수 없습니다.', { max: MAX_CELLS }));
  }
  return { doc, pages, bom };
}

// ---------- 편집 동작(22단계 편집기) ----------
// 모든 동작은 원본 XML 노드를 직접 고쳐 다른 셀의 원문은 그대로 둔다. 새 셀은 평문 라벨(html=1 없음)로 만든다.
export const MAX_PAGES = 50;
const KEY_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
function layerIdOf(page) {
  const l = page.cells.find((c) => !c.vertex && !c.edge && c.parent === '0' && c.id);
  return l ? l.id : '1';
}
function newId(page, prefix) {
  let n = page.cells.length + 1;
  let id;
  do { id = prefix + '-' + n++; } while (page.byId.has(id));
  return id;
}
function rootOf(page) {
  const root = page.modelEl && elChildren(page.modelEl, 'root')[0];
  if (!root) throw userError('no root', t('빈 페이지는 고칠 수 없습니다.'));
  return root;
}
function touch(page, model) {
  page.dirty = true;
  model.dirty = true;
  page.count = page.cells.filter((c) => c.vertex || c.edge).length;
}
const fmt = (n) => String(Math.round(n * 100) / 100);

function editOps(getDoc, getModel) {
  return {
    // 도형 추가: { x, y, w, h, text, style } (모델 좌표). 만든 셀을 돌려준다.
    addVertex(page, { x = 0, y = 0, w = 120, h = 60, text = '', style = 'rounded=0;whiteSpace=wrap;' }) {
      const root = rootOf(page);
      if (page.cells.length >= MAX_CELLS) throw userError('too many', t('도형이 너무 많아({max}개 초과) 열 수 없습니다.', { max: MAX_CELLS }));
      const el = newEl('mxCell', [['id', newId(page, 'v')], ['value', cleanXmlText(String(text)).slice(0, MAX_LABEL)], ['style', style], ['vertex', '1'], ['parent', layerIdOf(page)]]);
      const geo = newEl('mxGeometry', [['x', fmt(x)], ['y', fmt(y)], ['width', fmt(Math.max(1, w))], ['height', fmt(Math.max(1, h))], ['as', 'geometry']]);
      el.children.push(geo);
      el.selfClosing = false;
      insertChildEl(root, el, null, null);
      const cell = cellFromTop(el);
      page.cells.push(cell);
      page.byId.set(cell.id, cell);
      touch(page, getModel());
      return cell;
    },
    // 연결선 추가(두 도형 사이). style 은 직선이 기본.
    addEdge(page, source, target, style = 'endArrow=classic;html=0;') {
      const root = rootOf(page);
      if (!source || !target || !source.vertex || !target.vertex || source === target) throw userError('bad edge', t('연결할 도형 두 개를 골라 주세요.'));
      const el = newEl('mxCell', [['id', newId(page, 'e')], ['value', ''], ['style', style], ['edge', '1'], ['parent', layerIdOf(page)], ['source', source.id], ['target', target.id]]);
      el.children.push(newEl('mxGeometry', [['relative', '1'], ['as', 'geometry']]));
      el.selfClosing = false;
      insertChildEl(root, el, null, null);
      const cell = cellFromTop(el);
      page.cells.push(cell);
      page.byId.set(cell.id, cell);
      touch(page, getModel());
      return cell;
    },
    // 삭제: 그 셀, 자식 셀, 그 셀에 이어진 선까지. 지운 셀 수를 돌려준다.
    deleteCell(page, cell) {
      const root = rootOf(page);
      const gone = new Set([cell]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const c of page.cells) {
          if (gone.has(c)) continue;
          const bySrc = c.edge && (gone.has(page.byId.get(c.source)) || gone.has(page.byId.get(c.target)));
          const byParent = c.parent && gone.has(page.byId.get(c.parent)) && (c.vertex || c.edge);
          if (bySrc || byParent) { gone.add(c); grew = true; }
        }
      }
      for (const c of gone) {
        removeChildEl(root, c.el);
        if (c.id && page.byId.get(c.id) === c) page.byId.delete(c.id);
      }
      page.cells = page.cells.filter((c) => !gone.has(c));
      touch(page, getModel());
      return gone.size;
    },
    // 스타일 한 항목(key=value) 바꾸기. value 가 null 이면 그 항목을 지운다. 바뀌었으면 true.
    setStyleKey(page, cell, key, value) {
      if (!KEY_RE.test(key)) throw userError('bad key', t('쓸 수 없는 서식 항목입니다.'));
      if (value != null && /[;=\s<>"']/.test(String(value))) throw userError('bad value', t('쓸 수 없는 서식 값입니다.'));
      const toks = String(getAttr(cell.holder, 'style') || '').split(';').map((x) => x.trim()).filter(Boolean);
      const i = toks.findIndex((x) => x.startsWith(key + '='));
      if (value == null) {
        if (i < 0) return false;
        toks.splice(i, 1);
      } else if (i >= 0) {
        if (toks[i] === key + '=' + value) return false;
        toks[i] = key + '=' + value;
      } else toks.push(key + '=' + value);
      const str = toks.join(';') + (toks.length ? ';' : '');
      setAttr(cell.holder, 'style', str);
      cell.style = parseStyle(str);
      touch(page, getModel());
      return true;
    },
    // 위치와 크기(모델 좌표). 주어진 항목만 바꾼다.
    setGeometry(page, cell, g) {
      if (!cell.vertex) return false;
      let geo = elChildren(cell.holder, 'mxGeometry')[0];
      if (!geo) {
        geo = newEl('mxGeometry', [['as', 'geometry']]);
        cell.holder.children.push(geo);
        cell.holder.selfClosing = false;
      }
      const map = { x: 'x', y: 'y', w: 'width', h: 'height' };
      let changed = false;
      for (const k of ['x', 'y', 'w', 'h']) {
        if (g[k] == null || !Number.isFinite(g[k])) continue;
        const v = Math.round((k === 'w' || k === 'h' ? Math.max(1, g[k]) : g[k]) * 100) / 100;
        if (cell.geom[k] === v) continue;
        setAttr(geo, map[k], fmt(v));
        cell.geom[k] = v;
        changed = true;
      }
      if (changed) touch(page, getModel());
      return changed;
    },
    // 맨 앞으로/맨 뒤로(drawio 는 뒤에 있는 것이 위에 그려진다)
    reorder(page, cell, where) {
      const root = rootOf(page);
      const idx = page.cells.indexOf(cell);
      if (idx < 0) return false;
      if (where === 'front' && page.cells[page.cells.length - 1] === cell) return false;
      const layer = page.cells.find((c) => !c.vertex && !c.edge && c.parent === '0');
      if (where === 'back' && layer && page.cells[page.cells.indexOf(layer) + 1] === cell) return false;
      removeChildEl(root, cell.el);
      page.cells.splice(idx, 1);
      if (where === 'front') {
        insertChildEl(root, cell.el, null, null);
        page.cells.push(cell);
      } else {
        const at = layer ? page.cells.indexOf(layer) : -1;
        if (layer) insertChildEl(root, cell.el, layer.el, null);
        else root.children.unshift(cell.el);
        page.cells.splice(at + 1, 0, cell);
      }
      touch(page, getModel());
      return true;
    },
    // 빈 페이지 추가(mxfile 파일만). 새 페이지 기록을 돌려준다.
    addPage(name) {
      const doc = getDoc();
      const model = getModel();
      if (doc.root.name !== 'mxfile') throw userError('no mxfile', t('이 파일은 페이지를 더할 수 없습니다.'));
      if (model.pages.length >= MAX_PAGES) throw userError('too many pages', t('페이지는 {max}개까지 만들 수 있습니다.', { max: MAX_PAGES }));
      const nm = cleanXmlText(String(name || t('페이지 {n}', { n: model.pages.length + 1 }))).slice(0, 80);
      const mg = newEl('mxGraphModel', [['grid', '1'], ['gridSize', '10'], ['guides', '1'], ['tooltips', '1'], ['connect', '1'], ['arrows', '1'], ['fold', '1'], ['page', '1'], ['pageScale', '1'], ['math', '0'], ['shadow', '0']]);
      const root = newEl('root', []);
      root.children.push(newEl('mxCell', [['id', '0']]), newEl('mxCell', [['id', '1'], ['parent', '0']]));
      root.selfClosing = false;
      mg.children.push(root);
      mg.selfClosing = false;
      let idn = model.pages.length + 1;
      const used = new Set(model.pages.map((p) => p.id));
      let did;
      do { did = 'page-' + idn++; } while (used.has(did));
      const dEl = newEl('diagram', [['id', did], ['name', nm]]);
      dEl.children.push(mg);
      dEl.selfClosing = false;
      const lastD = [...model.pages].reverse().find((p) => p.diagramEl);
      insertChildEl(doc.root, dEl, lastD ? lastD.diagramEl : null, 'diagram');
      const m = loadModelEl(mg);
      const page = { name: nm, id: did, diagramEl: dEl, compressed: false, dirty: true, modelEl: mg, modelDoc: null, cells: m.cells, byId: m.byId, count: m.count };
      model.pages.push(page);
      model.dirty = true;
      return page;
    },
    canAddPage: () => getDoc().root.name === 'mxfile',
  };
}

export function isMxfileText(text) {
  // BOM, xml 선언, 주석, 공백을 건너뛰고 첫 요소가 mxfile(또는 .drawio 일 때 mxGraphModel)인지 본다
  const m = /^﻿?(?:\s|<\?[\s\S]*?\?>|<!--[\s\S]*?-->)*<([A-Za-z_][\w:.-]*)/.exec(text);
  return m ? m[1] : '';
}

export function openDrawio(bytes, name) {
  if (bytes.length > MAX_FILE_BYTES) throw userError('too large', t('drawio 파일이 너무 커서 열 수 없습니다.'));
  let b = bytes;
  let bom = false;
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) {
    bom = true;
    b = b.subarray(3);
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    throw userError('not utf-8', t('UTF-8 글자 코드가 아닌 파일은 열 수 없습니다.'));
  }
  const parsed = parsePages(text, bom);
  let doc = parsed.doc;
  const model = {
    format: 'drawio',
    pages: parsed.pages,
    dirty: false,
    count: () => model.pages.reduce((a, p) => a + p.count, 0),
    canEditText: (cell) => !!cell && !cell.ro,
    // 선택한 셀의 value(라벨)만 바꾼다. 바뀐 게 없으면 false.
    setText(page, cell, text) {
      if (!cell || cell.ro) throw userError('locked', t('서식이 있는 글이라 글자는 고칠 수 없습니다.'));
      const nt = cleanXmlText(String(text ?? '')).replace(/\t/g, ' ').slice(0, MAX_LABEL);
      if (nt === cell.text) return false;
      const value = cell.html ? plainToHtml(nt) : nt;
      setAttr(cell.valueEl, cell.valueAttr, value);
      cell.raw = value;
      cell.text = nt;
      page.dirty = true;
      model.dirty = true;
      return true;
    },
    ...editOps(() => doc, () => model),
    // 편집 되돌리기용 전체 상태 사진(글): 바깥 XML 과, 압축이던 페이지의 안쪽 XML
    snapshot() {
      return { outer: serializeXml(doc), inner: model.pages.map((p) => (p.compressed && p.modelDoc ? serializeXml(p.modelDoc) : null)), dirty: model.pages.map((p) => p.dirty) };
    },
    restore(snap) {
      const re = parsePages(snap.outer, bom);
      re.pages.forEach((p, i) => {
        if (p.compressed && snap.inner[i] != null) {
          p.modelDoc = parseXml(snap.inner[i]);
          p.modelEl = p.modelDoc.root;
          const m = loadModelEl(p.modelEl);
          p.cells = m.cells;
          p.byId = m.byId;
          p.count = m.count;
        }
        p.dirty = !!snap.dirty[i];
      });
      doc = re.doc;
      model.pages = re.pages;
      model.dirty = true;
    },
    save() {
      const pages = model.pages;
      for (const p of pages) {
        if (!p.dirty || !p.compressed) continue;
        // 원래 압축이던 페이지는 압축으로 다시 쓴다
        const xml = serializeXml(p.modelDoc);
        p.diagramEl.children = [{ type: 'text', raw: compressDiagram(xml) }];
        p.diagramEl.selfClosing = false;
      }
      const out = new TextEncoder().encode(serializeXml(doc));
      if (!bom) return out;
      const withBom = new Uint8Array(out.length + 3);
      withBom.set([0xef, 0xbb, 0xbf]);
      withBom.set(out, 3);
      return withBom;
    },
  };
  void name;
  return model;
}
