// ExcelJS 통합문서 <-> Univer 스냅숏(IWorkbookData) 변환. DOM 에 의존하지 않아 Node 시험에서도 그대로 쓴다.
// Univer 문서(IWorkbookData)와 ExcelJS 의 모델을 보고 썼다.
// 보존: 값, 수식(+캐시값), 글꼴·채움·테두리·정렬·줄바꿈·회전·표시 형식, 병합, 열 너비, 행 높이, 숨김 행·열·시트, 시트 색,
//       틀 고정, 확대, 눈금선, 이름 정의, 하이퍼링크, 메모, 데이터 유효성, 조건부 서식(주요 종류), 자동 필터, 인쇄 설정(ExcelJS 가 다루는 만큼).
// 못 하는 것(차트, 그림, 피벗, 슬라이서, 부분 서식 글자 등)은 lossy.js 가 원본 zip 을 보고 따로 알려 준다.
import { okName, writeNames } from './names.js';
import { planTables, tableRefs, writeFilters, writeTables } from './tables.js';
import { MARK, iconRuleFromExcel, iconRuleToExcel, readCfvo, writeCfvo } from './iconset.js';
import { defaultColPx, digitWidth, pxToWidth, widthToPx, restoreOver, writeBaseFont } from './colwidth.js';
import ExcelJS from 'exceljs';
import { csvGuard } from '../../export/core.js';

export const MAX_CELLS = 4_000_000;
const PX_PER_PT = 96 / 72;
const OFFICE_THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];
const INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF', '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99', '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];
const BORDER_STYLES = ['none', 'thin', 'hair', 'dotted', 'dashed', 'dashDot', 'dashDotDot', 'double', 'medium', 'mediumDashed', 'mediumDashDot', 'mediumDashDotDot', 'slantDashDot', 'thick'];
const ERR_RE = /^#(DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!|GETTING_DATA|SPILL!|CALC!)$/;
const VT = { Null: 0, Merge: 1, Number: 2, String: 3, Date: 4, Hyperlink: 5, Formula: 6, SharedString: 7, RichText: 8, Boolean: 9, Error: 10 };

// ---------- 주소/색 도우미 ----------
export function colName(c0) { // 0 부터
  let s = '';
  let c = c0 + 1;
  while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); }
  return s;
}
export function colIndex(letters) { return [...letters.toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1; }
export function addr(r0, c0) { return colName(c0) + (r0 + 1); }
// "A1:C3" 또는 "A1" -> {startRow,endRow,startColumn,endColumn}(0 부터). 아니면 null.
export function parseRef(ref) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?$/.exec(String(ref).trim());
  if (!m) return null;
  const c1 = colIndex(m[1]); const r1 = Number(m[2]) - 1;
  const c2 = m[3] ? colIndex(m[3]) : c1; const r2 = m[4] ? Number(m[4]) - 1 : r1;
  return { startRow: Math.min(r1, r2), endRow: Math.max(r1, r2), startColumn: Math.min(c1, c2), endColumn: Math.max(c1, c2) };
}
export function rangeText(rg) {
  const a = addr(rg.startRow, rg.startColumn);
  return rg.startRow === rg.endRow && rg.startColumn === rg.endColumn ? a : a + ':' + addr(rg.endRow, rg.endColumn);
}

export function parseThemeColors(xml) {
  const out = OFFICE_THEME.slice();
  if (!xml || typeof xml !== 'string') return out;
  const order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  order.forEach((tag, i) => {
    const m = new RegExp('<a:' + tag + '>\\s*<a:(?:srgbClr val="([0-9A-Fa-f]{6})"|sysClr[^>]*?lastClr="([0-9A-Fa-f]{6})")').exec(xml);
    if (m) out[i] = (m[1] || m[2]).toUpperCase();
  });
  return out;
}
export function hexToHsl(hex) {
  const r = parseInt(hex.slice(0, 2), 16) / 255; const g = parseInt(hex.slice(2, 4), 16) / 255; const b = parseInt(hex.slice(4, 6), 16) / 255;
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b);
  let h = 0; let s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
export function hslToHex(h, s, l) {
  const f = (p, q, t) => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  let r; let g; let b;
  if (s === 0) { r = g = b = l; } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s; const p = 2 * l - q;
    r = f(p, q, h + 1 / 3); g = f(p, q, h); b = f(p, q, h - 1 / 3);
  }
  return [r, g, b].map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function applyTint(hex, tint) {
  if (!tint) return hex;
  const [h, s, l] = hexToHsl(hex);
  const l2 = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  return hslToHex(h, s, l2);
}
// ExcelJS 색({argb|theme|indexed, tint}) -> '#RRGGBB'(없으면 undefined)
export function resolveColor(c, theme = OFFICE_THEME) {
  if (!c || typeof c !== 'object') return undefined;
  let hex;
  if (typeof c.argb === 'string' && /^[0-9A-Fa-f]{6,8}$/.test(c.argb)) hex = c.argb.slice(-6).toUpperCase();
  else if (typeof c.theme === 'number' && theme[c.theme]) hex = applyTint(theme[c.theme], c.tint || 0);
  else if (typeof c.indexed === 'number') hex = INDEXED[c.indexed] || (c.indexed === 64 ? '000000' : c.indexed === 65 ? 'FFFFFF' : undefined);
  return hex ? '#' + hex : undefined;
}
// Univer 색({rgb}) -> ExcelJS argb('FFRRGGBB')
export function toArgb(css) {
  if (typeof css !== 'string') return undefined;
  const s = css.trim();
  let m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) return 'FF' + m[1].toUpperCase();
  m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return 'FF' + [...m[1]].map((x) => x + x).join('').toUpperCase();
  m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(s);
  if (m) return 'FF' + [m[1], m[2], m[3]].map((x) => Math.min(255, Number(x)).toString(16).padStart(2, '0')).join('').toUpperCase();
  return undefined;
}

// ---------- 값 도우미 ----------
const toSerial = (d, is1904) => Math.round((d.getTime() / 86400000 + 25569 - (is1904 ? 0 : 0)) * 1e9) / 1e9;
export const stripFnPrefix = (f) => String(f).replace(/_xl(?:fn|ws|pm)\./gi, '').replace(/_xlfn\./gi, '');
// 엑셀이 파일에서 접두사(_xlfn.)를 요구하는 비교적 새 함수들(저장할 때 다시 붙인다)
const XLFN = ['ACOT', 'ACOTH', 'AGGREGATE_', 'ARABIC', 'BASE', 'BETA.DIST', 'BETA.INV', 'BINOM.DIST', 'BINOM.INV', 'BITAND', 'BITLSHIFT', 'BITOR', 'BITRSHIFT', 'BITXOR', 'CEILING.MATH', 'CEILING.PRECISE', 'CHISQ.DIST', 'CHISQ.DIST.RT', 'CHISQ.INV', 'CHISQ.INV.RT', 'CHISQ.TEST', 'COMBINA', 'CONCAT', 'CONFIDENCE.NORM', 'CONFIDENCE.T', 'COT', 'COTH', 'COVARIANCE.P', 'COVARIANCE.S', 'CSC', 'CSCH', 'DAYS', 'DECIMAL', 'ERF.PRECISE', 'ERFC.PRECISE', 'EXPON.DIST', 'F.DIST', 'F.DIST.RT', 'F.INV', 'F.INV.RT', 'F.TEST', 'FILTER', 'FLOOR.MATH', 'FLOOR.PRECISE', 'FORECAST.LINEAR', 'FORMULATEXT', 'GAMMA', 'GAMMA.DIST', 'GAMMA.INV', 'GAMMALN.PRECISE', 'GAUSS', 'HYPGEOM.DIST', 'IFNA', 'IFS', 'IMCOSH', 'IMCOT', 'IMCSC', 'IMCSCH', 'IMSEC', 'IMSECH', 'IMSINH', 'IMTAN', 'ISFORMULA', 'ISOWEEKNUM', 'LET', 'LOGNORM.DIST', 'LOGNORM.INV', 'MAXIFS', 'MINIFS', 'MODE.MULT', 'MODE.SNGL', 'MUNIT', 'NEGBINOM.DIST', 'NORM.DIST', 'NORM.INV', 'NORM.S.DIST', 'NORM.S.INV', 'NUMBERVALUE', 'PDURATION', 'PERCENTILE.EXC', 'PERCENTILE.INC', 'PERCENTRANK.EXC', 'PERCENTRANK.INC', 'PERMUTATIONA', 'PHI', 'POISSON.DIST', 'QUARTILE.EXC', 'QUARTILE.INC', 'QUERYSTRING', 'RANDARRAY', 'RANK.AVG', 'RANK.EQ', 'RRI', 'SEC', 'SECH', 'SEQUENCE', 'SHEET', 'SHEETS', 'SORT', 'SORTBY', 'STDEV.P', 'STDEV.S', 'SWITCH', 'T.DIST', 'T.DIST.2T', 'T.DIST.RT', 'T.INV', 'T.INV.2T', 'T.TEST', 'TEXTJOIN', 'UNICHAR', 'UNICODE', 'UNIQUE', 'VAR.P', 'VAR.S', 'WEIBULL.DIST', 'XLOOKUP', 'XMATCH', 'XOR', 'Z.TEST'].filter((x) => !x.endsWith('_'));
const XLFN_RE = new RegExp('(?<![A-Za-z0-9_.])(' + XLFN.map((x) => x.replace(/\./g, '\\.')).sort((a, b) => b.length - a.length).join('|') + ')\\(', 'gi');
export function addFnPrefix(f) {
  // 문자열 리터럴("...") 안은 건드리지 않는다
  return String(f).split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : part.replace(XLFN_RE, '_xlfn.$1('))).join('');
}

function ptToPx(pt) { return Math.round(pt * PX_PER_PT * 100) / 100; }
function pxToPt(px) { return Math.round((px / PX_PER_PT) * 100) / 100; }

// ---------- 셀 안 서식 있는 글(부분 서식, 하이퍼링크) ----------
const DOC_STYLE = { pageSize: { width: null, height: null }, documentFlavor: 0, marginTop: 0, marginBottom: 2, marginLeft: 2, marginRight: 2, renderConfig: { horizontalAlign: 0, verticalAlign: 0, centerAngle: 0, vertexAngle: 0, wrapStrategy: 0, zeroWidthParagraphBreak: 1 } };
let linkSeq = 0;
function fontToTs(f, theme) {
  if (!f) return null;
  const ts = {};
  if (f.name) ts.ff = f.name;
  if (f.size) ts.fs = f.size;
  if (f.bold) ts.bl = 1;
  if (f.italic) ts.it = 1;
  if (f.underline) ts.ul = { s: 1 };
  if (f.strike) ts.st = { s: 1 };
  const col = resolveColor(f.color, theme);
  if (col && col !== '#000000') ts.cl = { rgb: col };
  return Object.keys(ts).length ? ts : null;
}
// runs: [{text, font?}] -> Univer 셀 문서(IDocumentData). url 이 있으면 글 전체가 링크.
export function richDoc(runs, theme, url) {
  const text = runs.map((r) => String(r.text)).join('').replace(/\r\n?/g, '\n');
  const stream = text.replace(/\n/g, '\r');
  const textRuns = [];
  let pos = 0;
  for (const r of runs) {
    const len = String(r.text).replace(/\r\n?/g, '\n').length;
    const ts = fontToTs(r.font, theme);
    if (ts && len) textRuns.push({ st: pos, ed: pos + len, ts });
    pos += len;
  }
  const paragraphs = [];
  for (let i = 0; i < stream.length; i++) if (stream[i] === '\r') paragraphs.push({ startIndex: i });
  paragraphs.push({ startIndex: stream.length });
  const body = { dataStream: stream + '\r\n', textRuns, paragraphs, sectionBreaks: [], customBlocks: [], customRanges: [] };
  if (url && stream.length) body.customRanges.push({ rangeType: 0, rangeId: 'lk' + (++linkSeq), properties: { url }, startIndex: 0, endIndex: stream.length - 1 });
  return { id: 'd', documentStyle: DOC_STYLE, drawings: {}, drawingsOrder: [], body };
}
// Univer 셀 문서 -> { text, runs?, url? }  runs 는 부분 서식이 있을 때만(ExcelJS richText 모양)
export function docToRich(p) {
  const body = p && p.body;
  const ds = body && typeof body.dataStream === 'string' ? body.dataStream : '';
  const stream = ds.replace(/\r\n$/, '');
  const text = stream.replace(/\r/g, '\n');
  const out = { text };
  const cr = (body && body.customRanges || []).find((c) => c && c.properties && typeof c.properties.url === 'string');
  if (cr) out.url = cr.properties.url;
  const trs = (body && body.textRuns || []).filter((r) => r && r.ts && typeof r.st === 'number' && typeof r.ed === 'number' && r.ed > r.st);
  if (trs.length && text.length) {
    const runs = [];
    let pos = 0;
    for (const r of trs.slice().sort((x, y) => x.st - y.st)) {
      const st = Math.max(pos, Math.min(text.length, r.st)); const ed = Math.min(text.length, r.ed);
      if (st > pos) runs.push({ text: text.slice(pos, st) });
      if (ed > st) runs.push({ text: text.slice(st, ed), font: tsToFont(r.ts) });
      pos = Math.max(pos, ed);
    }
    if (pos < text.length) runs.push({ text: text.slice(pos) });
    if (runs.some((r) => r.font && Object.keys(r.font).length)) out.runs = runs;
  }
  return out;
}
function tsToFont(ts) {
  const f = {};
  if (ts.ff) f.name = ts.ff;
  if (ts.fs) f.size = ts.fs;
  if (ts.bl) f.bold = true;
  if (ts.it) f.italic = true;
  if (ts.ul && ts.ul.s) f.underline = true;
  if (ts.st && ts.st.s) f.strike = true;
  const c = ts.cl && toArgb(ts.cl.rgb);
  if (c) f.color = { argb: c };
  return f;
}

// 엑셀의 기본 날짜 서식(14, 22번)은 PC 의 지역 설정을 따른다. ExcelJS 는 미국식 글로 주므로 한국 엑셀에서 보이는 모양으로 바꾸고, 저장할 때 되돌린다
const SYSTEM_DATE = { 'mm-dd-yy': 'yyyy"-"mm"-"dd', 'm/d/yy "h":mm': 'yyyy"-"mm"-"dd h:mm' }; // 따옴표는 직접 정한 yyyy-mm-dd 와 구별하는 표시

// ---------- 스타일: ExcelJS -> Univer ----------
function excelStyleToUniver(st, theme) {
  if (!st) return null;
  const u = {};
  const f = st.font;
  if (f) {
    if (f.name) u.ff = f.name;
    if (f.size) u.fs = f.size;
    if (f.bold) u.bl = 1;
    if (f.italic) u.it = 1;
    if (f.underline) u.ul = { s: 1 };
    if (f.strike) u.st = { s: 1 };
    const col = resolveColor(f.color, theme);
    if (col && col !== '#000000') u.cl = { rgb: col };
    if (f.vertAlign === 'subscript') u.va = 2;
    else if (f.vertAlign === 'superscript') u.va = 3;
  }
  const fl = st.fill;
  if (fl && fl.type === 'pattern' && fl.pattern === 'solid') {
    const bg = resolveColor(fl.fgColor, theme);
    if (bg) u.bg = { rgb: bg };
  } else if (fl && fl.type === 'pattern' && fl.pattern && fl.pattern !== 'none') {
    const bg = resolveColor(fl.fgColor, theme) || resolveColor(fl.bgColor, theme); // 무늬 채움은 색만 근사
    if (bg) u.bg = { rgb: bg };
  } else if (fl && fl.type === 'gradient' && fl.stops && fl.stops[0]) {
    const bg = resolveColor(fl.stops[0].color, theme);
    if (bg) u.bg = { rgb: bg };
  }
  const b = st.border;
  if (b) {
    const bd = {};
    for (const [k, key] of [['top', 't'], ['bottom', 'b'], ['left', 'l'], ['right', 'r']]) {
      const e = b[k];
      if (e && e.style) {
        const s = BORDER_STYLES.indexOf(e.style);
        if (s > 0) bd[key] = { s, cl: { rgb: resolveColor(e.color, theme) || '#000000' } };
      }
    }
    if (Object.keys(bd).length) u.bd = bd;
  }
  const a = st.alignment;
  if (a) {
    const h = { left: 1, center: 2, right: 3, justify: 4, fill: 1, distributed: 6, centerContinuous: 2 }[a.horizontal];
    if (h) u.ht = h;
    const v = { top: 1, middle: 2, bottom: 3, justify: 2, distributed: 2 }[a.vertical];
    if (v) u.vt = v;
    if (a.wrapText) u.tb = 3;
    if (a.textRotation === 'vertical') u.tr = { a: 0, v: 1 };
    else if (typeof a.textRotation === 'number' && a.textRotation) u.tr = { a: a.textRotation > 90 ? -(a.textRotation - 90) : a.textRotation, v: 0 };
    if (a.indent) u.pd = { l: a.indent * 8 };
  }
  if (st.numFmt && st.numFmt !== 'General') u.n = { pattern: SYSTEM_DATE[st.numFmt] || st.numFmt };
  return Object.keys(u).length ? u : null;
}

// ---------- 시트: ExcelJS -> Univer ----------
// font: 통합 문서 기본 글꼴(colwidth.js readBaseFont). 열 너비 환산에 쓰고 저장 때 되돌린다
export function excelToSnapshot(ex, { name = 'book', id = 'wb1', font = null } = {}) {
  const digit = digitWidth(font);
  const theme = parseThemeColors(ex._themes && (ex._themes.theme1 || Object.values(ex._themes)[0]));
  const styles = {};
  const styleIds = new Map();
  const styleOf = (st) => {
    const u = excelStyleToUniver(st, theme);
    if (!u) return undefined;
    const key = JSON.stringify(u);
    let sid = styleIds.get(key);
    if (!sid) { sid = 's' + (styleIds.size + 1); styleIds.set(key, sid); styles[sid] = u; }
    return sid;
  };
  const lost = new Set();
  const notes = {}; // sheetId -> [{r,c,text}]
  const sheets = {};
  const sheetOrder = [];
  let totalCells = 0;
  const is1904 = !!(ex.properties && ex.properties.date1904);
  if (is1904) lost.add('date1904');

  ex.eachSheet((ws, idx) => {
    const sid = 'sheet' + idx;
    sheetOrder.push(sid);
    const cellData = {};
    const rowData = {};
    const columnData = {};
    let maxR = 0; let maxC = 0;
    // 배열 수식 범위: 덮인 칸의 저장값은 버린다(동적 배열로 다시 계산된다)
    const arraySlaves = new Set();
    ws.eachRow({ includeEmpty: false }, (row, rn) => {
      row.eachCell({ includeEmpty: false }, (cell, cn) => {
        const v = cell.value;
        if (cell.type === VT.Formula && v && v.shareType === 'array' && v.ref) {
          const rg = parseRef(v.ref);
          if (rg && (rg.endRow > rg.startRow || rg.endColumn > rg.startColumn)) {
            lost.add('arrayFormula');
            for (let r = rg.startRow; r <= rg.endRow; r++) for (let c = rg.startColumn; c <= rg.endColumn; c++) if (r !== rg.startRow || c !== rg.startColumn) arraySlaves.add(r + ',' + c);
          }
        }
      });
    });
    ws.eachRow({ includeEmpty: true }, (row, rn) => {
      const r0 = rn - 1;
      if ((row.height && row.height > 0) || row.hidden) {
        const rd = {};
        if (row.height && row.height > 0) { rd.h = ptToPx(row.height); rd.ia = 0; }
        if (row.hidden) rd.hd = 1;
        rowData[r0] = rd;
      }
      if (row.outlineLevel) lost.add('outline');
      row.eachCell({ includeEmpty: true }, (cell, cn) => {
        const c0 = cn - 1;
        const t = cell.type;
        const sidStyle = cell.style && Object.keys(cell.style).length ? styleOf(cell.style) : undefined;
        if (t === VT.Null && !sidStyle) return;
        if (t === VT.Merge) {
          if (sidStyle) { (cellData[r0] ||= {})[c0] = { s: sidStyle }; if (r0 + 1 > maxR) maxR = r0 + 1; if (c0 + 1 > maxC) maxC = c0 + 1; }
          return;
        }
        if (arraySlaves.has(r0 + ',' + c0)) return;
        const out = {};
        const val = cell.value;
        switch (t) {
          case VT.Number: out.v = val; out.t = 2; break;
          case VT.String: case VT.SharedString: out.v = String(val); out.t = 1; break;
          case VT.Date: out.v = toSerial(val, is1904); out.t = 2; break;
          case VT.Boolean: out.v = val ? 1 : 0; out.t = 3; break;
          case VT.Error: out.v = String(val.error); out.t = 1; break;
          case VT.RichText: out.p = richDoc(val.richText, theme); out.t = 1; break;
          case VT.Hyperlink: {
            const txt = String(val.text != null ? val.text : val.hyperlink);
            if (val.hyperlink && safeUrl(val.hyperlink)) out.p = richDoc([{ text: txt }], theme, String(val.hyperlink));
            else out.v = txt;
            out.t = 1;
            break;
          }
          case VT.Formula: {
            const f = cell.formula;
            if (f) out.f = '=' + stripFnPrefix(f);
            let res = cell.result;
            if (res instanceof Date) res = toSerial(res, is1904);
            else if (res && typeof res === 'object') res = res.error || (res.richText ? res.richText.map((x) => x.text).join('') : undefined);
            if (typeof res === 'number') { out.v = res; out.t = 2; }
            else if (typeof res === 'boolean') { out.v = res ? 1 : 0; out.t = 3; }
            else if (typeof res === 'string') { out.v = res; out.t = 1; }
            break;
          }
          default: break;
        }
        if (sidStyle) out.s = sidStyle;
        if (cell.note) {
          const text = typeof cell.note === 'string' ? cell.note : (cell.note.texts || []).map((x) => x.text).join('');
          if (text) (notes[sid] ||= []).push({ r: r0, c: c0, text });
        }
        if (!Object.keys(out).length) return;
        (cellData[r0] ||= {})[c0] = out;
        totalCells++;
        if (r0 + 1 > maxR) maxR = r0 + 1;
        if (c0 + 1 > maxC) maxC = c0 + 1;
      });
      if (totalCells > MAX_CELLS) throw Object.assign(new Error('too many cells'), { code: 'too_many_cells' });
    });
    // 열
    const nCols = Math.min(ws.columns ? ws.columns.length : 0, 2000);
    for (let c = 1; c <= nCols; c++) {
      const col = ws.getColumn(c);
      const cd = {};
      if (col.width) cd.w = widthToPx(col.width, digit);
      if (col.hidden) cd.hd = 1;
      const cs = col.style && Object.keys(col.style).length ? styleOf(col.style) : undefined;
      if (cs) cd.s = cs;
      if (col.outlineLevel) lost.add('outline');
      if (Object.keys(cd).length) columnData[c - 1] = cd;
      if (col.width && c > maxC) maxC = c;
    }
    // 병합
    const mergeData = [];
    for (const rng of (ws.model && ws.model.merges) || []) {
      const rg = parseRef(rng);
      if (rg) { mergeData.push(rg); if (rg.endRow + 1 > maxR) maxR = rg.endRow + 1; if (rg.endColumn + 1 > maxC) maxC = rg.endColumn + 1; }
    }
    const view = (ws.views && ws.views[0]) || {};
    const sh = {
      id: sid,
      name: ws.name,
      hidden: ws.state === 'hidden' || ws.state === 'veryHidden' ? 1 : 0,
      rowCount: Math.min(1048576, Math.max(200, maxR + 100)),
      columnCount: Math.min(16384, Math.max(26, maxC + 6)),
      defaultRowHeight: ws.properties && ws.properties.defaultRowHeight ? ptToPx(ws.properties.defaultRowHeight) : 20,
      defaultColumnWidth: ws.properties && ws.properties.defaultColWidth ? widthToPx(ws.properties.defaultColWidth, digit) : defaultColPx(digit),
      mergeData,
      cellData,
      rowData,
      columnData,
      showGridlines: view.showGridLines === false ? 0 : 1,
      zoomRatio: view.zoomScale ? Math.min(4, Math.max(0.1, view.zoomScale / 100)) : 1,
    };
    const tc = ws.properties && ws.properties.tabColor && resolveColor(ws.properties.tabColor, theme);
    if (tc) sh.tabColor = tc;
    if (view.state === 'frozen' && (view.xSplit || view.ySplit)) {
      const tl = view.topLeftCell ? parseRef(view.topLeftCell) : null;
      sh.freeze = { xSplit: view.xSplit || 0, ySplit: view.ySplit || 0, startRow: tl ? tl.startRow : (view.ySplit || 0), startColumn: tl ? tl.startColumn : (view.xSplit || 0) };
    } else if (view.state === 'split') lost.add('splitView');
    if (ws.sheetProtection) lost.add('sheetProtection');
    if (ws.tables && Object.keys(ws.tables).length) lost.add('tables');
    // ExcelJS 가 읽고 쓸 수 있는 인쇄 설정은 시트의 custom 자리에 실어 두었다가 저장 때 되돌린다
    const keep = {};
    if (ws.pageSetup && Object.keys(ws.pageSetup).length) keep.pageSetup = JSON.parse(JSON.stringify(ws.pageSetup));
    if (ws.headerFooter && Object.keys(ws.headerFooter).length) keep.headerFooter = JSON.parse(JSON.stringify(ws.headerFooter));
    if (Object.keys(keep).length) sh.custom = { xl: keep };
    if (ws.properties && ws.properties.defaultColWidth) sh.custom = { ...(sh.custom || {}), xlColW: sh.defaultColumnWidth };
    sheets[sid] = sh;
  });

  const resources = [];
  const { dvData, dvLost } = convertValidations(ex, sheets);
  if (dvLost) lost.add('dataValidation');
  if (dvData) resources.push({ name: 'SHEET_DATA_VALIDATION_PLUGIN', data: JSON.stringify(dvData) });
  const cfData = convertConditional(ex, sheets, theme, lost);
  if (cfData) resources.push({ name: 'SHEET_CONDITIONAL_FORMATTING_PLUGIN', data: JSON.stringify(cfData) });
  const noteData = {};
  for (const sid of Object.keys(notes)) {
    noteData[sid] = {};
    for (const n of notes[sid]) { (noteData[sid][n.r] ||= {})[n.c] = { note: n.text, width: 160, height: 72, row: n.r, col: n.c, show: false, id: 'n' + n.r + '_' + n.c }; }
  }
  if (Object.keys(noteData).length) resources.push({ name: 'SHEET_NOTE_PLUGIN', data: JSON.stringify(noteData) });
  const filterData = convertFilters(ex, sheets);
  if (filterData) resources.push({ name: 'SHEET_FILTER_PLUGIN', data: JSON.stringify(filterData) });
  const names = (ex.definedNames && ex.definedNames.model) || [];
  const definedNames = [];
  for (const dn of names) {
    if (!dn || !dn.name || !dn.ranges || !dn.ranges.length || /^_xlnm\./i.test(dn.name)) continue;
    definedNames.push({ name: dn.name, ref: dn.ranges.join(',') });
  }
  const snapshot = {
    id,
    name,
    appVersion: '0.25.1',
    locale: 'koKR',
    styles,
    sheetOrder,
    sheets,
    resources,
    custom: definedNames.length || font ? { ...(definedNames.length ? { xlNames: definedNames } : {}), ...(font ? { xlFont: font } : {}) } : undefined,
  };
  return { snapshot, lost: [...lost], definedNames, cellCount: totalCells };
}

export function safeUrl(u) {
  const s = String(u || '').trim();
  return /^(https?:\/\/|mailto:|#|ftp:\/\/)/i.test(s) && !/[\u0000-\u001f]/.test(s);
}

// ---------- 데이터 유효성 ----------
const DV_OP = { between: 'between', notBetween: 'notBetween', equal: 'equal', notEqual: 'notEqual', greaterThan: 'greaterThan', lessThan: 'lessThan', greaterThanOrEqual: 'greaterThanOrEqual', lessThanOrEqual: 'lessThanOrEqual' };
function convertValidations(ex, sheets) {
  const data = {};
  let n = 0; let dvLost = false;
  let i = 0;
  ex.eachSheet((ws, idx) => {
    const sid = 'sheet' + idx;
    const model = ws.dataValidations && ws.dataValidations.model;
    if (!model) return;
    for (const [ref, v] of Object.entries(model)) {
      const ranges = String(ref).split(/\s+/).map(parseRef).filter(Boolean);
      if (!ranges.length || !v || !v.type) { dvLost = true; continue; }
      const f1 = v.formulae && v.formulae[0] != null ? String(v.formulae[0]) : '';
      const f2 = v.formulae && v.formulae[1] != null ? String(v.formulae[1]) : '';
      let rule = null;
      if (v.type === 'list') rule = { type: 'list', formula1: /^".*"$/.test(f1) ? f1.slice(1, -1).replace(/""/g, '"') : f1.startsWith('=') ? f1 : '=' + f1 };
      else if (v.type === 'whole') rule = { type: 'whole', operator: DV_OP[v.operator] || 'between', formula1: f1, formula2: f2 };
      else if (v.type === 'decimal') rule = { type: 'decimal', operator: DV_OP[v.operator] || 'between', formula1: f1, formula2: f2 };
      else if (v.type === 'textLength') rule = { type: 'textLength', operator: DV_OP[v.operator] || 'between', formula1: f1, formula2: f2 };
      else if (v.type === 'date') rule = { type: 'date', operator: DV_OP[v.operator] || 'between', formula1: f1, formula2: f2 };
      else if (v.type === 'custom') rule = { type: 'custom', formula1: f1.startsWith('=') ? f1 : '=' + f1 };
      if (!rule) { dvLost = true; continue; }
      (data[sid] ||= []).push({
        uid: 'dv' + (i++),
        ranges,
        type: rule.type,
        operator: rule.operator,
        formula1: rule.formula1,
        formula2: rule.formula2 || undefined,
        allowBlank: v.allowBlank !== false,
        errorStyle: v.errorStyle === 'warning' ? 1 : v.errorStyle === 'information' ? 2 : 0,
        showErrorMessage: !!v.showErrorMessage,
        error: v.error || undefined,
        errorTitle: v.errorTitle || undefined,
        showInputMessage: !!v.showInputMessage,
        prompt: v.prompt || undefined,
        promptTitle: v.promptTitle || undefined,
      });
      n++;
    }
  });
  return { dvData: n ? data : null, dvLost };
}

// ---------- 조건부 서식(주요 종류) ----------
const CF_OP = { greaterThan: 'greaterThan', lessThan: 'lessThan', equal: 'equal', notEqual: 'notEqual', between: 'between', notBetween: 'notBetween', greaterThanOrEqual: 'greaterThanOrEqual', lessThanOrEqual: 'lessThanOrEqual' };
function dxfToUniverStyle(st, theme) {
  const u = {};
  if (!st) return u;
  const bg = st.fill && (resolveColor(st.fill.bgColor, theme) || resolveColor(st.fill.fgColor, theme));
  if (bg) u.bg = { rgb: bg };
  if (st.font) {
    const cl = resolveColor(st.font.color, theme);
    if (cl) u.cl = { rgb: cl };
    if (st.font.bold) u.bl = 1;
    if (st.font.italic) u.it = 1;
    if (st.font.underline) u.ul = { s: 1 };
    if (st.font.strike) u.st = { s: 1 };
  }
  return u;
}
function convertConditional(ex, sheets, theme, lost) {
  const data = {};
  let n = 0; let id = 0;
  ex.eachSheet((ws, idx) => {
    const sid = 'sheet' + idx;
    for (const cf of ws.conditionalFormattings || []) {
      const parts = String(cf.ref).trim().split(/\s+/);
      const ranges = parts.map(parseRef).filter(Boolean);
      if (ranges.length < parts.length) lost.add('conditionalFormat');
      if (!ranges.length) continue;
      for (const rl of cf.rules || []) {
        let rule = null;
        if (rl.type === 'cellIs' && CF_OP[rl.operator] && rl.formulae && rl.formulae.length) {
          rule = { type: 'highlightCell', subType: 'number', operator: CF_OP[rl.operator], value: /^-?\d+(\.\d+)?$/.test(rl.formulae[0]) ? Number(rl.formulae[0]) : undefined, style: dxfToUniverStyle(rl.style, theme) };
          if (rule.operator === 'between' || rule.operator === 'notBetween') rule.value = [Number(rl.formulae[0]), Number(rl.formulae[1])];
          if (rule.value === undefined || (Array.isArray(rule.value) && rule.value.some((x) => !Number.isFinite(x)))) rule = null;
        } else if (rl.type === 'expression' && rl.formulae && rl.formulae[0]) {
          rule = { type: 'highlightCell', subType: 'formula', value: '=' + stripFnPrefix(rl.formulae[0]).replace(/^=/, ''), style: dxfToUniverStyle(rl.style, theme) };
        } else if (rl.type === 'containsText' && rl.text) {
          rule = { type: 'highlightCell', subType: 'text', operator: 'containsText', value: String(rl.text), style: dxfToUniverStyle(rl.style, theme) };
        } else if (rl.type === 'colorScale' && rl.cfvo && rl.color && rl.cfvo.length >= 2) {
          const config = rl.cfvo.map((c, k) => { const { over: _, ...value } = readCfvo(c) || {}; return { index: k, color: resolveColor(rl.color[k], theme) || '#FFFFFF', value }; });
          if (config.every((c) => c.value.type)) rule = { type: 'colorScale', config };
        } else if (rl.type === 'dataBar' && rl.cfvo && rl.cfvo.length === 2 && rl.color) {
          const lowest = () => { let m = 0; for (const g of ranges) ws.eachRow((row, r) => { if (r > g.startRow && r <= g.endRow + 1) row.eachCell((x, c) => { const v = x.value && typeof x.value === 'object' ? x.value.result : x.value; if (c > g.startColumn && c <= g.endColumn + 1 && typeof v === 'number' && v < m) m = v; }); }); return m; };
          const edge = (c, end) => (c.type === 'autoMin' ? (lowest() < 0 ? { type: 'min' } : { type: 'num', value: 0 }) : c.type === 'autoMax' ? { type: 'max' } : (({ over: _, ...v }) => v)(readCfvo(c) || { type: end }));
          const color = resolveColor(rl.color, theme) || '#638EC6';
          rule = { type: 'dataBar', isShowValue: rl.showValue !== false, config: { min: edge(rl.cfvo[0], 'min'), max: edge(rl.cfvo[1], 'max'), isGradient: rl.gradient !== false, positiveColor: color, nativeColor: (rl.negativeFillColor && resolveColor(rl.negativeFillColor, theme)) || (rl.negativeBarColorSameAsPositive === false ? '#FF0000' : color) } };
        } else if (rl.type === 'iconSet') rule = iconRuleFromExcel(rl);
        else if (rl.type === 'top10') rule = { type: 'highlightCell', subType: 'rank', isBottom: !!rl.bottom, isPercent: !!rl.percent, value: rl.rank || 10, style: dxfToUniverStyle(rl.style, theme) };
        else if (rl.type === 'aboveAverage') rule = { type: 'highlightCell', subType: 'average', operator: rl.aboveAverage === false ? 'lessThan' : 'greaterThan', style: dxfToUniverStyle(rl.style, theme) };
        else if (rl.type === 'duplicateValues' || rl.type === 'uniqueValues') rule = { type: 'highlightCell', subType: rl.type, style: dxfToUniverStyle(rl.style, theme) };
        // 글자, 날짜 조건은 엑셀이 같은 뜻의 수식을 함께 적어 둔다
        else if (rl.formulae && rl.formulae.length === 1 && rl.type !== 'cellIs') rule = { type: 'highlightCell', subType: 'formula', value: '=' + stripFnPrefix(String(rl.formulae[0])).replace(/^=/, ''), style: dxfToUniverStyle(rl.style, theme) };
        if (!rule) { lost.add('conditionalFormat'); continue; }
        (data[sid] ||= []).push({ cfId: 'cf' + (id++), ranges, stopIfTrue: !!rl.stopIfTrue, rule });
        n++;
      }
    }
  });
  if (!n) return null;
  return data;
}

// 53단계: 순위, 평균, 중복, 글자, 날짜 조건 -> ExcelJS 규칙. ExcelJS 가 못 쓰는 것은 같은 뜻의 수식으로 적는다
function otherRule(rule, ranges, style) {
  const at = addr(ranges[0].startRow, ranges[0].startColumn);
  const all = ranges.map((g) => rangeText(g).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2'));
  const f = (x) => ({ type: 'expression', priority: 1, style, formulae: [x] });
  const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const op = rule.operator;
  switch (rule.subType) {
    case 'rank': return { type: 'top10', priority: 1, style, rank: Math.min(1000, Math.max(1, Math.round(Number(rule.value)) || 10)), percent: !!rule.isPercent, bottom: !!rule.isBottom };
    case 'average': {
      if (op === 'greaterThan' || op === 'lessThan') return { type: 'aboveAverage', priority: 1, style, aboveAverage: op === 'greaterThan' };
      const s = { greaterThanOrEqual: '>=', lessThanOrEqual: '<=', equal: '=', notEqual: '<>' }[op];
      return s ? f('AND(ISNUMBER(' + at + '),' + at + s + 'AVERAGE(' + all.join(',') + '))') : null;
    }
    case 'duplicateValues': case 'uniqueValues': return f(MARK[rule.subType]);
    case 'timePeriod': return op ? { type: 'timePeriod', priority: 1, style, timePeriod: op } : null;
    case 'text': {
      const v = q(rule.value);
      const x = { notContainsText: 'ISERROR(SEARCH(' + v + ',' + at + '))', beginsWith: 'LEFT(' + at + ',LEN(' + v + '))=' + v, endsWith: 'RIGHT(' + at + ',LEN(' + v + '))=' + v, equal: at + '=' + v, notEqual: at + '<>' + v, containsBlanks: 'LEN(TRIM(' + at + '))=0', notContainsBlanks: 'LEN(TRIM(' + at + '))>0', containsErrors: 'ISERROR(' + at + ')', notContainsErrors: 'NOT(ISERROR(' + at + '))' }[op];
      return x ? f(x) : null;
    }
    default: return null;
  }
}

// ---------- 자동 필터 ----------
function convertFilters(ex, sheets) {
  const data = {};
  ex.eachSheet((ws, idx) => {
    const af = ws.autoFilter;
    if (!af) return;
    const ref = typeof af === 'string' ? af : (af.from && af.to ? addr(af.from.row - 1, af.from.column - 1) + ':' + addr(af.to.row - 1, af.to.column - 1) : null);
    const rg = ref && parseRef(ref);
    if (!rg) return;
    data['sheet' + idx] = { ref: rg, filterColumns: [], cachedFilteredOut: [] };
  });
  return Object.keys(data).length ? data : null;
}

// ---------- Univer -> ExcelJS ----------
function univerStyleToExcel(u) {
  const st = {};
  const font = {};
  if (u.ff) font.name = u.ff;
  if (u.fs) font.size = u.fs;
  if (u.bl) font.bold = true;
  if (u.it) font.italic = true;
  if (u.ul && u.ul.s) font.underline = true;
  if (u.st && u.st.s) font.strike = true;
  const cl = u.cl && toArgb(u.cl.rgb);
  if (cl) font.color = { argb: cl };
  if (u.va === 2) font.vertAlign = 'subscript';
  else if (u.va === 3) font.vertAlign = 'superscript';
  if (Object.keys(font).length) st.font = font;
  const bg = u.bg && toArgb(u.bg.rgb);
  if (bg) st.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
  if (u.bd) {
    const border = {};
    for (const [k, key] of [['top', 't'], ['bottom', 'b'], ['left', 'l'], ['right', 'r']]) {
      const e = u.bd[key];
      if (e && e.s && BORDER_STYLES[e.s]) border[k] = { style: BORDER_STYLES[e.s], color: { argb: (e.cl && toArgb(e.cl.rgb)) || 'FF000000' } };
    }
    if (Object.keys(border).length) st.border = border;
  }
  const al = {};
  const h = { 1: 'left', 2: 'center', 3: 'right', 4: 'justify', 5: 'justify', 6: 'distributed' }[u.ht];
  if (h) al.horizontal = h;
  const v = { 1: 'top', 2: 'middle', 3: 'bottom' }[u.vt];
  if (v) al.vertical = v;
  if (u.tb === 3) al.wrapText = true;
  if (u.tr) {
    if (u.tr.v) al.textRotation = 'vertical';
    else if (u.tr.a) al.textRotation = u.tr.a > 0 ? Math.min(90, u.tr.a) : 90 + Math.min(90, -u.tr.a);
  }
  if (u.pd && u.pd.l) al.indent = Math.round(u.pd.l / 8);
  if (Object.keys(al).length) st.alignment = al;
  if (u.n && u.n.pattern && u.n.pattern !== 'General') st.numFmt = Object.keys(SYSTEM_DATE).find((k) => SYSTEM_DATE[k] === u.n.pattern) || u.n.pattern;
  return st;
}

function plainTextOfDoc(p) {
  const ds = p && p.body && typeof p.body.dataStream === 'string' ? p.body.dataStream : '';
  return ds.replace(/\r\n$/, '').replace(/\r/g, '\n').replace(/\n$/, '');
}
const parseJson = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };
function resourceOf(snap, name) {
  const r = (snap.resources || []).find((x) => x && x.name === name);
  return r ? parseJson(r.data) : null;
}

// snap: Univer IWorkbookData. opts.formulaOf(sheetId,r,c) -> 공유 수식 칸의 수식 글(없으면 null)
// theme: 원본의 테마 XML(49단계). 도형과 차트의 테마 색이 저장 뒤에도 같게 한다
export function snapshotToExcel(snap, { formulaOf, creator = 'AllDoc', theme = null, tables = [] } = {}) {
  const ex = new ExcelJS.Workbook();
  ex.creator = creator;
  if (theme) ex._themes = { theme1: theme };
  ex.created = new Date();
  const styleCache = new Map();
  const excelStyle = (s) => {
    let key;
    let u;
    if (typeof s === 'string') { key = 'i:' + s; u = snap.styles && snap.styles[s]; } else { key = 'o:' + JSON.stringify(s); u = s; }
    if (!u) return null;
    if (!styleCache.has(key)) styleCache.set(key, univerStyleToExcel(u));
    return styleCache.get(key);
  };
  const dvs = resourceOf(snap, 'SHEET_DATA_VALIDATION_PLUGIN') || {};
  const cfs = resourceOf(snap, 'SHEET_CONDITIONAL_FORMATTING_PLUGIN') || {};
  const notes = resourceOf(snap, 'SHEET_NOTE_PLUGIN') || {};
  const filters = resourceOf(snap, 'SHEET_FILTER_PLUGIN') || {};
  const order = (snap.sheetOrder && snap.sheetOrder.length ? snap.sheetOrder : Object.keys(snap.sheets || {}));
  const usedNames = new Set();
  const sheetNameById = {};
  for (const sid of order) {
    const sh = snap.sheets[sid];
    if (!sh) continue;
    let nm = String(sh.name || sid).replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Sheet';
    let k = 2;
    while (usedNames.has(nm.toLowerCase())) nm = nm.slice(0, 28) + '_' + k++;
    usedNames.add(nm.toLowerCase());
    sheetNameById[sid] = nm;
  }
  const digit = digitWidth(snap.custom && snap.custom.xlFont);
  for (const sid of order) {
    const sh = snap.sheets[sid];
    if (!sh) continue;
    const ws = ex.addWorksheet(sheetNameById[sid], {
      state: sh.hidden ? 'hidden' : 'visible',
      properties: { tabColor: sh.tabColor && toArgb(sh.tabColor) ? { argb: toArgb(sh.tabColor) } : undefined },
    });
    // 열리는 파일의 기본 열 너비가 달랐으면 지킨다(CSV 와 새 시트의 화면용 너비는 적지 않는다)
    if (sh.custom && sh.custom.xlColW && sh.defaultColumnWidth === sh.custom.xlColW) ws.properties.defaultColWidth = pxToWidth(sh.defaultColumnWidth, digit);
    const view = { showGridLines: sh.showGridlines !== 0 };
    if (sh.zoomRatio && sh.zoomRatio !== 1) view.zoomScale = Math.round(sh.zoomRatio * 100);
    const fz = sh.freeze;
    if (fz && (fz.xSplit > 0 || fz.ySplit > 0)) {
      Object.assign(view, { state: 'frozen', xSplit: fz.xSplit || 0, ySplit: fz.ySplit || 0, topLeftCell: addr(fz.ySplit || 0, fz.xSplit || 0) });
    }
    ws.views = [view];
    // 열
    for (const [ci, cd] of Object.entries(sh.columnData || {})) {
      if (!cd) continue;
      const col = ws.getColumn(Number(ci) + 1);
      if (cd.w && cd.w > 0) { const w = pxToWidth(cd.w, digit); col.width = w === 9 ? 9.0001 : w; } // ExcelJS 는 9 를 "정하지 않음"으로 본다
      if (cd.hd) col.hidden = true;
      const cs = cd.s ? excelStyle(cd.s) : null;
      if (cs) col.style = cs;
    }
    // 행 높이, 숨김
    for (const [ri, rd] of Object.entries(sh.rowData || {})) {
      if (!rd) continue;
      const hasH = rd.h && rd.h > 0 && rd.ia !== 1;
      if (!hasH && !rd.hd) continue;
      const row = ws.getRow(Number(ri) + 1);
      if (hasH) row.height = pxToPt(rd.h);
      else row.height = 15; // 셀이 없는 숨김 행은 높이가 없으면 ExcelJS 가 쓰지 않는다
      if (rd.hd) row.hidden = true;
    }
    // 셀
    const sharedF = [];
    for (const [ri, rowCells] of Object.entries(sh.cellData || {})) {
      for (const [ci, cell] of Object.entries(rowCells || {})) {
        if (!cell) continue;
        const r0 = Number(ri); const c0 = Number(ci);
        const xc = ws.getCell(r0 + 1, c0 + 1);
        let formula = typeof cell.f === 'string' && cell.f ? cell.f : null;
        if (!formula && cell.si && formulaOf) formula = formulaOf(sid, r0, c0) || null;
        if (!formula && cell.si) sharedF.push([r0, c0]);
        let val = cell.v;
        let rich = null;
        if (cell.p && !formula) {
          rich = docToRich(cell.p);
          if (!rich.runs && !rich.url) { if (val === undefined || val === null) val = rich.text; rich = null; }
        }
        if ((val === undefined || val === null) && cell.p && !rich) val = plainTextOfDoc(cell.p);
        let result;
        if (cell.t === 3) result = typeof val === 'string' ? /^true$/i.test(val) : !!val;
        else if (cell.t === 2 || typeof val === 'number') result = typeof val === 'string' ? Number(val) : val;
        else if (val !== undefined && val !== null) result = String(val).replace(/\r/g, '\n');
        if (rich) {
          const link = rich.url && safeUrl(rich.url) ? rich.url : null;
          if (link) xc.value = { text: rich.text, hyperlink: link };
          else xc.value = { richText: rich.runs };
        } else if (formula) {
          const ft = tableRefs(addFnPrefix(String(formula).replace(/^=/, '')), tables, sid, r0, c0);
          if (typeof result === 'string' && ERR_RE.test(result)) xc.value = { formula: ft, result: { error: result } };
          else xc.value = result === undefined || (typeof result === 'number' && !Number.isFinite(result)) ? { formula: ft } : { formula: ft, result };
        } else if (result !== undefined) {
          if (typeof result === 'string' && ERR_RE.test(result)) xc.value = { error: result };
          else xc.value = result;
        }
        const stl = cell.s ? excelStyle(cell.s) : null;
        if (stl) xc.style = stl;
      }
    }
    // 병합(덮인 칸 값은 지운 뒤 합친다)
    for (const m of sh.mergeData || []) {
      if (m.endRow < m.startRow || m.endColumn < m.startColumn) continue;
      if (m.endRow === m.startRow && m.endColumn === m.startColumn) continue;
      try { ws.mergeCells(m.startRow + 1, m.startColumn + 1, m.endRow + 1, m.endColumn + 1); } catch { /* 겹친 병합은 건너뜀 */ }
    }
    // 메모(값도 서식도 없는 칸에 달린 메모는 ExcelJS 가 버리므로, 눈에 보이지 않는 정렬 서식을 하나 둔다)
    for (const [ri, byCol] of Object.entries(notes[sid] || {})) {
      for (const [ci, n] of Object.entries(byCol || {})) {
        if (!n || !n.note) continue;
        const xc = ws.getCell(Number(ri) + 1, Number(ci) + 1);
        if (xc.type === 0 && !(xc.style && Object.keys(xc.style).length)) xc.style = { alignment: { vertical: 'bottom' } };
        xc.note = String(n.note);
      }
    }
    // 데이터 유효성
    for (const dv of dvs[sid] || []) {
      const mk = (() => {
        const q = (x) => (x == null ? undefined : String(x));
        const base = { allowBlank: dv.allowBlank !== false, showErrorMessage: !!dv.showErrorMessage, errorStyle: dv.errorStyle === 1 ? 'warning' : dv.errorStyle === 2 ? 'information' : 'stop', error: q(dv.error), errorTitle: q(dv.errorTitle), showInputMessage: !!dv.showInputMessage, prompt: q(dv.prompt), promptTitle: q(dv.promptTitle) };
        if (dv.type === 'list') {
          const f = String(dv.formula1 || '');
          return { ...base, type: 'list', formulae: [f.startsWith('=') ? f.slice(1) : '"' + f.replace(/"/g, '""') + '"'] };
        }
        if (['whole', 'decimal', 'textLength', 'date'].includes(dv.type)) return { ...base, type: dv.type, operator: dv.operator || 'between', formulae: [dv.formula1, ...(dv.formula2 != null && dv.formula2 !== '' ? [dv.formula2] : [])].map((x) => (Number.isFinite(Number(x)) && x !== '' ? Number(x) : String(x))) };
        if (dv.type === 'custom') return { ...base, type: 'custom', formulae: [String(dv.formula1 || '').replace(/^=/, '')] };
        return null;
      })();
      if (!mk) continue;
      for (const rg of dv.ranges || []) {
        if ((rg.endRow - rg.startRow + 1) * (rg.endColumn - rg.startColumn + 1) > 200000) continue;
        for (let r = rg.startRow; r <= rg.endRow; r++) for (let c = rg.startColumn; c <= rg.endColumn; c++) ws.getCell(r + 1, c + 1).dataValidation = mk;
      }
    }
    // 조건부 서식
    for (const cf of cfs[sid] || []) {
      const ref = (cf.ranges || []).map(rangeText).join(' ');
      if (!ref || !cf.rule) continue;
      const rule = cf.rule;
      const style = (() => {
        const s = rule.style || {};
        const o = {};
        if (s.bg && toArgb(s.bg.rgb)) o.fill = { type: 'pattern', pattern: 'solid', bgColor: { argb: toArgb(s.bg.rgb) } };
        const font = {};
        if (s.cl && toArgb(s.cl.rgb)) font.color = { argb: toArgb(s.cl.rgb) };
        if (s.bl) font.bold = true;
        if (s.it) font.italic = true;
        if (Object.keys(font).length) o.font = font;
        return o;
      })();
      let rl = null;
      if (rule.type === 'highlightCell' && rule.subType === 'number' && rule.operator) {
        const vals = Array.isArray(rule.value) ? rule.value : [rule.value];
        rl = { type: 'cellIs', operator: rule.operator, formulae: vals.map(String), priority: 1, style };
      } else if (rule.type === 'highlightCell' && rule.subType === 'formula') {
        rl = { type: 'expression', formulae: [addFnPrefix(String(rule.value).replace(/^=/, ''))], priority: 1, style };
      } else if (rule.type === 'highlightCell' && rule.subType === 'text' && rule.operator === 'containsText') {
        const first = addr(cf.ranges[0].startRow, cf.ranges[0].startColumn);
        rl = { type: 'containsText', operator: 'containsText', text: String(rule.value), formulae: ['NOT(ISERROR(SEARCH("' + String(rule.value).replace(/"/g, '""') + '",' + first + ')))'], priority: 1, style };
      } else if (rule.type === 'colorScale' && Array.isArray(rule.config) && rule.config.length >= 2) {
        const cfvo = rule.config.map((c) => writeCfvo(c.value));
        if (cfvo.every(Boolean)) rl = { type: 'colorScale', priority: 1, cfvo, color: rule.config.map((c) => ({ argb: toArgb(c.color) || 'FFFFFFFF' })) };
      } else if (rule.type === 'dataBar' && rule.config && rule.config.min && rule.config.max) {
        const k = rule.config;
        const v = (x, end) => writeCfvo(x) || { type: end };
        const same = String(k.nativeColor).toLowerCase() === String(k.positiveColor).toLowerCase();
        // 확장 정보(gradient: false)를 늘 쓰게 하면 단색과 음수 색도 남는다. 그러데이션은 기본 형식으로 적는다
        rl = { type: 'dataBar', priority: 1, cfvo: [v(k.min, 'min'), v(k.max, 'max')], color: { argb: toArgb(k.positiveColor) || 'FF638EC6' }, gradient: !!k.isGradient, ...(k.isGradient ? {} : { minLength: 0, maxLength: 100, negativeBarColorSameAsPositive: same, ...(same ? {} : { negativeFillColor: { argb: toArgb(k.nativeColor) || 'FFFF0000' } }) }) };
      }
      else if (rule.type === 'iconSet' && Array.isArray(rule.config)) rl = iconRuleToExcel(rule);
      else if (rule.type === 'highlightCell') rl = otherRule(rule, cf.ranges, style);
      if (!rl) continue;
      (ws.conditionalFormattings ||= []).push({ ref, rules: [rl] });
    }
    // 자동 필터
    const flt = filters[sid];
    if (flt && flt.ref) ws.autoFilter = rangeText(flt.ref);
    // 인쇄 설정(원본에서 가져온 것)
    const keep = sh.custom && sh.custom.xl;
    if (keep && keep.pageSetup) { try { Object.assign(ws.pageSetup, keep.pageSetup); } catch { /* 무시 */ } }
    if (keep && keep.headerFooter) { try { Object.assign(ws.headerFooter, keep.headerFooter); } catch { /* 무시 */ } }
    void sharedF;
  }
  return ex;
}

// 이름 정의: Univer 쪽 기록이 있으면 그것이 정본(사용자가 지웠거나 바꿨을 수 있다). kept 는 Univer 에 넣지 못해 따로 둔 것
function namesOf(snap, kept = [], tables = []) {
  const order = snap.sheetOrder || Object.keys(snap.sheets);
  const titles = order.map((id) => snap.sheets[id].name);
  const dnRes = resourceOf(snap, 'SHEET_DEFINED_NAME_PLUGIN');
  const all = [];
  const add = (n) => {
    const one = { name: n.name, ref: tableRefs(addFnPrefix(String(n.ref).replace(/^=/, '').trim()), tables), hidden: !!n.hidden };
    if (n.sid) { one.index = order.indexOf(n.sid); if (one.index < 0) return; }
    if (okName(one, titles, true) && !tables.some((t) => t.name.toLowerCase() === one.name.toLowerCase()) && !all.some((x) => x.name.toLowerCase() === one.name.toLowerCase() && x.index === one.index)) all.push(one);
  };
  if (dnRes && typeof dnRes === 'object') {
    for (const unit of Object.values(dnRes)) {
      const list = unit && typeof unit === 'object' && typeof unit.name === 'string' ? [unit] : Object.values(unit || {});
      for (const dn of list) if (dn && dn.name && dn.formulaOrRefString) add({ name: dn.name, ref: dn.formulaOrRefString, hidden: dn.hidden, sid: dn.localSheetId && dn.localSheetId !== 'AllDefaultWorkbook' ? dn.localSheetId : null });
    }
  } else for (const n of (snap.custom && snap.custom.xlNames) || []) add(n);
  for (const n of kept) add(n);
  return all;
}

export async function snapshotToXlsxBytes(source, opts) {
  const { snap, list: tables } = planTables(source); // 56단계
  const ex = snapshotToExcel(snap, { ...opts, tables });
  let buf = new Uint8Array(await ex.xlsx.writeBuffer());
  if (ex.worksheets.some((ws) => (ws.conditionalFormattings || []).length)) buf = await restoreOver(buf);
  buf = await writeNames(buf, namesOf(snap, opts && opts.names, tables));
  const order = (snap.sheetOrder && snap.sheetOrder.length ? snap.sheetOrder : Object.keys(snap.sheets)).filter((id) => snap.sheets[id]);
  const wsOf = (sid) => ex.worksheets[order.indexOf(sid)];
  buf = await writeFilters(buf, snap, (sid) => wsOf(sid).name, opts && opts.filters);
  buf = await writeTables(buf, tables, (sid) => wsOf(sid).name, (sid, r, c) => { const x = wsOf(sid).getCell(r + 1, c + 1); return { f: x.formula || '', v: x.text == null ? '' : String(x.text) }; });
  return writeBaseFont(buf, snap.custom && snap.custom.xlFont);
}

// 한 시트의 사용 범위를 글 2차원 배열로(내보내기·인쇄용): 숫자는 원래 값, 수식은 계산된 값
export function sheetToRows(snap, sheetId) {
  const sh = snap.sheets[sheetId];
  const rows = [];
  if (!sh) return rows;
  let maxR = -1; let maxC = -1;
  for (const [ri, rc] of Object.entries(sh.cellData || {})) {
    for (const [ci, c] of Object.entries(rc || {})) {
      if (c && ((c.v !== undefined && c.v !== null && c.v !== '') || c.p)) { if (Number(ri) > maxR) maxR = Number(ri); if (Number(ci) > maxC) maxC = Number(ci); }
    }
  }
  for (let r = 0; r <= maxR; r++) {
    const row = [];
    for (let c = 0; c <= maxC; c++) {
      const cell = sh.cellData && sh.cellData[r] && sh.cellData[r][c];
      let v = cell ? cell.v : undefined;
      if ((v === undefined || v === null) && cell && cell.p) v = plainTextOfDoc(cell.p);
      if (v === undefined || v === null) row.push('');
      else if (cell.t === 3) row.push(v === true || v === 1 || /^true$/i.test(String(v)) ? 'TRUE' : 'FALSE');
      else if (typeof v === 'number') row.push(String(Number(v.toPrecision(15))));
      else row.push(String(v).replace(/\r/g, '\n'));
    }
    rows.push(row);
  }
  return rows;
}
export { csvGuard, ExcelJS };
