// 용지 크기와 여백. 문서 단위는 twips(1/1440 인치)
const TWIPS_PER_MM = 1440 / 25.4;
export const mmToTwips = (mm) => Math.round(mm * TWIPS_PER_MM);
export const cmToTwips = (cm) => mmToTwips(cm * 10);
export const twipsToCm = (tw) => Number((tw / TWIPS_PER_MM / 10).toFixed(2));

// 세로로 놓았을 때 [너비, 높이](mm). A 는 ISO 216, B 는 국내에서 쓰는 JIS, Letter 와 Legal 은 미국 규격
const SHEETS = { A3: [297, 420], A4: [210, 297], A5: [148, 210], B4: [257, 364], B5: [182, 257], Letter: [215.9, 279.4], Legal: [215.9, 355.6] };
export const PAPER_NAMES = Object.keys(SHEETS);
export const PAPER_SIZES_MM = Object.fromEntries(PAPER_NAMES.map((n) => [n, { w: SHEETS[n][0], h: SHEETS[n][1] }]));
export const paperTwips = (name) => (SHEETS[name] ? { w: mmToTwips(SHEETS[name][0]), h: mmToTwips(SHEETS[name][1]) } : null);

// 가로세로 방향과 관계없이 1mm 안으로 맞는 용지 이름. 없으면 null
export function matchPaper(wTw, hTw) {
  const mm = [wTw, hTw].map((v) => v / TWIPS_PER_MM).sort((a, b) => a - b);
  return PAPER_NAMES.find((n) => SHEETS[n].every((v, i) => Math.abs(v - mm[i]) <= 1)) || null;
}

const margins = (id, topBottom, leftRight) => ({ id, top: topBottom, bottom: topBottom, left: leftRight, right: leftRight });
// 여백 목록(cm)
export const MARGIN_PRESETS = [margins('normal', 2.54, 2.54), margins('narrow', 1.27, 1.27), margins('moderate', 2.54, 1.91), margins('wide', 2.54, 5.08)];

// 여백을 빼고 글 자리가 가로세로 2cm 이상 남는지
export function marginsFit(m, pageW, pageH) {
  const least = cmToTwips(2);
  return [m.top, m.bottom, m.left, m.right].every((v) => v >= 0) && pageW - (m.left + m.right) >= least && pageH - (m.top + m.bottom) >= least;
}
