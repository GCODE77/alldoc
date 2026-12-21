// 35B/36B: 테마 색 바꾸기와 애니메이션(자체 구현). DOM 없이 Node 시험에서 그대로 쓴다.
// 테마 색: 프레젠테이션이 쓰는 테마 부품(ppt/theme/themeN.xml)의 a:clrScheme 색만 srgbClr 로 바꾼다(묶음 12색 또는 고른 자리만). 다른 테마 내용(글꼴, 효과)은 그대로.
// 애니메이션: 슬라이드 p:timing 의 주 순서(mainSeq)를 효과 목록으로 읽고 고친다. 나타내기 3종(나타나기, 페이드, 날아오기 4방향), 끝내기 2종(사라지기, 페이드 아웃),
//   시작 방식 3가지, 길이, 순서. 37B: 강조 3종(펄스, 회전, 채우기 색), 직선 이동 경로 4방향, 지연, 반복. 그 밖의 모르는 효과는 XML 을 그대로 옮겨 담는다.
// 손대지 않은 슬라이드와 부품은 바이트 그대로 남는다(Part.touch 를 한 부품만 다시 직렬화).
import { getAttr, setAttr, delAttr, localName, elChildren, removeChildEl, textOf } from '../mindmap/xmlmini.js';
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
// 36B: 한 자리 색만 바꾸기(나머지 11색은 원래 XML 그대로). colorsByKey: { accent1: 'RRGGBB', ... }. 바꾼 테마 부품 수
export function setThemeColorSlots(deck, colorsByKey) {
  const keys = Object.keys(colorsByKey || {});
  if (!keys.length) return 0;
  for (const k of keys) if (!CLR_KEYS.includes(k) || !/^[0-9A-Fa-f]{6}$/.test(String(colorsByKey[k]))) throw new Error('bad color');
  let n = 0;
  for (const th of themeParts(deck)) {
    const cs = findDesc(th.root, 'clrScheme');
    if (!cs) continue;
    const prefix = cs.name.includes(':') ? cs.name.split(':')[0] + ':' : '';
    const byKey = new Map(elChildren(cs).map((c) => [localName(c.name), c]));
    for (const k of CLR_KEYS) {
      if (!keys.includes(k)) continue;
      const el = frag('<a:' + k + ' xmlns:a="' + NS_A + '"><a:srgbClr val="' + String(colorsByKey[k]).toUpperCase() + '"/></a:' + k + '>');
      if (prefix !== 'a:') renameDeep(el, prefix);
      const old = byKey.get(k);
      if (old) cs.children[cs.children.indexOf(old)] = el;
      else { cs.selfClosing = false; cs.children.push(el); }
    }
    th.touch();
    n++;
  }
  return n;
}

// ---------------------------------------------------------------- 애니메이션
// 36B: 주 순서(mainSeq)를 효과 목록 모델로 읽고, 고친 뒤 클릭 단위/묶음 구조를 다시 짠다.
//   효과 하나 = 효과 par(presetClass 가 든 cTn). 시작 방식(클릭할 때, 이전과 함께, 이전 다음)은 클릭 par 와 묶음 par 로 나타낸다.
//   모르는 효과(강조, 이동 경로, 다른 프리셋, 문단별 효과)는 효과 par 를 그대로 옮겨 담고 nodeType 만 맞춘다.
export const ANIM_KINDS = [
  { key: 'appear', presetID: 1, subtype: 0, cls: 'entr', label: N_('나타나기') },
  { key: 'fade', presetID: 10, subtype: 0, cls: 'entr', label: N_('페이드') },
  { key: 'fly', presetID: 2, subtype: 4, cls: 'entr', label: N_('날아오기(아래에서)') },
];
export const EXIT_KINDS = [
  { key: 'disappear', presetID: 1, subtype: 0, cls: 'exit', label: N_('사라지기') },
  { key: 'fadeOut', presetID: 10, subtype: 0, cls: 'exit', label: N_('페이드 아웃') },
];
// 37B: 강조 효과(펄스=크기 키우기 120% 자동 되돌리기, 회전 360도, 채우기 색 바꾸기)와 직선 이동 경로(상하좌우, 사용자 지정 경로)
export const EMPH_KINDS = [
  { key: 'pulse', presetID: 26, subtype: 0, cls: 'emph', label: N_('펄스(커졌다 돌아오기)') },
  { key: 'spin', presetID: 8, subtype: 0, cls: 'emph', label: N_('회전') },
  { key: 'clr', presetID: 1, subtype: 2, cls: 'emph', label: N_('채우기 색 바꾸기') },
  { key: 'fontClr', presetID: 3, subtype: 2, cls: 'emph', label: N_('글꼴 색 바꾸기') },
];
export const PATH_KINDS = [{ key: 'path', presetID: 0, subtype: 0, cls: 'path', label: N_('직선 이동') }];
// 38B: PowerPoint 기본 경로 프리셋 번호(선 아래 42, 위 64, 왼쪽 35, 오른쪽 63, 위쪽 호 44, 아래쪽 호 37). 읽을 때는 경로 글자로 알아보므로 37B 의 presetID 0 형태도 읽는다
export const PATH_DIRS = [
  { key: 'down', pid: 42, dx: 0, dy: 0.25, label: N_('아래로') },
  { key: 'up', pid: 64, dx: 0, dy: -0.25, label: N_('위로') },
  { key: 'left', pid: 35, dx: -0.25, dy: 0, label: N_('왼쪽으로') },
  { key: 'right', pid: 63, dx: 0.25, dy: 0, label: N_('오른쪽으로') },
  { key: 'arcUp', pid: 44, dx: 0.25, dy: 0, bend: -0.15, label: N_('위쪽 호') },
  { key: 'arcDown', pid: 37, dx: 0.25, dy: 0, bend: 0.15, label: N_('아래쪽 호') },
];
export const REPEATS = [1, 2, 3, 4, 5, 10];
// 38B: 'indefinite' = 끝없이(슬라이드 끝까지), 'untilClick' = 다음 클릭까지(repeatCount="indefinite" + endCondLst onNext)
export const REPEAT_LOOPS = [{ key: 'untilClick', label: N_('다음 클릭까지') }, { key: 'indefinite', label: N_('끝없이') }];
const pathStr = (d) => d.bend != null ? 'M 0 0 C ' + (d.dx / 6) + ' ' + d.bend + ' ' + (d.dx * 5 / 6) + ' ' + d.bend + ' ' + d.dx + ' ' + d.dy + ' E' : 'M 0 0 L ' + d.dx + ' ' + d.dy + ' E';
export const pathKey = (dir) => (PATH_DIRS.find((d) => d.key === dir) || PATH_DIRS[0]);
const ALL_KINDS = [...ANIM_KINDS, ...EXIT_KINDS, ...EMPH_KINDS, ...PATH_KINDS];
export const FLY_DIRS = [
  { key: 'bottom', subtype: 4, label: N_('아래에서') },
  { key: 'top', subtype: 1, label: N_('위에서') },
  { key: 'left', subtype: 8, label: N_('왼쪽에서') },
  { key: 'right', subtype: 2, label: N_('오른쪽에서') },
];
export const START_MODES = [
  { key: 'click', node: 'clickEffect', label: N_('클릭할 때') },
  { key: 'with', node: 'withEffect', label: N_('이전과 함께') },
  { key: 'after', node: 'afterEffect', label: N_('이전 다음') },
];
export const DURATIONS = [250, 500, 1000, 2000, 3000];
export const kindLabel = (k) => { const x = ALL_KINDS.find((y) => y.key === k); return x ? x.label : N_('다른 효과'); };
const hasDur = (kind) => ['fade', 'fly', 'fadeOut', 'pulse', 'spin', 'clr', 'fontClr', 'path'].includes(kind);
const BHV = { fade: 'animEffect', fadeOut: 'animEffect', fly: 'anim', pulse: 'animScale', spin: 'animRot', clr: 'animClr', fontClr: 'animClr', path: 'animMotion' };
const untilNext = (ctn) => !!child(ctn, 'endCondLst') && elChildren(child(ctn, 'endCondLst')).some((c) => getAttr(c, 'evt') === 'onNext');
const repOf = (ctn) => { const r = getAttr(ctn, 'repeatCount'); if (r == null) return 1; if (r === 'indefinite') return untilNext(ctn) ? 'untilClick' : 'indefinite'; const n = num(r, 1000) / 1000; return n > 0 ? n : 1; };
// 한 효과가 차지하는 시간(ms): 지연 + 길이 x 반복(펄스는 되돌아오는 시간까지 2배). 끝없이 반복은 한 번으로 셈한다
const effLen = (it) => (it.delay || 0) + (it.kind === 'appear' || it.kind === 'disappear' ? 0 : (it.dur || 0) * (it.kind === 'pulse' ? 2 : 1) * (typeof it.repeat === 'number' ? it.repeat : 1));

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
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const condDelay = (ctn) => { const c = child(child(ctn, 'stCondLst'), 'cond'); return c ? num(getAttr(c, 'delay'), 0) : 0; };

// 39B: 펄스 크기(p:by x,y 천분의 백분율, 110000 = 110%). 없거나 이상하면 null
function scaleOf(a) {
  const by = child(a, 'by');
  if (!by) return null;
  const x = num(getAttr(by, 'x'), NaN);
  const y = num(getAttr(by, 'y'), NaN);
  if (!(x > 0 && x <= 1000000) || !(y > 0 && y <= 1000000)) return null;
  return { x: x / 100000, y: y / 100000 };
}
// 효과 cTn 하나를 읽는다
function readEffect(par) {
  const ctn = child(par, 'cTn');
  const cls = getAttr(ctn, 'presetClass') || '';
  const pid = num(getAttr(ctn, 'presetID'), -1);
  const sub = num(getAttr(ctn, 'presetSubtype'), 0);
  const tg = findDesc(ctn, 'spTgt');
  const spid = tg ? getAttr(tg, 'spid') : null;
  let kind = null;
  let dir = null;
  // 38B: 문단 하나(txEl/pRg st=end)를 노리는 효과도 읽는다. 다른 txEl(글자 범위 등)은 모르는 효과
  let para = null;
  let chars = null;
  let scale = null;
  if (tg && elChildren(tg).length === 1) {
    const te = child(tg, 'txEl');
    const pr = te && elChildren(te).length === 1 && child(te, 'pRg');
    if (pr && /^\d+$/.test(getAttr(pr, 'st') || '') && getAttr(pr, 'st') === getAttr(pr, 'end')) para = Number(getAttr(pr, 'st'));
    // 39B: 글자 범위(charRg st~end, 둘 다 포함)
    const cr = te && elChildren(te).length === 1 && child(te, 'charRg');
    if (cr && /^\d+$/.test(getAttr(cr, 'st') || '') && /^\d+$/.test(getAttr(cr, 'end') || '') && Number(getAttr(cr, 'st')) <= Number(getAttr(cr, 'end'))) chars = { st: Number(getAttr(cr, 'st')), end: Number(getAttr(cr, 'end')) };
  }
  const plainTarget = tg && (!elChildren(tg).length || para != null || chars != null);
  if (plainTarget) {
    if (cls === 'entr' && pid === 1) kind = 'appear';
    else if (cls === 'entr' && pid === 10) kind = 'fade';
    else if (cls === 'entr' && pid === 2) { const d = FLY_DIRS.find((x) => x.subtype === sub); if (d) { kind = 'fly'; dir = d.key; } }
    else if (cls === 'exit' && pid === 1) kind = 'disappear';
    else if (cls === 'exit' && pid === 10) kind = 'fadeOut';
    else if (cls === 'emph' && (pid === 6 || pid === 26)) { const a = findDesc(ctn, 'animScale'); const bc = a && child(child(a, 'cBhvr'), 'cTn'); if (bc && getAttr(bc, 'autoRev') === '1') { kind = 'pulse'; scale = scaleOf(a); } }
    else if (cls === 'emph' && pid === 8) { const a = findDesc(ctn, 'animRot'); if (a && getAttr(a, 'by') === '21600000') kind = 'spin'; }
    else if (cls === 'emph' && pid === 3) { const a = findDesc(ctn, 'animClr'); const an = a && findDesc(a, 'attrName'); const c = a && findDesc(child(a, 'to') || a, 'srgbClr'); if (an && textOf(an).trim() === 'style.color' && c && /^[0-9A-Fa-f]{6}$/.test(getAttr(c, 'val') || '')) { kind = 'fontClr'; dir = String(getAttr(c, 'val')).toUpperCase(); } }
    else if (cls === 'emph' && pid === 1) { const a = findDesc(ctn, 'animClr'); const c = a && findDesc(child(a, 'to') || a, 'srgbClr'); if (c && /^[0-9A-Fa-f]{6}$/.test(getAttr(c, 'val') || '')) { kind = 'clr'; dir = String(getAttr(c, 'val')).toUpperCase(); } }
    else if (cls === 'path') { const a = findDesc(ctn, 'animMotion'); const ps = a && String(getAttr(a, 'path') || '').replace(/\s+/g, ' ').trim(); const d = ps && PATH_DIRS.find((x) => pathStr(x) === ps); if (d) { kind = 'path'; dir = d.key; } }
  }
  // 길이: 알려진 효과는 움직임 cTn 의 dur, 모르는 효과는 안쪽 시간의 끝(쇼 미리보기 계산용)
  let dur = 0;
  if (BHV[kind]) { const a = findDesc(ctn, BHV[kind]); dur = a ? num(getAttr(child(child(a, 'cBhvr'), 'cTn'), 'dur'), 500) : 500; } else if (!kind) {
    for (const e of walk(ctn)) if (localName(e.name) === 'cTn') dur = Math.max(dur, condDelay(e) + num(getAttr(e, 'dur'), 0));
  }
  const color = kind === 'clr' || kind === 'fontClr' ? dir : null;
  if (kind === 'clr' || kind === 'fontClr') dir = null;
  return { par, ctn, spid, para, chars, scale, pgKey: para != null ? 'f' + getAttr(ctn, 'grpId') : null, cls, kind, dir, color, dur, delay: condDelay(ctn), repeat: repOf(ctn), grpId: getAttr(ctn, 'grpId'), nodeType: getAttr(ctn, 'nodeType'), dirty: false };
}

// 주 순서를 효과 목록으로. 구조가 예상과 다르면 null
function parseSeq(tm) {
  const ms = mainSeqCTn(tm);
  if (!ms) return null;
  const lst = child(ms, 'childTnLst');
  const items = [];
  if (!lst) return { ms, items };
  for (const cp of elChildren(lst)) {
    if (localName(cp.name) !== 'par') return null;
    const cc = child(cp, 'cTn');
    const gl = cc && child(cc, 'childTnLst');
    if (!gl) return null;
    const auto = !!(child(cc, 'stCondLst') && elChildren(child(cc, 'stCondLst')).some((c) => getAttr(c, 'evt') === 'onBegin'));
    let gi = 0;
    for (const g of elChildren(gl)) {
      if (localName(g.name) !== 'par') return null;
      const gc = child(g, 'cTn');
      const el = gc && child(gc, 'childTnLst');
      if (!el) return null;
      let ei = 0;
      for (const ep of elChildren(el)) {
        if (localName(ep.name) !== 'par' || !child(ep, 'cTn')) return null;
        const it = readEffect(ep);
        if (!it.spid) return null;
        const byNode = START_MODES.find((s) => s.node === it.nodeType);
        if (gi === 0 && ei === 0 && !(auto && items.length === 0)) it.start = 'click';
        else if (ei === 0 && gi > 0) it.start = 'after';
        else if (gi === 0 && ei === 0) it.start = byNode && byNode.key !== 'click' ? byNode.key : 'with';
        else it.start = 'with';
        items.push(it);
        ei++;
      }
      gi++;
    }
  }
  return { ms, items };
}

function maxCTnId(timing) {
  let m = 0;
  if (timing) for (const e of walk(timing)) if (localName(e.name) === 'cTn') m = Math.max(m, num(getAttr(e, 'id'), 0));
  return m;
}
let curPara = null; // effectParXml 이 짜는 동안의 문단 번호
let curChars = null; // 39B: 글자 범위
const tgt = (spid) => curChars ? '<p:tgtEl><p:spTgt spid="' + spid + '"><p:txEl><p:charRg st="' + curChars.st + '" end="' + curChars.end + '"/></p:txEl></p:spTgt></p:tgtEl>' : curPara == null ? '<p:tgtEl><p:spTgt spid="' + spid + '"/></p:tgtEl>' : '<p:tgtEl><p:spTgt spid="' + spid + '"><p:txEl><p:pRg st="' + curPara + '" end="' + curPara + '"/></p:txEl></p:spTgt></p:tgtEl>';
const visSet = (id, spid, val, delay) => '<p:set><p:cBhvr><p:cTn id="' + id + '" dur="1" fill="hold"><p:stCondLst><p:cond delay="' + delay + '"/></p:stCondLst></p:cTn>' + tgt(spid) + '<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="' + val + '"/></p:to></p:set>';
const FLY_FROM = { bottom: ['#ppt_x', '1+#ppt_h/2'], top: ['#ppt_x', '0-#ppt_h/2'], left: ['0-#ppt_w/2', '#ppt_y'], right: ['1+#ppt_w/2', '#ppt_y'] };
const pct = (v) => (v > 0 && v <= 10 ? Math.round(v * 100000) : 110000);
// 효과 par XML(새로 짜는 것). nextId() 로 cTn id 를 받는다
function effectParXml(it, nextId) {
  const k = ALL_KINDS.find((x) => x.key === it.kind);
  const dur = Math.max(1, Math.round(it.dur || 500));
  const spid = it.spid;
  curPara = Number.isInteger(it.para) ? it.para : null;
  curChars = it.chars && Number.isInteger(it.chars.st) && Number.isInteger(it.chars.end) ? it.chars : null;
  const top = nextId();
  let body = '';
  if (it.kind === 'appear') body = visSet(nextId(), spid, 'visible', 0);
  else if (it.kind === 'fade') body = visSet(nextId(), spid, 'visible', 0) + '<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="' + nextId() + '" dur="' + dur + '"/>' + tgt(spid) + '</p:cBhvr></p:animEffect>';
  else if (it.kind === 'fly') {
    const [fx, fy] = FLY_FROM[it.dir] || FLY_FROM.bottom;
    const anim = (attr, from, to) => '<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="' + nextId() + '" dur="' + dur + '" fill="hold"/>' + tgt(spid) + '<p:attrNameLst><p:attrName>' + attr + '</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="' + from + '"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="' + to + '"/></p:val></p:tav></p:tavLst></p:anim>';
    body = visSet(nextId(), spid, 'visible', 0) + anim('ppt_x', fx, '#ppt_x') + anim('ppt_y', fy, '#ppt_y');
  } else if (it.kind === 'disappear') body = visSet(nextId(), spid, 'hidden', 0);
  else if (it.kind === 'pulse') body = '<p:animScale><p:cBhvr><p:cTn id="' + nextId() + '" dur="' + dur + '" autoRev="1" fill="hold"/>' + tgt(spid) + '</p:cBhvr><p:by x="' + pct(it.scale && it.scale.x) + '" y="' + pct(it.scale && it.scale.y) + '"/></p:animScale>';
  else if (it.kind === 'spin') body = '<p:animRot by="21600000"><p:cBhvr><p:cTn id="' + nextId() + '" dur="' + dur + '" fill="hold"/>' + tgt(spid) + '<p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>';
  else if (it.kind === 'clr') {
    const c = /^[0-9A-Fa-f]{6}$/.test(it.color || '') ? it.color.toUpperCase() : 'FF0000';
    const setS = (attr, val) => '<p:set><p:cBhvr><p:cTn id="' + nextId() + '" dur="' + dur + '" fill="hold"/>' + tgt(spid) + '<p:attrNameLst><p:attrName>' + attr + '</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="' + val + '"/></p:to></p:set>';
    body = '<p:animClr clrSpc="rgb" dir="cw"><p:cBhvr><p:cTn id="' + nextId() + '" dur="' + dur + '" fill="hold"/>' + tgt(spid) + '<p:attrNameLst><p:attrName>fillcolor</p:attrName></p:attrNameLst></p:cBhvr><p:to><a:srgbClr val="' + c + '"/></p:to></p:animClr>' + setS('fill.type', 'solid') + setS('fill.on', 'true');
  } else if (it.kind === 'fontClr') {
    const c = /^[0-9A-Fa-f]{6}$/.test(it.color || '') ? it.color.toUpperCase() : 'FF0000';
    body = '<p:animClr clrSpc="hsl" dir="cw"><p:cBhvr override="childStyle"><p:cTn id="' + nextId() + '" dur="' + dur + '" fill="hold"/>' + tgt(spid) + '<p:attrNameLst><p:attrName>style.color</p:attrName></p:attrNameLst></p:cBhvr><p:to><a:srgbClr val="' + c + '"/></p:to></p:animClr>';
  } else if (it.kind === 'path') {
    const d = pathKey(it.dir);
    body = '<p:animMotion origin="layout" path="' + pathStr(d) + '" pathEditMode="relative" ptsTypes="' + (d.bend != null ? 'AAAA' : 'AA') + '"><p:cBhvr><p:cTn id="' + nextId() + '" dur="' + dur + '" fill="hold"/>' + tgt(spid) + '<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr><p:rCtr x="' + Math.round(d.dx * 50000) + '" y="' + Math.round(d.dy * 50000) + '"/></p:animMotion>';
  } else if (it.kind === 'fadeOut') body = '<p:animEffect transition="out" filter="fade"><p:cBhvr><p:cTn id="' + nextId() + '" dur="' + dur + '"/>' + tgt(spid) + '</p:cBhvr></p:animEffect>' + visSet(nextId(), spid, 'hidden', dur - 1);
  curPara = null;
  curChars = null;
  const sub = it.kind === 'fly' ? (FLY_DIRS.find((d) => d.key === it.dir) || FLY_DIRS[0]).subtype : k.subtype;
  const pid = it.kind === 'path' ? pathKey(it.dir).pid : k.presetID;
  const delay = Math.max(0, Math.round(it.delay || 0));
  const loop = it.repeat === 'indefinite' || it.repeat === 'untilClick';
  const rep = loop ? ' repeatCount="indefinite"' : typeof it.repeat === 'number' && it.repeat !== 1 ? ' repeatCount="' + Math.round(it.repeat * 1000) + '"' : '';
  const endC = it.repeat === 'untilClick' ? END_NEXT : '';
  return '<p:par xmlns:p="' + NS_P + '" xmlns:a="' + NS_A + '"><p:cTn id="' + top + '" presetID="' + pid + '" presetClass="' + k.cls + '" presetSubtype="' + sub + '"' + rep + ' fill="hold" grpId="' + (it.grpId || 0) + '" nodeType="' + START_MODES.find((s) => s.key === it.start).node + '"><p:stCondLst><p:cond delay="' + delay + '"/></p:stCondLst>' + endC + '<p:childTnLst>' + body + '</p:childTnLst></p:cTn></p:par>';
}
const END_NEXT = '<p:endCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:endCondLst>';
const EMPTY_TIMING = '<p:timing xmlns:p="' + NS_P + '"><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst></p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>';

// 개체 종류(p:sp 이면 bldP 를 둔다)
function shapeTag(sld, spid) {
  for (const e of walk(sld)) if (localName(e.name) === 'cNvPr' && getAttr(e, 'id') === String(spid)) {
    const ancestor = parentOf(sld, parentOf(sld, e));
    return ancestor ? localName(ancestor.name) : '';
  }
  return '';
}
function parentOf(root, target) {
  if (root.children.includes(target)) return root;
  for (const e of walk(root)) if (e.children.includes(target)) return e;
  return null;
}
const effOfAll = (tm) => { const out = []; for (const e of walk(tm)) if (localName(e.name) === 'cTn' && getAttr(e, 'presetClass')) out.push(e); return out; };

// 효과 목록으로 주 순서를 다시 짠다
function rebuild(slidePart, tm, model) {
  const sld = slidePart.root;
  const items = model.items;
  let id = maxCTnId(tm);
  const nextId = () => ++id;
  // grpId: 같은 개체 안에서 겹치지 않게(모르는 효과는 원래 값 유지)
  const used = new Map();
  const use = (spid, g) => { if (!used.has(spid)) used.set(spid, new Set()); used.get(spid).add(String(g)); };
  const fixed = (it) => !it.kind || (it.chars && !it.dirty && it.par); // 39B: 고치지 않은 글자 범위 효과는 grpId·bldP 를 그대로 둔다
  for (const it of items) if (fixed(it) && it.grpId != null) use(it.spid, it.grpId);
  const pgGrp = new Map(); // 38B: 문단별 묶음은 grpId 하나를 함께 쓴다
  for (const it of items) {
    if (fixed(it)) continue;
    const u = used.get(it.spid) || new Set();
    const pk = it.para != null && it.pgKey ? it.spid + '|' + it.pgKey : null;
    if (pk && pgGrp.has(pk)) { it.grpId = pgGrp.get(pk); if (!it.dirty && it.par) setAttr(child(it.par, 'cTn'), 'grpId', it.grpId); continue; }
    if (it.grpId == null || u.has(String(it.grpId))) { let g = 0; while (u.has(String(g))) g++; it.grpId = String(g); if (!it.dirty) setAttr(child(it.par, 'cTn'), 'grpId', it.grpId); }
    use(it.spid, it.grpId);
    if (pk) pgGrp.set(pk, String(it.grpId));
  }
  const lst = child(model.ms, 'childTnLst') || (() => { const l = frag('<p:childTnLst xmlns:p="' + NS_P + '"/>'); model.ms.selfClosing = false; model.ms.children.push(l); return l; })();
  lst.children = [];
  lst.selfClosing = false;
  if (items.length && items[0].start === 'click') { /* 첫 효과가 클릭이면 그대로 */ }
  // 클릭 단위로 나누고, 그 안을 "이전 다음" 마다 묶음으로 나눈다
  const clicks = [];
  items.forEach((it, i) => {
    if (i === 0 || it.start === 'click') clicks.push({ auto: i === 0 && it.start !== 'click', groups: [[it]] });
    else if (it.start === 'after') clicks[clicks.length - 1].groups.push([it]);
    else clicks[clicks.length - 1].groups[clicks[clicks.length - 1].groups.length - 1].push(it);
  });
  const msId = getAttr(model.ms, 'id');
  for (const c of clicks) {
    const cId = nextId();
    const cp = frag('<p:par xmlns:p="' + NS_P + '"><p:cTn id="' + cId + '" fill="hold"><p:stCondLst><p:cond delay="indefinite"/>' + (c.auto ? '<p:cond evt="onBegin" delay="0"><p:tn val="' + msId + '"/></p:cond>' : '') + '</p:stCondLst><p:childTnLst/></p:cTn></p:par>');
    const gl = child(child(cp, 'cTn'), 'childTnLst');
    gl.selfClosing = false;
    let at = 0;
    c.groups.forEach((g) => {
      const gp = frag('<p:par xmlns:p="' + NS_P + '"><p:cTn id="' + nextId() + '" fill="hold"><p:stCondLst><p:cond delay="' + at + '"/></p:stCondLst><p:childTnLst/></p:cTn></p:par>');
      const el = child(child(gp, 'cTn'), 'childTnLst');
      el.selfClosing = false;
      let len = 0;
      g.forEach((it, j) => {
        const start = j === 0 ? (c.groups.indexOf(g) === 0 ? (c.auto ? it.start : 'click') : 'after') : 'with';
        it.start = start;
        let ep;
        if (it.dirty || !it.par) ep = frag(effectParXml(it, nextId));
        else { ep = it.par; setAttr(child(ep, 'cTn'), 'nodeType', START_MODES.find((s) => s.key === start).node); }
        el.children.push(ep);
        len = Math.max(len, effLen(it));
      });
      gl.children.push(gp);
      at += len;
    });
    lst.children.push(cp);
  }
  // bldLst: 우리가 다루는 개체의 bldP 는 다시 만들고, 모르는 효과용 항목은 남긴다
  const keepSp = new Set(items.filter(fixed).map((x) => x.spid));
  const ourSp = new Set(items.filter((x) => x.kind).map((x) => x.spid));
  let bl = child(tm, 'bldLst');
  if (bl) for (const b of elChildren(bl)) { const s = getAttr(b, 'spid'); if (s && (model.managed.has(s) || ourSp.has(s)) && !keepSp.has(s)) removeChildEl(bl, b); }
  const need = [];
  const seenB = new Set();
  for (const it of items) {
    if (!it.kind || keepSp.has(it.spid) || shapeTag(sld, it.spid) !== 'sp') continue;
    const bk = it.spid + '|' + it.grpId;
    if (seenB.has(bk)) continue;
    seenB.add(bk);
    need.push('<p:bldP xmlns:p="' + NS_P + '" spid="' + it.spid + '" grpId="' + it.grpId + '"' + (it.para != null ? ' build="p"' : ' animBg="1"') + '/>');
  }
  if (need.length) {
    if (!bl) { bl = frag('<p:bldLst xmlns:p="' + NS_P + '"/>'); bl.selfClosing = false; const tl = child(tm, 'tnLst'); tm.children.splice(tl ? tm.children.indexOf(tl) + 1 : tm.children.length, 0, bl); }
    bl.selfClosing = false;
    for (const x of need) bl.children.push(frag(x));
  }
  if (bl && !elChildren(bl).length) removeChildEl(tm, bl);
  // 효과가 하나도 남지 않으면 timing 을 통째로 지운다
  if (!effOfAll(tm).length) removeChildEl(sld, tm);
  slidePart.touch();
}

// 고칠 수 있는 timing 인지: 없거나, mc:AlternateContent 밖에 있고 주 순서 구조를 읽을 수 있는 것
export function canEditAnim(slidePart) {
  const x = slidePart.xml();
  if (/<mc:AlternateContent[\s\S]*<p:timing\b/.test(x)) return false;
  const tm = timingOf(slidePart.root);
  return !tm || !!parseSeq(tm);
}
// 고칠 모델을 얻는다(timing 이 없으면 빈 것을 만든다, 아직 슬라이드에 붙이지 않음)
function modelOf(slidePart, create) {
  if (!canEditAnim(slidePart)) throw new Error('timing not editable');
  const sld = slidePart.root;
  let tm = timingOf(sld);
  if (!tm) {
    if (!create) return null;
    tm = frag(EMPTY_TIMING);
    const ext = child(sld, 'extLst');
    sld.selfClosing = false;
    if (ext) sld.children.splice(sld.children.indexOf(ext), 0, tm);
    else sld.children.push(tm);
  }
  const m = parseSeq(tm);
  m.tm = tm;
  m.managed = new Set(m.items.map((x) => x.spid));
  return m;
}

// 효과 목록(애니메이션 창). [{ i, spid, cls, kind, start, dur, dir }]. 모르는 효과는 kind null
export function listEffects(slidePart) {
  const tm = timingOf(slidePart.root);
  const m = tm && parseSeq(tm);
  if (!m) return [];
  return m.items.map((x, i) => ({ i, spid: x.spid, cls: x.cls, kind: x.kind, start: x.start, dur: hasDur(x.kind) ? x.dur : null, dir: x.dir, color: x.color, delay: x.delay || 0, repeat: x.repeat, para: x.para == null ? null : x.para, chars: x.chars || null, scale: x.scale || null }));
}
// 35B 호환: 나타내기 효과만 [{ spid, kind }]
export function listAnims(slidePart) {
  const tm = timingOf(slidePart.root);
  if (!tm) return [];
  const m = parseSeq(tm);
  const list = m ? m.items : effOfAll(tm).map((c) => readEffect(parentOf(tm, c)));
  return list.filter((x) => x.cls === 'entr').map((x) => ({ spid: x.spid, kind: x.kind }));
}
export function animOf(slidePart, spid) {
  const a = listAnims(slidePart).find((x) => x.spid === String(spid));
  return a ? (a.kind || 'other') : null;
}
export function exitOf(slidePart, spid) {
  const a = listEffects(slidePart).find((x) => x.cls === 'exit' && x.spid === String(spid));
  return a ? (a.kind || 'other') : null;
}

function checkSpid(spid) { if (spid == null || !/^\d+$/.test(String(spid))) throw new Error('bad spid'); }
// 개체 하나의 cls 효과를 kind 로 바꾸거나(null 이면 빼기) 넣는다. 바뀌었으면 true
function setClassEffect(slidePart, spid, kind, cls, kinds, extra = {}) {
  checkSpid(spid);
  if (kind && !kinds.some((k) => k.key === kind)) throw new Error('bad kind');
  const had = !!timingOf(slidePart.root);
  const m = modelOf(slidePart, !!kind);
  if (!m) return false;
  const before = m.items.length;
  // 강조, 이동 경로는 한 개체에 여럿일 수 있으므로 우리가 아는 효과만 바꾸고 모르는 효과는 그대로 둔다
  m.items = m.items.filter((x) => !(x.cls === cls && x.spid === String(spid) && (x.kind || !extra.keepUnknown)));
  const removed = before - m.items.length;
  if (!kind && !removed) { if (!had) removeChildEl(slidePart.root, m.tm); return false; }
  if (kind) m.items.push({ spid: String(spid), cls, kind, para: null, pgKey: null, dir: kind === 'fly' ? 'bottom' : kind === 'path' ? (extra.dir || 'down') : null, color: kind === 'clr' || kind === 'fontClr' ? (extra.color || 'FF0000') : null, dur: kind === 'spin' || kind === 'path' ? 2000 : 500, delay: 0, repeat: 1, start: 'click', dirty: true, par: null, grpId: null });
  rebuild(slidePart, m.tm, m);
  return true;
}
// 나타내기 효과: 'appear' | 'fade' | 'fly' | null(빼기)
export function setAnim(slidePart, spid, kind) { return setClassEffect(slidePart, spid, kind, 'entr', ANIM_KINDS); }
// 끝내기 효과: 'disappear' | 'fadeOut' | null
export function setExit(slidePart, spid, kind) { return setClassEffect(slidePart, spid, kind, 'exit', EXIT_KINDS); }
// 37B 강조 효과: 'pulse' | 'spin' | 'clr' | 'fontClr'(38B) | null(우리가 아는 강조 빼기). color: 'RRGGBB'(색 바꾸기)
export function setEmph(slidePart, spid, kind, color) {
  if (color != null && !/^[0-9A-Fa-f]{6}$/.test(String(color))) throw new Error('bad color');
  return setClassEffect(slidePart, spid, kind, 'emph', EMPH_KINDS, { keepUnknown: true, color: color && String(color).toUpperCase() });
}
// 37B 이동 경로(직선): dir 'up' | 'down' | 'left' | 'right' | null(빼기)
export function setPath(slidePart, spid, dir) {
  if (dir != null && !PATH_DIRS.some((d) => d.key === dir)) throw new Error('bad dir');
  return setClassEffect(slidePart, spid, dir ? 'path' : null, 'path', PATH_KINDS, { keepUnknown: true, dir });
}
export function emphOf(slidePart, spid) {
  const a = listEffects(slidePart).find((x) => x.cls === 'emph' && x.kind && x.spid === String(spid));
  return a ? a.kind : null;
}
export function pathOf(slidePart, spid) {
  const a = listEffects(slidePart).find((x) => x.kind === 'path' && x.spid === String(spid));
  return a ? a.dir : null;
}
// 효과 cTn 의 지연과 반복을 제자리에서 고친다(다른 내용은 그대로)
function setTopTiming(ctn, delay, repeat) {
  if (delay != null) {
    let sc = child(ctn, 'stCondLst');
    if (!sc) { sc = frag('<p:stCondLst xmlns:p="' + NS_P + '"><p:cond delay="0"/></p:stCondLst>'); ctn.selfClosing = false; ctn.children.unshift(sc); }
    let c = child(sc, 'cond');
    if (!c) { c = frag('<p:cond xmlns:p="' + NS_P + '" delay="0"/>'); sc.selfClosing = false; sc.children.unshift(c); }
    setAttr(c, 'delay', String(delay));
  }
  if (repeat != null) {
    if (repeat === 1) delAttr(ctn, 'repeatCount'); else setAttr(ctn, 'repeatCount', repeat === 'indefinite' || repeat === 'untilClick' ? 'indefinite' : String(Math.round(repeat * 1000)));
    // 38B: 다음 클릭까지는 endCondLst(onNext). 다른 값으로 바꾸면 우리가 넣는 그 조건만 뺀다
    const ec = child(ctn, 'endCondLst');
    if (repeat === 'untilClick') {
      if (!untilNext(ctn)) {
        if (ec) { ec.selfClosing = false; ec.children.push(child(frag(END_NEXT.replace('<p:endCondLst>', '<p:endCondLst xmlns:p="' + NS_P + '">')), 'cond')); } else {
          const sc = child(ctn, 'stCondLst');
          ctn.selfClosing = false;
          ctn.children.splice(sc ? ctn.children.indexOf(sc) + 1 : 0, 0, frag(END_NEXT.replace('<p:endCondLst>', '<p:endCondLst xmlns:p="' + NS_P + '">')));
        }
      }
    } else if (ec) {
      for (const c of elChildren(ec)) if (getAttr(c, 'evt') === 'onNext') removeChildEl(ec, c);
      if (!elChildren(ec).length) removeChildEl(ctn, ec);
    }
  }
}

function editAt(slidePart, i, fn) {
  const m = modelOf(slidePart, false);
  if (!m || !Number.isInteger(i) || i < 0 || i >= m.items.length) return false;
  if (fn(m, m.items[i]) === false) return false;
  rebuild(slidePart, m.tm, m);
  return true;
}
// 순서 바꾸기: delta -1(위로) 또는 1(아래로)
export function moveEffect(slidePart, i, delta) {
  return editAt(slidePart, i, (m) => {
    const j = i + delta;
    if (j < 0 || j >= m.items.length || Math.abs(delta) !== 1) return false;
    const a = m.items[i];
    m.items[i] = m.items[j];
    m.items[j] = a;
    return true;
  });
}
// 시작 방식, 길이(ms), 방향(날아오기). 모르는 효과는 시작 방식만 바꿀 수 있다
// 37B: delay(ms, 0~60000), repeat(1~100 정수 또는 'indefinite'), color(색 바꾸기 RRGGBB). 지연과 반복은 모르는 효과에도 제자리에서 넣는다
export function setEffectProps(slidePart, i, { start, dur, dir, delay, repeat, color } = {}) {
  if (start != null && !START_MODES.some((s) => s.key === start)) throw new Error('bad start');
  if (dur != null && !(Number.isFinite(dur) && dur >= 50 && dur <= 60000)) throw new Error('bad dur');
  if (dir != null && !FLY_DIRS.some((d) => d.key === dir) && !PATH_DIRS.some((d) => d.key === dir)) throw new Error('bad dir');
  if (delay != null && !(Number.isFinite(delay) && delay >= 0 && delay <= 60000)) throw new Error('bad delay');
  if (repeat != null && repeat !== 'indefinite' && repeat !== 'untilClick' && !(Number.isInteger(repeat) && repeat >= 1 && repeat <= 100)) throw new Error('bad repeat');
  if (color != null && !/^[0-9A-Fa-f]{6}$/.test(String(color))) throw new Error('bad color');
  return editAt(slidePart, i, (m, it) => {
    let ch = false;
    if (start != null && start !== it.start) { it.start = start; ch = true; }
    if (dur != null) { if (!hasDur(it.kind)) return false; if (dur !== it.dur) { it.dur = Math.round(dur); it.dirty = true; ch = true; } }
    if (dir != null) {
      if (it.kind !== 'fly' && it.kind !== 'path') return false;
      if (!(it.kind === 'fly' ? FLY_DIRS : PATH_DIRS).some((d) => d.key === dir)) throw new Error('bad dir');
      if (dir !== it.dir) { it.dir = dir; it.dirty = true; ch = true; }
      if (ch && it.para != null) for (const o of m.items) if (o !== it && o.spid === it.spid && o.pgKey === it.pgKey && o.kind === it.kind) { o.dir = dir; o.dirty = true; }
    }
    if (color != null) { if (it.kind !== 'clr' && it.kind !== 'fontClr') return false; const c = String(color).toUpperCase(); if (c !== it.color) { it.color = c; it.dirty = true; ch = true; } }
    const d = delay != null ? Math.round(delay) : null;
    const dCh = d != null && d !== (it.delay || 0);
    const rCh = repeat != null && repeat !== it.repeat;
    if (dCh) it.delay = d;
    if (rCh) it.repeat = repeat;
    if ((dCh || rCh) && !it.dirty && it.par) setTopTiming(child(it.par, 'cTn'), dCh ? d : null, rCh ? repeat : null);
    return ch || dCh || rCh;
  });
}
// 38B: 글 개체의 문단 수(txBody 의 a:p)
export function paraCount(slidePart, spid) {
  for (const e of walk(slidePart.root)) if (localName(e.name) === 'cNvPr' && getAttr(e, 'id') === String(spid)) {
    const sp = parentOf(slidePart.root, parentOf(slidePart.root, e));
    if (!sp || localName(sp.name) !== 'sp') return 0;
    const tb = child(sp, 'txBody');
    return tb ? elChildren(tb).filter((x) => localName(x.name) === 'p').length : 0;
  }
  return 0;
}
let pgSeq = 0;
// 38B: 문단별 효과 켜기/끄기. 켜면 효과 i 를 문단 수만큼 나누고(첫 문단은 원래 시작 방식, 나머지는 클릭할 때), 끄면 같은 묶음을 하나로 합친다
export function setByParagraph(slidePart, i, on) {
  return editAt(slidePart, i, (m, it) => {
    if (!it.kind || it.chars) return false;
    if (on) {
      if (it.para != null) return false;
      const n = paraCount(slidePart, it.spid);
      if (n < 2) return false;
      const key = 'n' + (++pgSeq);
      const copies = [];
      for (let p = 0; p < n; p++) copies.push({ ...it, par: null, ctn: null, para: p, pgKey: key, start: p === 0 ? it.start : 'click', grpId: null, dirty: true });
      m.items.splice(i, 1, ...copies);
      return true;
    }
    if (it.para == null) return false;
    const same = (o) => o.spid === it.spid && o.pgKey === it.pgKey && o.kind === it.kind;
    const first = m.items.findIndex(same);
    const one = { ...m.items[first], par: null, ctn: null, para: null, pgKey: null, grpId: null, dirty: true };
    m.items = m.items.filter((o, j) => j === first || !same(o));
    m.items[first] = one;
    return true;
  });
}
export function removeEffect(slidePart, i) {
  return editAt(slidePart, i, (m) => { m.items.splice(i, 1); return true; });
}

// 쇼 미리보기용 시간표. { auto: 단계|null, clicks: [단계...] }, 단계 = [{ spid, cls, kind, dir, at, dur }]
export function animTimeline(slidePart) {
  const tm = timingOf(slidePart.root);
  const m = tm && parseSeq(tm);
  const out = { auto: null, clicks: [], firstEntr: new Set() };
  if (!m) return out;
  const seen = new Set();
  // 38B: 문단별 효과는 'spid#문단' 열쇠로 처음 숨길 것을 따로 센다
  for (const it of m.items) { const key = it.chars ? it.spid + '@' + it.chars.st + '-' + it.chars.end : it.para != null ? it.spid + '#' + it.para : it.spid; if (!seen.has(key)) { seen.add(key); if (it.cls === 'entr') out.firstEntr.add(key); } }
  let step = null;
  let gStart = 0;
  let gLen = 0;
  m.items.forEach((it, i) => {
    if (i === 0 || it.start === 'click') {
      step = [];
      if (i === 0 && it.start !== 'click') out.auto = step; else out.clicks.push(step);
      gStart = 0; gLen = 0;
    } else if (it.start === 'after') { gStart += gLen; gLen = 0; }
    const d = it.kind === 'appear' || it.kind === 'disappear' ? 0 : (it.dur || 0);
    gLen = Math.max(gLen, effLen(it));
    step.push({ spid: it.spid, cls: it.cls, kind: it.kind || (it.cls === 'exit' ? 'disappear' : it.cls === 'entr' ? 'appear' : null), dir: it.dir, color: it.color || null, repeat: it.repeat == null ? 1 : it.repeat, para: it.para == null ? null : it.para, chars: it.chars || null, scale: it.kind === 'pulse' ? (it.scale || { x: 1.1, y: 1.1 }) : null, at: gStart + (it.delay || 0), dur: d || 0 });
  });
  return out;
}
// 35B 호환: 클릭 단계별 나타내기 효과 [[{spid, kind}], ...]
export function animSteps(slidePart) {
  const tl = animTimeline(slidePart);
  return [tl.auto, ...tl.clicks].filter(Boolean).map((s) => s.filter((x) => x.cls === 'entr').map((x) => ({ spid: x.spid, kind: x.kind }))).filter((s) => s.length);
}
