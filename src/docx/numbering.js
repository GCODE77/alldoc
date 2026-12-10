// numbering.xml 읽기(글머리·번호 모양 계산)와 새 목록 만들기.
//
// 새 목록의 수준 정의(bulletPresetLevels, numberPresetLevels)는 IeumOffice(https://github.com/pblsketch/ieumoffice)의
// apps/docs/src/renderer/list-presets.ts (Apache License 2.0)를 JavaScript 로 옮기고 고친 것이다.
// 원본: Copyright 2026 Mainfunc, Inc. (GenOffice) 및 IeumOffice 기여자, Apache-2.0.
// 변경: TypeScript 타입과 docx-engine 의존 제거, 9개 수준을 numbering.xml 요소로 만드는 함수와 번호 계산(computeMarkers)을 새로 더함.
// Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in
// compliance with the License. You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
// 라이선스 전문과 NOTICE 는 THIRD_PARTY_NOTICES.md 와 앱 안 "오픈소스 라이선스" 화면에 있다.
import { parseXml, serializeXml, getAttr, localName } from '../mindmap/xmlmini.js';
import { findChild } from './fmt.js';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

// ---- 이음오피스에서 옮긴 수준 정의
export function bulletPresetLevels(glyph, extra = {}, extraLevel = 0) {
  const rotation = [glyph, '○', '■'];
  return Array.from({ length: 9 }, (_, i) => ({
    numFmt: 'bullet',
    lvlText: rotation[(((i - extraLevel) % 3) + 3) % 3],
    indentLeft: 720 * (i + 1),
    hanging: 360,
    ...(i === extraLevel ? extra : {}),
  }));
}
export function numberPresetLevels(numFmt, pattern, extra = {}, extraLevel = 0) {
  return Array.from({ length: 9 }, (_, i) => ({
    numFmt,
    lvlText: pattern.replace('%1', '%' + (i + 1)),
    indentLeft: 720 * (i + 1),
    hanging: 360,
    ...(i === extraLevel ? extra : {}),
  }));
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function abstractXml(absId, levels) {
  let x = '<w:abstractNum w:abstractNumId="' + absId + '"><w:multiLevelType w:val="hybridMultilevel"/>';
  levels.forEach((l, i) => {
    x += '<w:lvl w:ilvl="' + i + '"><w:start w:val="1"/><w:numFmt w:val="' + esc(l.numFmt) + '"/><w:lvlText w:val="' + esc(l.lvlText) + '"/><w:lvlJc w:val="left"/>' +
      '<w:pPr><w:ind w:left="' + l.indentLeft + '" w:hanging="' + l.hanging + '"/></w:pPr></w:lvl>';
  });
  return x + '</w:abstractNum>';
}

// ---- 번호 모양
const HANGUL_COUNT = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
function koreanCounting(n) {
  if (n <= 0) return String(n);
  if (n < 10) return HANGUL_COUNT[n];
  if (n < 100) {
    const t10 = Math.floor(n / 10);
    return (t10 > 1 ? HANGUL_COUNT[t10] : '') + '십' + HANGUL_COUNT[n % 10];
  }
  return String(n);
}
function roman(n) {
  const t = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  if (n <= 0 || n >= 4000) return String(n);
  let s = '';
  for (const [v, r] of t) while (n >= v) { s += r; n -= v; }
  return s;
}
function letters(n, base) {
  if (n <= 0) return String(n);
  let s = '';
  while (n > 0) { n -= 1; s = String.fromCharCode(base + (n % 26)) + s; n = Math.floor(n / 26); }
  return s;
}
const GANADA = '가나다라마바사아자차카타파하';
const CHOSUNG = 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ';
export function formatNumber(n, fmt) {
  switch (fmt) {
    case 'decimal': return String(n);
    case 'decimalZero': return String(n).padStart(2, '0');
    case 'upperRoman': return roman(n);
    case 'lowerRoman': return roman(n).toLowerCase();
    case 'upperLetter': return letters(n, 65);
    case 'lowerLetter': return letters(n, 97);
    case 'ganada': return n >= 1 && n <= GANADA.length ? GANADA[n - 1] : String(n);
    case 'chosung': return n >= 1 && n <= CHOSUNG.length ? CHOSUNG[n - 1] : String(n);
    case 'koreanCounting': case 'koreanLegal': return koreanCounting(n);
    case 'koreanDigital': case 'koreanDigital2': return String(n).replace(/\d/g, (d) => '영일이삼사오육칠팔구'[Number(d)]);
    case 'decimalEnclosedCircle': case 'decimalEnclosedCircleChinese': return n >= 1 && n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : String(n);
    case 'none': return '';
    default: return String(n);
  }
}
const BULLET_MAP = { '': '•', '': '▪', '': '❖', '': '➢', '': '✓', '': '◻', '': '●', '': '■', 'o': '○' };
function bulletChar(txt) {
  if (!txt) return '•';
  const c = [...txt][0];
  if (BULLET_MAP[c]) return BULLET_MAP[c];
  if (/[-]/.test(c)) return '•';
  return c;
}

export function parseNumbering(xml) {
  const doc = xml ? parseXml(xml) : parseXml('<w:numbering xmlns:w="' + W_NS + '"></w:numbering>');
  const m = { doc, isNew: !xml, abs: new Map(), nums: new Map(), dirty: false, bulletNum: null };
  const root = doc.root;
  const kids = (el, name) => el.children.filter((c) => c.type === 'el' && localName(c.name) === name);
  function reindex() {
    m.abs.clear();
    m.nums.clear();
    for (const a of kids(root, 'abstractNum')) {
      const id = getAttr(a, 'w:abstractNumId');
      const lv = new Map();
      for (const l of kids(a, 'lvl')) {
        const i = getAttr(l, 'w:ilvl');
        const g = (n) => { const e = findChild(l, n); return e ? getAttr(e, 'w:val') : null; };
        const ind = findChild(findChild(l, 'pPr') || { children: [] }, 'ind');
        const left = ind ? Number(getAttr(ind, 'w:left') ?? getAttr(ind, 'w:start') ?? 0) : 0;
        const hang = ind ? Number(getAttr(ind, 'w:hanging') ?? 0) : 0;
        lv.set(String(i), { start: Number(g('start') ?? 1), fmt: g('numFmt') || 'decimal', text: g('lvlText') ?? '%' + (Number(i) + 1) + '.', left: Number.isFinite(left) ? left : 0, hanging: Number.isFinite(hang) ? hang : 0 });
      }
      m.abs.set(id, { lvls: lv });
    }
    for (const n of kids(root, 'num')) {
      const id = getAttr(n, 'w:numId');
      const ab = findChild(n, 'abstractNumId');
      const ov = new Map();
      for (const o of kids(n, 'lvlOverride')) {
        const so = findChild(o, 'startOverride');
        if (so) ov.set(String(getAttr(o, 'w:ilvl')), Number(getAttr(so, 'w:val')));
      }
      m.nums.set(id, { abs: ab ? getAttr(ab, 'w:val') : null, ov });
    }
  }
  reindex();
  const lvlOf = (nid, ilvl) => {
    const n = m.nums.get(String(nid));
    const a = n && m.abs.get(n.abs);
    return a ? a.lvls.get(String(ilvl)) || null : null;
  };
  m.levelInd = (nid, ilvl) => { const l = lvlOf(nid, ilvl); return l ? { left: l.left, hanging: l.hanging } : null; };
  // 'bullet' | 'number' | null(없는 번호)
  m.kindOf = (nid) => { const l = lvlOf(nid, 0); return l ? (l.fmt === 'bullet' ? 'bullet' : 'number') : null; };
  m.has = (nid) => m.nums.has(String(nid));

  // entries: 문서 순서의 [{nid, ilvl}|null]. 돌려줄 값: 같은 길이의 글자(없으면 null)
  m.markers = (entries) => {
    const counters = new Map();
    return entries.map((e) => {
      if (!e || e.nid === undefined || e.nid === '0') return null;
      const n = m.nums.get(String(e.nid));
      if (!n) return null;
      const lv = Math.min(8, Math.max(0, Number(e.ilvl) || 0));
      const def = lvlOf(e.nid, lv);
      if (!def) return null;
      if (!counters.has(e.nid)) counters.set(e.nid, new Array(9).fill(undefined));
      const c = counters.get(e.nid);
      const startOf = (i) => (n.ov.has(String(i)) ? n.ov.get(String(i)) : (lvlOf(e.nid, i) || { start: 1 }).start);
      c[lv] = c[lv] === undefined ? startOf(lv) : c[lv] + 1;
      for (let i = lv + 1; i < 9; i++) c[i] = undefined;
      if (def.fmt === 'bullet') return bulletChar(def.text);
      return def.text.replace(/%([1-9])/g, (_, d) => {
        const i = Number(d) - 1;
        const ld = lvlOf(e.nid, i) || def;
        const v = c[i] === undefined ? startOf(i) : c[i];
        return formatNumber(v, ld.fmt);
      });
    });
  };

  function nextId(attr, list) {
    let max = 0;
    for (const x of list) { const v = Number(getAttr(x, attr)); if (Number.isFinite(v) && v > max) max = v; }
    return max + 1;
  }
  // 새 목록(번호 서식)을 만들어 numId 를 돌려준다. 글머리는 한 번 만든 것을 다시 쓴다.
  m.ensureList = (kind) => {
    if (kind === 'bullet' && m.bulletNum && m.nums.has(m.bulletNum)) return m.bulletNum;
    const absId = nextId('w:abstractNumId', kids(root, 'abstractNum'));
    const numId = nextId('w:numId', kids(root, 'num'));
    const levels = kind === 'bullet' ? bulletPresetLevels('•') : numberPresetLevels('decimal', '%1.');
    const frag = parseXml('<w:numbering xmlns:w="' + W_NS + '">' + abstractXml(absId, levels) + '<w:num w:numId="' + numId + '"><w:abstractNumId w:val="' + absId + '"/></w:num></w:numbering>').root.children.filter((c) => c.type === 'el');
    root.selfClosing = false;
    // abstractNum 은 모든 num 앞에, num 은 numIdMacAtCleanup 앞에
    const firstNum = root.children.findIndex((c) => c.type === 'el' && localName(c.name) === 'num');
    const insAbs = firstNum >= 0 ? firstNum : root.children.findIndex((c) => c.type === 'el' && localName(c.name) === 'numIdMacAtCleanup');
    root.children.splice(insAbs >= 0 ? insAbs : root.children.length, 0, frag[0]);
    const cleanup = root.children.findIndex((c) => c.type === 'el' && localName(c.name) === 'numIdMacAtCleanup');
    root.children.splice(cleanup >= 0 ? cleanup : root.children.length, 0, frag[1]);
    m.dirty = true;
    reindex();
    if (kind === 'bullet') m.bulletNum = String(numId);
    return String(numId);
  };
  m.serialize = () => serializeXml(m.doc);
  return m;
}
