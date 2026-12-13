// 36A 꾸러미 작업: 마지막 구역 sectPr 읽기/바꾸기, 워터마크를 기본 머리글뿐 아니라 첫 쪽(titlePg)·짝수 쪽(evenAndOddHeaders)
// 머리글에도 넣기, 그림 워터마크(머리글 파트 관계 + 그림 파일). DOM 없음(노드 시험).
import { parseXml, serializeXml, newEl, getAttr, localName } from '../mindmap/xmlmini.js';
import { orderedInsert, findChild } from './fmt.js';
import { SECT_ORDER } from './sections.js';
import { findWatermark, removeWatermark, addWatermark, watermarkRun, pictureWatermarkRun, fitPicture } from './watermark.js';

const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const T_HEADER = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header';
const T_IMAGE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
const CT_HEADER = 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml';
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PIC_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' };
const ser = (el) => serializeXml({ prolog: '', root: el, epilog: '' });
const kids = (el, n) => el.children.filter((c) => c.type === 'el' && (n == null || localName(c.name) === n));
const on = (el) => !!el && !/^(0|false|off)$/.test(getAttr(el, 'w:val') || '');

export function installPkg36(pkg, H) {
  const { zip, text, rels, addRel, ensureDefault, ensureOverride, settingsXml } = H;
  pkg.hfx = new Map(); // 기본 머리글 말고 고친 머리글 파트 -> XML
  pkg.hrels = new Map(); // 고친 머리글 관계 파일 -> XML
  pkg.evenOdd = !!settingsXml && /<w:evenAndOddHeaders\b(?![^>]*w:val="(0|false|off)")/.test(settingsXml);

  // ---- 마지막 구역 sectPr
  pkg.sectXml = () => (pkg.sect ? ser(pkg.sect) : '<w:sectPr/>');
  pkg.setSectXml = (xml) => { pkg.sect = parseXml(xml).root; pkg.dirtyPage = true; };

  // ---- 머리글 파트
  const partOfRel = (rid) => { const r = rels.get(rid); return r ? 'word/' + r.target.replace(/^\.?\//, '') : null; };
  function headerPart(type) {
    if (!pkg.sect) return null;
    const r = kids(pkg.sect, 'headerReference').find((x) => (getAttr(x, 'w:type') || 'default') === type);
    return r ? partOfRel(getAttr(r, 'r:id')) : null;
  }
  pkg.headerPart = headerPart;
  const isDefaultPart = (part) => pkg.hfPart && pkg.hfPart.header === part;
  async function partXml(part) {
    if (isDefaultPart(part) && pkg.hf.header != null) return pkg.hf.header;
    if (pkg.hfx.has(part)) return pkg.hfx.get(part);
    return text(part);
  }
  function setPartXml(part, xml, type) {
    if (type === 'default') { pkg.hf.header = xml; pkg.hfPart = pkg.hfPart || {}; pkg.hfPart.header = part; }
    else pkg.hfx.set(part, xml);
    pkg.dirtyPage = true;
  }
  // 워터마크가 보여야 하는 머리글 종류
  pkg.watermarkTypes = () => {
    const out = ['default'];
    if (pkg.sect && on(findChild(pkg.sect, 'titlePg'))) out.push('first');
    if (pkg.evenOdd) out.push('even');
    return out;
  };
  function newHeaderPart(type) {
    let n = 1;
    while (zip.file('word/header' + n + '.xml') || pkg.hfx.has('word/header' + n + '.xml') || (pkg.hfPart && pkg.hfPart.header === 'word/header' + n + '.xml')) n++;
    const part = 'word/header' + n + '.xml';
    ensureOverride('/' + part, CT_HEADER);
    const rid = addRel(T_HEADER, 'header' + n + '.xml');
    if (!pkg.sect) pkg.setPage({});
    orderedInsert(pkg.sect, newEl('w:headerReference', [['w:type', type], ['r:id', rid]]), SECT_ORDER);
    const sc = pkg.sect.children;
    const heads = sc.filter((c) => c.type === 'el' && localName(c.name) === 'headerReference');
    const foots = sc.filter((c) => c.type === 'el' && localName(c.name) === 'footerReference');
    const rest = sc.filter((c) => !heads.includes(c) && !foots.includes(c));
    pkg.sect.children = [...heads, ...foots, ...rest];
    pkg.sect.selfClosing = false;
    pkg.dirtyPage = true;
    return part;
  }
  const emptyHeader = () => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr xmlns:w="' + W_NS + '" xmlns:r="' + R_NS + '"><w:p/></w:hdr>';

  // ---- 머리글 관계 파일(그림 워터마크용)
  const relsPathOf = (part) => part.replace(/^(.*\/)([^/]+)$/, '$1_rels/$2.rels');
  async function relsDocOf(part) {
    const p = relsPathOf(part);
    const x = pkg.hrels.has(p) ? pkg.hrels.get(p) : await text(p);
    return { path: p, doc: parseXml(x || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="' + REL_NS + '"></Relationships>') };
  }
  async function addHeaderImageRel(part, target) {
    const { path, doc } = await relsDocOf(part);
    const ids = new Set(kids(doc.root, 'Relationship').map((r) => getAttr(r, 'Id')));
    let n = 1;
    while (ids.has('rIdWm' + n)) n++;
    const id = 'rIdWm' + n;
    doc.root.selfClosing = false;
    doc.root.children.push(newEl('Relationship', [['Id', id], ['Type', T_IMAGE], ['Target', target]]));
    pkg.hrels.set(path, serializeXml(doc));
    return id;
  }
  async function headerImage(part, rid) {
    const { doc } = await relsDocOf(part);
    const r = kids(doc.root, 'Relationship').find((x) => getAttr(x, 'Id') === rid);
    if (!r || getAttr(r, 'TargetMode') === 'External') return null;
    const tg = getAttr(r, 'Target') || '';
    const path = tg.startsWith('/') ? tg.slice(1) : part.replace(/[^/]+$/, '') + tg.replace(/^\.\//, '');
    const ext = ((/\.([A-Za-z0-9]+)$/.exec(path) || [])[1] || '').toLowerCase();
    const f = zip.file(path);
    if (!f || !PIC_TYPES[ext]) return null;
    return { bytes: await f.async('uint8array'), ext: ext === 'jpeg' ? 'jpg' : ext };
  }

  // ---- 워터마크 읽기: { kind: 'text', text } | { kind: 'image', bytes, ext, washout } | null
  pkg.getWatermarkInfo = async () => {
    const part = headerPart('default');
    if (!part) return null;
    const x = await partXml(part);
    const w = findWatermark(x);
    if (!w) return null;
    if (w.image) {
      const im = await headerImage(part, w.image);
      return im ? { kind: 'image', washout: w.washout, ...im } : { kind: 'image', washout: w.washout, bytes: null, ext: '' };
    }
    return { kind: 'text', text: w.text };
  };
  pkg.getWatermark = async () => { const i = await pkg.getWatermarkInfo(); return i && i.kind === 'text' ? i.text : null; };

  // 모든 해당 머리글에 같은 워터마크를 넣거나 뺀다. make(part) -> 넣을 w:r XML(비동기 가능), null 이면 빼기
  async function applyAll(make) {
    for (const type of pkg.watermarkTypes()) {
      let part = headerPart(type);
      if (!part) {
        if (!make) continue;
        if (type === 'default') { await pkg.setHeaderFooter('header', []); part = pkg.hfPart.header; }
        else { part = newHeaderPart(type); setPartXml(part, emptyHeader(), type); }
      }
      const x = await partXml(part);
      if (x == null) continue;
      if (!make) { if (findWatermark(x)) setPartXml(part, removeWatermark(x), type); continue; }
      const run = await make(part);
      setPartXml(part, addWatermark(x, '', run), type);
    }
  }
  pkg.setWatermark = async (wm) => {
    if (!wm) return applyAll(null);
    return applyAll(() => watermarkRun(wm));
  };

  // 그림 워터마크. bytes: 그림, ext: png/jpg/gif, wPx/hPx: 그림 크기, washout: 흐리게
  pkg.setPictureWatermark = async (bytes, ext, wPx, hPx, washout = true) => {
    const e = String(ext || '').toLowerCase() === 'jpeg' ? 'jpg' : String(ext || '').toLowerCase();
    if (!PIC_TYPES[e] || !bytes || !bytes.length) throw Object.assign(new Error('그림 형식'), { userMessage: 'PNG, JPEG, GIF' });
    let n = 1;
    while (zip.file('word/media/watermark' + n + '.' + e)) n++;
    const target = 'media/watermark' + n + '.' + e;
    zip.file('word/' + target, bytes);
    ensureDefault(e, PIC_TYPES[e]);
    const size = fitPicture(wPx, hPx);
    await applyAll(async (part) => pictureWatermarkRun(await addHeaderImageRel(part, target), size.w, size.h, washout));
  };

  // 저장 전에 고친 머리글·관계 파일을 zip 에 쓴다
  pkg.flush36 = () => {
    for (const [part, xml] of pkg.hfx) zip.file(part, xml);
    for (const [p, xml] of pkg.hrels) zip.file(p, xml);
  };
}
