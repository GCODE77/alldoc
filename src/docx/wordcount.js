// 글자·단어 수 계산.
//
// 이 파일은 IeumOffice(https://github.com/pblsketch/ieumoffice)의
// apps/docs/src/renderer/word-count.ts (Apache License 2.0)의 계산 부분을 JavaScript 로 옮기고 고친 것이다.
// 원본: Copyright 2026 Mainfunc, Inc. (GenOffice) 및 IeumOffice 기여자, Apache-2.0.
// 변경: TypeScript 타입 제거, ProseMirror 에 의존하는 함수(selectedWordCount 등)는 옮기지 않고, 글자 수(공백 포함/제외)와 문단 수 계산을 새로 더함.
// Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in
// compliance with the License. You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
// 라이선스 전문과 NOTICE 는 THIRD_PARTY_NOTICES.md 와 앱 안 "오픈소스 라이선스" 화면에 있다.
//
// 워드와 같은 규칙: 단어 수 = 동아시아 문자(한글·한자·가나, 하나씩 센다) + 그 밖의 문자로 된 단어(공백·구두점으로 나뉨).

const ASIAN_RE =
  /[ᄀ-ᇿ⺀-⿟、-〿぀-ヿ㄀-ㄯ㄰-㆏㇀-ㇿ㐀-䶿一-鿿가-힯豈-﫿！-｠￠-￦]|[\uD840-\uD8BF][\uDC00-\uDFFF]/g;

/* eslint-disable no-misleading-character-class */
const NON_ASIAN_WORD_RE =
  /[A-Za-z0-9À-ɏͰ-ϿЀ-ӿ֐-׿؀-ۿḀ-ỿ฀-໿က-႟Ⴀ-ჿក-៿԰-֏ऀ-ॿༀ-࿿]+(?:['-][A-Za-z0-9À-ɏͰ-ϿЀ-ӿ֐-׿؀-ۿḀ-ỿ฀-໿က-႟Ⴀ-ჿក-៿԰-֏ऀ-ॿༀ-࿿]+)*/g;
/* eslint-enable no-misleading-character-class */

export function asianCharCount(text) {
  return (String(text).match(ASIAN_RE) || []).length;
}
export function nonAsianWordCount(text) {
  return (String(text).match(NON_ASIAN_WORD_RE) || []).length;
}
// 워드의 "단어 수": 동아시아 문자 수 + 그 밖의 단어 수
export function countWords(text) {
  return asianCharCount(text) + nonAsianWordCount(text);
}

// 문단 글 목록 -> { words, charsWithSpaces, charsNoSpaces, paragraphs }
export function textStats(paragraphs) {
  const list = Array.isArray(paragraphs) ? paragraphs : [String(paragraphs)];
  let words = 0;
  let withSp = 0;
  let noSp = 0;
  let paras = 0;
  for (const p of list) {
    const s = String(p).replace(/\r|\n/g, '');
    if (s.trim() !== '') paras++;
    words += countWords(s);
    withSp += [...s].length;
    noSp += [...s.replace(/\s/g, '')].length;
  }
  return { words, charsWithSpaces: withSp, charsNoSpaces: noSp, paragraphs: paras };
}
