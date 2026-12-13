// 35B: 테마 색 바꾸기와 나타나기 애니메이션(자체 구현). DOM 없이 Node 시험에서 그대로 쓴다.
// 테마 색: 프레젠테이션이 쓰는 테마 부품(ppt/theme/themeN.xml)의 a:clrScheme 안 12색만 srgbClr 로 바꾼다. 다른 테마 내용(글꼴, 효과)은 그대로.
// 애니메이션: 슬라이드의 p:timing 주 순서(mainSeq)에 "클릭할 때" 나타나기 효과 하나를 넣고 뺀다. 효과 3종(나타나기, 페이드, 날아오기(아래에서)).
//   다른 효과(강조, 끝내기, 이동 경로)와 다른 트리거가 든 timing 은 그대로 두고, 우리가 고를 수 있는 것은 위 3종 entr 효과뿐이다.
// 손대지 않은 슬라이드와 부품은 바이트 그대로 남는다(Part.touch 를 한 부품만 다시 직렬화).
import { getAttr, setAttr, localName, elChildren, removeChildEl } from '../mindmap/xmlmini.js';
import { frag, child, findDesc, T, resolvePath, relsPathOf } from './deck.js';
import { N_ } from '../common/i18n.js';

const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const CLR_KEYS = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];

// 미리 정한 색 묶음(자체 선정 값)
export const THEME_PALETTES = [
  { key: 'office', label: N_('기본 파랑'), colors: ['000000', 'FFFFFF', '44546A', 'E7E6E6', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'] },
  { key: 'green', label: N_('초록 숲'), colors: ['1B2A1B', 'FFFFFF', '2E4D2E', 'EEF3E8', '2E8B57', '8BC34A', '558B2F', 'C0CA33', '00897B', 'F9A825', '00695C', '6D4C41'] },
  { key: 'warm', label: N_('따뜻한 노을'), colors: ['2B1B17', 'FFFFFF', '5D2E1F', 'FBEFE6', 'D9480F', 'F59F00', 'C2255C', 'E8590C', '862E9C', '5C940D', 'C92A2A', '862E9C'] },
  { key: 'gray', label: N_('차분한 회색'), colors: ['212529', 'FFFFFF', '343A40', 'F1F3F5', '495057', '868E96', '1C7ED6', 'ADB5BD', '0CA678', 'F76707', '1971C2', '6741D9'] },
  { key: 'violet', label: N_('보라 밤'), colors: ['1A1033', 'FFFFFF', '2D1B69', 'F3F0FF', '7048E8', 'E64980', '4C6EF5', '15AABF', 'FAB005', '40C057', '5F3DC4', 'A61E4D'] },
];

// 프레젠테이션의 모든 마스터가 쓰는 테마 부품(열려 있는 것만)
export function themeParts(deck) {
  const out = [];
  for (const [path, p] of deck.parts) {
    if (!/^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(path)) continue;
    const mr = deck.parts.get(relsPathOf(path));
    const r = mr && deck.relList(mr).find((x) => x.type === T.theme);
    const th = r && deck.parts.get(resolvePath(path, r.target));
    if (th && !out.includes(th)) out.push(th);
  }
  return out;
}

// 지금 테마 색(첫 테마). { dk1: 'RRGGBB', ... } (srgbClr 또는 sysClr lastClr 만 읽는다)
export function readThemeColors(deck) {
  const th = themeParts(deck)[0];
  const cs = th && findDesc(th.root, 'clrScheme');
  const out = {};
  if (!cs) return out;
  for (const c of elChildren(cs)) {
    const k = localName(c.name);
    const s = child(c, 'srgbClr');
    const y = child(c, 'sysClr');
    if (s) out[k] = String(getAttr(s, 'val') || '').toUpperCase();
    else if (y) out[k] = String(getAttr(y, 'lastClr') || '').toUpperCase();
  }
  return out;
}

export function paletteOf(key) { return THEME_PALETTES.find((p) => p.key === key) || null; }

// 테마 색 바꾸기. colors: 12개 RRGGBB 배열. 바꾼 테마 부품 수를 돌려준다.
export function setThemeColors(deck, colors, name) {
  if (!Array.isArray(colors) || colors.length !== 12 || colors.some((c) => !/^[0-9A-Fa-f]{6}$/.test(c))) throw new Error('bad colors');
  let n = 0;
  for (const th of themeParts(deck)) {
    const cs = findDesc(th.root, 'clrScheme');
    if (!cs) continue;
    const prefix = cs.name.includes(':') ? cs.name.split(':')[0] + ':' : '';
    const byKey = new Map(elChildren(cs).map((c) => [localName(c.name), c]));
    CLR_KEYS.forEach((k, i) => {
      const xml = '<a:' + k + ' xmlns:a="' + NS_A + '"><a:srgbClr val="' + colors[i].toUpperCase() + '"/></a:' + k + '>';
      const el = frag(xml);
      if (prefix !== 'a:') renameDeep(el, prefix);
      const old = byKey.get(k);
      if (old) { const at = cs.children.indexOf(old); cs.children[at] = el; } else { cs.selfClosing = false; cs.children.push(el); }
    });
    if (name) setAttr(cs, 'name', String(name).slice(0, 60));
    th.touch();
    n++;
  }
  return n;
}
function renameDeep(el, prefix) {
  el.name = prefix + localName(el.name);
  for (const c of el.children) if (c.type === 'el') renameDeep(c, prefix);
}

// ---------------------------------------------------------------- 애니메이션
export const ANIM_KINDS = [
  { key: 'appear', presetID: 1, subtype: 0, label: N_('나타나기') },
  { key: 'fade', presetID: 10, subtype: 0, label: N_('페이드') },
  { key: 'fly', presetID: 2, subtype: 4, label: N_('날아오기(아래에서)') },
];
const kindByPreset = (id, sub) => {
  const k = ANIM_KINDS.find((x) => x.presetID === id && (id !== 2 || x.subtype === sub));
  return k ? k.key : null;
};

function* walk(el) {
  for (const c of el.children) {
    if (c.type !== 'el') continue;
    yield c;
    yield* walk(c);
  }
}
const timingOf = (sld) => child(sld, 'timing');
function mainSeqCTn(timing) {
  for (const e of walk(timing)) if (localName(e.name) === 'cTn' && getAttr(e, 'nodeType') === 'mainSeq') return e;
  return null;
}
// mainSeq 의 클릭 단위(par) 목록
function clickPars(timing) {
  const ms = timing && mainSeqCTn(timing);
  const lst = ms && child(ms, 'childTnLst');
  return lst ? elChildren(lst, 'par') : [];
}
// 효과 cTn(presetClass 있는 것) 목록: { ctn, par(효과를 감싼 par), spid, cls, kind }
function effects(timing) {
  const out = [];
  for (const e of walk(timing)) {
    if (localName(e.name) !== 'cTn' || !getAttr(e, 'presetClass')) continue;
    const tg = findDesc(e, 'spTgt');
    out.push({ ctn: e, spid: tg ? getAttr(tg, 'spid') : null, cls: getAttr(e, 'presetClass'), kind: getAttr(e, 'presetClass') === 'entr' ? kindByPreset(Number(getAttr(e, 'presetID')), Number(getAttr(e, 'presetSubtype') || 0)) : null });
  }
  return out;
}

// 슬라이드의 나타나기 효과 목록(쇼 미리보기와 리본 표시용). [{ spid, kind }] 순서대로. 모르는 효과는 kind null.
export function listAnims(slidePart) {
  const tm = timingOf(slidePart.root);
  if (!tm) return [];
  return effects(tm).filter((x) => x.cls === 'entr').map((x) => ({ spid: x.spid, kind: x.kind }));
}
export function animOf(slidePart, spid) {
  const a = listAnims(slidePart).find((x) => x.spid === String(spid));
  return a ? a.kind || 'other' : null;
}
// 고칠 수 있는 timing 인지: 없거나, mc:AlternateContent 밖에 있고 mainSeq 가 있는 것
export function canEditAnim(slidePart) {
  const x = slidePart.xml();
  if (/<mc:AlternateContent[\s\S]*<p:timing\b/.test(x)) return false;
  const tm = timingOf(slidePart.root);
  return !tm || !!mainSeqCTn(tm);
}

function maxCTnId(timing) {
  let m = 0;
  if (timing) for (const e of walk(timing)) if (localName(e.name) === 'cTn') m = Math.max(m, Number(getAttr(e, 'id')) || 0);
  return m;
}
const tgt = (spid) => '<p:tgtEl><p:spTgt spid="' + spid + '"/></p:tgtEl>';
function effectXml(kind, spid, id) {
  const k = ANIM_KINDS.find((x) => x.key === kind);
  let n = id;
  const set = '<p:set><p:cBhvr><p:cTn id="' + n++ + '" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>' + tgt(spid) + '<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>';
  let extra = '';
  if (kind === 'fade') extra = '<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="' + n++ + '" dur="500"/>' + tgt(spid) + '</p:cBhvr></p:animEffect>';
  if (kind === 'fly') {
    const anim = (attr, from, to) => '<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="' + n++ + '" dur="500" fill="hold"/>' + tgt(spid) + '<p:attrNameLst><p:attrName>' + attr + '</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="' + from + '"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="' + to + '"/></p:val></p:tav></p:tavLst></p:anim>';
    extra = anim('ppt_x', '#ppt_x', '#ppt_x') + anim('ppt_y', '1+#ppt_h/2', '#ppt_y');
  }
  return { body: set + extra, used: n - id, k };
}
function clickParXml(kind, spid, startId) {
  let id = startId;
  const a = id++;
  const b = id++;
  const c = id++;
  const eff = effectXml(kind, spid, id);
  id += eff.used;
  const xml = '<p:par xmlns:p="' + NS_P + '"><p:cTn id="' + a + '" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="' + b + '" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="' + c + '" presetID="' + eff.k.presetID + '" presetClass="entr" presetSubtype="' + eff.k.subtype + '" fill="hold" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>' + eff.body + '</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>';
  return frag(xml);
}
const EMPTY_TIMING = '<p:timing xmlns:p="' + NS_P + '"><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst></p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>';

// 개체 하나의 나타나기 효과 빼기(우리가 아는 3종과 모르는 entr 모두). 뺀 수
function removeEntr(sld, spid) {
  const tm = timingOf(sld);
  if (!tm) return 0;
  let n = 0;
  for (const cp of clickPars(tm)) {
    for (const ef of effects(cp)) {
      if (ef.cls !== 'entr' || ef.spid !== String(spid)) continue;
      // 효과를 감싼 par 를 지운다. 클릭 단위에 다른 효과가 없으면 클릭 단위째 지운다.
      const holder = parentOf(cp, ef.ctn);
      const grand = holder && parentOf(cp, holder);
      if (grand) removeChildEl(grand, holder);
      n++;
    }
    if (!effects(cp).length) removeChildEl(parentOf(tm, cp), cp);
  }
  if (n) {
    const bl = child(tm, 'bldLst');
    if (bl) {
      for (const b of elChildren(bl)) if (getAttr(b, 'spid') === String(spid)) removeChildEl(bl, b);
      if (!elChildren(bl).length) removeChildEl(tm, bl);
    }
    // 효과가 하나도 남지 않으면 timing 을 통째로 지운다
    if (!effects(tm).length) removeChildEl(sld, tm);
  }
  return n;
}
function parentOf(root, target) {
  if (root.children.includes(target)) return root;
  for (const e of walk(root)) if (e.children.includes(target)) return e;
  return null;
}

// kind: 'appear' | 'fade' | 'fly' | null(빼기). 바뀌었으면 true
export function setAnim(slidePart, spid, kind) {
  if (spid == null || !/^\d+$/.test(String(spid))) throw new Error('bad spid');
  if (!canEditAnim(slidePart)) throw new Error('timing not editable');
  if (kind && !ANIM_KINDS.some((k) => k.key === kind)) throw new Error('bad kind');
  const sld = slidePart.root;
  const removed = removeEntr(sld, spid);
  if (!kind) { if (removed) slidePart.touch(); return removed > 0; }
  let tm = timingOf(sld);
  if (!tm) {
    tm = frag(EMPTY_TIMING);
    const ext = child(sld, 'extLst');
    sld.selfClosing = false;
    if (ext) sld.children.splice(sld.children.indexOf(ext), 0, tm);
    else sld.children.push(tm);
  }
  const lst = child(mainSeqCTn(tm), 'childTnLst');
  lst.selfClosing = false;
  lst.children.push(clickParXml(kind, String(spid), maxCTnId(tm) + 1));
  slidePart.touch();
  return true;
}

// 쇼 미리보기용: 슬라이드 개체 id 순서대로 클릭 단계 목록 [[{spid, kind}], ...]
export function animSteps(slidePart) {
  const tm = timingOf(slidePart.root);
  if (!tm) return [];
  const out = [];
  for (const cp of clickPars(tm)) {
    const st = effects(cp).filter((x) => x.cls === 'entr' && x.spid).map((x) => ({ spid: x.spid, kind: x.kind || 'appear' }));
    if (st.length) out.push(st);
  }
  return out;
}
