// 45단계: 차트의 자리 계산(DOM 없음). 칸 번호와 화면 좌표를 서로 바꾼다. sheet: Univer IWorksheetData
export function axis(data, count, def, sizeOf) {
  const size = (i) => { const x = data && data[i]; if (x && x.hd) return 0; const v = x && sizeOf(x); return typeof v === 'number' && v >= 0 ? v : def; };
  return {
    pos(i, off = 0) { let p = 0; for (let k = 0; k < i; k++) p += size(k); return p + Math.min(off, size(i)); },
    at(px) { let p = Math.max(0, px); let i = 0; while (i < count - 1 && p >= size(i)) { p -= size(i); i++; } return [i, Math.min(p, size(i))]; },
  };
}
export function geometry(sh) {
  return {
    col: axis(sh.columnData, sh.columnCount || 26, sh.defaultColumnWidth || 88, (x) => x.w),
    row: axis(sh.rowData, sh.rowCount || 1000, sh.defaultRowHeight || 24, (x) => (x.ia === 0 ? x.h : x.ah ?? x.h)),
  };
}
// from, to(칸과 어긋남) -> Univer 그림 개체의 자리
export function placeOf(sh, from, to) {
  const g = geometry(sh);
  const left = g.col.pos(from.column, from.columnOffset); const top = g.row.pos(from.row, from.rowOffset);
  const sheetTransform = { from, to, angle: 0, flipX: false, flipY: false, skewX: 0, skewY: 0 };
  return { sheetTransform, axisAlignSheetTransform: sheetTransform, transform: { left, top, width: Math.max(40, g.col.pos(to.column, to.columnOffset) - left), height: Math.max(40, g.row.pos(to.row, to.rowOffset) - top), angle: 0 } };
}
export function placeAt(sh, left, top, width, height) {
  const g = geometry(sh);
  const mk = (x, y) => { const [column, columnOffset] = g.col.at(x); const [row, rowOffset] = g.row.at(y); return { column, columnOffset, row, rowOffset }; };
  return placeOf(sh, mk(left, top), mk(left + width, top + height));
}
// 새 차트 자리: 내용이 있는 마지막 열의 오른쪽, 이미 있는 차트 아래
export function freePlace(sh, others, width = 480, height = 288) {
  let last = -1;
  for (const row of Object.values(sh.cellData || {})) for (const [c, x] of Object.entries(row || {})) if (x && (x.v != null || x.f || x.si) && Number(c) > last) last = Number(c);
  const g = geometry(sh);
  const left = g.col.pos(Math.min(last + 2, Math.max(0, (sh.columnCount || 26) - 1)));
  let top = g.row.pos(1);
  for (const o of others) { const a = o.transform; if (a && a.left < left + width && a.left + a.width > left) top = Math.max(top, a.top + a.height + 16); }
  return placeAt(sh, left, top, width, height);
}
