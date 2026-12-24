// 68단계: 엑셀 시트의 한도(DOM 없음). 열 전체를 가리키는 범위(A1:A1048576)는 앱에서 줄을 넣으면 한도를 넘고, 그대로 적으면 엑셀이 파일을 열지 못한다
export const ROWS = 1048576;
export const COLS = 16384;
// 시트 밖으로 나간 만큼 자른다. 모두 밖이면 null
export const clampRange = (r) => (r.startRow >= ROWS || r.startColumn >= COLS ? null : r.endRow < ROWS && r.endColumn < COLS ? r : { ...r, endRow: Math.min(r.endRow, ROWS - 1), endColumn: Math.min(r.endColumn, COLS - 1) });

const colNo = (s) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
// 수식 속 참조도 같다. 따옴표 안의 글과 시트 이름은 건드리지 않는다
export function clampRefs(f) {
  if (typeof f !== 'string' || !/\d{7}|[A-Z]{3}/.test(f)) return f;
  const n = (s) => Number(s) > ROWS; const c = (s) => colNo(s) > COLS;
  return f.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|(?<![\p{L}\p{N}_.\\$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?::(\$?)([A-Z]{1,3})(\$?)(\d+))?(?![\p{L}\p{N}_.(!])/gu, (m, a1, c1, b1, r1, a2, c2, b2, r2) => {
    if (!c1 || (c2 === undefined && c1.length + r1.length < 6)) return m;
    if (c2 === undefined) return c(c1) || !n(r1) ? m : '#REF!'; // 시트에 없는 열 이름이면 참조가 아니라 이름이다
    if (c(c1) || n(r1)) return n(r1) || c(c2) ? '#REF!' : m;
    return !n(r2) && !c(c2) ? m : a1 + c1 + b1 + r1 + ':' + a2 + (c(c2) ? 'XFD' : c2) + b2 + (n(r2) ? ROWS : r2);
  });
}
