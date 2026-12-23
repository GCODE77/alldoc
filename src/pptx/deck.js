// pptx 꾸러미(27단계): 슬라이드 목록과 구조 연산(추가, 복제, 삭제, 순서, 숨기기, 레이아웃, 크기, 배경, 메모), 되돌리기용 스냅숏, 저장.
// 모든 XML 부품은 원문 보존 파서(xmlmini)로 읽는다. 고치지 않은 부품은 원문 그대로, 모든 다른 zip 항목(그림, 차트, 테마 등)은 바이트 그대로 둔다.
// DOM 에 의존하지 않아 Node 시험에서 그대로 쓴다.
import JSZip from 'jszip';
import { parseXml, serializeXml, getAttr, setAttr, elChildren, localName, newEl, insertChildEl, removeChildEl, escapeAttr, textOf } from '../mindmap/xmlmini.js';
import { t } from '../common/i18n.js';

export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const MAX_SLIDES = 300;
const MAX_PART = 8 * 1024 * 1024;
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
export const T = {
  slide: REL + 'slide', layout: REL + 'slideLayout', master: REL + 'slideMaster', theme: REL + 'theme', image: REL + 'image',
  notes: REL + 'notesSlide', notesMaster: REL + 'notesMaster', hyperlink: REL + 'hyperlink', chart: REL + 'chart',
};
const CT_SLIDE = 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml';
const CT_NOTES = 'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml';
const IMG_CT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' };
const EMU_PT = 12700;
export const EMU_PX = 9525;

export function userError(msg, user) {
  const e = new Error(msg);
  e.userMessage = user;
  return e;
}

export function resolvePath(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/');
  parts.pop();
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return parts.join('/');
}
export function relativePath(from, to) {
  const a = from.split('/');
  a.pop();
  const b = to.split('/');
  while (a.length && b.length > 1 && a[0] === b[0]) { a.shift(); b.shift(); }
  return a.map(() => '..').concat(b).join('/');
}
export const relsPathOf = (p) => p.replace(/([^/]+)$/, '_rels/$1.rels');
const kids = (el, n) => elChildren(el, n);
export function findDesc(el, name) {
  for (const c of el.children) {
    if (c.type !== 'el') continue;
    if (localName(c.name) === name) return c;
    const d = findDesc(c, name);
    if (d) return d;
  }
  return null;
}
export function child(el, name) { return el ? kids(el, name)[0] || null : null; }
export function frag(xml) {
  const r = parseXml(xml).root;
  r.attrs = r.attrs.filter((a) => !a.name.startsWith('xmlns'));
  return r;
}

// XML 부품. 바뀌었을 때만 다시 직렬화한다(xml() 는 버전이 같으면 캐시).
export class Part {
  constructor(path, xml, isNew) {
    this.path = path;
    this.origXml = isNew ? null : xml;
    this.doc = parseXml(xml);
    this.dirty = !!isNew;
    this.isNew = !!isNew;
    this.ver = 0;
    this._c = null;
  }
  touch() { this.dirty = true; this.ver++; this._c = null; }
  xml() {
    if (!this.dirty) return this.origXml;
    if (!this._c || this._c.ver !== this.ver) this._c = { ver: this.ver, s: serializeXml(this.doc) };
    return this._c.s;
  }
  get root() { return this.doc.root; }
}

export async function openDeck(bytes, opts = {}) {
  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (e) {
    throw userError('pptx zip: ' + (e && e.message), t('pptx 파일을 읽지 못했습니다. 파일이 손상되었을 수 있습니다.'));
  }
  const parts = new Map();
  const loadPart = async (path, required) => {
    if (parts.has(path)) return parts.get(path);
    const f = zip.file(path);
    if (!f) {
      if (required) throw userError('없음: ' + path, t('pptx 구조를 찾지 못했습니다. 파일이 손상되었거나 pptx 가 아닙니다.'));
      return null;
    }
    const s = await f.async('string');
    if (s.length > MAX_PART) throw userError('부품이 너무 큼: ' + path, t('이 파일의 슬라이드 하나가 너무 커서 편집기로 열 수 없습니다.'));
    const p = new Part(path, s, false);
    parts.set(path, p);
    return p;
  };
  const ct = await loadPart('[Content_Types].xml', true);
  const pres = await loadPart('ppt/presentation.xml', true);
  const presRels = await loadPart('ppt/_rels/presentation.xml.rels', true);
  const deck = new Deck(zip, bytes, parts, ct, pres, presRels, opts);
  const lst = child(pres.root, 'sldIdLst');
  const ids = lst ? kids(lst, 'sldId') : [];
  if (!ids.length) throw userError('슬라이드 없음', t('pptx 에 슬라이드가 없습니다.'));
  if (ids.length > MAX_SLIDES) throw userError('슬라이드 너무 많음', t('슬라이드가 {n}장을 넘어 편집기로 열 수 없습니다.', { n: MAX_SLIDES }));
  for (const el of ids) {
    const rel = deck.relById(presRels, getAttr(el, 'r:id'));
    if (!rel) continue;
    const path = resolvePath('ppt/presentation.xml', rel.target);
    const sp = await loadPart(path, true);
    const rp = await loadPart(relsPathOf(path), false);
    if (rp) {
      for (const r of deck.relList(rp)) {
        if (r.mode === 'External') continue;
        const target = resolvePath(path, r.target);
        if (r.type === T.layout) {
          await deck.loadChain(target, loadPart);
        } else if (r.type === T.notes) {
          await loadPart(target, false);
          await loadPart(relsPathOf(target), false);
        }
      }
    }
    void sp;
  }
  // 새 슬라이드를 만들 때 고를 수 있게 모든 마스터의 모든 레이아웃을 읽는다
  for (const r of deck.relList(presRels)) {
    if (r.type === T.master) {
      const mp = resolvePath('ppt/presentation.xml', r.target);
      await loadPart(mp, false);
      const mr = await loadPart(relsPathOf(mp), false);
      if (mr) for (const x of deck.relList(mr)) if (x.type === T.layout) await deck.loadChain(resolvePath(mp, x.target), loadPart);
    }
  }
  deck.finishOpen();
  return deck;
}

export class Deck {
  constructor(zip, orig, parts, ct, pres, presRels, opts) {
    this.zip = zip;
    this.orig = orig;
    this.parts = parts;
    this.ct = ct;
    this.pres = pres;
    this.presRels = presRels;
    this.opts = opts;
    this.origPaths = new Set();
    this.newMedia = new Map();
    this.mediaCache = new Map();
    this.mediaUrlMaker = opts.makeUrl || defaultUrl;
  }
  async loadChain(layoutPath, loadPart) {
    await loadPart(layoutPath, false);
    const lr = await loadPart(relsPathOf(layoutPath), false);
    if (!lr) return;
    for (const r of this.relList(lr)) {
      if (r.type === T.master) {
        const mp = resolvePath(layoutPath, r.target);
        await loadPart(mp, false);
        const mr = await loadPart(relsPathOf(mp), false);
        if (mr) for (const x of this.relList(mr)) if (x.type === T.theme) await loadPart(resolvePath(mp, x.target), false);
      }
    }
  }
  finishOpen() {
    this.origPaths = new Set(this.parts.keys());
    this.origSlidePaths = new Set(this.slides().map((s) => s.path));
    this._origXml = new Map();
    for (const [path, p] of this.parts) this._origXml.set(path, p.origXml);
  }
  // ---- 관계
  relList(relsPart) {
    return kids(relsPart.root, 'Relationship').map((el) => ({ id: getAttr(el, 'Id'), type: getAttr(el, 'Type'), target: getAttr(el, 'Target') || '', mode: getAttr(el, 'TargetMode') || 'Internal', el }));
  }
  relById(relsPart, id) { return this.relList(relsPart).find((r) => r.id === id) || null; }
  slideRels(s) { return this.parts.get(relsPathOf(s.path)) || null; }
  ensureRels(path) {
    const rp = relsPathOf(path);
    let p = this.parts.get(rp);
    if (!p) {
      p = new Part(rp, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>', true);
      this.parts.set(rp, p);
    }
    return p;
  }
  addRel(relsPart, type, target, external) {
    let n = 1;
    const used = new Set(this.relList(relsPart).map((r) => r.id));
    while (used.has('rId' + n)) n++;
    const id = 'rId' + n;
    const el = newEl('Relationship', [['Id', id], ['Type', type], ['Target', target]]);
    if (external) setAttr(el, 'TargetMode', 'External');
    insertChildEl(relsPart.root, el, null, 'Relationship');
    relsPart.touch();
    return id;
  }
  // ---- 슬라이드 목록(프레젠테이션 순서)
  slides() {
    const lst = child(this.pres.root, 'sldIdLst');
    const out = [];
    if (!lst) return out;
    for (const el of kids(lst, 'sldId')) {
      const rel = this.relById(this.presRels, getAttr(el, 'r:id'));
      if (!rel) continue;
      const path = resolvePath('ppt/presentation.xml', rel.target);
      const part = this.parts.get(path);
      if (!part) continue;
      out.push({ id: getAttr(el, 'id'), rid: rel.id, path, part, el });
    }
    return out;
  }
  get count() { return this.slides().length; }
  slide(i) { return this.slides()[i] || null; }
  indexOfPath(path) { return this.slides().findIndex((s) => s.path === path); }
  get size() {
    const sz = child(this.pres.root, 'sldSz');
    const cx = sz ? Number(getAttr(sz, 'cx')) : 0;
    const cy = sz ? Number(getAttr(sz, 'cy')) : 0;
    return cx > 0 && cy > 0 ? { cx, cy } : { cx: 9144000, cy: 5143500 };
  }
  isHidden(i) { const s = this.slide(i); return !!s && getAttr(s.part.root, 'show') === '0'; }
  // 슬라이드의 레이아웃, 마스터, 테마 부품
  chainOf(slidePath) {
    const rels = this.parts.get(relsPathOf(slidePath));
    let layout = null;
    if (rels) {
      const r = this.relList(rels).find((x) => x.type === T.layout);
      if (r) layout = this.parts.get(resolvePath(slidePath, r.target)) || null;
    }
    let master = null;
    if (layout) {
      const lr = this.parts.get(relsPathOf(layout.path));
      const r = lr && this.relList(lr).find((x) => x.type === T.master);
      if (r) master = this.parts.get(resolvePath(layout.path, r.target)) || null;
    }
    let theme = null;
    if (master) {
      const mr = this.parts.get(relsPathOf(master.path));
      const r = mr && this.relList(mr).find((x) => x.type === T.theme);
      if (r) theme = this.parts.get(resolvePath(master.path, r.target)) || null;
    }
    return { layout, master, theme };
  }
  layouts() {
    const out = [];
    for (const [path, p] of this.parts) {
      if (/^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(path)) out.push({ path, name: getAttr(child(p.root, 'cSld') || p.root, 'name') || getAttr(p.root, 'type') || path.replace(/^.*\//, ''), type: getAttr(p.root, 'type') || '', part: p });
    }
    return out.sort((a, b) => Number((/(\d+)\.xml$/.exec(a.path) || [])[1]) - Number((/(\d+)\.xml$/.exec(b.path) || [])[1]));
  }
  // ---- 이미지 주소(보이는 슬라이드의 그림만 읽는다)
  async ensureMedia(paths) {
    for (const p of paths) {
      if (this.mediaCache.has(p)) continue;
      const ext = (/\.([A-Za-z0-9]+)$/.exec(p) || [])[1]?.toLowerCase() || '';
      let bytes = this.newMedia.get(p);
      if (!bytes) {
        const f = this.zip.file(p);
        if (!f) { this.mediaCache.set(p, null); continue; }
        bytes = await f.async('uint8array');
      }
      if (bytes.length > 25 * 1024 * 1024) { this.mediaCache.set(p, null); continue; }
      this.mediaCache.set(p, this.mediaUrlMaker(bytes, ext));
    }
  }
  mediaUrl(path) { return this.mediaCache.get(path) || null; }
  imagePathsOf(partPaths) {
    const out = new Set();
    for (const pp of partPaths) {
      const rels = this.parts.get(relsPathOf(pp));
      if (!rels) continue;
      for (const r of this.relList(rels)) if (r.type === T.image && r.mode !== 'External') out.add(resolvePath(pp, r.target));
    }
    return out;
  }
  addImage(bytes, ext) {
    ext = ext === 'jpeg' ? 'jpg' : ext;
    if (!IMG_CT[ext]) throw userError('그림 형식', t('PNG, JPEG, GIF 그림만 넣을 수 있습니다.'));
    let n = 1;
    while (this.zip.file('ppt/media/alldoc' + n + '.' + ext) || this.newMedia.has('ppt/media/alldoc' + n + '.' + ext)) n++;
    const path = 'ppt/media/alldoc' + n + '.' + ext;
    this.newMedia.set(path, bytes);
    this.ensureDefaultType(ext);
    return path;
  }
  ensureDefaultType(ext) {
    const has = kids(this.ct.root, 'Default').some((d) => (getAttr(d, 'Extension') || '').toLowerCase() === ext);
    if (has) return;
    const el = newEl('Default', [['Extension', ext], ['ContentType', IMG_CT[ext]]]);
    this.ct.root.selfClosing = false;
    this.ct.root.children.unshift(el);
    this.ct.touch();
  }
  // 슬라이드에서 그림 관계 id 를 얻는다(같은 그림이 있으면 재사용)
  imageRel(slidePath, mediaPath) {
    const rp = this.ensureRels(slidePath);
    const target = relativePath(slidePath, mediaPath);
    const ex = this.relList(rp).find((r) => r.type === T.image && resolvePath(slidePath, r.target) === mediaPath);
    if (ex) return ex.id;
    return this.addRel(rp, T.image, target);
  }
  // ---- 스냅숏(되돌리기)
  snapshot() {
    const ps = [];
    for (const [path, p] of this.parts) ps.push({ path, xml: p.dirty ? p.xml() : null, dirty: p.dirty, isNew: p.isNew });
    return { ps, sz: this.newMedia.size };
  }
  restore(snap) {
    const next = new Map();
    for (const e of snap.ps) {
      const cur = this.parts.get(e.path);
      if (cur && !e.dirty && !cur.dirty) { next.set(e.path, cur); continue; }
      let p;
      if (e.dirty) {
        p = new Part(e.path, e.xml, true);
        p.isNew = e.isNew;
        p.origXml = e.isNew ? null : this._orig(e.path);
        p.dirty = true;
      } else {
        p = new Part(e.path, this._orig(e.path), false);
      }
      next.set(e.path, p);
    }
    this.parts = next;
    this.ct = next.get('[Content_Types].xml');
    this.pres = next.get('ppt/presentation.xml');
    this.presRels = next.get('ppt/_rels/presentation.xml.rels');
  }
  _orig(path) {
    if (!this._origXml) this._origXml = new Map();
    return this._origXml.get(path);
  }
  async cacheOriginals() {
    this._origXml = new Map();
    for (const [path, p] of this.parts) if (!p.isNew) this._origXml.set(path, p.origXml);
  }
  // ---- 구조 연산
  _nextSlidePath(dir, base, ext) {
    let n = 1;
    for (;;) {
      const p = dir + base + n + ext;
      if (!this.parts.has(p) && !this.zip.file(p)) return p;
      n++;
    }
  }
  _addOverride(path, ctype) {
    const el = newEl('Override', [['PartName', '/' + path], ['ContentType', ctype]]);
    insertChildEl(this.ct.root, el, null, 'Override');
    this.ct.touch();
  }
  _removeOverride(path) {
    for (const o of kids(this.ct.root, 'Override')) if (getAttr(o, 'PartName') === '/' + path) removeChildEl(this.ct.root, o);
    this.ct.touch();
  }
  _newId() {
    let max = 255;
    for (const s of this.slides()) max = Math.max(max, Number(s.id));
    for (const e of this._sectionIds()) max = Math.max(max, Number(getAttr(e, 'id')));
    return max + 1;
  }
  _sectionLists() {
    const out = [];
    const walk = (el) => {
      for (const c of el.children) {
        if (c.type !== 'el') continue;
        if (localName(c.name) === 'sectionLst') out.push(c);
        else walk(c);
      }
    };
    walk(this.pres.root);
    return out;
  }
  _sectionIds() {
    const out = [];
    for (const sl of this._sectionLists()) for (const sec of kids(sl, 'section')) { const l = child(sec, 'sldIdLst'); if (l) out.push(...kids(l, 'sldId')); }
    return out;
  }
  // 섹션 목록(있다면)을 슬라이드 순서와 맞춘다. 모르는 id 는 바로 앞 슬라이드의 섹션(없으면 첫 섹션)에 넣고, 사라진 id 는 뺀다.
  _syncSections(unknownIds = []) {
    const lists = this._sectionLists();
    if (!lists.length) return;
    const sl = lists[0];
    const secs = kids(sl, 'section');
    if (!secs.length) return;
    const order = this.slides().map((s) => s.id);
    const secOf = new Map();
    secs.forEach((sec, si) => { const l = child(sec, 'sldIdLst'); if (l) for (const e of kids(l, 'sldId')) if (!unknownIds.includes(getAttr(e, 'id'))) secOf.set(getAttr(e, 'id'), si); });
    let last = 0;
    for (const id of order) { if (secOf.has(id)) last = secOf.get(id); else secOf.set(id, last); }
    const sample = secs.map((sec) => child(sec, 'sldIdLst')).find((l) => l && kids(l, 'sldId')[0]);
    const idName = sample ? kids(sample, 'sldId')[0].name : 'p14:sldId';
    secs.forEach((sec, si) => {
      let l = child(sec, 'sldIdLst');
      if (!l) { l = newEl(idName.replace(/sldId$/, 'sldIdLst'), []); l.selfClosing = false; sec.selfClosing = false; sec.children.push(l); }
      l.children = [];
      const mine = order.filter((id) => secOf.get(id) === si);
      l.selfClosing = mine.length === 0;
      for (const id of mine) l.children.push(newEl(idName, [['id', id]]));
    });
    this.pres.touch();
  }
  _insertSldId(afterIdx, id, rid) {
    const lst = child(this.pres.root, 'sldIdLst');
    const el = newEl('p:sldId', [['id', String(id)], ['r:id', rid]]);
    const list = kids(lst, 'sldId');
    lst.selfClosing = false;
    if (afterIdx < 0 || !list.length) {
      const first = lst.children.findIndex((c) => c.type === 'el');
      lst.children.splice(first < 0 ? lst.children.length : first, 0, el);
    } else {
      insertChildEl(lst, el, list[Math.min(afterIdx, list.length - 1)]);
    }
    this.pres.touch();
  }
  _placeholdersFrom(layoutPart, startId) {
    const tree = child(child(layoutPart.root, 'cSld'), 'spTree');
    let out = '';
    let id = startId;
    for (const sp of kids(tree, 'sp')) {
      const nv = child(sp, 'nvSpPr');
      const ph = nv && findDesc(nv, 'ph');
      if (!ph) continue;
      const type = getAttr(ph, 'type') || 'body';
      if (!['title', 'ctrTitle', 'body', 'subTitle', 'obj'].includes(type)) continue;
      const idx = getAttr(ph, 'idx');
      const nm = getAttr(child(nv, 'cNvPr'), 'name') || 'Placeholder';
      out += '<p:sp><p:nvSpPr><p:cNvPr id="' + id++ + '" name="' + escapeAttr(nm) + '"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph' + (getAttr(ph, 'type') ? ' type="' + type + '"' : '') + (idx != null ? ' idx="' + escapeAttr(idx) + '"' : '') + '/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ko-KR"/></a:p></p:txBody></p:sp>';
    }
    return out;
  }
  _slideXml(shapesXml) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld xmlns:a="' + NS_A + '" xmlns:r="' + NS_R + '" xmlns:p="' + NS_P + '"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + shapesXml + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
  }
  _register(path, rels, afterIdx) {
    const rid = this.addRel(this.presRels, T.slide, relativePath('ppt/presentation.xml', path));
    this._addOverride(path, CT_SLIDE);
    const id = this._newId();
    this._insertSldId(afterIdx, id, rid);
    this._syncSections([String(id)]);
    void rels;
    return afterIdx + 1;
  }
  addSlide(afterIdx, layoutPath) {
    if (this.count >= MAX_SLIDES) throw userError('최대', t('슬라이드는 {n}장까지 만들 수 있습니다.', { n: MAX_SLIDES }));
    const layout = this.parts.get(layoutPath);
    if (!layout) throw userError('레이아웃 없음', t('레이아웃을 찾지 못했습니다.'));
    const path = this._nextSlidePath('ppt/slides/', 'slide', '.xml');
    const sp = new Part(path, this._slideXml(this._placeholdersFrom(layout, 2)), true);
    this.parts.set(path, sp);
    const rp = this.ensureRels(path);
    this.addRel(rp, T.layout, relativePath(path, layoutPath));
    return this._register(path, rp, afterIdx);
  }
  // 44단계: 새 슬라이드의 제목과 첫 본문 자리에 글을 넣고, 안 쓴 본문 자리는 뺀다
  fillSlide(i, title, lines) {
    const part = this.slide(i).part;
    const tree = child(child(part.root, 'cSld'), 'spTree');
    let gotTitle = false;
    let gotBody = false;
    for (const sp of kids(tree, 'sp')) {
      const isTitle = /^(title|ctrTitle)$/.test(getAttr(findDesc(sp, 'ph'), 'type') || '');
      const use = isTitle ? (gotTitle ? null : [title]) : (gotBody || !lines.length ? null : lines);
      if (!use) { removeChildEl(tree, sp); continue; }
      if (isTitle) gotTitle = true; else gotBody = true;
      const tb = child(sp, 'txBody');
      for (const p of kids(tb, 'p')) removeChildEl(tb, p);
      for (const x of use) tb.children.push(frag('<a:p xmlns:a="' + NS_A + '"><a:r><a:rPr lang="ko-KR"/><a:t>' + escText(x) + '</a:t></a:r></a:p>'));
    }
    part.touch();
  }
  duplicateSlide(i) {
    const s = this.slide(i);
    if (!s) return -1;
    if (this.count >= MAX_SLIDES) throw userError('최대', t('슬라이드는 {n}장까지 만들 수 있습니다.', { n: MAX_SLIDES }));
    const rels = this.slideRels(s);
    const rl = rels ? this.relList(rels) : [];
    if (rl.some((r) => ![T.layout, T.image, T.hyperlink, T.notes].includes(r.type) && !/\/(comments|commentAuthors|tags)$/.test(r.type))) {
      throw userError('복제 불가', t('차트, 표 데이터, 미디어 등이 들어 있는 슬라이드는 복제하지 못합니다(부품을 공유하면 파일이 손상될 수 있습니다).'));
    }
    const path = this._nextSlidePath('ppt/slides/', 'slide', '.xml');
    this.parts.set(path, new Part(path, s.part.xml(), true));
    const rp = this.ensureRels(path);
    for (const r of rl) {
      if (r.type === T.notes || /\/(comments|commentAuthors|tags)$/.test(r.type)) continue;
      const el = newEl('Relationship', [['Id', r.id], ['Type', r.type], ['Target', r.target]]);
      if (r.mode === 'External') setAttr(el, 'TargetMode', 'External');
      insertChildEl(rp.root, el, null, 'Relationship');
    }
    rp.touch();
    return this._register(path, rp, i);
  }
  deleteSlide(i) {
    if (this.count <= 1) throw userError('마지막', t('마지막 슬라이드는 지울 수 없습니다.'));
    const s = this.slide(i);
    if (!s) return;
    const lst = child(this.pres.root, 'sldIdLst');
    removeChildEl(lst, s.el);
    removeChildEl(this.presRels.root, this.relById(this.presRels, s.rid).el);
    this.presRels.touch();
    const rels = this.slideRels(s);
    if (rels) for (const r of this.relList(rels)) {
      if (r.type === T.notes) {
        const np = resolvePath(s.path, r.target);
        this.parts.delete(np);
        this.parts.delete(relsPathOf(np));
        this._removeOverride(np);
      }
    }
    // 다른 슬라이드의 이 슬라이드로 가는 연결(관계와 하이퍼링크)과 쇼 목록(custShow)의 참조를 정리한다(남기면 파일이 손상될 수 있다)
    for (const o of this.slides()) {
      if (o.path === s.path) continue;
      const orp = this.slideRels(o);
      if (!orp) continue;
      for (const r of this.relList(orp)) {
        if (r.type === T.slide && resolvePath(o.path, r.target) === s.path) {
          removeChildEl(orp.root, r.el);
          orp.touch();
          const strip = (e) => { e.children = e.children.filter((c) => !(c.type === 'el' && /^a:hlink(Click|MouseOver)$/.test(c.name) && getAttr(c, 'r:id') === r.id)); for (const c of e.children) if (c.type === 'el') strip(c); };
          strip(o.part.root);
          o.part.touch();
        }
      }
    }
    for (const cs of kids(this.pres.root, 'custShowLst')) for (const c of kids(cs, 'custShow')) { const l = child(c, 'sldLst'); if (l) for (const e of kids(l, 'sldId')) if (getAttr(e, 'r:id') === s.rid) removeChildEl(l, e); }
    this.parts.delete(s.path);
    this.parts.delete(relsPathOf(s.path));
    this._removeOverride(s.path);
    this.pres.touch();
    this._syncSections();
  }
  moveSlide(from, to) {
    const n = this.count;
    if (from === to || from < 0 || to < 0 || from >= n || to >= n) return;
    const lst = child(this.pres.root, 'sldIdLst');
    const els = kids(lst, 'sldId');
    const [m] = els.splice(from, 1);
    els.splice(to, 0, m);
    lst.children = els;
    this.pres.touch();
    this._syncSections([getAttr(m, 'id')]);
  }
  setHidden(i, hide) {
    const s = this.slide(i);
    if (!s) return;
    if (hide) setAttr(s.part.root, 'show', '0');
    else s.part.root.attrs = s.part.root.attrs.filter((a) => a.name !== 'show');
    s.part.touch();
  }
  setLayout(i, layoutPath) {
    const s = this.slide(i);
    const layout = this.parts.get(layoutPath);
    if (!s || !layout) return;
    const rp = this.slideRels(s);
    const r = rp && this.relList(rp).find((x) => x.type === T.layout);
    if (!r) return;
    setAttr(r.el, 'Target', relativePath(s.path, layoutPath));
    rp.touch();
    // 새 레이아웃에만 있는 자리 표시자를 빈 상태로 추가한다(이미 같은 종류가 있으면 넣지 않는다)
    const tree = child(child(s.part.root, 'cSld'), 'spTree');
    const have = new Set();
    let maxId = 1;
    for (const sp of kids(tree, 'sp')) {
      const ph = findDesc(child(sp, 'nvSpPr') || sp, 'ph');
      if (ph) have.add((getAttr(ph, 'type') || 'body') + ':' + (getAttr(ph, 'idx') || ''));
    }
    for (const e of tree.children) if (e.type === 'el') { const c = findDesc(e, 'cNvPr'); if (c) maxId = Math.max(maxId, Number(getAttr(c, 'id')) || 0); }
    const want = this._placeholdersFrom(layout, maxId + 1);
    if (want) {
      const holder = frag('<p:x xmlns:p="' + NS_P + '" xmlns:a="' + NS_A + '">' + want + '</p:x>');
      for (const sp of kids(holder, 'sp')) {
        const ph = findDesc(sp, 'ph');
        const key = (getAttr(ph, 'type') || 'body') + ':' + (getAttr(ph, 'idx') || '');
        const typeKey = (getAttr(ph, 'type') || 'body');
        if (have.has(key) || [...have].some((k) => k.split(':')[0] === typeKey)) continue;
        tree.selfClosing = false;
        tree.children.push(sp);
      }
    }
    s.part.touch();
  }
  // 슬라이드 크기 바꾸기. 모든 슬라이드, 레이아웃, 마스터의 최상위 개체를 한 배율로 줄이거나 늘려 가운데에 맞춘다.
  setSize(cx, cy) {
    const old = this.size;
    if (cx === old.cx && cy === old.cy) return;
    const k = Math.min(cx / old.cx, cy / old.cy);
    const ox = (cx - old.cx * k) / 2;
    const oy = (cy - old.cy * k) / 2;
    const sz = child(this.pres.root, 'sldSz');
    setAttr(sz, 'cx', String(cx));
    setAttr(sz, 'cy', String(cy));
    sz.attrs = sz.attrs.filter((a) => a.name !== 'type');
    this.pres.touch();
    const r = (v) => String(Math.round(v));
    for (const [path, p] of this.parts) {
      if (!/^ppt\/(slides\/slide|slideLayouts\/slideLayout|slideMasters\/slideMaster)\d+\.xml$/.test(path)) continue;
      const tree = child(child(p.root, 'cSld'), 'spTree');
      if (!tree) continue;
      for (const sh of tree.children) {
        if (sh.type !== 'el') continue;
        const xf = findXfrm(sh);
        if (!xf) continue;
        const off = child(xf, 'off');
        const ext = child(xf, 'ext');
        if (!off || !ext) continue;
        setAttr(off, 'x', r(Number(getAttr(off, 'x')) * k + ox));
        setAttr(off, 'y', r(Number(getAttr(off, 'y')) * k + oy));
        setAttr(ext, 'cx', r(Number(getAttr(ext, 'cx')) * k));
        setAttr(ext, 'cy', r(Number(getAttr(ext, 'cy')) * k));
      }
      p.touch();
    }
  }
  // 배경 색(#RRGGBB 또는 null=배경 지정 지우기). which: 슬라이드 번호 또는 'all'
  setBackground(which, color) {
    const targets = which === 'all' ? this.slides().map((s) => s.part) : [this.slide(which).part];
    for (const p of targets) {
      const cs = child(p.root, 'cSld');
      const old = child(cs, 'bg');
      if (old) removeChildEl(cs, old);
      if (color) {
        const bg = frag('<p:bg xmlns:p="' + NS_P + '" xmlns:a="' + NS_A + '"><p:bgPr><a:solidFill><a:srgbClr val="' + color.replace('#', '').toUpperCase() + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>');
        cs.selfClosing = false;
        cs.children.unshift(bg);
      }
      p.touch();
    }
  }
  // ---- 메모(발표자 노트)
  notesPartOf(i) {
    const s = this.slide(i);
    const rp = s && this.slideRels(s);
    const r = rp && this.relList(rp).find((x) => x.type === T.notes);
    return r ? this.parts.get(resolvePath(s.path, r.target)) || null : null;
  }
  getNotes(i) {
    const np = this.notesPartOf(i);
    if (!np) return '';
    const body = notesBody(np);
    if (!body) return '';
    return kids(child(body, 'txBody'), 'p').map((p) => textOf(p).replace(/ /g, ' ')).join('\n');
  }
  canEditNotes(i) {
    if (this.notesPartOf(i)) return !!notesBody(this.notesPartOf(i));
    return !!this.slide(i) && (this.relList(this.presRels).some((r) => r.type === T.notesMaster) || !!this._plainTheme());
  }
  // 다른 부품을 가리키지 않는 테마(메모 마스터용으로 그대로 베낄 수 있다)
  _plainTheme() {
    const th = this.count ? this.chainOf(this.slide(0).path).theme : null;
    return th && !/\br:(embed|id|link)=/.test(th.xml()) ? th : null;
  }
  // 44단계: 메모 마스터가 없는 파일에 최소한의 메모 마스터를 만든다
  _makeNotesMaster() {
    const th = this._plainTheme();
    if (!th) return null;
    const themePath = this._nextSlidePath('ppt/theme/', 'theme', '.xml');
    this.parts.set(themePath, new Part(themePath, th.xml(), true));
    this._addOverride(themePath, 'application/vnd.openxmlformats-officedocument.theme+xml');
    const path = this._nextSlidePath('ppt/notesMasters/', 'notesMaster', '.xml');
    const box = (id, name, ph, x, y, cx, cy, body) => '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + name + '"/><p:cNvSpPr><a:spLocks noGrp="1"' + (body ? '' : ' noRot="1" noChangeAspect="1"') + '/></p:cNvSpPr><p:nvPr><p:ph type="' + ph + '"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="' + x + '" y="' + y + '"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' + body + '</p:sp>';
    this.parts.set(path, new Part(path, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:notesMaster xmlns:a="' + NS_A + '" xmlns:r="' + NS_R + '" xmlns:p="' + NS_P + '"><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' + box(2, 'Slide Image Placeholder 1', 'sldImg', 685800, 1143000, 5486400, 3086100, '') + box(3, 'Notes Placeholder 2', 'body', 685800, 4400550, 5486400, 3600450, '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ko-KR"/></a:p></p:txBody>') + '</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:notesMaster>', true));
    this._addOverride(path, 'application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml');
    this.addRel(this.ensureRels(path), T.theme, relativePath(path, themePath));
    const rid = this.addRel(this.presRels, T.notesMaster, relativePath('ppt/presentation.xml', path));
    const lst = newEl('p:notesMasterIdLst', []);
    lst.selfClosing = false;
    lst.children.push(newEl('p:notesMasterId', [['r:id', rid]]));
    const kidsAll = this.pres.root.children;
    kidsAll.splice(kidsAll.findIndex((c) => c.type === 'el' && localName(c.name) === 'sldMasterIdLst') + 1, 0, lst);
    this.pres.touch();
    return this.relList(this.presRels).find((r) => r.type === T.notesMaster);
  }
  setNotes(i, text) {
    let np = this.notesPartOf(i);
    const s = this.slide(i);
    if (!np) {
      const nm = this.relList(this.presRels).find((r) => r.type === T.notesMaster) || this._makeNotesMaster();
      if (!nm) throw userError('노트 마스터 없음', t('이 파일에는 메모 마스터가 없어 메모를 새로 만들 수 없습니다.'));
      const path = this._nextSlidePath('ppt/notesSlides/', 'notesSlide', '.xml');
      np = new Part(path, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:notes xmlns:a="' + NS_A + '" xmlns:r="' + NS_R + '" xmlns:p="' + NS_P + '"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ko-KR"/></a:p></p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>', true);
      this.parts.set(path, np);
      const rp = this.ensureRels(path);
      this.addRel(rp, T.notesMaster, relativePath(path, resolvePath('ppt/presentation.xml', nm.target)));
      this.addRel(rp, T.slide, relativePath(path, s.path));
      this._addOverride(path, CT_NOTES);
      const srp = this.ensureRels(s.path);
      this.addRel(srp, T.notes, relativePath(s.path, path));
    }
    const body = notesBody(np);
    if (!body) return;
    const tb = child(body, 'txBody');
    for (const p of kids(tb, 'p')) removeChildEl(tb, p);
    tb.selfClosing = false;
    for (const line of String(text).split(/\r?\n/)) {
      tb.children.push(frag('<a:p xmlns:a="' + NS_A + '">' + (line ? '<a:r><a:rPr lang="ko-KR"/><a:t>' + escText(line) + '</a:t></a:r>' : '<a:endParaRPr lang="ko-KR"/>') + '</a:p>'));
    }
    np.touch();
  }
  // ---- 구성 요소 검사(열 때 안내문)
  features() {
    const f = { charts: 0, diagrams: 0, media: 0, ole: 0, anim: 0, trans: 0, groups: 0, other: 0 };
    for (const s of this.slides()) {
      const x = s.part.origXml || s.part.xml();
      if (/<p:timing\b/.test(x)) f.anim++;
      if (/<p:transition\b|<mc:AlternateContent[^>]*>[\s\S]{0,300}<p:transition/.test(x)) f.trans++;
      if (/drawingml\/2006\/chart"/.test(x)) f.charts++;
      if (/drawingml\/2006\/diagram"/.test(x)) f.diagrams++;
      if (/<p:oleObj\b/.test(x)) f.ole++;
      if (/<a:(audioFile|videoFile)\b|<p14:media\b/.test(x)) f.media++;
    }
    return f;
  }
  // 저장: 원본 zip 을 새로 읽어 바뀐 부품만 쓴다. 사라진 부품은 지운다.
  async save() {
    const zip = await JSZip.loadAsync(this.orig);
    for (const [path, p] of this.parts) if (p.dirty) zip.file(path, p.xml());
    for (const path of this.origPaths) if (!this.parts.has(path)) zip.remove(path);
    const used = new Set();
    for (const [path, p] of this.parts) {
      if (!path.endsWith('.rels') || !p.dirty) continue;
      const base = path.replace('_rels/', '').replace(/\.rels$/, '');
      for (const r of this.relList(p)) if (r.type === T.image && r.mode !== 'External') used.add(resolvePath(base, r.target));
    }
    for (const [path, bytes] of this.newMedia) if (used.has(path)) zip.file(path, bytes);
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: PPTX_MIME });
  }
  dispose() {
    for (const u of this.mediaCache.values()) { if (u) { try { URL.revokeObjectURL(u); } catch { /* 무시 */ } } }
    this.mediaCache.clear();
  }
}

const escText = (x) => String(x).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function notesBody(np) {
  const tree = child(child(np.root, 'cSld'), 'spTree');
  for (const sp of kids(tree, 'sp')) {
    const ph = findDesc(sp, 'ph');
    if (ph && getAttr(ph, 'type') === 'body' && child(sp, 'txBody')) return sp;
  }
  return null;
}

export function findXfrm(sh) {
  const n = localName(sh.name);
  if (n === 'graphicFrame') return child(sh, 'xfrm');
  const sp = child(sh, 'spPr') || child(sh, 'grpSpPr');
  return sp ? child(sp, 'xfrm') : null;
}

function defaultUrl(bytes, ext) {
  if (typeof URL === 'undefined' || typeof Blob === 'undefined' || !URL.createObjectURL) return null;
  return URL.createObjectURL(new Blob([bytes], { type: IMG_CT[ext] || 'application/octet-stream' }));
}
export { EMU_PT };
