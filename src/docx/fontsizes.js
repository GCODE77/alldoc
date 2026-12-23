// 글자 크기(pt) 목록과 크게/작게 단계
export const FONT_SIZES = [5, 5.5, 6.5, 7.5, 8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
const LARGEST = 1638; // 워드가 받는 가장 큰 크기
// 크게/작게가 밟는 계단: 목록 아래는 1씩, 위는 10씩
const LADDER = [1, 2, 3, 4, ...FONT_SIZES, ...Array.from({ length: 156 }, (_, i) => 80 + i * 10), LARGEST];

// 입력한 글 -> 0.5 단위 크기. 못 쓰면 null
export function parseFontSize(text) {
  const m = /^(\d+(?:\.\d*)?|\.\d+)\s*(?:pt)?$/i.exec(String(text).normalize('NFKC').trim());
  const n = m ? Number(m[1]) : 0;
  return n > 0 ? Math.min(LARGEST, Math.max(1, Math.round(n * 2) / 2)) : null;
}
// dir 1 은 크게, -1 은 작게
export function stepFontSize(base, dir) {
  return dir === 1 ? LADDER.find((s) => s > base) ?? LARGEST : LADDER.findLast((s) => s < base) ?? 1;
}
