// 52단계: 조건부 서식의 아이콘 집합(DOM 없음). 엑셀은 낮은 값부터, Univer 는 높은 값부터 적는다. 아이콘 번호도 서로 거꾸로다.
import { decodeEntities } from '../../mindmap/xmlmini.js';

const SIZE = { '3Arrows': 3, '3ArrowsGray': 3, '3Triangles': 3, '3TrafficLights1': 3, '3TrafficLights2': 3, '3Signs': 3, '3Symbols': 3, '3Symbols2': 3, '3Flags': 3, '3Stars': 3, '4Arrows': 4, '4ArrowsGray': 4, '4RedToBlack': 4, '4Rating': 4, '4TrafficLights': 4, '5Arrows': 5, '5ArrowsGray': 5, '5Rating': 5, '5Quarters': 5, '5Boxes': 5 };
// Univer 의 막대 별점만 낮은 것부터 늘어놓는다(화면과 엑셀을 견주어 확인)
const UP = new Set(['4Rating', '5Rating']);
const swap = (set, id) => (UP.has(set) ? id : SIZE[set] - 1 - id);
const EMPTY = 'EMPTY_ICON_TYPE';
const GT = '!gt';
const nameOf = (s) => (s === '3TrafficLights' ? '3TrafficLights1' : s);

// Univer 0.25.1 의 원 조각 그림은 다섯 개가 모두 꽉 찬 원이고, 빈 별은 보이지 않는다. 직접 그린 것으로 바꾼다(높은 값부터)
const pic = (body) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">' + body + '</svg>');
const ring = (d) => pic('<circle cx="24" cy="24" r="19" fill="#fff" stroke="#4d4d4d" stroke-width="3"/>' + (d ? '<path fill="#4d4d4d" d="' + d + '"/>' : ''));
export const QUARTERS = [pic('<circle cx="24" cy="24" r="20.5" fill="#4d4d4d"/>'), ring('M24 24V5A19 19 0 1 1 5 24Z'), ring('M24 5A19 19 0 0 1 24 43Z'), ring('M24 24V5A19 19 0 0 1 43 24Z'), ring('')];
export const NO_STAR = pic('<path fill="#fff" stroke="#b8860b" stroke-width="2.5" stroke-linejoin="round" d="M24 6l5.6 11.6 12.6 1.7-9.2 8.8 2.3 12.6L24 34.600l-11.300 6.100 2.300-12.600-9.200-8.800 12.600-1.700z"/>');

// ExcelJS 는 "초과"(gte="0")를 읽지도 쓰지도 못한다. 읽기 전에 종류 이름에 붙여 두고, 쓴 뒤에 돌려놓는다
// 53단계: 기준값이 칸 주소나 수식이면(ExcelJS 는 숫자로만 읽는다) 그것도 종류 이름에 붙여 둔다
const REF = '!f:';
const asRef = (tag, f) => (f.trim() === '' || Number.isFinite(Number(f)) ? tag : tag.replace(/\btype="(\w+)"/, (_, k) => 'type="' + (k === 'percent' || k === 'percentile' ? k : 'formula') + REF + encodeURIComponent(decodeEntities(f)) + '"'));
export const markOver = (xml) => xml
  .replace(/(<x14:cfvo\b[^>]*>)(\s*<xm:f>)([^<]*)/g, (_, a, b, f) => asRef(a, f) + b + f)
  .replace(/<cfvo\b[^>]*\bval="([^"]*)"[^>]*>/g, asRef)
  .replace(/<(?:x14:)?cfvo\b[^>]*\bgte="(?:0|false)"[^>]*>/g, (m) => m.replace(/\btype="([^"]+)"/, (_, t) => 'type="' + t + GT + '"').replace(/\sgte="[^"]*"/, ''));
// 55단계: 조건부 서식 범위가 열 전체(A:A)나 행 전체(1:5)면 끝을 적어 준다
export const wholeRanges = (xml) => xml.replace(/(<conditionalFormatting\b[^>]*\bsqref=")([^"]+)|(<xm:sqref>)([^<]+)/g, (_, a, s, b, s2) => (a || b) + (s || s2).replace(/(^|\s)\$?([A-Z]{1,3}):\$?([A-Z]{1,3})(?=\s|$)/g, '$1$2' + '1:$3' + '1048576').replace(/(^|\s)\$?(\d+):\$?(\d+)(?=\s|$)/g, '$1A$2:XFD$3'));
// 55단계: 중복 값 조건은 ExcelJS 가 쓰지 못해 표시만 해 두고 저장 뒤에 엑셀의 규칙으로 바꾼다. 번호 없는 막대 꼬리표도 지운다
export const MARK = { duplicateValues: '"!alldoc-dup"', uniqueValues: '"!alldoc-uniq"' };
export const nativeRules = (xml) => xml
  .replace(/<cfRule type="expression"([^>]*)><formula>(?:"|&quot;)!alldoc-(dup|uniq)(?:"|&quot;)<\/formula><\/cfRule>/g, (_, a, k) => '<cfRule type="' + (k === 'dup' ? 'duplicateValues' : 'uniqueValues') + '"' + a + '/>')
  .replace(/<extLst><ext\b[^>]*><x14:id(?:\/>|><\/x14:id>)<\/ext><\/extLst>/g, '');
// 54단계: "평균보다 표준 편차 n 만큼 위/아래"와 "평균 이상/이하"는 ExcelJS 가 그냥 평균 조건으로 읽는다. 읽기 전에 같은 뜻의 수식 규칙으로 바꾼다
export const averageToFormula = (xml) => xml.replace(/<conditionalFormatting\b[^>]*\bsqref="([^"]+)"[^>]*>[\s\S]*?<\/conditionalFormatting>/g, (block, sqref) => block.replace(/<cfRule\b([^>]*\btype="aboveAverage"[^>]*?)(?:\/>|>\s*<\/cfRule>)/g, (m, attrs) => {
  const get = (k) => (new RegExp('\\s' + k + '="([^"]*)"').exec(attrs) || [])[1];
  const dev = Number(get('stdDev')) || 0;
  const eq = ['1', 'true'].includes(get('equalAverage'));
  if (!dev && !eq) return m;
  const below = ['0', 'false'].includes(get('aboveAverage'));
  const parts = sqref.trim().split(/\s+/);
  const at = parts[0].split(':')[0];
  const all = parts.map((p) => p.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')).join(',');
  const f = 'AND(ISNUMBER(' + at + '),' + at + (below ? '&lt;' : '&gt;') + (eq ? '=' : '') + 'AVERAGE(' + all + ')' + (dev ? (below ? '-' : '+') + dev + '*STDEVP(' + all + ')' : '') + ')';
  return '<cfRule' + attrs.replace('type="aboveAverage"', 'type="expression"').replace(/\s(?:stdDev|equalAverage|aboveAverage)="[^"]*"/g, '') + '><formula>' + f + '</formula></cfRule>';
}));
// ExcelJS 가 준 기준값 하나 -> { type, value, over }. 수식은 { type: 'formula', value: '=...' }. 읽을 수 없으면 null
export function readCfvo(c) {
  const over = String(c.type).endsWith(GT);
  const s = over ? c.type.slice(0, -GT.length) : String(c.type);
  // 백분율을 칸에서 가져오는 기준값은 Univer 에 같은 뜻이 없다. 다른 뜻으로 바꾸지 않고 못 옮긴 것으로 센다
  if (/^percent(?:ile)?!f:/.test(s)) return null;
  if (s.includes(REF)) return { type: 'formula', value: '=' + decodeURIComponent(s.slice(s.indexOf(REF) + REF.length)).replace(/^=/, ''), over };
  if (s === 'min' || s === 'max') return { type: s, over };
  return ['num', 'percent', 'percentile'].includes(s) && Number.isFinite(Number(c.value)) ? { type: s, value: Number(c.value), over } : null;
}
// Univer 기준값 -> ExcelJS 기준값. 옮길 수 없으면 null
export function writeCfvo(v, over) {
  const tag = over ? GT : '';
  if (!v) return null;
  if (v.type === 'formula') { const f = String(v.value || '').replace(/^=/, '').trim(); return f ? { type: 'formula' + tag, value: f } : null; }
  if (v.type === 'min' || v.type === 'max') return { type: v.type + tag };
  return ['num', 'percent', 'percentile'].includes(v.type) && Number.isFinite(Number(v.value)) ? { type: v.type + tag, value: Number(v.value) } : null;
}
export const unmarkOver = (xml) => xml.replace(/\btype="(\w+)!gt"/g, 'type="$1" gte="0"');

// ExcelJS 규칙 -> Univer 규칙. 옮길 수 없으면 null
export function iconRuleFromExcel(rl) {
  const set = nameOf(rl.iconSet);
  const n = SIZE[set];
  if (!n || !rl.cfvo || rl.cfvo.length !== n || (rl.icons && rl.icons.length !== n)) return null;
  const config = [];
  for (let i = n - 1; i >= 0; i--) {
    const c = rl.cfvo[i];
    // 가장 낮은 칸의 기준값은 쓰이지 않는다
    const got = i === 0 ? { type: 'percent', value: 0 } : readCfvo(c);
    if (!got) return null;
    const { over, ...value } = got;
    let icon = { iconType: set, iconId: String(swap(set, rl.reverse ? n - 1 - i : i)) };
    if (rl.icons) {
      const own = rl.icons[i];
      const type2 = nameOf(own.iconSet);
      if (type2 === 'NoIcons') icon = { iconType: EMPTY, iconId: '0' };
      else if (SIZE[type2] && own.iconId >= 0 && own.iconId < SIZE[type2]) icon = { iconType: type2, iconId: String(swap(type2, own.iconId)) };
      else return null;
    }
    config.push({ operator: over ? 'greaterThan' : 'greaterThanOrEqual', value, ...icon });
  }
  return { type: 'iconSet', isShowValue: rl.showValue !== false, config };
}

// Univer 규칙 -> ExcelJS 규칙. 엑셀에 없는 모양(얼굴)은 화살표로 바꾼다
export function iconRuleToExcel(rule) {
  const n = rule.config.length;
  if (n < 3 || n > 5) return null;
  const low = [...rule.config].reverse();
  const cfvo = [{ type: 'percent', value: 0 }];
  for (const c of low.slice(1)) {
    const v = writeCfvo(c.value, c.operator === 'greaterThan');
    if (!v) return null;
    cfvo.push(v);
  }
  const icons = low.map((c) => {
    if (c.iconType === EMPTY) return { set: 'NoIcons', id: 0 };
    const set = SIZE[c.iconType] ? c.iconType : '5Arrows';
    return { set, id: Math.min(SIZE[set] - 1, Math.max(0, swap(set, Number(c.iconId)))) };
  });
  const base = { type: 'iconSet', priority: 1, cfvo, showValue: rule.isShowValue !== false };
  const { set } = icons[0];
  if (SIZE[set] === n && icons.every((x) => x.set === set)) {
    if (icons.every((x, i) => x.id === i)) return { ...base, iconSet: set };
    if (icons.every((x, i) => x.id === n - 1 - i)) return { ...base, iconSet: set, reverse: true };
  }
  // ExcelJS 는 쓸 때 iconId 를 순서대로 덮어쓰므로 바꿀 수 없는 값으로 준다
  return { ...base, custom: true, iconSet: { 3: '3TrafficLights1', 4: '4Arrows', 5: '5Arrows' }[n], icons: icons.map((x) => ({ iconSet: x.set, get iconId() { return x.id; }, set iconId(_) { /* 그대로 둔다 */ } })) };
}
