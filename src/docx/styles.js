// styles.xml 읽기: 스타일 이름 <-> id, 문단·글자 스타일을 화면 CSS 로, 표 스타일의 테두리 여부, 스타일에 들어 있는 번호 목록.
// 스타일이 없는 문서에 제목 1~3, 제목, 부제를 쓰려면 기본 정의를 덧붙인다(쓴 경우에만 저장 파일에 들어간다).
import { parseXml, serializeXml, getAttr, localName } from '../mindmap/xmlmini.js';
import { fmtFromRpr, fmtToCss, pFromPpr, pToCss, findChild, safeFontName } from './fmt.js';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const ID_OK = /^[\w\-가-힣]+$/;

// 편집기가 아는 기본 스타일(이름은 워드와 같은 영어 이름). xml 은 styles.xml 에 덧붙일 정의.
export const BUILTIN = {
  normal: { id: 'Normal', name: 'normal', xml: '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' },
  h1: { id: 'Heading1', name: 'heading 1', xml: '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>' },
  h2: { id: 'Heading2', name: 'heading 2', xml: '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:unhideWhenUsed/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>' },
  h3: { id: 'Heading3', name: 'heading 3', xml: '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:unhideWhenUsed/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>' },
  title: { id: 'Title', name: 'title', xml: '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="10"/><w:qFormat/><w:pPr><w:spacing w:after="200"/><w:contextualSpacing/></w:pPr><w:rPr><w:sz w:val="52"/><w:szCs w:val="52"/></w:rPr></w:style>' },
  subtitle: { id: 'Subtitle', name: 'subtitle', xml: '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="11"/><w:qFormat/><w:pPr><w:spacing w:after="160"/></w:pPr><w:rPr><w:color w:val="595959"/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>' },
};

export function parseStyles(xml) {
  const doc = xml ? parseXml(xml) : parseXml('<w:styles xmlns:w="' + W_NS + '"></w:styles>');
  const m = { doc, isNew: !xml, byId: new Map(), byName: new Map(), added: new Set(), dirty: false, defaultPara: null };
  const root = doc.root;
  const kids = () => root.children.filter((c) => c.type === 'el');
  function reindex() {
    m.byId.clear();
    m.byName.clear();
    m.defaultPara = null;
    for (const c of kids()) {
      if (localName(c.name) !== 'style') continue;
      const id = getAttr(c, 'w:styleId');
      if (!id || !ID_OK.test(id)) continue;
      const nameEl = findChild(c, 'name');
      const rec = {
        id,
        type: getAttr(c, 'w:type') || 'paragraph',
        name: (nameEl && getAttr(nameEl, 'w:val')) || id,
        basedOn: (() => { const b = findChild(c, 'basedOn'); return b ? getAttr(b, 'w:val') : null; })(),
        pEl: findChild(c, 'pPr'),
        rEl: findChild(c, 'rPr'),
        tEl: findChild(c, 'tblPr'),
        isDefault: getAttr(c, 'w:default') === '1',
      };
      m.byId.set(id, rec);
      const k = rec.name.toLowerCase();
      if (!m.byName.has(k)) m.byName.set(k, id);
      if (rec.type === 'paragraph' && rec.isDefault) m.defaultPara = id;
    }
  }
  reindex();

  // basedOn 사슬을 따라 합친 { p, f }(순환 방지)
  m.resolve = (id) => {
    const chain = [];
    const seen = new Set();
    let cur = id;
    while (cur && m.byId.has(cur) && !seen.has(cur) && chain.length < 20) {
      seen.add(cur);
      chain.unshift(m.byId.get(cur));
      cur = m.byId.get(cur).basedOn;
    }
    const p = {};
    const f = {};
    for (const s of chain) {
      Object.assign(p, pFromPpr(s.pEl));
      Object.assign(f, fmtFromRpr(s.rEl));
    }
    return { p, f };
  };
  // 40C: 쪽 나눔에 쓰는 켜고 끄는 문단 속성(keepNext, pageBreakBefore). 문단 자신의 pPr 이 먼저, 없으면 스타일 사슬.
  m.pageFlag = (name, pPr, id) => {
    const read = (el) => { const c = el && findChild(el, name); return c ? !/^(0|false|off)$/i.test(getAttr(c, 'w:val') || '') : null; };
    const own = read(pPr);
    if (own !== null) return own;
    const seen = new Set();
    let cur = id || m.defaultPara;
    while (cur && m.byId.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      const v = read(m.byId.get(cur).pEl);
      if (v !== null) return v;
      cur = m.byId.get(cur).basedOn;
    }
    return false;
  };
  m.numOf = (id) => {
    const r = m.resolve(id || m.defaultPara).p;
    return r.nid !== undefined ? { nid: r.nid, ilvl: r.ilvl || '0' } : null;
  };
  // 이름(영어, 소문자) 또는 id 로 스타일 id 찾기
  m.idOf = (key) => {
    const b = BUILTIN[key];
    if (!b) return m.byId.has(key) ? key : null;
    if (m.byName.has(b.name)) return m.byName.get(b.name);
    if (m.byId.has(b.id)) return b.id;
    return null;
  };
  // 없으면 기본 정의를 덧붙이고 id 를 돌려준다
  m.ensure = (key) => {
    const have = m.idOf(key);
    if (have) return have;
    const b = BUILTIN[key];
    if (!b) return null;
    if (key !== 'normal' && !m.idOf('normal')) m.ensure('normal');
    const frag = parseXml('<w:styles xmlns:w="' + W_NS + '">' + b.xml + '</w:styles>').root.children.find((c) => c.type === 'el');
    root.selfClosing = false;
    root.children.push(frag);
    m.added.add(b.id);
    m.dirty = true;
    reindex();
    return b.id;
  };
  m.tableHasBorders = (id) => {
    const seen = new Set();
    let cur = id;
    while (cur && m.byId.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      const s = m.byId.get(cur);
      const bd = s.tEl && findChild(s.tEl, 'tblBorders');
      if (bd) return bd.children.some((c) => c.type === 'el' && !/^(nil|none)$/.test(getAttr(c, 'w:val') || ''));
      cur = s.basedOn;
    }
    return false;
  };
  // 화면 CSS(.dx-body 안에서만 적용). 값은 모두 검증된 숫자/색/글꼴 이름이다.
  m.css = () => {
    const out = [];
    let defF = {};
    let defP = {};
    const dd = findChild(root, 'docDefaults');
    if (dd) {
      const rd = findChild(dd, 'rPrDefault');
      const pd = findChild(dd, 'pPrDefault');
      if (rd) defF = fmtFromRpr(findChild(rd, 'rPr'));
      if (pd) defP = pFromPpr(findChild(pd, 'pPr'));
    }
    const base = { ...defF, ...(m.defaultPara ? m.resolve(m.defaultPara).f : {}) };
    const baseP = { ...defP, ...(m.defaultPara ? m.resolve(m.defaultPara).p : {}) };
    const fam = base.font ? "font-family:'" + safeFontName(base.font) + "'" + (base.fontEa ? ",'" + safeFontName(base.fontEa) + "'" : '') + ',sans-serif;' : '';
    out.push('.dx-body{' + fam + 'font-size:' + (base.sz ? base.sz / 2 : 10) + 'pt;}');
    out.push('.dx-body p{' + pToCss({ ...baseP, jc: baseP.jc, il: undefined, fl: undefined }) + '}');
    for (const s of m.byId.values()) {
      if (!ID_OK.test(s.id)) continue;
      const r = m.resolve(s.id);
      if (s.type === 'paragraph') {
        const rule = pToCss(r.p) + ';' + fmtToCss({ ...r.f, va: undefined, hl: undefined });
        out.push('.dx-body p[data-sid="' + s.id + '"]{' + rule + '}');
      } else if (s.type === 'character') {
        out.push('.dx-body span[data-rs="' + s.id + '"]{' + fmtToCss(r.f) + '}');
      }
    }
    return out.join('\n');
  };
  m.serialize = () => serializeXml(m.doc);
  return m;
}
