// 36A·37A 꾸러미 작업: 마지막 구역 sectPr 읽기/바꾸기, 워터마크를 기본 머리글뿐 아니라 첫 쪽(titlePg)·짝수 쪽(evenAndOddHeaders)
// 머리글에도 넣기, 그림 워터마크(머리글 파트 관계 + 그림 파일). DOM 없음(노드 시험).
import { parseXml, serializeXml, newEl, getAttr, localName } from '../mindmap/xmlmini.js';
import { orderedInsert, findChild } from './fmt.js';
import { SECT_ORDER } from './sections.js';
import { findWatermark, removeWatermark, addWatermark, watermarkRun, pictureWatermarkRun, fitPicture } from './watermark.js';
import { listParagraphs } from './docxmodel.js';
import { escapeText } from '../mindmap/xmlmini.js';
import { t } from '../common/i18n.js';

const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const T_HEADER = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header';
const T_IMAGE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
const CT_HEADER = 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml';
const T_FOOTER = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer';
const CT_FOOTER = 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml';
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
  // 37A: 구역(sectPr 요소) el 이 직접 참조하는 머리글/바닥글 파트
  const ownPart = (el, kind, type) => {
    if (!el) return null;
    const r = kids(el, kind + 'Reference').find((x) => (getAttr(x, 'w:type') || 'default') === type);
    return r ? partOfRel(getAttr(r, 'r:id')) : null;
  };
  const headerPart = (type) => ownPart(pkg.sect, 'header', type);
  pkg.headerPart = headerPart;
  pkg.hfPartOf = (kind, el) => ownPart(el || pkg.sect, kind, 'default');
  pkg.sectXmlOf = (el) => (el ? ser(el) : '');
  // 고친 파트는 모두 hfx 에 둔다(옛 pkg.hf 자리에 있던 것은 그대로 그 자리)
  const hfKind = (part) => (pkg.hfPart ? ['header', 'footer'].find((k) => pkg.hfPart[k] === part) : undefined);
  async function partXml(part) {
    const k = hfKind(part);
    if (k && pkg.hf[k] != null) return pkg.hf[k];
    if (pkg.hfx.has(part)) return pkg.hfx.get(part);
    return text(part);
  }
  function setPartXml(part, xml) {
    const k = hfKind(part);
    if (k) pkg.hf[k] = xml; else pkg.hfx.set(part, xml);
    pkg.dirtyPage = true;
  }
  // 워터마크가 보여야 하는 머리글 종류
  pkg.watermarkTypes = () => {
    const out = ['default'];
    if (pkg.sect && on(findChild(pkg.sect, 'titlePg'))) out.push('first');
    if (pkg.evenOdd) out.push('even');
    return out;
  };
  const emptyPart = (kind) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:' + (kind === 'footer' ? 'ftr' : 'hdr') + ' xmlns:w="' + W_NS + '" xmlns:r="' + R_NS + '"><w:p/></w:' + (kind === 'footer' ? 'ftr' : 'hdr') + '>';
  const taken = (p) => !!zip.file(p) || pkg.hfx.has(p) || !!hfKind(p);
  // 구역 el 에 새 머리글/바닥글 파트를 만들어 참조를 단다(같은 종류 참조가 있으면 바꾼다). 처음 내용은 빈 문단 하나
  function newPart(kind, type, el) {
    let n = 1;
    while (taken('word/' + kind + n + '.xml')) n++;
    const part = 'word/' + kind + n + '.xml';
    ensureOverride('/' + part, kind === 'footer' ? CT_FOOTER : CT_HEADER);
    const rid = addRel(kind === 'footer' ? T_FOOTER : T_HEADER, kind + n + '.xml');
    const refName = kind + 'Reference';
    el.children = el.children.filter((c) => !(c.type === 'el' && localName(c.name) === refName && (getAttr(c, 'w:type') || 'default') === type));
    orderedInsert(el, newEl('w:' + refName, [['w:type', type], ['r:id', rid]]), SECT_ORDER);
    const sc = el.children;
    const heads = sc.filter((c) => c.type === 'el' && localName(c.name) === 'headerReference');
    const foots = sc.filter((c) => c.type === 'el' && localName(c.name) === 'footerReference');
    const rest = sc.filter((c) => !heads.includes(c) && !foots.includes(c));
    el.children = [...heads, ...foots, ...rest];
    el.selfClosing = false;
    pkg.hfx.set(part, emptyPart(kind));
    pkg.dirtyPage = true;
    return part;
  }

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

  // 37A: 모든 구역의 해당 머리글에 같은 워터마크를 넣거나 뺀다. make(part) -> 넣을 w:r XML(비동기 가능), null 이면 빼기.
  // 구역 목록은 pkg.sectList()(화면이 준다: [{ el, commit(el)? }], 마지막이 본문 끝 sectPr). 없으면 마지막 구역만.
  // 자기 머리글이 없는 구역은 워드처럼 앞 구역 머리글을 이어 쓰므로 그 파트에 넣고, 이어 쓸 것도 없으면 새로 만든다.
  async function applyAll(make) {
    const list = pkg.sectList ? pkg.sectList() : [{ el: pkg.sect }];
    const eff = {};
    const done = new Set();
    for (const s of list) {
      if (!s.el) {
        if (!make) continue;
        pkg.setPage({});
        s.el = pkg.sect;
      }
      let changed = false;
      for (const ty of ['default', 'first', 'even']) { const p = ownPart(s.el, 'header', ty); if (p) eff[ty] = p; }
      const types = ['default'];
      if (on(findChild(s.el, 'titlePg'))) types.push('first');
      if (pkg.evenOdd) types.push('even');
      for (const type of types) {
        let part = ownPart(s.el, 'header', type);
        if (!part) {
          if (!make || eff[type]) continue;
          part = newPart('header', type, s.el);
          eff[type] = part;
          changed = true;
        }
        if (done.has(part)) continue;
        done.add(part);
        const x = await partXml(part);
        if (x == null) continue;
        if (!make) { if (findWatermark(x)) setPartXml(part, removeWatermark(x)); continue; }
        const run = await make(part);
        setPartXml(part, addWatermark(x, '', run));
      }
      if (changed && s.commit) s.commit(s.el);
    }
  }

  // ---- 37A 머리글/바닥글(기본 쪽 유형), 구역 el 마다. el 을 주지 않으면 마지막 구역
  pkg.getHeaderFooter = async (kind, el) => {
    const part = ownPart(el || pkg.sect, kind, 'default');
    if (!part) return { exists: false, lines: [], simple: true };
    const x = await partXml(part);
    if (x == null) return { exists: false, lines: [], simple: true };
    const xs = removeWatermark(x);
    return { exists: true, part, lines: listParagraphs(xs).map((p) => p.text), simple: !/<w:(fldChar|fldSimple|drawing|pict|object|tbl)\b/.test(xs), hasPage: /PAGE/.test(xs) };
  };
  const instr = (c) => '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ' + c + ' </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
  // detach: 다른 구역과 같이 쓰는 파트면 이 구역만의 새 파트(원래 내용·관계 복사)로 떼어 내고 고친다
  pkg.setHeaderFooter = async (kind, lines, { pageNumber = false, detach = false } = {}, el0) => {
    let el = el0 || pkg.sect;
    const cur = await pkg.getHeaderFooter(kind, el);
    if (cur.exists && !cur.simple) throw Object.assign(new Error('복잡한 머리글'), { userMessage: t('이 머리글/바닥글에는 필드·그림·표가 있어 이 편집기에서 바꿀 수 없습니다.') });
    let tpl = '';
    let rtpl = '';
    let keepWm = null;
    const tagName = kind === 'header' ? 'w:hdr' : 'w:ftr';
    let openTag = '<' + tagName + ' xmlns:w="' + W_NS + '" xmlns:r="' + R_NS + '">';
    let closeTag = '</' + tagName + '>';
    if (cur.exists) {
      const x = await partXml(cur.part);
      keepWm = findWatermark(x);
      const doc = parseXml(removeWatermark(x));
      openTag = '<' + doc.root.name + doc.root.attrs.map((a) => ' ' + a.raw).join('') + '>';
      closeTag = '</' + doc.root.name + '>';
      const p0 = kids(doc.root, 'p')[0];
      if (p0) {
        const ppr = findChild(p0, 'pPr');
        if (ppr) tpl = ser(ppr);
        const r0 = kids(p0, 'r')[0];
        const rpr = r0 && findChild(r0, 'rPr');
        if (rpr) rtpl = ser(rpr);
      }
    } else tpl = '<w:pPr><w:pStyle w:val="' + (kind === 'header' ? 'Header' : 'Footer') + '"/></w:pPr>';
    const list = lines.length ? lines : [''];
    let body = '';
    list.forEach((ln, i) => {
      body += '<w:p>' + tpl + (ln ? '<w:r>' + rtpl + '<w:t xml:space="preserve">' + escapeText(ln) + '</w:t></w:r>' : '') + (pageNumber && i === list.length - 1 ? instr('PAGE') : '') + '</w:p>';
    });
    let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + openTag + body + closeTag;
    if (keepWm) xml = addWatermark(xml, keepWm.text, keepWm.run);
    let part = cur.part;
    if (!cur.exists) {
      if (!el) { pkg.setPage({}); el = pkg.sect; }
      part = newPart(kind, 'default', el);
    } else if (detach) {
      const old = cur.part;
      const rp = relsPathOf(old);
      const rx = pkg.hrels.has(rp) ? pkg.hrels.get(rp) : await text(rp);
      part = newPart(kind, 'default', el);
      if (rx) pkg.hrels.set(relsPathOf(part), rx);
    }
    setPartXml(part, xml);
    return part;
  };

  // ---- 37A 쪽 설정: 구역 el 을 주면 그 구역에(없거나 마지막이면 본문 끝 sectPr)
  const getPage0 = pkg.getPage;
  const setPage0 = pkg.setPage;
  const withSect = (el, fn) => {
    if (!el || el === pkg.sect) return fn();
    const o = pkg.sect;
    pkg.sect = el;
    try { return fn(); } finally { pkg.sect = o; }
  };
  pkg.getPage = (el) => withSect(el, () => getPage0());
  pkg.setPage = (p, el) => withSect(el, () => setPage0(p));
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
