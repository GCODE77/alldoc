// 문단 글자 수정을 "바뀐 가운데 부분만" 지우고 넣는 범위로 바꾼다. 앞과 뒤의 같은 글자는 건드리지 않아
// 한글 문서 안의 글자 서식이 최대한 유지된다. DOM 에 의존하지 않는다.
// 반환: { at: 시작 위치(UTF-16 단위), del: 지울 길이, ins: 넣을 글자 }
export function replaceMiddle(oldText, newText) {
  const a = oldText;
  const b = newText;
  let pre = 0;
  const max = Math.min(a.length, b.length);
  while (pre < max && a.charCodeAt(pre) === b.charCodeAt(pre)) pre++;
  // 서로게이트 쌍 한가운데를 자르지 않는다
  if (pre > 0 && pre < max + 1) {
    const c = a.charCodeAt(pre - 1);
    if (c >= 0xd800 && c <= 0xdbff) pre--;
  }
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a.charCodeAt(a.length - 1 - suf) === b.charCodeAt(b.length - 1 - suf)) suf++;
  if (suf > 0) {
    const c = a.charCodeAt(a.length - suf);
    if (c >= 0xdc00 && c <= 0xdfff) suf--;
  }
  return { at: pre, del: a.length - pre - suf, ins: b.slice(pre, b.length - suf) };
}

// rhwp 는 글자 위치를 코드 포인트(이모지 하나 = 1)로 센다. 입력칸 위치(UTF-16)를 바꾼다.
export function cpIndex(text, utf16) {
  const s = String(text);
  const n = Math.max(0, Math.min(Number(utf16) || 0, s.length));
  let i = 0;
  let cp = 0;
  while (i < n) {
    const c = s.charCodeAt(i);
    i += c >= 0xd800 && c <= 0xdbff && i + 1 < s.length ? 2 : 1;
    cp++;
  }
  return cp;
}

// 서식을 줄 범위(코드 포인트). 입력칸에서 고른 범위가 있으면 그 부분, 없으면 문단 전체(0..len).
// 반환: { from, to, part } part 는 일부만 골랐는지.
export function fmtRange(text, selStart, selEnd, len) {
  const total = Number.isInteger(len) ? len : cpIndex(text, String(text).length);
  if (!Number.isInteger(selStart) || !Number.isInteger(selEnd) || selStart === selEnd) return { from: 0, to: total, part: false };
  let a = cpIndex(text, Math.min(selStart, selEnd));
  let b = cpIndex(text, Math.max(selStart, selEnd));
  a = Math.min(a, total);
  b = Math.min(b, total);
  if (a >= b) return { from: 0, to: total, part: false };
  return { from: a, to: b, part: !(a === 0 && b === total) };
}

// 57단계 모양 복사: 엔진이 읽어 준 글자·문단 속성에서 다른 문단에 입힐 것만 고른다.
// 번호와 쪽 나눔은 옮기지 않는다. 여백은 화면 값이 아니라 HWPUNIT(…Raw)로 넘겨야 그대로 남는다.
const CHAR_KEYS = ['fontFamilies', 'fontSize', 'bold', 'italic', 'underline', 'underlineType', 'underlineColor', 'underlineShape', 'strikethrough', 'strikeColor', 'strikeShape', 'textColor', 'shadeColor', 'shadowType', 'shadowColor', 'shadowOffsetX', 'shadowOffsetY', 'outlineType', 'subscript', 'superscript', 'emboss', 'engrave', 'emphasisDot', 'kerning', 'ratios', 'spacings', 'relativeSizes', 'charOffsets'];
export function paintProps(cp, pp) {
  const char = {};
  for (const k of CHAR_KEYS) if (cp && cp[k] !== undefined) char[k] = cp[k];
  const para = {};
  if (pp) {
    for (const k of ['alignment', 'lineSpacing', 'lineSpacingType']) if (pp[k] !== undefined) para[k] = pp[k];
    for (const k of ['marginLeft', 'marginRight', 'indent', 'spacingBefore', 'spacingAfter']) if (pp[k + 'Raw'] !== undefined) para[k] = pp[k + 'Raw'];
  }
  return { char, para };
}
// 입힐 때: 글꼴은 이름이 아니라 언어별 번호로 넘겨야 한글과 영문 글꼴이 따로 남는다
// 음영 없음은 엔진이 흰색으로 읽어 준다. 그대로 넘기면 흰 음영이 생겨 칸 색을 가리므로, 지울 음영이 있을 때(shaded)만 넘긴다
export function charJson(doc, { fontFamilies, ...rest }, shaded = true) {
  if (!shaded && /^#ffffff$/i.test(rest.shadeColor || '')) delete rest.shadeColor;
  if (Array.isArray(fontFamilies)) rest.fontIds = fontFamilies.map((n, lang) => doc.findOrCreateFontIdForLang(lang, n));
  return JSON.stringify(rest);
}
