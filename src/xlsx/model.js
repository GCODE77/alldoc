// xlsx 읽기, 저장 어댑터: ExcelJS 통합문서를 화면과 계산용 모델로 바꾸고, 바뀐 셀만 다시 ExcelJS 에 써서 저장한다.
// DOM 에 의존하지 않아 Node 시험에서도 그대로 쓴다. 저장 때 바뀌지 않은 셀과 서식은 ExcelJS 가 읽은 그대로 유지한다.
import { t } from '../common/i18n.js';
import ExcelJS from 'exceljs';
import FormulaParser from 'fast-formula-parser';
import { keyOf, rowOfKey, colOfKey, CIRC, UNCALC } from './calc.js';

const SSF = FormulaParser.SSF;
export const MAX_ROW = 1048576;
export const MAX_COL = 16384;

export function colName(c) {
  let s = '';
  while (c > 0) {
    const m = (c - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    c = Math.floor((c - 1) / 26);
  }
  return s;
}
export const refOf = (row, col) => colName(col) + row;

const toSerial = (d) => d.getTime() / 86400000 + 25569;

function convertValue(cell) {
  const val = cell.value;
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return { v: toSerial(val) };
  if (typeof val === 'object') {
    if ('formula' in val || 'sharedFormula' in val) {
      let res = val.result;
      if (res instanceof Date) res = toSerial(res);
      else if (res && typeof res === 'object') res = res.error || (res.richText ? res.richText.map((r) => r.text).join('') : undefined);
      const out = { f: String(cell.formula || val.formula || '') };
      if (res !== undefined && res !== null) out.v = res;
      return out;
    }
    if (val.richText) return { v: val.richText.map((r) => r.text).join('') };
    if (val.error) return { v: val.error };
    if (val.text !== undefined) return { v: String(val.text) };
    return { v: String(val) };
  }
  return { v: val };
}

function argbToCss(c) {
  if (!c || !c.argb || c.argb.length !== 8) return undefined;
  return '#' + c.argb.slice(2);
}

function styleOf(cell) {
  const st = cell.style;
  if (!st) return undefined;
  const out = {};
  if (st.numFmt && st.numFmt !== 'General') out.fmt = st.numFmt;
  if (st.font) {
    if (st.font.bold) out.b = true;
    const col = argbToCss(st.font.color);
    if (col && col !== '#000000') out.color = col;
  }
  if (st.fill && st.fill.type === 'pattern' && st.fill.pattern === 'solid') {
    const bg = argbToCss(st.fill.fgColor);
    if (bg) out.bg = bg;
  }
  if (st.alignment && st.alignment.horizontal) out.align = st.alignment.horizontal;
  return Object.keys(out).length ? out : undefined;
}

// bytes -> { wb(모델), ex(ExcelJS 통합문서), hasChart }
export async function loadModel(bytes) {
  const ex = new ExcelJS.Workbook();
  try {
    await ex.xlsx.load(bytes);
  } catch (e) {
    const err = new Error('xlsx 읽기 실패: ' + ((e && e.message) || e));
    err.userMessage = t('엑셀 파일을 읽지 못했습니다. 파일이 손상되었거나 지원하지 않는 형식일 수 있습니다.');
    throw err;
  }
  const sheets = [];
  ex.eachSheet((ws) => {
    const sh = { name: ws.name, cells: new Map(), maxRow: 0, maxCol: 0, merges: [], colWidths: [], ex: ws };
    ws.eachRow({ includeEmpty: false }, (row, rn) => {
      row.eachCell({ includeEmpty: false }, (cell, cn) => {
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) return; // 병합 영역의 덮인 칸
        const c = convertValue(cell);
        const st = styleOf(cell);
        if (!c && !st) return;
        const m = c || {};
        if (st) m.s = st;
        sh.cells.set(keyOf(rn, cn), m);
        if (rn > sh.maxRow) sh.maxRow = rn;
        if (cn > sh.maxCol) sh.maxCol = cn;
      });
    });
    for (const rng of (ws.model && ws.model.merges) || []) {
      const mm = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(rng);
      if (!mm) continue;
      const cn = (s) => [...s].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
      const mg = { r1: Number(mm[2]), c1: cn(mm[1]), r2: Number(mm[4]), c2: cn(mm[3]) };
      sh.merges.push(mg);
      if (mg.r2 > sh.maxRow) sh.maxRow = mg.r2;
      if (mg.c2 > sh.maxCol) sh.maxCol = mg.c2;
    }
    for (let c = 1; c <= Math.min(sh.maxCol, 200); c++) {
      const col = ws.getColumn(c);
      if (col && col.width) sh.colWidths[c] = col.width;
    }
    sheets.push(sh);
  });
  if (!sheets.length) {
    const err = new Error('시트 없음');
    err.userMessage = t('엑셀 파일에 시트가 없습니다.');
    throw err;
  }
  return { wb: { sheets }, ex };
}

// 저장: dirty(Set of "si:key")에 든 셀만 ExcelJS 에 쓰고 파일 바이트를 만든다
export async function saveModel({ wb, ex }, dirty) {
  for (const id of dirty) {
    const [si, key] = id.split(':').map(Number);
    const sh = wb.sheets[si];
    const ws = sh.ex;
    const row = rowOfKey(key), col = colOfKey(key);
    const cell = ws.getCell(row, col);
    const m = sh.cells.get(key);
    if (!m || (m.v === undefined && m.f === undefined)) {
      cell.value = null;
    } else if (m.f !== undefined) {
      const o = { formula: m.f };
      if (m.v !== undefined && m.v !== null && m.v !== UNCALC && m.v !== CIRC) {
        o.result = typeof m.v === 'string' && /^#(DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!)$/.test(m.v) ? { error: m.v } : m.v;
      }
      cell.value = o;
    } else {
      cell.value = m.v;
    }
  }
  ex.calcProperties = Object.assign(ex.calcProperties || {}, { fullCalcOnLoad: true }); // 엑셀이 열 때 전체 다시 계산
  const out = await ex.xlsx.writeBuffer();
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}

const DATE_FMT = /[ymdhs]/i;
export const isDateFmt = (fmt) => !!fmt && DATE_FMT.test(fmt.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')) && !/^(General|0|#)/i.test(fmt);

function general(n) {
  if (!Number.isFinite(n)) return String(n);
  const s = String(Number(n.toPrecision(15)));
  return s;
}

// 표시 문자열
export function displayText(m) {
  if (!m || m.v === undefined || m.v === null) return '';
  const v = m.v;
  if (v === UNCALC) return t('계산 불가');
  if (v === CIRC) return t('순환 참조');
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') {
    const fmt = m.s && m.s.fmt;
    if (fmt) {
      try {
        return SSF.format(fmt, v);
      } catch {
        return general(v);
      }
    }
    return general(v);
  }
  return String(v);
}

// 편집 입력창에 보여 줄 원문
export function editText(m) {
  if (!m) return '';
  if (m.f !== undefined) return '=' + m.f;
  if (m.v === undefined || m.v === null) return '';
  if (typeof m.v === 'number' && m.s && isDateFmt(m.s.fmt)) return displayText(m);
  if (typeof m.v === 'boolean') return m.v ? 'TRUE' : 'FALSE';
  return String(m.v);
}

// 날짜 서식 칸에 yyyy-mm-dd 를 입력하면 일련번호로 바꾼다. 그 외에는 입력을 그대로 돌려준다.
export function normalizeInput(text, m) {
  if (m && m.s && isDateFmt(m.s.fmt)) {
    const d = /^\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\s*$/.exec(text);
    if (d) return String(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3])) / 86400000 + 25569);
  }
  return text;
}
