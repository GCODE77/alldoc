// .csv / .tsv 읽기·쓰기(DOM 없음, Node 시험 가능). 수식으로 해석하지 않고 값으로만 읽는다.
// 저장은 읽은 방식을 그대로 따른다: 구분자(, ; 탭), 줄바꿈(CRLF/LF), BOM 유무. 인코딩이 CP949 였으면 UTF-8 로 저장하고 안내한다.
import { decodeText } from '../../txt/txt.js';
import { csvGuard } from '../../export/core.js';

export const MAX_CSV_CELLS = 4_000_000;
const CANON_NUM = /^-?(0|[1-9]\d{0,14})(\.\d{1,10})?$/;

export function detectDelimiter(text, ext) {
  if (ext === 'tsv') return '\t';
  // 따옴표 밖의 첫 몇 줄에서 가장 많이 나온 구분자
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQ = false;
  let lines = 0;
  for (let i = 0; i < text.length && lines < 5; i++) {
    const ch = text[i];
    if (ch === '"') inQ = !inQ;
    else if (!inQ) {
      if (ch === '\n') lines++;
      else if (ch in counts) counts[ch]++;
    }
  }
  if (counts['\t'] > 0 && counts['\t'] >= counts[','] && counts['\t'] >= counts[';']) return '\t';
  if (counts[';'] > counts[',']) return ';';
  return ',';
}

// RFC 4180 풍: 따옴표 안의 구분자·줄바꿈 허용, "" 는 따옴표 하나.
export function parseDelimited(text, delim = ',') {
  const rows = [];
  let row = [];
  let field = '';
  let inQ = false;
  let i = 0;
  const n = text.length;
  let wasQuoted = false;
  while (i < n) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQ = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === '' && !wasQuoted) { inQ = true; wasQuoted = true; i++; continue; }
    if (ch === delim) { row.push(wasQuoted ? { q: field } : field); field = ''; wasQuoted = false; i++; continue; }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(wasQuoted ? { q: field } : field); field = ''; wasQuoted = false;
      rows.push(row); row = []; i++; continue;
    }
    field += ch; i++;
  }
  if (field !== '' || wasQuoted || row.length) { row.push(wasQuoted ? { q: field } : field); rows.push(row); }
  return rows;
}

// 따옴표로 감싼 칸은 글자로 둔다(엑셀과 같게 숫자로 바꾸지 않음). 아닌 칸은 정규형 숫자일 때만 숫자.
function cellOf(raw) {
  const quoted = raw && typeof raw === 'object';
  const s = quoted ? raw.q : raw;
  if (s === '') return null;
  if (!quoted && CANON_NUM.test(s)) {
    const dec = s.includes('.') ? s.length - s.indexOf('.') - 1 : 0;
    const cell = { v: Number(s), t: 2 };
    if (dec > 0 && /0$/.test(s)) cell.s = { n: { pattern: '0.' + '0'.repeat(dec) } };
    return cell;
  }
  return { v: s, t: 1 };
}

export function csvToSnapshot(bytes, { name = 'book', ext = 'csv', sheetName } = {}) {
  const info = decodeText(bytes);
  const hadBom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const delim = detectDelimiter(info.text, ext);
  const rows = parseDelimited(info.text, delim);
  const cellData = {};
  let maxC = 0;
  let count = 0;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (row.length > maxC) maxC = row.length;
    for (let c = 0; c < row.length; c++) {
      const cell = cellOf(row[c]);
      if (!cell) continue;
      if (++count > MAX_CSV_CELLS) throw Object.assign(new Error('too many cells'), { code: 'too_many_cells' });
      (cellData[r] ||= {})[c] = cell;
    }
  }
  const sid = 'sheet1';
  const snapshot = {
    id: 'wb1',
    name,
    appVersion: '0.25.1',
    locale: 'koKR',
    styles: {},
    sheetOrder: [sid],
    sheets: { [sid]: { id: sid, name: sheetName || 'Sheet1', rowCount: Math.max(200, rows.length + 100), columnCount: Math.max(26, maxC + 6), defaultRowHeight: 20, defaultColumnWidth: 88, cellData } },
    resources: [],
  };
  return { snapshot, meta: { delim, bom: hadBom, eol: info.eol, encoding: info.encoding, note: info.note, rows: rows.length, cols: maxC } };
}

function field(v, delim, guard) {
  let s = v === null || v === undefined ? '' : String(v);
  if (guard) s = csvGuard(s);
  return s.includes(delim) || /["\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
// rows: 문자 2차원 배열. guardRows: 수식 결과 칸(좌표 'r,c')은 csvGuard 를 거친다.
export function toDelimited(rows, { delim = ',', eol = '\r\n', bom = false, guardCells } = {}) {
  const body = rows.map((row, r) => row.map((v, c) => field(v, delim, guardCells ? guardCells.has(r + ',' + c) : false)).join(delim)).join(eol) + (rows.length ? eol : '');
  return (bom ? '﻿' : '') + body;
}

// Univer 스냅숏 -> {rows, guardCells}. 숫자 칸에 "0.00" 모양 서식이 있으면 그 자릿수로 쓴다(원본 "1.50" 유지).
export function snapshotSheetToRows(snap, sheetId) {
  const sh = snap.sheets[sheetId];
  const rows = [];
  const guardCells = new Set();
  if (!sh || !sh.cellData) return { rows, guardCells };
  let maxR = -1;
  let maxC = -1;
  for (const [ri, rc] of Object.entries(sh.cellData)) {
    for (const [ci, c] of Object.entries(rc || {})) {
      if (c && c.v !== undefined && c.v !== null && c.v !== '') { if (+ri > maxR) maxR = +ri; if (+ci > maxC) maxC = +ci; }
    }
  }
  const styleOf = (s) => (typeof s === 'string' ? snap.styles && snap.styles[s] : s);
  for (let r = 0; r <= maxR; r++) {
    const row = [];
    for (let c = 0; c <= maxC; c++) {
      const cell = sh.cellData[r] && sh.cellData[r][c];
      let v = cell ? cell.v : undefined;
      if (v === undefined || v === null) { row.push(''); continue; }
      if (cell.t === 3) v = v === true || v === 1 || /^true$/i.test(String(v)) ? 'TRUE' : 'FALSE';
      else if (typeof v === 'number') {
        const st = styleOf(cell.s);
        const m = st && st.n && /^0\.(0+)$/.exec(st.n.pattern || '');
        v = m ? v.toFixed(m[1].length) : String(Number(v.toPrecision(15)));
      } else v = String(v).replace(/\r/g, '\n');
      if (cell.f && typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) guardCells.add(r + ',' + c);
      row.push(v);
    }
    rows.push(row);
  }
  return { rows, guardCells };
}

export function snapshotToCsvBytes(snap, sheetId, meta) {
  const { rows, guardCells } = snapshotSheetToRows(snap, sheetId);
  const bom = !!meta.bom || (meta.encoding && meta.encoding !== 'utf-8'); // 한글이 깨지지 않게, CP949 에서 온 파일은 BOM 을 붙인다
  return new TextEncoder().encode(toDelimited(rows, { delim: meta.delim || ',', eol: meta.eol || '\r\n', bom, guardCells }));
}
