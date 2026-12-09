// fast-formula-parser 1.0.19 가 구현하지 않은 4개 함수(MIN, MAX, COUNTA, MATCH)를 엑셀 동작 기준으로 직접 구현.
// 오너 결정 2026-12-09: 엔진에 보태어 고정 20개 20/20 을 유지한다.
import FormulaParser from 'fast-formula-parser';

const { FormulaHelpers: H, Types, FormulaError, WildCard } = FormulaParser;

const isErr = (x) => x instanceof FormulaError;

// MIN/MAX: 참조 안의 문자, 논리값, 빈 셀은 무시. 직접 쓴 인수는 숫자로 변환(변환 불가 문자는 #VALUE!). 숫자가 없으면 0. 오류는 전파.
function collectNumbers(params) {
  const out = [];
  H.flattenParams(params, Types.NUMBER, true, (item, info) => {
    if (isErr(item)) throw item;
    if (info.isLiteral) out.push(item);
    else if (typeof item === 'number') out.push(item);
  });
  return out;
}

export function MIN(...params) {
  const n = collectNumbers(params);
  let m = Infinity;
  for (const x of n) if (x < m) m = x;
  return n.length ? m : 0;
}
export function MAX(...params) {
  const n = collectNumbers(params);
  let m = -Infinity;
  for (const x of n) if (x > m) m = x;
  return n.length ? m : 0;
}

// COUNTA: 비어 있지 않은 모든 값(문자, 숫자, 논리값, 오류, 빈 문자열 결과 포함). 빈 셀(null)만 제외.
export function COUNTA(...params) {
  if (!params.length) throw FormulaError.ARG_MISSING([Types.ANY]);
  let c = 0;
  for (const p of params) {
    if (p.omitted) continue;
    const v = p.value;
    const items = Array.isArray(v) ? v.flat() : [v];
    for (const x of items) if (x !== null && x !== undefined) c++;
  }
  return c;
}

const typeOf = (v) => (typeof v === 'number' ? 'n' : typeof v === 'string' ? 's' : typeof v === 'boolean' ? 'b' : null);
// 같은 형식끼리만 비교. 문자는 대소문자 무시. 반환 -1, 0, 1, 형식이 다르면 null
function cmp(a, b) {
  const ta = typeOf(a), tb = typeOf(b);
  if (!ta || ta !== tb) return null;
  if (ta === 's') {
    const x = a.toLowerCase(), y = b.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

// MATCH(찾는값, 범위, [유형=1]) 유형 0 정확히(문자는 ? * ~ 와일드카드), 1 이하 중 최대(오름차순), -1 이상 중 최소(내림차순). 못 찾으면 #N/A
export function MATCH(lookup, arr, type) {
  if (!lookup || !arr) throw FormulaError.ARG_MISSING([Types.ANY]);
  let look = lookup.value;
  if (Array.isArray(look)) look = look[0] && look[0][0];
  if (isErr(look)) throw look;
  if (look === null || look === undefined) throw FormulaError.NA;
  let t = 1;
  if (type && !type.omitted) {
    t = type.value;
    if (Array.isArray(t)) t = t[0][0];
    if (isErr(t)) throw t;
    if (typeof t === 'string' && t.trim() !== '' && !isNaN(Number(t))) t = Number(t);
    if (typeof t === 'boolean') t = t ? 1 : 0;
    if (typeof t !== 'number') throw FormulaError.VALUE;
    t = t > 0 ? 1 : t < 0 ? -1 : 0;
  }
  let v = arr.value;
  if (!Array.isArray(v)) v = [[v]];
  if (v.length !== 1 && !(v[0] && v[0].length === 1)) throw FormulaError.NA; // 1차원만 허용
  const list = v.length === 1 ? v[0] : v.map((r) => r[0]);
  if (t === 0) {
    if (typeof look === 'string' && /[?*~]/.test(look)) {
      const re = WildCard.isWildCard(look) ? WildCard.toRegex(look, 'i') : null;
      if (re) {
        const i = list.findIndex((x) => typeof x === 'string' && re.test(x));
        if (i < 0) throw FormulaError.NA;
        return i + 1;
      }
    }
    const i = list.findIndex((x) => cmp(x, look) === 0);
    if (i < 0) throw FormulaError.NA;
    return i + 1;
  }
  let found = -1;
  for (let i = 0; i < list.length; i++) {
    const c = cmp(list[i], look);
    if (c === null) continue; // 다른 형식은 건너뜀
    if (t === 1) {
      if (c <= 0) found = i;
      else break;
    } else if (c >= 0) found = i;
    else break;
  }
  if (found < 0) throw FormulaError.NA;
  return found + 1;
}

export const EXTRA_FUNCTIONS = { MIN, MAX, COUNTA, MATCH };
