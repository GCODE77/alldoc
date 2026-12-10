// 슬라이드 크기 미리 정함과 맞춤(스냅) 계산.
//
// 이 파일은 IeumOffice(https://github.com/pblsketch/ieumoffice)의
// apps/slides/src/renderer/slide-size.ts 와 snap.ts (Apache License 2.0)를 JavaScript 로 옮기고 고친 것이다.
// 원본: Copyright 2026 Mainfunc, Inc. (GenOffice) 및 IeumOffice 기여자, Apache-2.0.
// 변경: TypeScript 타입 제거, 저장소(localStorage) 기본값 기능과 간격 스냅(smart spacing) 제외, 한국어 주석.
// Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in
// compliance with the License. You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
// 라이선스 전문과 NOTICE 는 THIRD_PARTY_NOTICES.md 와 앱 안 "오픈소스 라이선스" 화면에 있다.

// 크기는 EMU(p:sldSz 단위). 종이 크기는 실제 용지 크기라 그 종이에 가득 인쇄된다.
export const EMU_PER_UNIT = { mm: 36000, cm: 360000, in: 914400 };
// ECMA-376: 한 변 1인치 ~ 56인치
export const MIN_SLIDE_EMU = 914400;
export const MAX_SLIDE_EMU = 51206400;

export const SLIDE_SIZE_PRESETS = {
  '16:9': { cx: 12192000, cy: 6858000 },
  '4:3': { cx: 9144000, cy: 6858000 },
  A4: { cx: 297 * 36000, cy: 210 * 36000 },
  A3: { cx: 420 * 36000, cy: 297 * 36000 },
};
const MATCH_TOLERANCE_EMU = 18000;

export const isPortrait = (size) => size.cy > size.cx;

// 슬라이드 크기가 미리 정한 크기와 같은지(가로/세로 방향 무관). 아니면 null.
export function matchSlideSizePreset(size) {
  const long = Math.max(size.cx, size.cy);
  const short = Math.min(size.cx, size.cy);
  for (const [key, p] of Object.entries(SLIDE_SIZE_PRESETS)) {
    if (Math.abs(p.cx - long) <= MATCH_TOLERANCE_EMU && Math.abs(p.cy - short) <= MATCH_TOLERANCE_EMU) return key;
  }
  return null;
}
export function presetSize(key, portrait) {
  const p = SLIDE_SIZE_PRESETS[key];
  return portrait ? { cx: p.cy, cy: p.cx } : { ...p };
}
export function lengthToEmu(value, unit) {
  const n = Number(String(value).trim().replace(',', '.'));
  if (!String(value).trim() || !Number.isFinite(n)) return null;
  const emu = Math.round(n * EMU_PER_UNIT[unit]);
  return emu >= MIN_SLIDE_EMU && emu <= MAX_SLIDE_EMU ? emu : null;
}

// ---- 맞춤선 스냅: 상자의 왼쪽/가운데/오른쪽, 위/중간/아래 가장자리를 목표 선에 붙인다.
// box: { x, y, w, h }, targets: [{ v: [x...], h: [y...] }]. 반환: { x|null, y|null, guides: [{ axis, pos }] }
export function computeSnap(box, targets, threshold = 6) {
  const allV = targets.flatMap((t) => t.v);
  const allH = targets.flatMap((t) => t.h);
  const xAnchors = [{ val: box.x, offset: 0 }, { val: box.x + box.w / 2, offset: box.w / 2 }, { val: box.x + box.w, offset: box.w }];
  const yAnchors = [{ val: box.y, offset: 0 }, { val: box.y + box.h / 2, offset: box.h / 2 }, { val: box.y + box.h, offset: box.h }];
  const bestX = pickSnap(xAnchors, allV, threshold);
  const bestY = pickSnap(yAnchors, allH, threshold);
  const guides = [];
  if (bestX) guides.push({ axis: 'v', pos: bestX.line });
  if (bestY) guides.push({ axis: 'h', pos: bestY.line });
  return { x: bestX ? bestX.line - bestX.offset : null, y: bestY ? bestY.line - bestY.offset : null, guides };
}
function pickSnap(anchors, lines, threshold) {
  let best = null;
  for (const a of anchors) {
    for (const line of lines) {
      const dist = Math.abs(a.val - line);
      if (dist <= threshold && (!best || dist < best.dist)) best = { line, offset: a.offset, dist };
    }
  }
  return best ? { line: best.line, offset: best.offset } : null;
}

// ---- 확대 단계(zoom-steps.ts)
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 4;
export const ZOOM_PRESETS = [0.1, 0.25, 0.33, 0.5, 0.66, 0.75, 1, 1.5, 2, 3, 4];
const EPS = 0.005;
export const clampZoom = (z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
export const nextPreset = (z) => ZOOM_PRESETS.find((p) => p > z + EPS) ?? ZOOM_MAX;
export function prevPreset(z) {
  for (let i = ZOOM_PRESETS.length - 1; i >= 0; i--) if (ZOOM_PRESETS[i] < z - EPS) return ZOOM_PRESETS[i];
  return ZOOM_MIN;
}
