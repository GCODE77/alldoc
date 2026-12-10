// 용지 크기 표와 여백 미리 정함.
//
// 이 파일은 IeumOffice(https://github.com/pblsketch/ieumoffice)의
// packages/print-layout/src/paper.ts (Apache License 2.0)의 용지 크기 표와,
// apps/docs/src/renderer/components/ribbon-layout-tab.tsx 의 여백 목록 순서를 JavaScript 로 옮기고 고친 것이다.
// 원본: Copyright 2026 Mainfunc, Inc. (GenOffice) 및 IeumOffice 기여자, Apache-2.0.
// 변경: TypeScript·React 제거, 밀리미터 -> twips(1/20 포인트) 환산 추가, 여백은 이 앱 문서 기준으로 새로 정함.
// Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in
// compliance with the License. You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
// 라이선스 전문과 NOTICE 는 THIRD_PARTY_NOTICES.md 와 앱 안 "오픈소스 라이선스" 화면에 있다.

// 세로 방향 크기(mm). B4, B5 는 한국 사무실에서 쓰는 JIS 크기.
export const PAPER_SIZES_MM = {
  A3: { w: 297, h: 420 },
  A4: { w: 210, h: 297 },
  A5: { w: 148, h: 210 },
  B4: { w: 257, h: 364 },
  B5: { w: 182, h: 257 },
  Letter: { w: 215.9, h: 279.4 },
  Legal: { w: 215.9, h: 355.6 },
};
export const PAPER_NAMES = Object.keys(PAPER_SIZES_MM);

export const mmToTwips = (mm) => Math.round((mm * 1440) / 25.4);
export const cmToTwips = (cm) => Math.round((cm * 1440) / 2.54);
export const twipsToCm = (tw) => Math.round((tw / 1440) * 2.54 * 100) / 100;

export function paperTwips(name) {
  const p = PAPER_SIZES_MM[name];
  return p ? { w: mmToTwips(p.w), h: mmToTwips(p.h) } : null;
}

// 지금 크기와 가장 가까운 용지 이름(1mm 안). 없으면 null
export function matchPaper(wTw, hTw) {
  const a = Math.min(wTw, hTw);
  const b = Math.max(wTw, hTw);
  for (const n of PAPER_NAMES) {
    const p = paperTwips(n);
    if (Math.abs(p.w - a) <= 57 && Math.abs(p.h - b) <= 57) return n;
  }
  return null;
}

// 여백 목록(cm). 위, 아래, 왼쪽, 오른쪽
export const MARGIN_PRESETS = [
  { id: 'normal', top: 2.54, bottom: 2.54, left: 2.54, right: 2.54 },
  { id: 'narrow', top: 1.27, bottom: 1.27, left: 1.27, right: 1.27 },
  { id: 'moderate', top: 2.54, bottom: 2.54, left: 1.91, right: 1.91 },
  { id: 'wide', top: 2.54, bottom: 2.54, left: 5.08, right: 5.08 },
];

// 여백이 쪽 안에 들어가고 글 영역이 최소 2cm 남는지
export function marginsFit(m, pageW, pageH) {
  const min = cmToTwips(2);
  return m.top >= 0 && m.bottom >= 0 && m.left >= 0 && m.right >= 0 && pageW - m.left - m.right >= min && pageH - m.top - m.bottom >= min;
}
