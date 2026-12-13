// 34A단계: 구형 엑셀(.xls, BIFF) -> xlsx 바이트. SheetJS 로 값·수식·시트 이름을 읽어 xlsx 로 다시 쓴 뒤 기존 엑셀 편집기(Univer)로 연다.
import { t } from '../common/i18n.js';
import { renameExt, addNotice, asConverted } from '../common/convertopen.js';

export const MAX_XLS_BYTES = 50 * 1024 * 1024;

export async function xlsToXlsx(bytes) {
  if (bytes.length > MAX_XLS_BYTES) throw Object.assign(new Error('too large'), { userMessage: t('구형 엑셀 파일이 너무 커서 열 수 없습니다.') });
  const X = await import('../common/sheetjs.js');
  let wb;
  try {
    wb = X.read(bytes, { type: 'array', cellFormula: true, cellDates: false, cellStyles: false, WTF: false });
  } catch (e) {
    throw Object.assign(new Error('xls read failed: ' + ((e && e.message) || e)), { userMessage: t('구형 엑셀(.xls) 파일을 읽지 못했습니다. 파일이 손상되었거나 암호가 걸려 있을 수 있습니다.') });
  }
  if (!wb || !wb.SheetNames || !wb.SheetNames.length) throw Object.assign(new Error('no sheets'), { userMessage: t('엑셀 파일에 시트가 없습니다.') });
  const out = X.write(wb, { type: 'array', bookType: 'xlsx', compression: true });
  return { bytes: new Uint8Array(out), sheetNames: wb.SheetNames.slice() };
}

export async function mountXls(container, ctx) {
  const { bytes } = await xlsToXlsx(ctx.bytes);
  const saveName = renameExt(ctx.name, 'xlsx');
  addNotice(container, t('구형 엑셀(.xls)을 xlsx 로 바꿔 열었습니다. 값, 수식, 시트 이름만 옮기며 서식, 차트, 매크로는 옮기지 않습니다. 저장하면 .xlsx 파일로 저장됩니다.'), 'xls-note');
  const viewer = await (await import('./sheetview.js')).mountXlsx(container, { ...ctx, name: saveName, bytes });
  return asConverted(viewer, { saveName, saveType: 'xlsx', warn: t('이 문서는 구형 엑셀(.xls)에서 바꾼 것이라 {name} (xlsx 형식)으로 저장됩니다. 원본 .xls 파일은 바뀌지 않습니다. 계속할까요?', { name: saveName }) });
}
