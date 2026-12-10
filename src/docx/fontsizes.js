// 글자 크기 목록과 크게/작게 단계.
//
// 이 파일은 IeumOffice(https://github.com/pblsketch/ieumoffice)의
// apps/docs/src/renderer/font-sizes.ts (Apache License 2.0)를 JavaScript 로 옮기고 고친 것이다.
// 원본: Copyright 2026 Mainfunc, Inc. (GenOffice) 및 IeumOffice 기여자, Apache-2.0.
// 변경: TypeScript 타입 제거, 언어별 목록을 한국어/영어 공통(동아시아 목록 하나)으로 줄이고 중국어 호칭(초호, 소초 등)은 옮기지 않음.
// Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in
// compliance with the License. You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
// 라이선스 전문과 NOTICE 는 THIRD_PARTY_NOTICES.md 와 앱 안 "오픈소스 라이선스" 화면에 있다.

export const FONT_SIZE_MIN_PT = 1;
export const FONT_SIZE_MAX_PT = 1638;

// 목록(pt). 워드의 동아시아 화면과 같은 단계
export const FONT_SIZES = [5, 5.5, 6.5, 7.5, 8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];

export function clampFontSize(pt) {
  return Math.min(FONT_SIZE_MAX_PT, Math.max(FONT_SIZE_MIN_PT, Math.round(pt * 2) / 2));
}

// 입력한 글자 -> pt(반 포인트로 반올림). 못 쓰면 null
export function parseFontSize(text) {
  const raw = String(text).trim().normalize('NFKC');
  if (!raw) return null;
  const n = Number(raw.replace(/\s*pt$/i, ''));
  return Number.isFinite(n) && n > 0 ? clampFontSize(n) : null;
}

// 크게(dir=1)/작게(dir=-1): 목록을 따라 한 단계. 목록 위로는 10씩, 아래로는 1씩.
export function stepFontSize(base, dir) {
  const list = FONT_SIZES;
  const min = list[0];
  const max = list[list.length - 1];
  if (dir === 1) {
    if (base >= max) return Math.min(FONT_SIZE_MAX_PT, base < 80 ? 80 : Math.floor(base / 10) * 10 + 10);
    if (base < min) return Math.min(min, Math.floor(base) + 1);
    const nx = list.find((s) => s > base);
    return nx === undefined ? max : nx;
  }
  if (base > max) return base > 80 ? Math.ceil(base / 10) * 10 - 10 : max;
  if (base <= min) return Math.max(FONT_SIZE_MIN_PT, Math.ceil(base) - 1);
  for (let i = list.length - 1; i >= 0; i -= 1) if (list[i] < base) return list[i];
  return min;
}
