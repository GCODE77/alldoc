// 엑셀·CSV·TSV 편집기(25단계). 화면은 Univer(Apache-2.0)가 그리고, 이 파일은 우리 뷰어 계약(저장, 변경 표시,
// 내보내기용 시트 읽기, 보기 위치)에 맞춰 준다. Univer 는 처음 열 때만 내려받는 별도 청크(univer/host.js)다.
// 읽기/저장 변환은 univer/convert.js(xlsx), univer/csv.js(csv, tsv). 변환하지 못하는 것은 저장 전에 알려 준다.
import ExcelJS from 'exceljs';
import { t, getLang } from '../common/i18n.js';
import { formatSize } from '../common/fileio.js';
import { askConfirm, showToast } from '../common/ui.js';
import { sanitizeView } from '../common/autosave.js';
import { livePrint, readKeep } from './univer/keep.js';
import { foldPlan, isShut, pickGroup, regroup, sideOf } from './univer/outline.js';
import { excelToSnapshot, parseThemeColors, snapshotToXlsxBytes, sheetToRows, safeUrl, stripFnPrefix, MAX_CELLS } from './univer/convert.js';
import { drawChart } from './chart/chartdraw.js';
import { drawShape } from './chart/shapedraw.js';
import { askShape, firstText, setShapeKind, setShapeText, styleShapeText, textOfLook } from './chart/shapetext.js';
import { buildPrintSheet, buildSheetPages, imageNode, pageRows, printPlan } from './printsheet.js';
import { fromShapeDrawing, isLine, lookOf, newShape, paintShape, readShapes, shapeDrawing } from './chart/shapes.js';
import { dropFalseFlags, readBaseFont } from './univer/colwidth.js';
import { csvToSnapshot, snapshotToCsvBytes, MAX_CSV_CELLS } from './univer/csv.js';
import { scanLossy } from './univer/lossy.js';
import { readNames } from './univer/names.js';
import { applyLinks, splitLinks } from './univer/links.js';
import { readValidations } from './univer/validations.js';
import { filtersToSnapshot, planTables, readFilters, readTables, showKept, tablesToSnapshot } from './univer/tables.js';
import { addCharts, blockOf, blockText, editSpec, readCharts, readData, specFromBlock, MAX_SERIES } from './chart/chartxml.js';
import { chartPlace, freePlace, onScreen, placeOf } from './chart/place.js';
import { fromDrawing, picXml, readImages, toDrawing } from './chart/images.js';
import { askChart } from './chart/chartdialog.js';
import { readCells, fromRef, toCellData, newRow, shiftFormula } from '../ai/celledit.js';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

// 잃게 되는 요소 코드 -> 사람이 읽는 문구
export function lossLabel(code, n) {
  switch (code) {
    case 'charts': return t('차트 {n}개', { n });
    case 'images': return t('그림 {n}개', { n });
    case 'shapes': return t('도형·글상자 {n}개', { n });
    case 'cellLinks': return t('아주 넓은 범위에 걸린 링크의 일부');
    case 'links': return t('그림·도형의 링크 {n}개', { n });
    case 'pivots': return t('피벗 테이블 {n}개', { n });
    case 'slicers': return t('슬라이서/타임라인');
    case 'macros': return t('매크로(VBA)');
    case 'externalLinks': return t('다른 통합문서 연결 {n}개', { n });
    case 'threadedComments': return t('스레드 댓글(일반 메모로 남습니다)');
    case 'formControls': return t('양식 컨트롤');
    case 'embedded': return t('포함된 개체(OLE)');
    case 'cellImages': return t('셀 안 그림');
    case 'sparklines': return t('스파크라인 {n}개', { n });
    case 'protection': return t('시트/통합문서 보호');
    case 'tables': return t('표 개체(셀 내용은 유지, 표 서식과 필터 단추는 사라짐)');
    case 'filterRules': return t('필터 조건 {n}개(숨은 줄은 숨은 채로 남습니다)', { n });
    case 'richText': return t('셀 안 일부 글자 서식');
    case 'arrayFormula': return t('배열 수식(동적 배열 수식으로 바뀜)');
    case 'outline': return t('행/열 묶기(윤곽)');
    case 'conditionalFormat': return t('일부 조건부 서식');
    case 'dataValidation': return t('일부 데이터 유효성 검사');
    case 'splitView': return t('창 나누기');
    case 'date1904': return t('1904 날짜 체계(1900 체계로 바뀜)');
    default: return code;
  }
}
// 코드 목록 합치기(같은 코드는 한 번, 개수는 큰 값)
export function mergeLoss(...lists) {
  const m = new Map();
  for (const list of lists) for (const x of list || []) {
    const it = typeof x === 'string' ? { code: x, n: 0 } : x;
    const prev = m.get(it.code);
    if (!prev || it.n > prev.n) m.set(it.code, it);
  }
  return [...m.values()];
}

export function isDatePattern(p) {
  if (!p) return false;
  const stripped = String(p).replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '');
  return /[ymdhs]/i.test(stripped);
}

// 뷰어 높이: 문서 영역의 남는 공간을 모두 쓴다(창 크기, 알림줄이 바뀌면 다시 잰다)
function makeFit(root, host) {
  return () => {
    const top = root.getBoundingClientRect().top;
    const h = Math.max(320, Math.floor(window.innerHeight - top - 6));
    root.style.height = h + 'px';
    const noteH = Array.from(root.children).filter((x) => x !== host).reduce((a, x) => a + x.offsetHeight + 6, 0);
    host.style.height = Math.max(260, h - noteH) + 'px';
  };
}

export async function mountSheets(container, { name, bytes, setSaveEnabled, startedAt, ribbonChanged }, kind = 'xlsx') {
  const isCsv = kind === 'csv' || kind === 'tsv';
  let snapshot;
  let lossy = [];
  const keptFilters = {}; // 58단계: 색, 날짜, 순위로 거른 조건(XML 그대로)
  let theme = null; // 원본의 테마 XML
  let keep = null; // 65단계: 화면에 없는 설정(보호, 묶기, 페이지 나누기, 인쇄 영역)
  const hiddenItems = []; // 원본에서 숨겨 둔 그림과 도형. 화면에는 띄우지 않고 저장 때 돌려놓는다
  let csvMeta = null;
  if (isCsv) {
    try {
      const r = csvToSnapshot(bytes, { name, ext: kind, sheetName: name.replace(/\.[^.]+$/, '').slice(0, 31) || 'Sheet1' });
      snapshot = r.snapshot;
      csvMeta = r.meta;
    } catch (e) {
      const err = new Error('csv read failed: ' + ((e && e.message) || e));
      err.userMessage = e && e.code === 'too_many_cells' ? t('셀이 너무 많아 열지 못했습니다(최대 {max}칸).', { max: MAX_CSV_CELLS.toLocaleString() }) : t('파일을 읽지 못했습니다. 파일이 손상되었거나 지원하지 않는 형식일 수 있습니다.');
      throw err;
    }
  } else {
    const ex = new ExcelJS.Workbook();
    let clean = bytes; let apart = null;
    try {
      clean = await dropFalseFlags(bytes).catch(() => bytes);
      apart = await splitLinks(clean, safeUrl).catch(() => null); // 68단계: 숫자, 수식 칸의 링크는 따로 읽는다
      await ex.xlsx.load(apart ? apart.bytes : clean);
    } catch (e) {
      const err = new Error('xlsx 읽기 실패: ' + ((e && e.message) || e));
      err.userMessage = t('엑셀 파일을 읽지 못했습니다. 파일이 손상되었거나 지원하지 않는 형식일 수 있습니다.');
      throw err;
    }
    if (!ex.worksheets.length) {
      const err = new Error('시트 없음');
      err.userMessage = t('엑셀 파일에 시트가 없습니다.');
      throw err;
    }
    let conv;
    keep = await readKeep(bytes).catch(() => null);
    try {
      conv = excelToSnapshot(ex, { name, font: await readBaseFont(bytes).catch(() => null), dv: await readValidations(bytes).catch(() => null), keep });
    } catch (e) {
      const err = new Error('convert failed: ' + ((e && e.message) || e));
      err.userMessage = e && e.code === 'too_many_cells' ? t('셀이 너무 많아 열지 못했습니다(최대 {max}칸).', { max: MAX_CELLS.toLocaleString() }) : t('엑셀 파일을 읽지 못했습니다. 파일이 손상되었거나 지원하지 않는 형식일 수 있습니다.');
      throw err;
    }
    snapshot = conv.snapshot;
    if (apart) applyLinks(snapshot, apart.links);
    lossy = mergeLoss(await scanLossy(clean).catch(() => []), conv.lost).filter((x) => x.code !== 'protection' || !keep);
    if (apart && apart.cut) lossy.push({ code: 'cellLinks', n: 0 });
    // 45단계: 읽을 수 있는 차트는 시트 위에 띄우고 저장 때 다시 넣는다. 못 읽은 것만 사라지는 내용으로 알린다
    const sidOf = (nm) => { const s = Object.values(snapshot.sheets).find((x) => x.name.toLowerCase() === nm.toLowerCase()); return s && s.id; };
    const found = lossy.some((x) => x.code === 'charts') ? await readCharts(clean, sidOf).catch(() => []) : [];
    // 47단계: 그림도 시트 위에 띄우고 저장 때 다시 넣는다
    const pics = lossy.some((x) => x.code === 'images') ? await readImages(clean, sidOf).catch(() => null) : null;
    if (pics) lossy = lossy.map((x) => (x.code === 'images' ? { ...x, n: pics.lost } : x)).filter((x) => x.code !== 'images' || x.n > 0);
    // 49단계: 도형과 글상자
    theme = (ex._themes && (ex._themes.theme1 || Object.values(ex._themes)[0])) || null;
    if (typeof theme !== 'string' || /\br:\w+=/.test(theme)) theme = null;
    // 56단계: 표
    const tb = lossy.some((x) => x.code === 'tables') ? await readTables(bytes).catch(() => null) : null;
    const { numfmt } = await import('@univerjs/core');
    const shown = (pattern, v, locale) => { try { return numfmt.format(pattern, v, { locale, throws: false }); } catch { return String(v); } };
    if (tb) {
      tablesToSnapshot(snapshot, tb.tables, sidOf, parseThemeColors(theme), shown);
      lossy = lossy.map((x) => (x.code === 'tables' ? { ...x, n: tb.lost } : x)).filter((x) => x.code !== 'tables' || x.n > 0);
    }
    if (snapshot.resources.some((r) => r.name === 'SHEET_FILTER_PLUGIN')) {
      const ft = await readFilters(clean).catch(() => null);
      if (ft) filtersToSnapshot(snapshot, ft.found, sidOf);
      if (ft && ft.kept.size) {
        const refs = JSON.parse(snapshot.resources.find((r) => r.name === 'SHEET_FILTER_PLUGIN').data);
        for (const [sheet, cols] of ft.kept) { const f = refs[sidOf(sheet)]; if (f && f.ref) keptFilters[sidOf(sheet)] = { cols, from: f.ref.startColumn, to: f.ref.endColumn, view: showKept(snapshot, sidOf(sheet), cols, shown) }; }
      }
      if (ft && ft.lost) lossy = [...lossy, { code: 'filterRules', n: ft.lost }];
    }
    if (tb && tb.rules) lossy = [...lossy.filter((x) => x.code !== 'filterRules'), { code: 'filterRules', n: tb.rules + (lossy.find((x) => x.code === 'filterRules') || { n: 0 }).n }];
    const drawn = lossy.some((x) => x.code === 'shapes') ? await readShapes(clean, sidOf, theme).catch(() => null) : null;
    if (drawn) lossy = lossy.map((x) => (x.code === 'shapes' ? { ...x, n: x.n - drawn.shapes.length } : x)).filter((x) => x.code !== 'shapes' || x.n > 0);
    const badLinks = (pics ? pics.lostLinks : 0) + (drawn ? drawn.lostLinks : 0);
    if (badLinks) lossy.push({ code: 'links', n: badLinks });
    if (found.length || (pics && pics.images.length) || (drawn && drawn.shapes.length)) {
      const data = {};
      // 55단계: 쓰는 칸보다 먼 곳에 놓인 것도 제자리를 지키게 넉넉한 시트에서 재고, 아래에서 시트를 그만큼 늘린다
      const roomy = (sid) => ({ ...snapshot.sheets[sid], rowCount: 1048576, columnCount: 16384 });
      (pics ? pics.images : []).forEach((im, i) => {
        const sid = sidOf(im.sheet);
        const id = 'image' + (i + 1);
        if (im.hidden) { hiddenItems.push({ sid, im: { ...fromDrawing(roomy(sid), toDrawing(roomy(sid), im)), hidden: true } }); return; }
        const d = (data[sid] = data[sid] || { data: {}, order: [] });
        d.data[id] = { unitId: snapshot.id, subUnitId: sid, drawingId: id, ...toDrawing(roomy(sid), im) };
        d.order.push(id);
      });
      found.forEach((c, i) => {
        const sid = sidOf(c.sheet);
        const id = 'chart' + (i + 1);
        const d = (data[sid] = data[sid] || { data: {}, order: [] });
        d.data[id] = { unitId: snapshot.id, subUnitId: sid, drawingId: id, drawingType: 8, componentKey: 'AllDocChart', allowTransform: true, data: { spec: c.spec }, ...chartPlace(roomy(sid), c) };
        d.order.push(id);
      });
      (drawn ? drawn.shapes : []).forEach((s, i) => {
        const sid = sidOf(s.sheet);
        const id = 'shape' + (i + 1);
        if (s.hidden) { hiddenItems.push({ sid, shape: shapeDrawing(roomy(sid), s) }); return; }
        const d = (data[sid] = data[sid] || { data: {}, order: [] });
        d.data[id] = { unitId: snapshot.id, subUnitId: sid, drawingId: id, drawingType: 8, componentKey: 'AllDocShape', allowTransform: true, ...shapeDrawing(roomy(sid), s) };
        d.order.push(id);
      });
      for (const [sid, d] of Object.entries(data)) for (const x of Object.values(d.data)) {
        const sh = snapshot.sheets[sid];
        const { to } = x.sheetTransform;
        sh.rowCount = Math.max(sh.rowCount || 0, Math.min(100_000, to.row + 3));
        sh.columnCount = Math.max(sh.columnCount || 0, Math.min(16384, to.column + 3));
      }
      snapshot.resources.push({ name: 'SHEET_DRAWING_PLUGIN', data: JSON.stringify(data) });
      lossy = lossy.map((x) => (x.code === 'charts' ? { ...x, n: x.n - found.length } : x)).filter((x) => x.code !== 'charts' || x.n > 0);
    }
  }
  // 55단계: 값, 수식, 여러 범위, 시트 한정 이름까지 파일에서 직접 읽는다
  const definedNames = isCsv ? [] : await readNames(bytes).catch(() => ((snapshot.custom && snapshot.custom.xlNames) || []).map((n) => ({ ...n, sheet: '' })));
  if (keep) definedNames.push(...keep.prints); // 65단계: 인쇄 영역과 인쇄 제목도 숨긴 이름으로 두어 행·열을 따라가게 한다
  const keptNames = [];

  // 화면 뼈대
  const root = el('div', { class: 'sv-root', id: 'sv-root' });
  const nSheets = Object.keys(snapshot.sheets).length;
  const info = el('div', { class: 'fileinfo', id: 'sv-info' });
  info.textContent = isCsv
    ? name + ' | ' + t('{n}행 | {size}', { n: csvMeta.rows, size: formatSize(bytes.length) }) + (csvMeta.note ? ' | ' + csvMeta.note : '')
    : name + ' | ' + t('시트 {n}개 | {size}', { n: nSheets, size: formatSize(bytes.length) });
  const notices = [];
  if (isCsv) notices.push(t('CSV/TSV 는 값만 저장됩니다. 서식, 수식(계산된 값만 저장), 여러 시트는 저장되지 않습니다.'));
  const lossText = lossy.length ? lossy.map((x) => lossLabel(x.code, x.n)).join(', ') : '';
  if (lossText) notices.push(t('저장하면 사라지는 내용이 있습니다: {list}. 원본 파일은 바뀌지 않고 수정본은 새 이름으로 저장됩니다.', { list: lossText }));
  const noteEls = notices.map((m, i) => el('div', { class: 'notice', id: 'sv-notice' + (i ? i : '') }, m));
  const host = el('div', { class: 'sv-host', id: 'sv-host' });
  root.append(info, ...noteEls, host);
  container.appendChild(root);
  const fit = makeFit(root, host);
  fit();

  // Univer 는 이 시점에 처음 내려받는다
  let hostApi;
  try {
    const mod = await import('./univer/host.js');
    hostApi = await mod.createSheetHost({ container: host, lang: getLang(), snapshot, mobile: window.innerWidth < 700 });
    hostApi.isEditCommand = mod.isEditCommand;
  } catch (e) {
    root.remove();
    const err = new Error('univer failed: ' + ((e && e.message) || e));
    err.userMessage = t('표 편집기를 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.');
    throw err;
  }
  const { univerAPI, workbook } = hostApi;
  // 이름 정의는 Univer 명령으로 넣는다(문서 형식이 명령 쪽 소유라서). 넣은 뒤 실행취소 기록은 비운다.
  for (const dn of definedNames) {
    const sid = dn.sheet ? (Object.values(snapshot.sheets).find((x) => x.name === dn.sheet) || {}).id : null;
    if (dn.sheet && !sid) continue;
    const plain = /^(?:'(?:[^']|'')*'|[^'!,()]+)!\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?$/i.test(dn.ref);
    let done = false;
    try {
      let b = workbook.newDefinedNameBuilder().setName(dn.name);
      b = plain ? b.setRef(dn.ref) : b.setFormula(stripFnPrefix(dn.ref));
      b = sid ? b.setScopeToWorksheet(workbook.getSheetBySheetId(sid)) : b.setScopeToWorkbook();
      if (dn.hidden) b.setHidden(true);
      workbook.insertDefinedNameBuilder(b.build());
      done = workbook.getDefinedNames().some((x) => x.getName() === dn.name && (x.getLocalSheetId() === sid || (!sid && !snapshot.sheets[x.getLocalSheetId()])));
    } catch { /* 아래에서 따로 둔다 */ }
    if (!done) keptNames.push({ name: dn.name, ref: dn.ref, hidden: dn.hidden, sid });
  }
  let loaded = false;
  const sub = univerAPI.addEvent(univerAPI.Event.CommandExecuted, (ev) => {
    if (!loaded) return;
    const cmd = ev && (ev.command || ev);
    if (hostApi.isEditCommand(cmd)) {
      if (setSaveEnabled) setSaveEnabled(true);
      if (ribbonChanged) ribbonChanged();
    }
  });
  // 56단계: Univer 0.25.1 은 문서를 열 때 표의 모양을 기본 모양으로 바꾼다. 원래 모양을 다시 입힌다
  for (const r of snapshot.resources || []) {
    if (r.name !== 'SHEET_TABLE_PLUGIN') continue;
    for (const s of Object.values(JSON.parse(r.data))) for (const x of s.tables) univerAPI.syncExecuteCommand('sheet.mutation.set-sheet-table', { unitId: workbook.getId(), tableId: x.id, config: { theme: x.options.tableStyleId } });
  }
  hostApi.clearUndo();
  loaded = true;
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));
  let warned = ''; // 이미 알리고 동의받은 내용. 그 뒤 새로 빠지는 것이 생기면 다시 묻는다

  const onResize = () => fit();
  window.addEventListener('resize', onResize);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fit()) : null;
  if (ro) ro.observe(document.documentElement);

  const activeSheetId = () => workbook.getActiveSheet().getSheetId();
  function sheetIndex() {
    const sheets = workbook.getSheets();
    const id = activeSheetId();
    return Math.max(0, sheets.findIndex((s) => s.getSheetId() === id));
  }

  const formulaOf = (sid, r, c) => {
    try {
      const sh = workbook.getSheetBySheetId(sid);
      const f = sh && sh.getRange(r, c).getFormula();
      return f || null;
    } catch { return null; }
  };

  const shownValue = (sid, r, c) => { try { return workbook.getSheetBySheetId(sid).getRange(r, c).getValue(); } catch { return null; } };
  // 저장 전 경고(한 번만 묻는다): 잃는 내용, CSV 의 서식·수식·여러 시트
  async function confirmSave() {
    let items = lossy.map((x) => lossLabel(x.code, x.n));
    if (isCsv) {
      const snap = workbook.save();
      const ids = snap.sheetOrder || Object.keys(snap.sheets);
      let formulas = 0;
      let styled = 0;
      for (const sid of ids) {
        for (const rc of Object.values((snap.sheets[sid] || {}).cellData || {})) {
          for (const c of Object.values(rc || {})) {
            if (c && c.f) formulas++;
            if (c && c.s && typeof c.s === 'object' ? Object.keys(c.s).some((k) => k !== 'n') : (c && typeof c.s === 'string')) styled++;
          }
        }
      }
      if (ids.length > 1) items.push(t('둘째 시트부터는 저장되지 않음(첫 시트만 저장)'));
      if (formulas) items.push(t('수식 {n}개는 계산된 값으로 저장', { n: formulas }));
      if (styled) items.push(t('서식은 저장되지 않음'));
    } else {
      // 편집하다 넣은 그림 가운데 xlsx 에 담지 못하는 것(웹 그림 형식, 칸 안 그림)
      const now = workbook.save();
      const { sheets } = now;
      // 57단계: 앱에서 걸거나 고쳐서 저장에 담지 못하게 된 표와 필터 조건
      const plan = planTables(now, undefined, keptFilters);
      if (plan.dropped) items.push(t('병합된 칸이 있거나 겹친 표 {n}개(일반 칸으로 저장)', { n: plan.dropped }));
      if (plan.rules) items.push(t('엑셀에 담을 수 없는 필터 조건 {n}개(숨은 줄은 숨은 채로 남습니다)', { n: plan.rules }));
      let n = hostApi.charts.images().filter((x) => sheets[x.sid] && !fromDrawing(sheets[x.sid], x.drawing)).length;
      for (const sh of Object.values(sheets)) for (const row of Object.values(sh.cellData || {})) for (const c of Object.values(row || {})) if (c && c.p && c.p.drawingsOrder) n += c.p.drawingsOrder.length;
      // 53단계: 엑셀에 없는 얼굴 모양 아이콘
      const { resources = [] } = workbook.save();
      if (/"_5Felling"/.test((resources.find((r) => r.name === 'SHEET_CONDITIONAL_FORMATTING_PLUGIN') || {}).data || '')) items.push(t('얼굴 모양 아이콘(엑셀에 없어 화살표로 바뀜)'));
      if (n) { const was = lossy.find((x) => x.code === 'images'); items = items.filter((x) => !was || x !== lossLabel('images', was.n)).concat(lossLabel('images', n + (was ? was.n : 0))); }
    }
    const key = items.join('\n');
    if (!items.length || key === warned) return true;
    const ok = await askConfirm(t('저장하면 다음 내용은 파일에 남지 않습니다: {list}.', { list: items.join(', ') }) + ' ' + t('원본 파일은 바뀌지 않고 수정본은 새 이름으로 저장됩니다. 계속할까요?'), { okLabel: t('저장'), cancelLabel: t('취소'), title: t('저장하면 사라지는 내용이 있습니다') });
    if (ok) warned = key;
    return ok;
  }

  // 45단계 차트 넣기. 오류면 그 코드('empty' 등), 되면 ''
  const reader = (sh) => (r, c) => { const x = ((sh.cellData || {})[r] || {})[c]; return x ? (x.v == null && (x.f || x.si) ? 0 : x.t === 1 || x.t === 3 ? String(x.v ?? '') : x.v) : null; };
  async function insertChart(sid, type, title, block) {
    const sh = workbook.save().sheets[sid];
    const { spec, error } = specFromBlock(type, title, sid, block, reader(sh));
    if (error) return error;
    const others = hostApi.charts.list().filter((x) => x.sid === sid).map((x) => x.drawing);
    return (await hostApi.charts.insert(sid, spec, onScreen(sh, freePlace(sh, others)))) ? '' : 'empty';
  }
  // 46단계: 골라 둔(또는 두 번 누른) 차트 고치기. 실행취소 한 번으로 돌아간다
  async function editChart(it) {
    const { spec } = it.drawing.data;
    const snap = workbook.save();
    const atOf = (sid) => reader(snap.sheets[sid] || {});
    const b = blockOf(spec, atOf);
    const was = b ? blockText(b.block) : '';
    const a = await askChart(was, { type: spec.type, title: spec.title, own: !!spec.raw });
    if (!a) return;
    const same = !a.block || blockText(a.block) === was;
    if (same && a.type === spec.type && a.title === spec.title) return;
    const now = hostApi.charts.list().find((x) => x.id === it.id);
    if (!now) return;
    const r = editSpec(now.drawing.data.spec, { type: a.type, title: a.title, block: same ? null : a.block, sid: b ? b.sid : it.sid }, atOf);
    if (r.error) { chartError(r.error); return; }
    await hostApi.batch((step) => hostApi.charts.replace(now, r.spec, step));
  }
  async function chartMenu() {
    const cur = hostApi.charts.focused();
    if (cur) { await editChart(cur); return; }
    const g = workbook.getActiveRange();
    const sid = activeSheetId();
    let b = g ? { r0: g.getRow(), r1: g.getRow() + g.getHeight() - 1, c0: g.getColumn(), c1: g.getColumn() + g.getWidth() - 1 } : null;
    // 한 칸만 골랐으면 내용이 있는 곳 전체를 제안한다
    if (!b || (b.r0 === b.r1 && b.c0 === b.c1)) {
      const at = [...readAi(sid).cells].filter(([, x]) => x.text).map(([k]) => fromRef(k));
      b = at.length ? { r0: Math.min(...at.map((x) => x.r)), r1: Math.max(...at.map((x) => x.r)), c0: Math.min(...at.map((x) => x.c)), c1: Math.max(...at.map((x) => x.c)) } : null;
    }
    const a = await askChart(b ? blockText(b) : '');
    if (!a) return;
    const e = await insertChart(sid, a.type, a.title, a.block);
    if (e) chartError(e);
  }
  function chartError(e) {
    showToast(e === 'series' ? t('숫자 열은 {n}개까지 차트로 만들 수 있습니다. 범위를 줄여 주세요.', { n: MAX_SERIES })
      : e === 'slices' ? t('원 차트의 항목은 {n}개까지입니다. 막대 차트를 써 보세요.', { n: MAX_SERIES })
        : e === 'size' ? t('범위가 너무 큽니다. 2,000행 아래로 줄여 주세요.') : t('고른 범위에 숫자가 없어 차트를 만들지 못했습니다.'), { kind: 'error' });
  }
  // 50단계: 도형을 두 번 누르면 글을, 52단계: 색과 선도 고친다
  async function editShape(id) {
    const find = () => hostApi.charts.shapes().find((x) => x.drawing.drawingId === id);
    const it = find();
    if (!it || document.getElementById('shape-dialog')) return;
    const { look, xml: src } = it.drawing.data.shape;
    const was = isLine(src) ? null : textOfLook(look);
    const a = await askShape({ text: was, fill: look.fill, line: look.line, width: look.lineW * 0.75, geom: isLine(src) ? (look.tail || look.head ? 'arrow' : 'line') : look.geom, ...firstText(look) });
    const now = find();
    if (!a || !now) return;
    const { shape } = now.drawing.data;
    // 선 색이 없던 도형에 굵기만 주면 테마 색이 살아날 수 있어 색을 정했을 때만 함께 적는다
    let xml = setShapeKind(paintShape(shape.xml, { fill: a.fill, line: a.line, width: a.width }), a.kind);
    if (a.text != null && a.text !== was) xml = setShapeText(xml, a.text) || xml;
    xml = styleShapeText(xml, a);
    if (xml === shape.xml) return;
    await hostApi.batch((step) => hostApi.charts.replaceShape(now, { ...shape, xml, look: lookOf(xml, theme) }, step));
  }
  async function shapeMenu() {
    const cur = hostApi.charts.focusedShape();
    if (cur) { await editShape(cur.drawing.drawingId); return; }
    const a = await askShape();
    if (!a) return;
    const sid = activeSheetId();
    const g = workbook.getActiveRange();
    let xml = newShape(a.kind, a);
    if (a.text) xml = setShapeText(xml, a.text) || xml;
    xml = styleShapeText(xml, a);
    const sh = workbook.save().sheets[sid];
    const rest = shapeDrawing(sh, { from: { column: g ? g.getColumn() : 0, columnOffset: 0, row: g ? g.getRow() : 0, rowOffset: 0 }, size: isLine(xml) ? [160, 0] : /Arrow$/.test(a.kind) && /^(up|down)/.test(a.kind) ? [80, 120] : [160, 80], data: { xml, look: lookOf(xml, theme), rot: 0, editAs: 'twoCell' } });
    await hostApi.charts.insertShape(sid, onScreen(sh, rest));
  }
  if (!isCsv) {
    hostApi.charts.onShape.fn = editShape;
    hostApi.charts.onEdit.fn = (id) => { const it = hostApi.charts.list().find((x) => x.id === id); if (it && !document.getElementById('chart-dialog')) editChart(it); };
    const menu = (id, path, title = t('차트 넣기'), icon = 'AllDocChartIcon', run = chartMenu) => { try { univerAPI.createMenu({ id, title, tooltip: title, icon, action: () => { run(); } }).appendTo(path); } catch (e) { console.warn('chart menu', e); } };
    menu('alldoc.insert-chart', 'ribbon.insert.media');
    menu('alldoc.insert-chart-menu', ['contextMenu.mainArea', 'contextMenu.others']);
    menu('alldoc.insert-shape', 'ribbon.insert.media', t('도형 넣기'), 'AllDocShapeIcon', shapeMenu);
    menu('alldoc.insert-shape-menu', ['contextMenu.mainArea', 'contextMenu.others'], t('도형 넣기'), 'AllDocShapeIcon', shapeMenu);
  }

  // 66·67단계: 묶은 행·열. mode: 'fold'(고른 칸의 묶음을, 근처에 없으면 시트의 묶음 전체를 접거나 편다) | 'group' | 'ungroup'
  async function outlineMenu(mode) {
    const sid = activeSheetId();
    const fs = workbook.getSheetBySheetId(sid);
    const sh = workbook.save().sheets[sid];
    const g = workbook.getActiveRange();
    const rows = sideOf(sh, true, (i) => fs.getSheet().getRowFiltered(i)); const cols = sideOf(sh, false);
    if (mode !== 'group' && !rows.groups.length && !cols.groups.length) { showToast(t('이 시트에는 묶은 행이나 열이 없습니다.')); return; }
    const pick = (s, a, n) => (g ? pickGroup(s.groups, a, a + n - 1) : null);
    const wholeCols = g && g.getHeight() >= sh.rowCount;
    const r = !wholeCols && pick(rows, g && g.getRow(), g && g.getHeight());
    const c = !r && pick(cols, g && g.getColumn(), g && g.getWidth());
    const jobs = []; // [쪽, 할 일]
    if (mode === 'fold') {
      const todo = r ? [[rows, [r]]] : c ? [[cols, [c]]] : [[rows, rows.groups], [cols, cols.groups]].filter((x) => x[1].length);
      const shut = todo.some(([s, list]) => list.some((x) => !isShut(x, s.hidden, s.filtered)));
      for (const [s, list] of todo) jobs.push([s, foldPlan(s.groups, list, shut, s)]); // 전체를 펼 때는 안쪽 묶음까지 모두 편다
    } else {
      if (!g) return;
      const s = wholeCols || (mode === 'ungroup' && !r && c) ? cols : rows;
      let [from, to] = s.isRow ? [g.getRow(), g.getRow() + g.getHeight() - 1] : [g.getColumn(), g.getColumn() + g.getWidth() - 1];
      if (from === 0 && to >= (s.isRow ? sh.rowCount : sh.columnCount) - 1) { showToast(t('묶을 행이나 열을 골라 주세요.')); return; }
      const own = s.isRow ? r : c;
      if (mode === 'ungroup' && own && from === to) { from = own.start; to = own.end; } // 한 칸만 골랐으면 그 묶음 전체
      const plan = regroup(s, from, to, mode === 'group');
      if (plan.error) { showToast(plan.error === 'max' ? t('더는 겹쳐 묶을 수 없습니다(최대 7단계).') : t('고른 자리에 묶음이 없습니다.')); return; }
      jobs.push([s, plan]);
    }
    await hostApi.batch(async (step) => {
      const ids = { unitId: workbook.getId(), subUnitId: sid };
      for (const [s, plan] of jobs) {
        const data = {};
        for (const i of new Set([...plan.marks.keys(), ...(plan.lv || new Map()).keys()])) {
          if (i < 0 || i >= (s.isRow ? sh.rowCount : sh.columnCount)) continue;
          const old = (s.map[i] || {}).custom || {}; const { shut: was, lv: n = 0, ...xl } = old.xl || {};
          const shut = plan.marks.has(i) ? plan.marks.get(i) : !!was; const lv = plan.lv && plan.lv.has(i) ? plan.lv.get(i) : n;
          if (!!was !== shut || lv !== n) data[i] = { custom: { ...old, xl: { ...xl, ...(lv ? { lv } : {}), ...(shut ? { shut: 1 } : {}) } } };
        }
        if (Object.keys(data).length) { await univerAPI.executeCommand(s.isRow ? 'sheet.command.set-row-data' : 'sheet.command.set-col-data', { ...ids, [s.isRow ? 'rowData' : 'columnData']: data }); step(); }
        for (const [a, b] of plan.hide) { if (s.isRow) fs.hideRows(a, b - a + 1); else fs.hideColumns(a, b - a + 1); step(); }
        for (const [a, b] of plan.show) { if (s.isRow) fs.showRows(a, b - a + 1); else fs.showColumns(a, b - a + 1); step(); }
        // 파일에서 접힌 채 온 줄은 필터에 걸렸는지 알 수 없었다. 펴면 조건대로 다시 거른다
        if (s.isRow && plan.show.length && fs.getFilter() && plan.show.some(([a, b]) => { for (let i = a; i <= b; i++) if (fs.getSheet().getRowFiltered(i)) return true; return false; })) { await univerAPI.executeCommand('sheet.command.re-calc-filter', ids); step(); }
      }
    });
  }
  if (!isCsv) {
    const menu = (id, title, mode, path) => { try { univerAPI.createMenu({ id, title, tooltip: title, icon: mode === 'fold' ? 'AllDocFoldIcon' : mode === 'group' ? 'AllDocGroupIcon' : 'AllDocUngroupIcon', action: () => { outlineMenu(mode); } }).appendTo(path); } catch (e) { console.warn('outline menu', e); } };
    for (const [mode, title] of [['group', t('행·열 묶기')], ['ungroup', t('묶음 풀기')], ['fold', t('묶은 행·열 접기/펴기')]]) {
      menu('alldoc.' + mode, title, mode, 'ribbon.data.organization');
      menu('alldoc.' + mode + '-row', title, mode, ['contextMenu.rowHeader', 'contextMenu.others']);
      menu('alldoc.' + mode + '-col', title, mode, ['contextMenu.colHeader', 'contextMenu.others']);
    }
    menu('alldoc.fold-menu', t('묶은 행·열 접기/펴기'), 'fold', ['contextMenu.mainArea', 'contextMenu.others']);
  }

  // 43단계 AI 고치기: 지금 시트의 칸 읽기
  function readAi(sid) {
    const snap = workbook.save();
    const sh = snap.sheets[sid];
    const fs = workbook.getSheetBySheetId(sid);
    if (!sh || !fs) return null;
    const pattern = (c) => { const s = typeof c.s === 'string' ? snap.styles && snap.styles[c.s] : c.s; return (s && s.n && s.n.pattern) || ''; };
    const r = readCells(sh, { pattern, isDate: (c) => isDatePattern(pattern(c)), shown: (r0, c0) => fs.getRange(r0, c0).getDisplayValue(), formula: (r0, c0) => formulaOf(sid, r0, c0) });
    // 48단계: AI 에게 보여 줄 이 시트의 차트. 범위가 이 시트의 한 덩어리가 아니면 ref 는 ''
    const atOf = (id) => reader(snap.sheets[id] || {});
    const charts = isCsv ? [] : hostApi.charts.list().filter((x) => x.sid === sid).map(({ id, drawing }) => { const { spec } = drawing.data; const b = blockOf(spec, atOf); return { id, type: spec.type, title: spec.title, ref: b && b.sid === sid ? blockText(b.block) : '', own: !!spec.raw }; });
    return { ...r, charts, sid, isDate: (c) => isDatePattern(pattern(c)), raw: sh.cellData || {}, name: fs.getSheetName(), names: isCsv ? null : workbook.getSheets().map((x) => x.getSheetName()) };
  }

  const api = {
    aiCells: () => readAi(activeSheetId()),
    // edits: Map(주소, { data }), before: aiCells() 가 준 것. 한 번에 되돌릴 수 있게 명령 하나로 넣는다
    // more: { rowAdds, rowDels, sheets } (44단계). 고치기, 새 시트, 행 순서로 한 번에 되돌릴 수 있게 묶는다
    async aiApplyCells(edits, before, more) {
      const total = (m) => [...m.values()].reduce((a, x) => a + x.length, 0);
      const extra = more ? more.rowDels.size + more.colDels.size + more.sheets.size + more.charts.length + more.chartEdits.size + more.chartDels.size + total(more.rowAdds) + total(more.colAdds) : 0;
      if (!extra) return api._aiValues(edits, before);
      const now = readAi(before.sid);
      // 행 번호가 어긋나지 않게, 보낸 뒤 시트가 조금이라도 바뀌었으면 행과 시트는 건드리지 않는다
      const same = now && now.cells.size === before.cells.size && [...now.cells].every(([k, x]) => (before.cells.get(k) || {}).text === x.text) && now.name === before.name;
      if (!same) { const r = await api._aiValues(edits, before); return { done: r.done, skipped: r.skipped + extra }; }
      return hostApi.batch(async (step) => {
        const { rowAdds, rowDels, sheets, colAdds, colDels, charts, chartEdits, chartDels } = more;
        const newCol = (c) => newRow(c, colAdds, colDels);
        const made = new Map();
        let { done, skipped } = edits.size ? await api._aiValues(edits, before) : { done: 0, skipped: 0 };
        step();
        const clean = (d) => Object.fromEntries(Object.entries(d).filter(([, v]) => v != null));
        const fs = workbook.getSheetBySheetId(before.sid);
        for (const [nm, cells] of sheets) {
          if (workbook.getSheets().some((x) => x.getSheetName().toLowerCase() === nm.toLowerCase())) { skipped++; continue; }
          const cellData = {};
          for (const [ref, e] of cells) { const { r, c } = fromRef(ref); (cellData[r] = cellData[r] || {})[c] = clean(e.data); }
          made.set(nm, workbook.insertSheet(nm, { sheet: { cellData, rowCount: 1000, columnCount: 100 } }).getSheetId());
          step();
          done++;
        }
        const filled = (r) => r >= 0 && Object.values(now.raw[r] || {}).some((x) => x && (x.v != null || x.f || x.si));
        for (const a of [...new Set([...rowAdds.keys(), ...rowDels])].sort((x, y) => y - x)) {
          const list = rowAdds.get(a);
          if (list) { fs.insertRows(a + 1, list.length); step(); }
          if (rowDels.has(a)) { fs.deleteRows(a, 1); step(); done++; }
        }
        const filledCol = (c) => c >= 0 && Object.values(now.raw).some((row) => { const x = row && row[c]; return x && (x.v != null || x.f || x.si); });
        for (const a of [...new Set([...colAdds.keys(), ...colDels])].sort((x, y) => y - x)) {
          const list = colAdds.get(a);
          if (list) { fs.insertColumns(a + 1, list.length); step(); }
          if (colDels.has(a)) { fs.deleteColumns(a, 1); step(); done++; }
        }
        // 새 칸 자료: 본보기 칸 x 가 날짜면 날짜로 읽는다. 옮길 수 없는 수식이면 null
        const cellFor = (text, row, x) => {
          if (/^=/.test(text)) { const f = shiftFormula(text, row, rowAdds, rowDels, before.name, { adds: colAdds, dels: colDels }); return f ? { f } : null; }
          const date = x && typeof x.v === 'number' && now.isDate(x);
          return clean((date && toCellData(text, { kind: 'date', whole: Number.isInteger(x.v) })) || toCellData(text, null));
        };
        const value = {};
        for (const [a, list] of rowAdds) {
          // 본보기 행: 바로 위 행. 위가 제목 줄(첫 내용 행)이고 아래에 내용이 있으면 아래 행
          const like = now.raw[(filled(a) && filled(a - 1)) || !filled(a + 1) ? a : a + 1] || {};
          const first = newRow(a, rowAdds, rowDels) + (rowDels.has(a) ? 0 : 1);
          list.forEach((vals, k) => {
            const row = (value[first + k] = {});
            for (const [c, x] of Object.entries(like)) if (x && x.s && !colDels.has(Number(c))) row[newCol(Number(c))] = { s: x.s };
            vals.forEach((text, c) => {
              if (!text) return;
              const d = colDels.has(c) ? null : cellFor(text, first + k, like[c]);
              if (!d) { skipped++; return; }
              row[newCol(c)] = { ...(row[newCol(c)] || {}), ...d };
            });
            done++;
          });
        }
        for (const [a, list] of colAdds) {
          const like = filledCol(a) || !filledCol(a + 1) ? a : a + 1;
          const first = newCol(a) + (colDels.has(a) ? 0 : 1);
          list.forEach((vals, k) => {
            for (const [r, row] of Object.entries(now.raw)) {
              const x = row && row[like];
              if (x && x.s && !rowDels.has(Number(r))) (value[newRow(Number(r), rowAdds, rowDels)] ||= {})[first + k] = { s: x.s };
            }
            vals.forEach((text, r) => {
              if (!text || rowDels.has(r)) return;
              const at = newRow(r, rowAdds, rowDels);
              const d = cellFor(text, at, (now.raw[r] || {})[like]);
              if (!d) { skipped++; return; }
              const row = (value[at] ||= {});
              row[first + k] = { ...(row[first + k] || {}), ...d };
            });
            done++;
          });
        }
        if (Object.keys(value).length) { await univerAPI.executeCommand('sheet.command.set-range-values', { unitId: workbook.getId(), subUnitId: before.sid, value }); step(); }
        // 48단계: 있는 차트 고치기와 지우기. 보낸 뒤 바뀐 차트는 건드리지 않는다
        for (const [i, e] of [...[...chartDels].map((i) => [i, null]), ...chartEdits]) {
          const was = before.charts[i];
          const it = hostApi.charts.list().find((x) => x.id === was.id);
          const cur = it && it.drawing.data.spec;
          if (!cur || cur.type !== was.type || cur.title !== was.title) { skipped++; continue; }
          if (!e) { if (await hostApi.charts.remove(it)) { step(); done++; } else skipped++; continue; }
          const b = e.block;
          if (b && (rowDels.has(b.r0) || rowDels.has(b.r1) || colDels.has(b.c0) || colDels.has(b.c1))) { skipped++; continue; }
          const block = b && { r0: newRow(b.r0, rowAdds, rowDels), r1: newRow(b.r1, rowAdds, rowDels), c0: newCol(b.c0), c1: newCol(b.c1) };
          const snap = workbook.save();
          const r = editSpec(cur, { type: e.type, title: e.title || cur.title, block, sid: before.sid }, (id) => reader(snap.sheets[id] || {}));
          if (r.error || !(await hostApi.charts.replace(it, r.spec, step))) { skipped++; continue; }
          step();
          done++;
        }
        for (const c of charts) {
          const sid = c.sheet ? made.get(c.sheet) : before.sid;
          const { r0, r1, c0, c1 } = c.block;
          const cut = !c.sheet && (rowDels.has(r0) || rowDels.has(r1) || colDels.has(c0) || colDels.has(c1));
          const block = c.sheet ? c.block : { r0: newRow(r0, rowAdds, rowDels), r1: newRow(r1, rowAdds, rowDels), c0: newCol(c0), c1: newCol(c1) };
          if (!sid || cut || (await insertChart(sid, c.type, c.title, block))) { skipped++; continue; }
          step();
          done++;
        }
        return { done, skipped };
      });
    },
    async _aiValues(edits, before) {
      const now = readAi(before.sid);
      if (!now) return { done: 0, skipped: edits.size };
      const value = {};
      const put = (r, c, d) => { (value[r] = value[r] || {})[c] = d; };
      const txt = (s, ref) => { const x = s.cells.get(ref); return x ? x.text : ''; };
      const freed = new Set(); // 고치는 칸이 공유 수식의 원본이면 나머지 칸에 수식을 직접 적어 준다
      let done = 0;
      let skipped = 0;
      for (const [ref, e] of edits) {
        if (txt(now, ref) !== txt(before, ref) || now.covered.has(ref)) { skipped++; continue; }
        const { r, c } = fromRef(ref);
        const old = (now.raw[r] || {})[c];
        if (old && old.si) freed.add(old.si);
        put(r, c, { ...e.data });
        done++;
      }
      if (!done) return { done, skipped };
      if (freed.size) for (const [r, row] of Object.entries(now.raw)) for (const [c, x] of Object.entries(row || {})) {
        if (!x || !freed.has(x.si) || (value[r] && value[r][c])) continue;
        const f = x.f || formulaOf(before.sid, Number(r), Number(c));
        if (f) put(r, c, { f, si: null, v: x.v });
      }
      const ok = await univerAPI.executeCommand('sheet.command.set-range-values', { unitId: workbook.getId(), subUnitId: before.sid, value });
      return ok ? { done, skipped } : { done: 0, skipped: done + skipped };
    },
    readText: () => api.getSheetRows().rows.map((r) => r.map((x) => (x == null ? '' : String(x))).join(' | ')).filter((x) => /[^ |]/.test(x)).join('\n'),
    canSave: false,
    dynamicSave: true,
    lossyWarn: lossy.length > 0,
    confirmSave,
    undo: () => { univerAPI.undo(); },
    redo: () => { univerAPI.redo(); },
    ribbon: () => [],
    slimRibbon: true, // 26단계: Univer 의 자체 리본이 주 리본이므로 우리 쪽은 빠른 막대(저장, 다운로드, 자동 저장, 내보내기)만 둔다
    async getSave() {
      const snap = workbook.save();
      if (isCsv) {
        const sid = (snap.sheetOrder && snap.sheetOrder[0]) || Object.keys(snap.sheets)[0];
        return { bytes: snapshotToCsvBytes(snap, sid, csvMeta), mime: kind === 'tsv' ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8' };
      }
      const out = await snapshotToXlsxBytes(snap, { formulaOf, shownValue, arrayOf: hostApi.arrayOf, livePrint: !!keep, theme, names: keptNames, filters: keptFilters });
      const nameOf = (sid) => (snap.sheets[sid] ? snap.sheets[sid].name : null);
      const charts = hostApi.charts.list().filter((x) => nameOf(x.sid)).map(({ sid, drawing: d }) => ({ sheet: nameOf(sid), from: d.sheetTransform.from, to: d.sheetTransform.to, size: [d.transform.width, d.transform.height], spec: d.data.spec }));
      const pics = hostApi.charts.images().filter((x) => nameOf(x.sid)).map(({ sid, drawing }) => ({ sid, im: fromDrawing(snap.sheets[sid], drawing) })).concat(hiddenItems.filter((x) => x.im && nameOf(x.sid))).map(({ sid, im }) => im && { ...im, sheet: nameOf(sid), link: im.keep.link, xml: (id, rid, lid) => picXml(im, id, rid, lid) }).filter(Boolean);
      const shapes = hostApi.charts.shapes().concat(hiddenItems.filter((x) => x.shape).map((x) => ({ sid: x.sid, drawing: x.shape }))).filter((x) => nameOf(x.sid)).map(({ sid, drawing }) => ({ ...fromShapeDrawing({ ...snap.sheets[sid], rowCount: 1048576, columnCount: 16384 }, drawing, nameOf), sheet: nameOf(sid) }));
      return { bytes: await addCharts(out, charts, { nameOf, cellOf: hostApi.charts.cellOf }, pics, shapes), mime: XLSX_MIME };
    },
    // 50단계 인쇄: 지금 시트를 모양 그대로 만든 노드. 찍을 것이 없거나 너무 크면 null
    // 51단계: pages 를 주면 PDF 용으로 쪽마다 SVG 글을 만든다. 그 수를 넘으면 null
    getPrintSheet({ pages = 0 } = {}) {
      if (isCsv) return null;
      const snap = workbook.save();
      const sid = activeSheetId();
      const mine = (list) => list.filter((x) => x.sid === sid);
      // 화면 좌표에는 행 번호와 열 이름 칸이 들어 있으므로 칸 기준 자리로 다시 잰다
      const box = (d, node) => { const { width, height } = d.transform; const { left, top } = placeOf(snap.sheets[sid], d.sheetTransform.from, d.sheetTransform.from).transform; return { left, top, width, height, node }; };
      const floats = [
        ...mine(hostApi.charts.images()).map(({ drawing: d }) => box(d, imageNode(d))),
        ...mine(hostApi.charts.list()).map(({ drawing: d }) => box(d, drawChart(d.data.spec, readData(d.data.spec, hostApi.charts.cellOf), d.transform.width, d.transform.height))),
        ...mine(hostApi.charts.shapes()).map(({ drawing: d }) => box(d, drawShape(d.data.shape, d.transform.width, d.transform.height))),
      ];
      const f = workbook.getActiveSheet();
      const ws = f.getSheet();
      // 56단계: 걸러서 안 보이는 줄은 찍지 않는다
      const own = snap.sheets[sid];
      const rowData = { ...own.rowData };
      for (const r of Object.keys(own.cellData || {})) if (ws.isRowFiltered(Number(r))) rowData[r] = { ...rowData[r], hd: 1 };
      snap.sheets = { ...snap.sheets, [sid]: { ...own, rowData } };
      if (keep) snap.sheets = livePrint(snap, sid, workbook.getDefinedNames().map((n) => ({ name: n.getName(), sid: n.getLocalSheetId(), ref: n.getFormulaOrRefString() })).concat(keptNames)).sheets;
      const plan = printPlan(snap, sid, floats);
      if (!plan || plan.tooBig) return null;
      const last = [plan.rows, plan.cols].map((x) => x[x.length - 1].i + 1);
      if (pages && pageRows(plan).length > pages) return null;
      const opt = { live: (r, c) => ws.getCell(r, c), icon: hostApi.cfIcon, info: { name, sheet: f.getSheetName() } };
      return (pages ? buildSheetPages : buildPrintSheet)(snap, sid, plan, f.getRange(0, 0, ...last).getDisplayValues(), floats, opt);
    },
    // 23단계 내보내기: 지금 시트의 사용 범위를 글 2차원 배열로(날짜 서식 칸은 보이는 날짜)
    getSheetRows() {
      const snap = workbook.save();
      const sid = activeSheetId();
      const sh = snap.sheets[sid];
      const rows = sheetToRows(snap, sid);
      const cellCount = rows.reduce((a, r) => a + r.length, 0);
      if (cellCount > 4_000_000) throw new Error(t('시트가 너무 커서 내보내지 못했습니다.'));
      // 날짜 서식 칸은 화면에 보이는 글로 바꾼다
      const styleOf = (s) => (typeof s === 'string' ? snap.styles && snap.styles[s] : s);
      let disp = null;
      for (const [ri, rc] of Object.entries(sh.cellData || {})) {
        for (const [ci, c] of Object.entries(rc || {})) {
          const st = c && c.s ? styleOf(c.s) : null;
          if (!st || !st.n || typeof c.v !== 'number' || !isDatePattern(st.n.pattern)) continue;
          if (rows[ri] === undefined || rows[ri][ci] === undefined) continue;
          if (!disp) disp = workbook.getActiveSheet().getRange(0, 0, Math.max(1, rows.length), Math.max(1, (rows[0] || []).length)).getDisplayValues();
          if (disp[ri] && disp[ri][ci] !== undefined) rows[ri][ci] = String(disp[ri][ci]);
        }
      }
      return { name: workbook.getActiveSheet().getSheetName(), rows };
    },
    getViewState() {
      try {
        const cell = workbook.getActiveCell();
        return { sheet: sheetIndex(), r: (cell ? cell.getRow() : 0) + 1, c: (cell ? cell.getColumn() : 0) + 1 };
      } catch { return { sheet: 0, r: 1, c: 1 }; }
    },
    setViewState(vs) {
      const v = sanitizeView(vs);
      if (!v) return;
      try {
        const sheets = workbook.getSheets();
        const sh = sheets[Math.min(v.sheet, sheets.length - 1)];
        if (sh && sh.getSheetId() !== activeSheetId()) workbook.setActiveSheet(sh);
        const target = workbook.getActiveSheet();
        target.getRange(v.r - 1, v.c - 1).activate();
        if (typeof target.scrollToCell === 'function') target.scrollToCell(Math.max(0, v.r - 1), Math.max(0, v.c - 1));
      } catch { /* 보기 위치는 덤이다 */ }
    },
    onShow() {
      fit();
      // 숨겨져 있는 동안 크기를 못 잰 캔버스를 다시 맞춘다
      setTimeout(() => { fit(); window.dispatchEvent(new Event('resize')); }, 30);
    },
    dispose() {
      window.removeEventListener('resize', onResize);
      if (ro) ro.disconnect();
      try { sub.dispose(); } catch { /* 이미 정리됨 */ }
      hostApi.dispose();
    },
    // 시험과 점검용 읽기 전용 정보
    info() {
      const snap = workbook.save();
      return { kind, sheets: workbook.getSheets().map((s) => s.getSheetName()), sheet: sheetIndex(), openMs, lossy: lossy.map((x) => x.code), sheetCount: (snap.sheetOrder || []).length };
    },
    getCellText(sheetName, ref) {
      const s = workbook.getSheets().find((x) => x.getSheetName() === sheetName);
      if (!s) return undefined;
      const v = s.getRange(ref).getDisplayValue ? s.getRange(ref).getDisplayValue() : s.getRange(ref).getValue();
      return v == null ? '' : String(v);
    },
    _univer: hostApi,
  };
  fit();
  if (import.meta.env && import.meta.env.DEV) window.__sv = api; // 개발 서버에서만(빌드에서는 지워짐): 브라우저 점검용
  return api;
}

export const mountXlsx = (container, ctx) => mountSheets(container, ctx, 'xlsx');
export const mountCsv = (container, ctx) => mountSheets(container, ctx, 'csv');
export const mountTsv = (container, ctx) => mountSheets(container, ctx, 'tsv');
