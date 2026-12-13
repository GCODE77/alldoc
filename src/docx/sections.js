// 36A 구역(w:sectPr) 도우미: 구역 종류(다음 쪽, 이어서), 구역별 단, 문단 pPr 안의 구역 끝 표시 넣기/빼기.
// XML 글자열만 다룬다(DOM 없음, 노드 시험).
import { parseXml, serializeXml, newEl, getAttr, setAttr, localName } from '../mindmap/xmlmini.js';
import { orderedInsert, findChild, removeNamed, PPR_ORDER } from './fmt.js';

export const SECT_ORDER = ['headerReference', 'footerReference', 'footnotePr', 'endnotePr', 'type', 'pgSz', 'pgMar', 'paperSrc', 'pgBorders', 'lnNumType', 'pgNumType', 'cols', 'formProt', 'vAlign', 'noEndnote', 'titlePg', 'textDirection', 'bidi', 'rtlGutter', 'docGrid', 'printerSettings', 'sectPrChange'];
export const SECT_TYPES = ['nextPage', 'continuous', 'evenPage', 'oddPage', 'nextColumn'];
const ser = (el) => serializeXml({ prolog: '', root: el, epilog: '' });

// 이름공간 선언이 없는 조각도 읽을 수 있게 감싼다
function parseFrag(xml) {
  return parseXml(xml).root;
}

// { type, cols, space }
export function sectInfo(xml) {
  if (!xml) return { type: 'nextPage', cols: 1, space: 720 };
  const root = parseFrag(xml);
  const ty = findChild(root, 'type');
  const c = findChild(root, 'cols');
  const n = c ? Number(getAttr(c, 'w:num')) : 1;
  const sp = c ? Number(getAttr(c, 'w:space')) : 720;
  const tv = ty ? getAttr(ty, 'w:val') : '';
  return {
    type: SECT_TYPES.includes(tv) ? tv : 'nextPage',
    cols: Number.isFinite(n) && n >= 1 ? Math.min(n, 45) : 1,
    space: Number.isFinite(sp) && sp >= 0 ? sp : 720,
  };
}

export function setSectType(xml, type) {
  const root = parseFrag(xml);
  removeNamed(root, 'type');
  if (type && type !== 'nextPage') orderedInsert(root, newEl('w:type', [['w:val', type]]), SECT_ORDER);
  return ser(root);
}

export function setSectCols(xml, num) {
  const n = Math.max(1, Math.min(3, Math.round(Number(num) || 1)));
  const root = parseFrag(xml);
  let c = findChild(root, 'cols');
  if (!c) {
    if (n === 1) return ser(root);
    c = newEl('w:cols', [['w:space', '720']]);
    orderedInsert(root, c, SECT_ORDER);
  }
  c.children = [];
  c.selfClosing = true;
  c.attrs = c.attrs.filter((a) => a.name !== 'w:equalWidth' && a.name !== 'w:num');
  if (!getAttr(c, 'w:space')) setAttr(c, 'w:space', '720');
  if (n > 1) setAttr(c, 'w:num', String(n));
  root.selfClosing = false;
  return ser(root);
}

// 새 구역 끝 표시: 뒤 구역의 sectPr 를 본떠 만든다(용지, 여백, 머리글 참조를 같게). rsid·변경 추적은 뺀다.
export function cloneSect(xml) {
  const root = parseFrag(xml || '<w:sectPr/>');
  root.attrs = root.attrs.filter((a) => !/^w:rsid/.test(a.name) && !/^xmlns/.test(a.name));
  removeNamed(root, 'sectPrChange');
  return ser(root);
}

// 문단 pPr XML 에 구역 끝 표시를 넣는다(있던 것은 바꾼다). sectPr 는 pPr 의 끝(pPrChange 앞)에 온다.
export function pprWithSect(pprXml, sectXml) {
  const root = pprXml ? parseFrag(pprXml) : { type: 'el', name: 'w:pPr', attrs: [], tailWs: '', selfClosing: true, children: [], closeRaw: null };
  removeNamed(root, 'sectPr');
  if (sectXml) orderedInsert(root, parseFrag(sectXml), PPR_ORDER);
  if (!root.children.some((c) => c.type === 'el')) return '';
  root.selfClosing = false;
  return ser(root);
}

export function pprWithoutSect(pprXml) {
  if (!pprXml || !/<w:sectPr\b/.test(pprXml)) return pprXml || '';
  return pprWithSect(pprXml, null);
}

export function sectTypeLabelKey(type) {
  return type === 'continuous' ? 'continuous' : type === 'evenPage' ? 'evenPage' : type === 'oddPage' ? 'oddPage' : type === 'nextColumn' ? 'nextColumn' : 'nextPage';
}

export { localName };
