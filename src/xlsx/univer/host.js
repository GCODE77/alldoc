// Univer 를 만들고 붙이는 곳. 이 파일과 import 하는 모든 @univerjs/* 는 엑셀/CSV 를 처음 열 때만 내려받는 별도 청크다
// (loader.js 가 동적 import 한다). 홈과 다른 형식은 이 코드를 받지 않는다.
// 협업 서버, 원격 글꼴, CDN 은 쓰지 않는다. 네트워크 플러그인은 preset 이 등록하지만 요청을 보내는 쪽(수식 함수 등)이 없다.
import { CommandType, LocaleType, mergeLocales } from '@univerjs/core';
import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core';
import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter';
import { UniverSheetsSortPreset } from '@univerjs/preset-sheets-sort';
import { UniverSheetsConditionalFormattingPreset } from '@univerjs/preset-sheets-conditional-formatting';
import { UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation';
import { UniverSheetsFindReplacePreset } from '@univerjs/preset-sheets-find-replace';
import { UniverSheetsNotePreset } from '@univerjs/preset-sheets-note';
import { UniverSheetsDrawingPreset } from '@univerjs/preset-sheets-drawing';
import { UniverSheetsTablePreset } from '@univerjs/preset-sheets-table';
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
    return { type: LocaleType.KO_KR, data: mergeLocales(...mods.map((m) => m.default)) };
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
const NOT_EDIT = /^(formula\.|doc\.|ui\.|sheet\.mutation\.(set-worksheet-row-auto-height|set-worksheet-row-is-auto-height|mark-dirty|empty|set-worksheet-permission-points|register-|unregister-|copy-worksheet-end))/;
export function isEditCommand(cmd) {
  if (!cmd || cmd.type !== CommandType.MUTATION) return false;
  return !NOT_EDIT.test(String(cmd.id || ''));
}

// 만들기: { univer, univerAPI, workbook, dispose } 를 돌려준다.
export async function createSheetHost({ container, lang, snapshot, mobile }) {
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
  return {
    univer,
    univerAPI,
    workbook,
    dispose() {
      try { univerAPI.dispose(); } catch { /* 이미 정리됨 */ }
      try { univer.dispose(); } catch { /* 이미 정리됨 */ }
    },
  };
}
