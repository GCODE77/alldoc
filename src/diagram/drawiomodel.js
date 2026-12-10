// drawio 모델 (12단계): .drawio, .drawio.xml, mxfile 루트의 .xml. DOM 에 의존하지 않는다(노드 시험 가능).
// 구조: <mxfile><diagram name id>(압축 글 또는 <mxGraphModel>)</diagram>...</mxfile>, 또는 루트가 바로 <mxGraphModel>.
// 압축 방식: XML -> encodeURIComponent -> raw deflate(zlib 머리 없음) -> base64. 풀 때는 base64 -> raw inflate -> decodeURIComponent.
// 저장: 글을 고친 페이지만 다시 쓴다. 압축이던 페이지는 압축으로 다시 쓰고(비압축은 비압축 그대로), 고치지 않은 페이지와 다른 셀의 XML 은 원문 그대로다(xmlmini.js).
// 셀 수 정의: mxCell 중 vertex=1 또는 edge=1 인 것(루트 셀 0, 레이어, 빈 셀은 제외). 페이지가 여럿이면 모두 더한다.
import { t } from '../common/i18n.js';
import pako from 'pako';
import { cleanXmlText, elChildren, getAttr, parseXml, serializeXml, setAttr, escapeText, XmlError } from '../mindmap/xmlmini.js';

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
function loadModelEl(modelEl) {
  const rootEl = elChildren(modelEl, 'root')[0];
  const cells = [];
  const byId = new Map();
  if (!rootEl) return { cells, byId, count: 0 };
  let seen = 0;
  for (const top of elChildren(rootEl)) {
    let holder = top; // mxCell
    let wrapper = null;
    if (top.name === 'object' || top.name === 'UserObject' || top.name === 'ObjectCell') {
      wrapper = top;
      holder = elChildren(top, 'mxCell')[0] || null;
      if (!holder) continue;
    } else if (top.name !== 'mxCell') continue;
    if (++seen > MAX_CELLS) throw userError('too many cells', t('도형이 너무 많아({max}개 초과) 열 수 없습니다.', { max: MAX_CELLS }));
    const id = getAttr(wrapper || holder, 'id') || '';
    const vertex = getAttr(holder, 'vertex') === '1';
    const edge = getAttr(holder, 'edge') === '1';
    const valueEl = wrapper || holder;
    const valueAttr = wrapper ? 'label' : 'value';
    const rawValue = getAttr(valueEl, valueAttr) ?? (wrapper ? getAttr(wrapper, 'value') : null) ?? '';
    const style = parseStyle(getAttr(holder, 'style'));
    const html = style.map.get('html') === '1';
    const cell = { id, vertex, edge, holder, wrapper, valueEl, valueAttr, style, parent: getAttr(holder, 'parent') || '', source: getAttr(holder, 'source') || '', target: getAttr(holder, 'target') || '', visible: getAttr(holder, 'visible') !== '0', geom: readGeometry(holder), raw: rawValue, html };
    cell.text = html ? htmlToPlain(rawValue) : cleanXmlText(rawValue).slice(0, MAX_LABEL);
    // 서식 있는 html 글(글과 <br> 외의 태그)은 글자 수정을 막는다(태그를 지우지 않기 위해)
    cell.ro = html && !SIMPLE_HTML.test(rawValue);
    if (id) byId.set(id, cell);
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
  const { doc, pages } = parsed;
  const model = {
    format: 'drawio',
    pages,
    dirty: false,
    count: () => pages.reduce((a, p) => a + p.count, 0),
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
    save() {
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
