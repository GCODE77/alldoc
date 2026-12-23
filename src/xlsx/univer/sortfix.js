// 61단계: 정렬한 줄의 수식을 새 줄에 맞춘다. Univer 0.25.1 은 칸을 그대로 옮기기만 해서 =B3*2 가 5행으로 가도 B3 을 본다.
// 엑셀처럼 줄이 옮겨 간 만큼 상대 참조를 민다. 정렬 명령에 붙는 되돌리기 묶음이라 실행취소 한 번으로 함께 돌아온다.
// 묶음 수식(si)은 줄이 흩어지면 기준 칸을 잃으므로, 정렬한 범위에 걸친 묶음은 시트 전체에서 낱개 수식으로 푼다.
export function sortFormulas(sheet, { range, order }, formulaAt, shift) {
  const redo = {};
  const undo = {};
  const put = (to, r, c, v) => { (to[r] || (to[r] = {}))[c] = v; };
  const has = (cell) => cell && (cell.f || cell.si);
  const plain = (f) => ({ f, si: null });
  const loose = new Set();
  const inside = (r, c) => c >= range.startColumn && c <= range.endColumn && Object.hasOwn(order, r);
  for (const key of Object.keys(order)) {
    const to = Number(key); const from = order[key];
    for (let c = range.startColumn; c <= range.endColumn; c++) {
      const cell = sheet.getCellRaw(from, c);
      if (!has(cell)) continue;
      if (cell.si) loose.add(cell.si); else if (to === from) continue;
      const f = formulaAt(from, c);
      if (!f) continue;
      put(redo, to, c, plain(to === from ? f : shift(f, to - from)));
      put(undo, from, c, { f: cell.f || null, si: cell.si || null });
    }
  }
  if (loose.size) {
    sheet.getCellMatrix().forValue((r, c, cell) => {
      if (!has(cell) || !loose.has(cell.si) || inside(r, c)) return;
      const f = formulaAt(r, c);
      if (!f) return;
      put(redo, r, c, plain(f));
      put(undo, r, c, { f: cell.f || null, si: cell.si });
    });
  }
  return Object.keys(redo).length ? { redo, undo } : null;
}

// 메모도 엑셀처럼 줄을 따라간다. 자리를 하나씩 바꾸면 서로 덮으므로 모두 떼었다가 새 자리에 붙인다
export function sortNotes(notes, { range, order }) {
  const goes = new Map(Object.keys(order).map((to) => [order[to], Number(to)]));
  return [...notes].filter((n) => n.col >= range.startColumn && n.col <= range.endColumn && goes.has(n.row) && goes.get(n.row) !== n.row)
    .map((n) => ({ note: { ...n }, from: n.row, to: goes.get(n.row) }));
}

// 표 이름을 쓰는 참조(표1[금액])와 다른 이름은 그대로 두고 칸 참조만 민다
export const shiftRows = (lexer) => (f, dy) => lexer.moveFormulaRefOffset(f, 0, dy);

export function followSort({ interceptor, instances, model, lexer, notes, SET, REORDER, NOTE, UNNOTE }) {
  const shift = shiftRows(lexer);
  return interceptor.interceptCommand({
    getMutations(command) {
      const none = { redos: [], undos: [] };
      if (command.id !== REORDER || !command.params) return none;
      const { unitId, subUnitId } = command.params;
      const book = instances.getUnit(unitId);
      const sheet = book && book.getSheetBySheetId(subUnitId);
      if (!sheet) return none;
      const m = sortFormulas(sheet, command.params, (r, c) => model.getFormulaStringByCell(r, c, subUnitId, unitId), shift);
      const moved = sortNotes(((notes && notes.getSheetNotes(unitId, subUnitId)) || new Map()).values(), command.params);
      const mut = (side) => [
        ...(m ? [{ id: SET, params: { unitId, subUnitId, cellValue: m[side] } }] : []),
        ...moved.map((x) => ({ id: UNNOTE, params: { unitId, sheetId: subUnitId, noteId: x.note.id } })),
        ...moved.map((x) => { const row = side === 'redo' ? x.to : x.from; return { id: NOTE, params: { unitId, sheetId: subUnitId, row, col: x.note.col, note: { ...x.note, row } } }; }),
      ];
      return { redos: mut('redo'), undos: mut('undo') };
    },
  });
}
