// docx 꾸러미(zip) 단위 작업: 열기(관계, 스타일, 번호, 그림), 쪽 설정, 머리글/바닥글, 메모 읽기, 저장.
// 편집하지 않은 zip 항목은 내용 그대로 둔다. 새로 필요한 부품(그림, 링크 관계, 번호, 스타일, 머리글)만 덧붙인다.
import JSZip from 'jszip';
import { parseXml, serializeXml, newEl, getAttr, setAttr, localName, textOf, escapeText, escapeAttr } from '../mindmap/xmlmini.js';
import { readDocument, Unsupported, serEl } from './read.js';
import { writeBlocks, makeWriter } from './write.js';
import { parseStyles } from './styles.js';
import { parseNumbering } from './numbering.js';
import { orderedInsert, findChild } from './fmt.js';
import { listParagraphs } from './docxmodel.js';
import { t } from '../common/i18n.js';
import { findWatermark, removeWatermark, addWatermark } from './watermark.js';
import { installPkg38 } from './pkg38.js';
import { installPkg36 } from './pkg36.js';

const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const T_IMAGE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
const T_LINK = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink';
const T_NUM = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering';
const T_STYLES = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles';
const T_HEADER = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header';
const T_FOOTER = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer';
const CT_DOCUMENT = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const CT_NUM = 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml';
const CT_STYLES = 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml';
const CT_HEADER = 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml';
const CT_FOOTER = 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml';
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' };
const MAX_IMG = 25 * 1024 * 1024;
const MAX_IMG_TOTAL = 120 * 1024 * 1024;
export const MAX_BODY_XML = 6 * 1024 * 1024;

const SECT_ORDER = ['headerReference', 'footerReference', 'footnotePr', 'endnotePr', 'type', 'pgSz', 'pgMar', 'paperSrc', 'pgBorders', 'lnNumType', 'pgNumType', 'cols', 'formProt', 'vAlign', 'noEndnote', 'titlePg', 'textDirection', 'bidi', 'rtlGutter', 'docGrid'];

const kids = (el, n) => el.children.filter((c) => c.type === 'el' && (n == null || localName(c.name) === n));
const extOf = (name) => (/\.([A-Za-z0-9]+)$/.exec(name) || [])[1]?.toLowerCase() || '';

function defaultUrl(bytes, ext) {
  if (typeof URL === 'undefined' || typeof Blob === 'undefined' || !URL.createObjectURL) return null;
  return URL.createObjectURL(new Blob([bytes], { type: IMAGE_TYPES[ext] || 'application/octet-stream' }));
}

// opts.makeUrl(bytes, ext) -> 그림 주소(없으면 null), opts.maxBody
export async function openPackage(bytes, opts = {}) {
  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (e) {
    const err = new Error('docx zip 읽기 실패: ' + (e && e.message));
    err.userMessage = t('docx 파일을 읽지 못했습니다. 파일이 손상되었을 수 있습니다.');
    throw err;
  }
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    const err = new Error('document.xml 없음');
    err.userMessage = t('docx 구조를 찾지 못했습니다. 파일이 손상되었거나 docx 가 아닙니다.');
    throw err;
  }
  const docXml = await docFile.async('string');
  if (docXml.length > (opts.maxBody || MAX_BODY_XML)) throw new Unsupported('본문이 너무 큼');
  const text = async (name) => { const f = zip.file(name); return f ? f.async('string') : null; };
  const ctypesXml = await text('[Content_Types].xml');
  const relsXml = await text('word/_rels/document.xml.rels');
  const stylesXml = await text('word/styles.xml');
  const numXml = await text('word/numbering.xml');
  const settingsXml = await text('word/settings.xml');

  const ctypes = ctypesXml ? parseXml(ctypesXml) : null;
  const relsDoc = relsXml ? parseXml(relsXml) : parseXml('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="' + REL_NS + '"></Relationships>');
  const rels = new Map();
  const relEls = () => kids(relsDoc.root, 'Relationship');
  for (const r of relEls()) rels.set(getAttr(r, 'Id'), { id: getAttr(r, 'Id'), type: getAttr(r, 'Type'), target: getAttr(r, 'Target'), mode: getAttr(r, 'TargetMode') || 'Internal' });

  const styles = parseStyles(stylesXml);
  const numbering = parseNumbering(numXml);
  // 그림 미리 읽기(읽기 단계가 동기이므로)
  const makeUrl = opts.makeUrl || defaultUrl;
  const urls = new Map();
  const urlInfo = new Map(); // 그림 주소 -> { bytes, ext }(붙여넣기로 같은 그림을 다시 넣을 때 씀)
  let total = 0;
  for (const r of rels.values()) {
    if (r.type !== T_IMAGE || r.mode === 'External') continue;
    const path = 'word/' + r.target.replace(/^\.?\//, '');
    const ext = extOf(path);
    if (!IMAGE_TYPES[ext]) continue;
    const f = zip.file(path);
    if (!f) continue;
    const b = await f.async('uint8array');
    total += b.length;
    if (b.length > MAX_IMG || total > MAX_IMG_TOTAL) continue;
    const u = makeUrl(b, ext);
    if (u) { urls.set(r.target, u); urlInfo.set(u, { bytes: b, ext }); }
  }
  const env = { rels, mediaUrl: (target) => urls.get(target) || null, styles, numbering };
  const read = readDocument(docXml, env);
  const origInner = read.body.children.filter((c) => c.type === 'el').map(serEl).join('');
  let docPrMax = 0;
  for (const m of docXml.matchAll(/<wp:docPr\b[^>]*?\bid="(\d+)"/g)) docPrMax = Math.max(docPrMax, Number(m[1]));
  const sectOrig = read.sect ? serEl(read.sect) : '';

  const pkg = {
    zip, docXml, read, env, styles, numbering, rels, urls, urlInfo,
    blocks: read.blocks,
    ctx: read.ctx,
    sect: read.sect,
    newImages: new Map(),
    imgRel: new Map(),
    linkRels: new Map(),
    trackRevisions: !!settingsXml && /<w:trackRevisions\b(?![^>]*w:val="(0|false|off)")/.test(settingsXml),
    hasComments: !!zip.file('word/comments.xml'),
    features: scanFeatures(docXml),
    dirtyPage: false,
    hf: { header: null, footer: null },
    dispose() { for (const u of urls.values()) { try { URL.revokeObjectURL(u); } catch { /* 무시 */ } } },
  };

  // ---- 관계/콘텐츠 형식
  function nextRid() {
    let max = 0;
    for (const id of rels.keys()) { const m = /^rId(\d+)$/.exec(id); if (m) max = Math.max(max, Number(m[1])); }
    return 'rId' + (max + 1);
  }
  function addRel(type, target, mode) {
    const id = nextRid();
    const a = [['Id', id], ['Type', type], ['Target', target]];
    if (mode === 'External') a.push(['TargetMode', 'External']);
    relsDoc.root.selfClosing = false;
    relsDoc.root.children.push(newEl('Relationship', a));
    rels.set(id, { id, type, target, mode: mode || 'Internal' });
    pkg.relsDirty = true;
    return id;
  }
  function ensureDefault(ext, ct) {
    if (!ctypes) return;
    const has = kids(ctypes.root, 'Default').some((d) => (getAttr(d, 'Extension') || '').toLowerCase() === ext);
    if (has) return;
    ctypes.root.selfClosing = false;
    ctypes.root.children.unshift(newEl('Default', [['Extension', ext], ['ContentType', ct]]));
    pkg.ctDirty = true;
  }
  function ensureOverride(partName, ct) {
    if (!ctypes) return;
    if (kids(ctypes.root, 'Override').some((d) => getAttr(d, 'PartName') === partName)) return;
    ctypes.root.selfClosing = false;
    ctypes.root.children.push(newEl('Override', [['PartName', partName], ['ContentType', ct]]));
    pkg.ctDirty = true;
  }
  pkg.addRel = addRel;

  pkg.hooks = {
    linkRel(url) {
      if (pkg.linkRels.has(url)) return pkg.linkRels.get(url);
      for (const r of rels.values()) if (r.type === T_LINK && r.mode === 'External' && r.target === url) { pkg.linkRels.set(url, r.id); return r.id; }
      const id = addRel(T_LINK, url, 'External');
      pkg.linkRels.set(url, id);
      return id;
    },
    imageInfo(id) {
      if (pkg.imgRel.has(id)) return pkg.imgRel.get(id);
      const im = pkg.newImages.get(id);
      if (!im) return null;
      let n = 1;
      while (zip.file('word/media/image' + n + '.' + im.ext) || [...rels.values()].some((r) => r.target === 'media/image' + n + '.' + im.ext)) n++;
      const target = 'media/image' + n + '.' + im.ext;
      zip.file('word/' + target, im.bytes);
      ensureDefault(im.ext, IMAGE_TYPES[im.ext]);
      const rid = addRel(T_IMAGE, target);
      const info = { rid, name: 'image' + n + '.' + im.ext };
      pkg.imgRel.set(id, info);
      return info;
    },
  };

  // ---- 그림 등록(편집기가 붙여 넣은 새 그림)
  pkg.registerImage = (bytes, ext, name) => {
    const id = 'n' + (pkg.newImages.size + 1);
    pkg.newImages.set(id, { bytes, ext, name });
    return id;
  };

  // ---- 쪽 설정
  const pgSz = () => (pkg.sect ? findChild(pkg.sect, 'pgSz') : null);
  const pgMar = () => (pkg.sect ? findChild(pkg.sect, 'pgMar') : null);
  const intAttr = (e, n, d) => { const v = e ? Number(getAttr(e, n)) : NaN; return Number.isFinite(v) ? v : d; };
  pkg.getPage = () => {
    const sz = pgSz();
    const mar = pgMar();
    const w = intAttr(sz, 'w:w', 11906);
    const hh = intAttr(sz, 'w:h', 16838);
    return { w, h: hh, landscape: (sz && getAttr(sz, 'w:orient') === 'landscape') || w > hh, top: intAttr(mar, 'w:top', 1440), bottom: intAttr(mar, 'w:bottom', 1440), left: intAttr(mar, 'w:left', 1440), right: intAttr(mar, 'w:right', 1440) };
  };
  pkg.setPage = (p) => {
    if (!pkg.sect) {
      pkg.sect = { type: 'el', name: 'w:sectPr', attrs: [], tailWs: '', selfClosing: true, children: [], closeRaw: null };
    }
    let sz = pgSz();
    if (!sz) { sz = newEl('w:pgSz', [['w:w', '11906'], ['w:h', '16838']]); orderedInsert(pkg.sect, sz, SECT_ORDER); }
    let mar = pgMar();
    if (!mar) { mar = newEl('w:pgMar', [['w:top', '1440'], ['w:right', '1440'], ['w:bottom', '1440'], ['w:left', '1440'], ['w:header', '708'], ['w:footer', '708'], ['w:gutter', '0']]); orderedInsert(pkg.sect, mar, SECT_ORDER); }
    if (p.w !== undefined || p.h !== undefined) {
      const w = p.w ?? intAttr(sz, 'w:w', 11906);
      const hh = p.h ?? intAttr(sz, 'w:h', 16838);
      setAttr(sz, 'w:w', String(Math.round(w)));
      setAttr(sz, 'w:h', String(Math.round(hh)));
      if (p.landscape !== undefined) {
        if (p.landscape) setAttr(sz, 'w:orient', 'landscape');
        else sz.attrs = sz.attrs.filter((a) => a.name !== 'w:orient');
      }
    }
    for (const k of ['top', 'bottom', 'left', 'right']) if (p[k] !== undefined) setAttr(mar, 'w:' + k, String(Math.round(p[k])));
    pkg.dirtyPage = true;
  };
  pkg.sectCount = () => (docXml.match(/<w:sectPr\b/g) || []).length;

  // ---- 메모 읽기
  pkg.listComments = async () => {
    const x = await text('word/comments.xml');
    if (!x) return [];
    const out = [];
    for (const c of kids(parseXml(x).root, 'comment')) {
      const paras = [];
      const walk = (e) => { for (const k of e.children) if (k.type === 'el') { if (localName(k.name) === 'p') paras.push(textOf2(k)); else walk(k); } };
      walk(c);
      out.push({ id: getAttr(c, 'w:id'), author: getAttr(c, 'w:author') || '', date: getAttr(c, 'w:date') || '', text: paras.join('\n') });
    }
    return out;
  };

  // ---- 머리글/바닥글(기본 쪽 유형만)
  function hfRef(kind) {
    if (!pkg.sect) return null;
    const refs = kids(pkg.sect, kind === 'header' ? 'headerReference' : 'footerReference');
    const r = refs.find((x) => getAttr(x, 'w:type') === 'default');
    if (!r) return null;
    const rel = rels.get(getAttr(r, 'r:id'));
    return rel ? 'word/' + rel.target.replace(/^\.?\//, '') : null;
  }
  pkg.getHeaderFooter = async (kind) => {
    const part = hfRef(kind);
    if (!part) return { exists: false, lines: [], simple: true };
    const x = pkg.hf[kind] != null ? pkg.hf[kind] : await text(part);
    if (x == null) return { exists: false, lines: [], simple: true };
    const xs = removeWatermark(x);
    return { exists: true, part, lines: listParagraphs(xs).map((p) => p.text), simple: !/<w:(fldChar|fldSimple|drawing|pict|object|tbl)\b/.test(xs), hasPage: /PAGE/.test(xs) };
  };
  const instr = (c) => '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ' + c + ' </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
  pkg.setHeaderFooter = async (kind, lines, { pageNumber = false } = {}) => {
    const cur = await pkg.getHeaderFooter(kind);
    if (cur.exists && !cur.simple) throw Object.assign(new Error('복잡한 머리글'), { userMessage: t('이 머리글/바닥글에는 필드·그림·표가 있어 이 편집기에서 바꿀 수 없습니다.') });
    let tpl = '';
    let rtpl = '';
    let keepWm = null;
    const tagName = kind === 'header' ? 'w:hdr' : 'w:ftr';
    let openTag = '<' + tagName + ' xmlns:w="' + W_NS + '" xmlns:r="' + R_NS + '">';
    let closeTag = '</' + tagName + '>';
    if (cur.exists) {
      const x = pkg.hf[kind] != null ? pkg.hf[kind] : await text(cur.part);
      keepWm = findWatermark(x);
      const doc = parseXml(removeWatermark(x));
      openTag = '<' + doc.root.name + doc.root.attrs.map((a) => ' ' + a.raw).join('') + '>';
      closeTag = '</' + doc.root.name + '>';
      const p0 = kids(doc.root, 'p')[0];
      if (p0) {
        const ppr = findChild(p0, 'pPr');
        if (ppr) tpl = serEl(ppr);
        const r0 = kids(p0, 'r')[0];
        const rpr = r0 && findChild(r0, 'rPr');
        if (rpr) rtpl = serEl(rpr);
      }
    } else tpl = '<w:pPr><w:pStyle w:val="' + (kind === 'header' ? 'Header' : 'Footer') + '"/></w:pPr>';
    const list = lines.length ? lines : [''];
    let body = '';
    list.forEach((ln, i) => {
      body += '<w:p>' + tpl + (ln ? '<w:r>' + rtpl + '<w:t xml:space="preserve">' + escapeText(ln) + '</w:t></w:r>' : '') + (pageNumber && i === list.length - 1 ? instr('PAGE') : '') + '</w:p>';
    });
    let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + openTag + body + closeTag;
    if (keepWm) xml = addWatermark(xml, keepWm.text, keepWm.run);
    if (cur.exists) { pkg.hf[kind] = xml; pkg.hfPart = pkg.hfPart || {}; pkg.hfPart[kind] = cur.part; }
    else {
      let n = 1;
      const base = kind;
      while (zip.file('word/' + base + n + '.xml')) n++;
      const part = 'word/' + base + n + '.xml';
      pkg.hf[kind] = xml;
      pkg.hfPart = pkg.hfPart || {};
      pkg.hfPart[kind] = part;
      ensureOverride('/' + part, kind === 'header' ? CT_HEADER : CT_FOOTER);
      const rid = addRel(kind === 'header' ? T_HEADER : T_FOOTER, base + n + '.xml');
      if (!pkg.sect) pkg.setPage({});
      const ref = newEl(kind === 'header' ? 'w:headerReference' : 'w:footerReference', [['w:type', 'default'], ['r:id', rid]]);
      orderedInsert(pkg.sect, ref, SECT_ORDER);
      // 머리글 참조는 모두 바닥글 참조 앞에 오게 한다
      const sc = pkg.sect.children;
      const heads = sc.filter((c) => c.type === 'el' && localName(c.name) === 'headerReference');
      const foots = sc.filter((c) => c.type === 'el' && localName(c.name) === 'footerReference');
      const rest = sc.filter((c) => !heads.includes(c) && !foots.includes(c));
      pkg.sect.children = [...heads, ...foots, ...rest];
      pkg.sect.selfClosing = false;
      pkg.dirtyPage = true;
    }
  };

  // ---- 35A 다단(마지막 구역 w:cols)
  pkg.getCols = () => {
    const c = pkg.sect ? findChild(pkg.sect, 'cols') : null;
    const n = c ? Number(getAttr(c, 'w:num')) : 1;
    const sp = c ? Number(getAttr(c, 'w:space')) : 720;
    return { num: Number.isFinite(n) && n >= 1 ? Math.min(n, 45) : 1, space: Number.isFinite(sp) && sp >= 0 ? sp : 720 };
  };
  pkg.setCols = (num) => {
    const n = Math.max(1, Math.min(3, Math.round(Number(num) || 1)));
    if (!pkg.sect) pkg.setPage({});
    let c = findChild(pkg.sect, 'cols');
    if (!c) { if (n === 1) return; c = newEl('w:cols', [['w:space', '720']]); orderedInsert(pkg.sect, c, SECT_ORDER); }
    c.children = [];
    c.selfClosing = true;
    c.attrs = c.attrs.filter((a) => a.name !== 'w:equalWidth' && a.name !== 'w:num');
    if (!getAttr(c, 'w:space')) setAttr(c, 'w:space', '720');
    if (n > 1) setAttr(c, 'w:num', String(n));
    pkg.sect.selfClosing = false;
    pkg.dirtyPage = true;
  };

  // ---- 35A 워터마크(기본 머리글)
  pkg.getWatermark = async () => {
    const part = hfRef('header');
    if (!part) return null;
    const x = pkg.hf.header != null ? pkg.hf.header : await text(part);
    const w = findWatermark(x);
    return w ? w.text : null;
  };
  pkg.setWatermark = async (wm) => {
    let part = hfRef('header');
    if (!part) {
      if (!wm) return;
      await pkg.setHeaderFooter('header', []);
      part = pkg.hfPart.header;
    }
    const x = pkg.hf.header != null ? pkg.hf.header : await text(part);
    pkg.hf.header = wm ? addWatermark(x, wm) : removeWatermark(x);
    pkg.hfPart = pkg.hfPart || {};
    pkg.hfPart.header = part;
    pkg.dirtyPage = true;
  };

  // ---- 저장
  pkg.save = async (blocks) => {
    const w = makeWriter(pkg.ctx, pkg.hooks, docPrMax + 1);
    const bodyXml = writeBlocks(blocks, w, false);
    const sectXml = pkg.sect ? serEl(pkg.sect) : '';
    const inner = bodyXml + sectXml;
    pkg.lastStats = w.stats;
    const same = inner === origInner && !pkg.dirtyPage;
    if (!same) {
      const bodyEl = pkg.read.body;
      bodyEl.selfClosing = false;
      bodyEl.children = [{ type: 'text', raw: inner }];
      const root = pkg.read.doc.root;
      if (!root.attrs.some((a) => a.name === 'xmlns:r')) setAttr(root, 'xmlns:r', R_NS);
      zip.file('word/document.xml', serializeXml(pkg.read.doc));
    }
    // 스타일: 새로 덧붙인 것을 실제로 쓴 경우에만 저장
    if (styles.dirty && [...styles.added].some((id) => w.used.has(id))) {
      zip.file('word/styles.xml', styles.serialize());
      if (styles.isNew) { ensureOverride('/word/styles.xml', CT_STYLES); if (![...rels.values()].some((r) => r.type === T_STYLES)) addRel(T_STYLES, 'styles.xml'); }
    }
    if (numbering.dirty) {
      zip.file('word/numbering.xml', numbering.serialize());
      if (numbering.isNew) { ensureOverride('/word/numbering.xml', CT_NUM); if (![...rels.values()].some((r) => r.type === T_NUM)) addRel(T_NUM, 'numbering.xml'); }
    }
    if (pkg.flush36) pkg.flush36();
    for (const kind of ['header', 'footer']) if (pkg.hf[kind] != null && pkg.hfPart && pkg.hfPart[kind]) zip.file(pkg.hfPart[kind], pkg.hf[kind]);
    if (pkg.relsDirty) zip.file('word/_rels/document.xml.rels', serializeXml(relsDoc));
    if (pkg.ctDirty && ctypes) zip.file('[Content_Types].xml', serializeXml(ctypes));
    void CT_DOCUMENT;
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: DOCX_MIME });
  };

  installPkg36(pkg, { zip, text, rels, addRel, ensureDefault, ensureOverride, settingsXml });
  installPkg38(pkg, { relsDoc, ctypes, rels });
  return pkg;
}

function textOf2(p) {
  let s = '';
  const walk = (e) => { for (const c of e.children) if (c.type === 'el') { const n = localName(c.name); if (n === 't') s += textOf(c); else if (n === 'tab') s += '\t'; else walk(c); } };
  walk(p);
  return s;
}

// 문서 안의 보기만 되는 요소 개수(알림용)
export function scanFeatures(xml) {
  const n = (re) => (xml.match(re) || []).length;
  return {
    fields: n(/<w:fldChar\b[^>]*w:fldCharType="begin"/g) + n(/<w:fldSimple\b/g),
    drawings: n(/<w:drawing\b/g) + n(/<w:pict\b/g),
    tracked: n(/<w:ins\b/g) + n(/<w:del\b/g),
    equations: n(/<m:oMath\b/g),
    textboxes: n(/<w:txbxContent\b/g),
    notes: n(/<w:footnoteReference\b/g) + n(/<w:endnoteReference\b/g),
    controls: n(/<w:sdt\b/g),
  };
}

// 저장 전에 알릴 "사라지거나 달라지는 내용" 목록(코드와 개수). 본문은 원문을 그대로 보존하므로 아주 적다.
export function lossList(pkg) {
  const out = [];
  if (pkg.trackRevisions) out.push({ code: 'track' });
  return out;
}

export { escapeAttr, DOCX_MIME };
