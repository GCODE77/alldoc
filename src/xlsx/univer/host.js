// Univer 를 만들고 붙이는 곳. 이 파일과 import 하는 모든 @univerjs/* 는 엑셀/CSV 를 처음 열 때만 내려받는 별도 청크다
// (loader.js 가 동적 import 한다). 홈과 다른 형식은 이 코드를 받지 않는다.
// 협업 서버, 원격 글꼴, CDN 은 쓰지 않는다. 네트워크 플러그인은 preset 이 등록하지만 요청을 보내는 쪽(수식 함수 등)이 없다.
import { CommandType, ICommandService, IUndoRedoService, IUniverInstanceService, LocaleType, merge, mergeLocales, Rectangle } from '@univerjs/core';
import { deserializeRangeWithSheet, FormulaDataModel, FormulaRefRangeService, IDefinedNamesService, IFunctionService, LexerTreeBuilder, ReorderRangeCommand, SetRangeValuesMutation, sequenceNodeType, serializeRangeToRefString, SheetInterceptorService, SheetsSelectionsService, UniverSheetsCorePreset } from '@univerjs/preset-sheets-core';
import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter';
import { UniverSheetsSortPreset } from '@univerjs/preset-sheets-sort';
import { iconGroup, iconMap, UniverSheetsConditionalFormattingPreset } from '@univerjs/preset-sheets-conditional-formatting';
import { DataValidatorRegistryService, UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation';
import { UniverSheetsFindReplacePreset } from '@univerjs/preset-sheets-find-replace';
import { RemoveNoteMutation, SheetsNoteModel, UniverSheetsNotePreset, UpdateNoteMutation } from '@univerjs/preset-sheets-note';
import { UniverSheetsDrawingPreset } from '@univerjs/preset-sheets-drawing';
import { TableManager, UniverSheetsTablePreset } from '@univerjs/preset-sheets-table';
import { UniverSheetsHyperLinkPreset } from '@univerjs/preset-sheets-hyper-link';
import '@univerjs/preset-sheets-core/lib/index.css';
import '@univerjs/preset-sheets-filter/lib/index.css';
import '@univerjs/preset-sheets-sort/lib/index.css';
import '@univerjs/preset-sheets-conditional-formatting/lib/index.css';
import '@univerjs/preset-sheets-data-validation/lib/index.css';
import '@univerjs/preset-sheets-find-replace/lib/index.css';
import '@univerjs/preset-sheets-note/lib/index.css';
import '@univerjs/preset-sheets-drawing/lib/index.css';
import '@univerjs/preset-sheets-table/lib/index.css';
import '@univerjs/preset-sheets-hyper-link/lib/index.css';
import { createUniver } from './createuniver.js';
import { attachCharts } from './charts.js';
import { followInsert } from './outline.js';
import { followSort } from './sortfix.js';
import { followRanges } from './renew.js';
import { followShrink } from './shrinkfix.js';
import { fixRangeFormula } from './refshift.js';
import { addTimeRule } from './timerule.js';
import { followClear, followCopy } from './follow.js';
import { t } from '../../common/i18n.js';
import { NO_STAR, QUARTERS } from './iconset.js';

iconMap['5Quarters'] = QUARTERS;
iconMap['3Stars'] = [...iconMap['3Stars'].slice(0, 2), NO_STAR];
// 54단계: 고르기 창의 그림도 같은 것으로. 묶음 제목은 Univer 0.25.1 이 옛 번역 이름을 쓰고 있어 바로잡는다
for (const g of iconGroup) {
  g.title = g.title.replace(/^sheet\.cf\./, 'sheets-conditional-formatting-ui.');
  for (const x of g.group) if (x.name === '5Quarters' || x.name === '3Stars') x.list = iconMap[x.name];
}

// 61단계: Univer 0.25.1 한국어 팩에 영어로 남아 있는 글
const KO_MISSING = {
  'sheets-ui': {
    statusbar: { sum: '합계', average: '평균', min: '최소값', max: '최대값', count: '숫자 셀 수', countA: '개수' },
    rightClick: { editProtectRange: '보호 범위 설정' },
  },
  'sheets-table-ui': {
    renamePlaceholder: '표 이름 입력',
    columnMenu: { 'insert-left': '왼쪽에 표 열 1개 넣기', 'insert-right': '오른쪽에 표 열 1개 넣기', delete: '표 열 지우기' },
  },
};

// 언어 팩은 쓰는 언어 것만 받는다(각 preset 이 19개 언어를 싣고 있지만 청크는 따로 나뉜다).
async function loadLocale(lang) {
  if (lang === 'ko') {
    const mods = await Promise.all([
      import('@univerjs/preset-sheets-core/locales/ko-KR'),
      import('@univerjs/preset-sheets-filter/locales/ko-KR'),
      import('@univerjs/preset-sheets-sort/locales/ko-KR'),
      import('@univerjs/preset-sheets-conditional-formatting/locales/ko-KR'),
      import('@univerjs/preset-sheets-data-validation/locales/ko-KR'),
      import('@univerjs/preset-sheets-find-replace/locales/ko-KR'),
      import('@univerjs/preset-sheets-note/locales/ko-KR'),
      import('@univerjs/preset-sheets-drawing/locales/ko-KR'),
      import('@univerjs/preset-sheets-table/locales/ko-KR'),
      import('@univerjs/preset-sheets-hyper-link/locales/ko-KR'),
    ]);
    return { type: LocaleType.KO_KR, data: merge({}, mergeLocales(...mods.map((m) => m.default)), KO_MISSING) };
  }
  const mods = await Promise.all([
    import('@univerjs/preset-sheets-core/locales/en-US'),
    import('@univerjs/preset-sheets-filter/locales/en-US'),
    import('@univerjs/preset-sheets-sort/locales/en-US'),
    import('@univerjs/preset-sheets-conditional-formatting/locales/en-US'),
    import('@univerjs/preset-sheets-data-validation/locales/en-US'),
    import('@univerjs/preset-sheets-find-replace/locales/en-US'),
    import('@univerjs/preset-sheets-note/locales/en-US'),
    import('@univerjs/preset-sheets-drawing/locales/en-US'),
    import('@univerjs/preset-sheets-table/locales/en-US'),
    import('@univerjs/preset-sheets-hyper-link/locales/en-US'),
  ]);
  return { type: LocaleType.EN_US, data: mergeLocales(...mods.map((m) => m.default)) };
}

// 문서 내용이 바뀌었는지: 상태를 바꾸는 "변형(mutation)"만 본다. 선택, 확대, 시트 전환, 스크롤은 operation 이라 들어오지 않는다.
// 수식 계산 알림(formula.*), 문서 편집기 내부(doc.*), 행 높이 자동 계산(열 때 저절로 일어남)은 편집이 아니다.
const NOT_EDIT = /^(formula\.|doc\.|ui\.|sheet\.mutation\.(set-worksheet-row-auto-height|set-worksheet-row-is-auto-height|mark-dirty|data-validation-formula-mark-dirty|empty|set-worksheet-permission-points|register-|unregister-|copy-worksheet-end))/;
export function isEditCommand(cmd) {
  if (!cmd || cmd.type !== CommandType.MUTATION) return false;
  if (cmd.options && cmd.options.fromFormula) return false; // 65단계: 열 때 비어 있던 수식 값을 채운 것
  return !NOT_EDIT.test(String(cmd.id || ''));
}

// 만들기: { univer, univerAPI, workbook, dispose } 를 돌려준다.
export async function createSheetHost({ container, lang, snapshot, mobile }) {
  fixRangeFormula(FormulaRefRangeService, { REF: sequenceNodeType.REFERENCE, read: deserializeRangeWithSheet, write: serializeRangeToRefString, merge: (l) => Rectangle.mergeRanges(l) });
  addTimeRule(DataValidatorRegistryService, () => t('시간'));
  const locale = await loadLocale(lang);
  const { univer, univerAPI } = createUniver({
    locale: locale.type,
    locales: { [locale.type]: locale.data },
    presets: [
      UniverSheetsCorePreset({
        container,
        ribbonType: mobile ? 'collapsed' : 'classic',
        formulaBar: true,
        footer: true,
        statusBarStatistic: true,
        disableAutoFocus: true,
        // OOXML 처럼 셀 > 행 > 열 순서로 서식을 정한다
        sheets: { isRowStylePrecedeColumnStyle: true },
      }),
      UniverSheetsFilterPreset(),
      UniverSheetsSortPreset(),
      UniverSheetsConditionalFormattingPreset(),
      UniverSheetsDataValidationPreset(),
      UniverSheetsFindReplacePreset(),
      UniverSheetsNotePreset(),
      UniverSheetsDrawingPreset(),
      UniverSheetsTablePreset(),
      UniverSheetsHyperLinkPreset(),
    ],
  });
  const workbook = univerAPI.createWorkbook(snapshot);
  const charts = attachCharts({ univer, univerAPI, workbook });
  const cs = univer.__getInjector().get(ICommandService);
  const renew = followRanges({ commands: cs, functions: univer.__getInjector().get(IFunctionService), names: () => workbook.getDefinedNames().map((n) => n.toBuilder().build()) });
  // 60단계: 행을 넣거나 지우면 Univer 는 표의 범위만 옮기고 걸러서 숨긴 줄 번호는 그대로 둔다. 번호도 함께 옮긴다.
  // 새로 넣은 빈 줄이 바로 숨지 않도록 다시 거르지는 않는다. 줄을 옮기거나 정렬했으면 다시 거른다
  const tm = univer.__getInjector().get(TableManager);
  const follow = cs.onCommandExecuted((cmd) => {
    const add = cmd.id === 'sheet.mutation.insert-row';
    const cut = cmd.id === 'sheet.mutation.remove-rows';
    if (!add && !cut && cmd.id !== 'sheet.mutation.move-rows' && cmd.id !== 'sheet.mutation.reorder-range') return;
    const { unitId, subUnitId, range } = cmd.params;
    for (const table of tm.getTablesBySubunitId(unitId, subUnitId)) {
      const tf = table.getTableFilters();
      const old = tf.getFilterOutRows();
      if (!old || !old.size) continue;
      if (add || cut) {
        const n = range.endRow - range.startRow + 1;
        tf._filterOutRows = new Set([...old].filter((r) => add || r < range.startRow || r > range.endRow).map((r) => (r < range.startRow ? r : add ? r + n : r - n)));
        tf.doFilter = () => tf._filterOutRows;
      }
      try { tm._tableFilterChanged$.next({ unitId, subUnitId, tableId: table.getId() }); } finally { delete tf.doFilter; }
    }
  });
  const inj = univer.__getInjector();
  const grouped = followInsert({ interceptor: inj.get(SheetInterceptorService), instances: inj.get(IUniverInstanceService), ROW: 'sheet.mutation.set-row-data', COL: 'sheet.mutation.set-col-data' });
  const sorted = followSort({ interceptor: inj.get(SheetInterceptorService), instances: inj.get(IUniverInstanceService), model: inj.get(FormulaDataModel), lexer: inj.get(LexerTreeBuilder), notes: inj.get(SheetsNoteModel), SET: SetRangeValuesMutation.id, REORDER: ReorderRangeCommand.id, NOTE: UpdateNoteMutation.id, UNNOTE: RemoveNoteMutation.id });
  const cleared = followClear({ interceptor: inj.get(SheetInterceptorService), instances: inj.get(IUniverInstanceService), selections: () => inj.get(SheetsSelectionsService).getCurrentSelections(), SET: SetRangeValuesMutation.id });
  const copied = followCopy({ interceptor: inj.get(SheetInterceptorService), instances: inj.get(IUniverInstanceService), commands: cs, names: inj.get(IDefinedNamesService) });
  const shrunk = followShrink({ interceptor: inj.get(SheetInterceptorService), instances: inj.get(IUniverInstanceService), model: inj.get(FormulaDataModel), lexer: inj.get(LexerTreeBuilder), names: inj.get(IDefinedNamesService), SET: SetRangeValuesMutation.id, REF: sequenceNodeType.REFERENCE, read: deserializeRangeWithSheet, write: serializeRangeToRefString });
  return {
    univer,
    univerAPI,
    workbook,
    charts,
    // 52단계: 조건부 서식 아이콘의 그림(data 주소). 인쇄와 PDF 에 쓴다
    cfIcon: (type, id) => (iconMap[type] || [])[Number(id)] || '',
    // 배열 수식이 지금 화면에서 채운 [행 수, 열 수]
    arrayOf: (sid, r, c) => { const g = (((inj.get(FormulaDataModel).getArrayFormulaRange() || {})[workbook.getId()] || {})[sid] || {})[r]; const x = g && g[c]; return x ? [x.endRow - x.startRow + 1, x.endColumn - x.startColumn + 1] : null; },
    clearUndo: () => univer.__getInjector().get(IUndoRedoService).clearUndoRedo(workbook.getId()),
    // 44단계: 여러 명령을 실행취소 한 번으로 묶는다. Univer 의 묶기는 되돌리는 목록을 실행한 순서대로 이어 붙여서
    // 행을 넣고 지운 것이 섞이면 어긋난다. 명령 하나를 마칠 때마다 step() 을 불러 구간을 적고, 끝에 구간 순서를 뒤집는다.
    async batch(fn) {
      const svc = univer.__getInjector().get(IUndoRedoService);
      const before = svc.pitchTopUndoElement();
      const d = svc.__tempBatchingUndoRedo(workbook.getId());
      const cuts = [0];
      const top = () => { const x = svc.pitchTopUndoElement(); return x && x !== before ? x : null; };
      const step = () => { const x = top(); if (x && x.undoMutations.length > cuts[cuts.length - 1]) cuts.push(x.undoMutations.length); };
      try { return await fn(step); } finally {
        step();
        d.dispose();
        const x = top();
        if (x) { const u = x.undoMutations; x.undoMutations = cuts.slice(1).map((end, i) => u.slice(cuts[i], end)).reverse().flat(); }
      }
    },
    dispose() {
      renew.dispose();
      follow.dispose();
      grouped.dispose(); sorted.dispose();
      shrunk.dispose(); cleared.dispose(); copied.dispose();
      charts.dispose();
      try { univerAPI.dispose(); } catch { /* 이미 정리됨 */ }
      try { univer.dispose(); } catch { /* 이미 정리됨 */ }
    },
  };
}
