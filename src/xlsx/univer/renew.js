// Univer 0.25.1 은 표나 이름의 범위가 바뀌어도 예전 범위로 해석해 둔 수식을 다시 써서 값이 틀린다. 바뀔 때마다 해석해 둔 것을 비운다.
// 56단계: 표(행을 넣으면 합계에서 끝 줄이 빠진다). 그 표를 가리키는 이름(예: 금액들 = 판매표[금액])도 바뀌었다고 알린다
// 62단계: 이름(행을 넣거나 칸을 옮기면 =SUM(이름) 이 예전 칸을 더한다)
const SET_NAME = 'formula.mutation.set-defined-name';
export function followRanges({ commands, functions, names }) {
  return commands.onCommandExecuted((cmd) => {
    const table = cmd.id === 'formula.mutation.set-super-table';
    if (!table && cmd.id !== SET_NAME && cmd.id !== 'formula.mutation.remove-defined-name') return;
    functions.deleteFormulaAstCacheKey('');
    if (!table) return;
    const { unitId, tableName } = cmd.params;
    for (const p of names()) {
      if (String(p.formulaOrRefString).toLowerCase().includes(String(tableName).toLowerCase() + '[')) commands.syncExecuteCommand(SET_NAME, { ...p, unitId });
    }
  });
}
