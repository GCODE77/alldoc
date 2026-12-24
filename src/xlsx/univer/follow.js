// 68단계: 화면에 없는 설정(custom.xl, 숨긴 이름)이 칸 지우기와 시트 복사에서 사라지지 않게 한다(DOM 없음)
const none = { redos: [], undos: [] };

// 내용만 지우면 Univer 는 칸의 custom 까지 지운다. 잠금 해제나 특수 서식은 내용이 아니므로 다시 싣는다
export function followClear({ interceptor, instances, selections, SET }) {
  return interceptor.interceptCommand({
    getMutations(cmd) {
      if (cmd.id !== 'sheet.command.clear-selection-content') return none;
      const p = cmd.params || {};
      const book = p.unitId ? instances.getUnit(p.unitId) : instances.getCurrentUnitOfType(2);
      const sheet = book && (p.subUnitId ? book.getSheetBySheetId(p.subUnitId) : book.getActiveSheet());
      const ranges = p.ranges || (selections() || []).map((s) => s.range);
      if (!sheet || !ranges.length) return none;
      const has = (v, a, b) => (!Number.isFinite(a) || v >= a) && (!Number.isFinite(b) || v <= b);
      const cellValue = {}; let n = 0;
      sheet.getCellMatrix().forValue((r, c, cell) => {
        const xl = cell && cell.custom && cell.custom.xl;
        if (!xl || !sheet.getRowVisible(r) || !ranges.some((g) => has(r, g.startRow, g.endRow) && has(c, g.startColumn, g.endColumn))) return;
        const { arr, ...rest } = xl; // 배열 수식 표시는 수식과 함께 사라진다
        if (!Object.keys(rest).length) return;
        (cellValue[r] ||= {})[c] = { custom: { ...cell.custom, xl: rest } }; n++;
      });
      return n ? { redos: [{ id: SET, params: { unitId: book.getUnitId(), subUnitId: sheet.getSheetId(), cellValue } }], undos: [] } : none;
    },
  });
}

// 시트를 복사하면 인쇄 영역, 인쇄 제목, 편집 허용 범위(시트에 딸린 숨긴 이름)도 새 시트 것으로 만든다
export function followCopy({ interceptor, instances, commands, names }) {
  const from = new Map(); // 새 시트 -> { 원래 시트 이름, 이름들 }
  const quote = (s) => "'" + s.replace(/'/g, "''") + "'!";
  const a = interceptor.interceptCommand({
    getMutations(cmd) {
      const p = cmd.params;
      if (cmd.id !== 'sheet.command.copy-sheet' || !p || !p.targetSubUnitId) return none;
      const sheet = instances.getUnit(p.unitId)?.getSheetBySheetId(p.subUnitId);
      const list = Object.values(names.getDefinedNameMap(p.unitId) || {}).filter((n) => n.localSheetId === p.subUnitId && /^_xlnm\./.test(n.name)).map((n) => ({ ...n }));
      if (sheet && list.length) from.set(p.targetSubUnitId, { title: sheet.getName(), list });
      return none;
    },
  });
  const b = commands.onCommandExecuted((cmd) => {
    const p = cmd.params; const src = cmd.id === 'sheet.mutation.insert-sheet' && p && p.sheet && from.get(p.sheet.id);
    if (!src) return;
    for (const n of src.list) commands.syncExecuteCommand('formula.mutation.set-defined-name', { ...n, unitId: p.unitId, id: n.id + '_' + p.sheet.id, localSheetId: p.sheet.id, formulaOrRefString: String(n.formulaOrRefString).split(quote(src.title)).join(quote(p.sheet.name)).split(src.title + '!').join(quote(p.sheet.name)) });
  });
  return { dispose() { a.dispose(); b.dispose(); } };
}
