// 56단계: 엑셀의 "표"(DOM 없음). ExcelJS 는 표를 고치거나 옮기지 못하므로 XML 을 직접 읽어 Univer 표로 띄우고, 저장할 때 다시 쓴다.
import JSZip from 'jszip';
import { foldedRows } from './outline.js';
import { decodeEntities, escapeAttr, escapeText } from '../../mindmap/xmlmini.js';
import { readRels, resolvePart, sheetPaths } from '../chart/chartxml.js';

const PLUGIN = 'SHEET_TABLE_PLUGIN';
const THEMES = 'SHEET_RANGE_THEME_MODEL_PLUGIN';
const PRE = 'table-custom-';
// 표의 열 이름에서 줄바꿈 같은 글자는 _x000a_ 로 적힌다
const unx = (s) => s.replace(/_x([0-9a-f]{4})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
const EMPTY = '__UNIVER_TABLE_FILTER_EMPTY__';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
// 앱의 기본 모양 -> 가장 비슷한 엑셀 모양
const NEAR = ['TableStyleMedium2', 'TableStyleMedium6', 'TableStyleMedium7', 'TableStyleMedium5', 'TableStyleMedium3', 'TableStyleMedium3'];

const raw = (s, k) => (new RegExp('\\s' + k + '="([^"]*)"').exec(s || '') || [])[1];
const attr = (s, k) => (raw(s, k) == null ? null : decodeEntities(raw(s, k)));
const yes = (v) => v === '1' || v === 'true';
const colName = (c) => { let s = ''; for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const colNum = (s) => [...s].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const refText = (r) => colName(r.startColumn) + (r.startRow + 1) + ':' + colName(r.endColumn) + (r.endRow + 1);
const resource = (snap, name) => { const r = (snap.resources || []).find((x) => x.name === name); try { return r ? JSON.parse(r.data) : null; } catch { return null; } };

// ---------- 58단계: 색으로 거른 조건 ----------
// 조건 XML 은 색을 styles.xml 의 dxf 번호로 가리킨다. 번호는 저장할 때 새로 매겨지므로 dxf 자체를 들고 다닌다
const DXF = /<dxf\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/dxf>)/g;
async function dxfList(zip) {
  const f = zip.file('xl/styles.xml');
  return ((/<dxfs\b[^>]*[^/]>([\s\S]*?)<\/dxfs>/.exec(f ? await f.async('string') : '') || [])[1] || '').match(DXF) || [];
}
// 조건 XML -> { fx, dxf } 또는 null(그대로 옮길 수 없음: 색을 못 찾거나 이름표 붙은 확장)
function rawRule(inner, dxfs) {
  if (/<\/?\w+:/.test(inner)) return null;
  const id = raw(inner, 'dxfId');
  if (id == null) return { fx: inner };
  const dxf = dxfs[Number(id)];
  return dxf && !/<\/?\w+:/.test(dxf) ? { fx: inner, dxf } : null;
}
// dxf 를 styles.xml 에 더하고 조건의 번호를 바꾼다
async function dxfWriter(zip) {
  const f = zip.file('xl/styles.xml');
  let xml = f ? await f.async('string') : '';
  let n = (await dxfList(zip)).length;
  let hit = false;
  return {
    put(fx, dxf) {
      if (!dxf) return fx;
      if (!/<dxfs\b/.test(xml)) xml = /<tableStyles\b/.test(xml) ? xml.replace('<tableStyles', '<dxfs count="0"/><tableStyles') : xml.replace('</cellStyles>', '</cellStyles><dxfs count="0"/>');
      xml = xml.replace(/<dxfs\b[^>]*\/>/, '<dxfs count="0"></dxfs>').replace(/<dxfs\b[^>]*>/, '<dxfs count="' + (n + 1) + '">').replace('</dxfs>', () => dxf + '</dxfs>');
      hit = true;
      return fx.replace(/dxfId="\d+"/, 'dxfId="' + n++ + '"');
    },
    done() { if (hit) zip.file('xl/styles.xml', xml); },
  };
}
const argb = (s) => { const h = /^#([0-9a-f]{6})$/i.exec(s || ''); if (h) return 'FF' + h[1].toUpperCase(); const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(s || ''); return m ? 'FF' + m.slice(1, 4).map((x) => Number(x).toString(16).padStart(2, '0')).join('').toUpperCase() : null; };
// 앱에서 건 색 필터. 엑셀은 열마다 색 하나만 받는다. 여러 색은 옮기지 못한다
function colorRule(q) {
  const fill = (q && q.cellFillColors) || [];
  const font = (q && q.cellTextColors) || [];
  if (fill.length + font.length !== 1) return null;
  if (fill.length && fill[0] == null) return { fx: '<colorFilter dxfId="0"/>', dxf: '<dxf><fill><patternFill patternType="none"><fgColor indexed="64"/><bgColor indexed="65"/></patternFill></fill></dxf>' }; // 채우기 없음
  const c = argb(fill.length ? fill[0] : font[0]);
  if (!c) return null;
  return fill.length ? { fx: '<colorFilter dxfId="0"/>', dxf: '<dxf><fill><patternFill patternType="solid"><fgColor rgb="' + c + '"/><bgColor rgb="' + c + '"/></patternFill></fill></dxf>' } : { fx: '<colorFilter dxfId="0" cellColor="0"/>', dxf: '<dxf><font><color rgb="' + c + '"/></font></dxf>' };
}

// 59단계: 그대로 들고 있는 조건을 화면의 필터로 보여 준다. 남은 줄의 색이나 값 목록으로 바꾸고,
// 다시 걸러도 숨은 줄이 똑같을 때만 쓴다(아니면 null: 줄만 숨긴 채 둔다). format(무늬, 수) 는 화면과 같은 표시 글자
// q.values: 원래 값 목록(대소문자와 소수 끝자리가 칸과 다를 수 있어 칸의 글자로 바꾼다)
function viewOf(snap, sid, g, cols, format, table) {
  const sh = snap.sheets[sid];
  const cellAt = (r, c) => (sh.cellData[r] || {})[c] || {};
  const styleAt = (x) => (typeof x.s === 'string' ? (snap.styles || {})[x.s] : x.s) || {};
  const texts = (x) => {
    if (x.p) return [plain(x).replace(/\n/g, '')];
    if (x.v == null || x.v === '') return [null];
    if (x.t === 3) return [x.v ? 'TRUE' : 'FALSE'];
    if (typeof x.v !== 'number') return [table ? String(x.v) : String(x.v).replace(/[\r\n]/g, '')];
    const n = styleAt(x).n;
    return n && n.pattern && n.pattern !== 'General' && format ? ['ko', 'en'].map((lang) => format(n.pattern, x.v, lang)) : [String(x.v)];
  };
  const rgb = (x, k) => { const a = argb((styleAt(x)[k] || {}).rgb); return a ? 'rgb(' + [2, 4, 6].map((i) => parseInt(a.slice(i, i + 2), 16)).join(',') + ')' : k === 'cl' ? 'rgb(0,0,0)' : null; };
  const open = []; const shut = []; const folded = foldedRows(sh); // 67단계: 접어서 숨은 줄은 필터와 상관없다
  for (let r = g.startRow + 1; r <= g.endRow; r++) if (!folded.has(r)) (sh.rowData[r] && sh.rowData[r].hd ? shut : open).push(r);
  if ((!open.length || !shut.length) && cols.some((q) => !q.values)) return null;
  const out = []; const pass = [];
  for (const q of cols) {
    const c = g.startColumn + q.colId;
    const color = !table && /^\s*<colorFilter\b/.test(q.fx) ? (/\scellColor="(?:0|false)"/.test(q.fx) ? 'cl' : 'bg') : '';
    if (color) {
      const one = rgb(cellAt(open[0], c), color);
      if (open.some((r) => rgb(cellAt(r, c), color) !== one)) return null;
      out.push({ colId: q.colId, colorFilters: { [color === 'bg' ? 'cellFillColors' : 'cellTextColors']: [one] } });
      pass.push((r) => rgb(cellAt(r, c), color) === one);
      continue;
    }
    if (!q.values && open.some((r) => cellAt(r, c).f || cellAt(r, c).si)) return null; // 다시 계산하면 값이 달라질 수 있다
    const seen = new Set(open.flatMap((r) => texts(cellAt(r, c))));
    let set = seen;
    if (q.values) {
      const low = (v) => (v == null || v === EMPTY ? null : String(v).toLowerCase());
      const want = new Set(q.values.map(low));
      const all = new Set([...open, ...shut].flatMap((r) => texts(cellAt(r, c))));
      const have = new Set([...all].map(low));
      set = new Set([...q.values.filter((v) => !have.has(low(v))).map((v) => (v === EMPTY ? null : v)), ...[...all].filter((v) => want.has(low(v))), ...seen]);
    }
    const list = [...set].filter((v) => v != null);
    out.push({ colId: q.colId, filters: { ...(set.has(null) ? { blank: true } : {}), filters: list } });
    pass.push((r) => texts(cellAt(r, c)).some((v) => set.has(v)));
  }
  return shut.every((r) => pass.some((f) => !f(r))) ? out : null;
}
const sameView = (a, b) => { const k = (l) => JSON.stringify([...l].sort((x, y) => x.colId - y.colId).map((c) => [c.colId, c.filters ? [!!c.filters.blank, c.filters.filters || []] : c.colorFilters ? [c.colorFilters.cellFillColors || 0, c.colorFilters.cellTextColors || 0] : c.customFilters || 0])); return k(a) === k(b); };
// 시트 필터에 보여 줄 조건을 넣는다. 넣었으면 그 조건을 돌려준다(저장할 때 바뀌었는지 견준다)
export function showKept(snap, sid, cols, format) {
  const res = (snap.resources || []).find((x) => x.name === 'SHEET_FILTER_PLUGIN');
  const data = res && JSON.parse(res.data);
  const f = data && data[sid];
  const view = f && f.ref ? viewOf(snap, sid, f.ref, cols.map((c) => ({ colId: c.colId, fx: c.rule.fx, values: c.values })), format, false) : null;
  if (!view) return null;
  filtersToSnapshot(snap, new Map([[sid, view]]), (x) => x);
  return view.map((c) => ({ ...c, colId: c.colId + f.ref.startColumn }));
}

// -> { tables: [{ sheet, name, range(합계 행 뺌), style, columns: [{ name, meta, values }], meta }], lost }
export async function readTables(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const tables = [];
  let lost = 0;
  let rules = 0; // 옮기지 못하는 필터 조건
  const dxfs = await dxfList(zip);
  for (const [sheet, path] of await sheetPaths(zip)) {
    if (!path) continue;
    for (const r of (await readRels(zip, path)).filter((x) => x.type === 'table' && !x.ext)) {
      const f = zip.file(resolvePart(path, r.target));
      const xml = f ? await f.async('string') : '';
      const head = (/<table\b[^>]*>/.exec(xml) || [])[0];
      const m = /^([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)$/.exec(raw(head, 'ref') || '');
      const cols = [...xml.matchAll(/<tableColumn\b([^>]*?)(?:\/>|>([\s\S]*?)<\/tableColumn>)/g)];
      // 머리글 없는 표, 바깥 자료와 이어진 표는 옮기지 못한다
      if (!m || raw(head, 'headerRowCount') === '0' || raw(head, 'tableType') || cols.length !== colNum(m[3]) - colNum(m[1]) + 1) { lost++; continue; }
      const totals = Number(raw(head, 'totalsRowCount')) > 0;
      const af = /<autoFilter\b[^>]*?(?:\/>|>([\s\S]*?)<\/autoFilter>)/.exec(xml);
      const fc = new Map([...((af && af[1]) || '').matchAll(/<filterColumn\b([^>]*?)(?:\/>|>([\s\S]*?)<\/filterColumn>)/g)].map((x) => [Number(raw(x[1], 'colId')), x]));
      const style = /<tableStyleInfo\b[^>]*>/.exec(xml);
      const columns = cols.map(([, a, body], i) => {
        const inner = (fc.get(i) || [])[2] || '';
        const list = /^\s*<filters\b([^>]*?)(?:\/>|>([\s\S]*?)<\/filters>)\s*$/.exec(inner);
        const simple = list && !/<dateGroupItem\b/.test(list[2] || '');
        const values = simple ? [...(list[2] || '').matchAll(/<filter\b[^>]*>/g)].map((x) => attr(x[0], 'val') || '').concat(yes(raw(list[1], 'blank')) ? [EMPTY] : []) : null;
        const keep = inner ? rawRule(inner, dxfs) : null; // 값 목록도 들고 있다가 화면에서 똑같이 거를 수 없으면 그대로 적는다
        if (inner && !simple && !keep) rules++;
        const calc = /<calculatedColumnFormula\b[^>]*>([\s\S]*?)<\/calculatedColumnFormula>/.exec(body || '');
        return { name: unx(attr(a, 'name') || ''), values, meta: { ...(calc ? { calc: decodeEntities(calc[1]) } : {}), ...(attr(a, 'totalsRowFunction') ? { fn: attr(a, 'totalsRowFunction') } : {}), ...(!simple && keep ? keep : {}) }, ...(simple && keep ? { keep } : {}) };
      });
      tables.push({
        sheet, name: attr(head, 'displayName') || attr(head, 'name') || 'Table', columns, style: attr(style && style[0], 'name') || '',
        range: { startRow: m[2] - 1, startColumn: colNum(m[1]), endRow: m[4] - 1 - (totals ? 1 : 0), endColumn: colNum(m[3]) },
        meta: { totals, filter: !af ? 'none' : fc.size && [...fc.values()].every((x) => yes(raw(x[1], 'hiddenButton'))) && fc.size === cols.length ? 'hidden' : 'on', opts: Object.fromEntries(['showFirstColumn', 'showLastColumn', 'showRowStripes', 'showColumnStripes'].map((k) => [k, yes(raw(style && style[0], k)) ? 1 : 0])) },
      });
    }
  }
  return { tables, lost, rules };
}

const mix = (hex, to, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k) + to * k).toString(16).padStart(2, '0')).join('').toUpperCase();
// 엑셀의 표 모양 이름 -> 화면에 쓸 색. palette: 테마 색 열두 개
export function themeStyle(name, stripes, palette) {
  const colors = palette.map((c) => (c.startsWith('#') ? c : '#' + c));
  const m = /^TableStyle(Light|Medium|Dark)(\d+)$/.exec(name);
  const n = m ? Number(m[2]) : 0;
  const k = (n - 1) % 7;
  const main = m && k > 0 ? colors[3 + k] : '#000000';
  const line = { s: 1, cl: { rgb: main } };
  const tint = (t) => (main === '#000000' ? mix('#000000', 255, t === 0.8 ? 0.85 : 0.65) : mix(main, 255, t));
  const head = { bl: 1, bd: { t: line, b: line } };
  const fill = (rgb, cl) => ({ bg: { rgb }, ...(cl ? { cl: { rgb: cl } } : {}) });
  let one = null; let two = null; let top = head;
  if (m && m[1] === 'Light') { one = n > 7 && n < 15 ? null : fill(tint(0.8)); if (n > 7 && n < 15) top = { ...head, ...fill(main, '#FFFFFF') }; }
  else if (m && m[1] === 'Medium') {
    if (n < 8) { top = { ...head, ...fill(main, '#FFFFFF') }; one = fill(tint(0.8)); }
    else if (n < 15) { top = { ...head, ...fill(main, '#FFFFFF') }; one = fill(tint(0.6)); two = fill(tint(0.8)); }
    else if (n < 22) { top = { ...head, ...fill(main, '#FFFFFF') }; one = fill('#D9D9D9'); }
    else { top = { ...head, ...fill(tint(0.8)) }; one = fill(tint(0.6)); two = fill(tint(0.8)); }
  } else if (m) {
    if (n < 8) { const d = main === '#000000' ? '#737373' : main; top = { ...head, ...fill('#000000', '#FFFFFF') }; one = fill(mix(d, 0, 0.25), '#FFFFFF'); two = fill(d, '#FFFFFF'); }
    else { top = { ...head, ...fill(n === 8 ? '#000000' : colors[[5, 7, 9][n - 9] ?? 5], '#FFFFFF') }; const b = n === 8 ? '#000000' : colors[[4, 6, 8][n - 9] ?? 4]; one = fill(mix(b, 255, n === 8 ? 0.65 : 0.6)); two = fill(mix(b, 255, n === 8 ? 0.85 : 0.8)); }
  } else top = {};
  if (!stripes) one = two;
  return { name: PRE + (name || 'none') + (stripes ? '' : '~'), headerRowStyle: top, ...(one ? { firstRowStyle: one } : {}), ...(two ? { secondRowStyle: two } : {}), ...(m ? { lastRowStyle: { bd: { b: line } } } : {}) };
}

// 읽은 표를 스냅샷에 넣는다. 값 목록으로 거른 줄은 Univer 가 다시 거르므로 숨김을 푼다
export function tablesToSnapshot(snap, tables, sidOf, colors, format) {
  const data = {};
  const styles = {};
  tables.forEach((tb, i) => {
    const sid = sidOf(tb.sheet);
    if (!sid) return;
    const st = themeStyle(tb.style, tb.meta.opts.showRowStripes, colors);
    styles[st.name] = st;
    if (tb.columns.some((c) => c.meta.fx || c.values)) {
      const own = tb.columns.map((c, colId) => ({ colId, fx: c.meta.fx || '', values: c.values })).filter((c) => c.fx || c.values);
      const view = viewOf(snap, sid, tb.range, own, format, true);
      if (view) for (const v of view) {
        const c = tb.columns[v.colId];
        c.values = v.filters.filters.concat(v.filters.blank ? [EMPTY] : []);
        c.meta = { ...c.meta, ...(c.keep || {}), view: true };
      } else for (const c of tb.columns) if (c.keep) { c.values = null; c.meta = { ...c.meta, ...c.keep }; } // 숨은 줄은 숨긴 채로, 조건은 그대로
    }
    // 화면의 표 필터는 서식 없는 수를 글자가 아니라 수로 견준다
    tb.columns.forEach((c, k) => {
      if (!c.values) return;
      const set = new Set(c.values);
      const nums = new Set(); const words = new Set();
      for (let r = tb.range.startRow + 1; r <= tb.range.endRow; r++) {
        const x = ((snap.sheets[sid].cellData[r] || {})[tb.range.startColumn + k]) || {};
        const n = ((typeof x.s === 'string' ? (snap.styles || {})[x.s] : x.s) || {}).n;
        const v = plain(x);
        if (!set.has(v)) continue;
        if (typeof x.v === 'number' && !x.p && x.t !== 3 && !(n && n.pattern && n.pattern !== 'General')) nums.add(x.v); else words.add(v);
      }
      const texts = new Set([...nums].map(String));
      c.values = c.values.filter((v) => words.has(v) || !texts.has(v)).concat([...nums]);
      if (c.meta.view) c.meta = { ...c.meta, view: JSON.stringify(c.values) };
    });
    const listed = tb.columns.some((c) => c.values);
    if (listed && !tb.columns.some((c) => c.meta.fx && !c.meta.view)) {
      const rows = snap.sheets[sid].rowData || {}; const folded = foldedRows(snap.sheets[sid]);
      for (let r = tb.range.startRow + 1; r <= tb.range.endRow; r++) if (rows[r] && rows[r].hd && !folded.has(r)) rows[r] = { ...rows[r], hd: 0 };
    }
    (data[sid] ||= { tables: [] }).tables.push({
      id: 'xltable' + (i + 1), name: tb.name, range: tb.range, options: { showHeader: true, showFooter: false, tableStyleId: st.name }, meta: { ...tb.meta, style: tb.style },
      columns: tb.columns.map((c, k) => ({ id: 'c' + (k + 1), displayName: c.name, dataType: 'none', formula: '', meta: c.meta, style: {} })),
      filters: { tableColumnFilterList: tb.columns.map((c) => (c.values ? { filterType: 'manual', values: c.values, isAllSelected: false } : null)) },
    });
  });
  if (!Object.keys(data).length) return;
  snap.resources.push({ name: PLUGIN, data: JSON.stringify(data) }, { name: THEMES, data: JSON.stringify({ rangeThemeStyleRuleMap: {}, rangeThemeStyleMapJson: styles }) });
}

const CMP = { equal: 'equal', notEqual: 'notEqual', greaterThan: 'greaterThan', greaterThanOrEqual: 'greaterThanOrEqual', lessThan: 'lessThan', lessThanOrEqual: 'lessThanOrEqual' };
const WILD = { contains: ['equal', '*', '*'], notContains: ['notEqual', '*', '*'], startsWith: ['equal', '', '*'], endsWith: ['equal', '*', ''] };
// Univer 의 거르기 -> filterColumn 속 XML. 옮길 수 없으면 ''(숨은 줄은 숨은 채로 남는다)
export function filterXml(f) {
  if (!f) return '';
  if (f.filterType === 'manual') {
    if (f.isAllSelected) return '';
    const vals = [...new Set((f.values || []).map(String))];
    return '<filters' + (vals.includes(EMPTY) ? ' blank="1"' : '') + '>' + vals.filter((v) => v !== EMPTY).map((v) => '<filter val="' + escapeAttr(v) + '"/>').join('') + '</filters>';
  }
  const q = f.filterInfo || {};
  if (q.conditionType !== 'number' && q.conditionType !== 'string') return '';
  const one = (op, v) => '<customFilter' + (op === 'equal' ? '' : ' operator="' + op + '"') + ' val="' + escapeAttr(String(v)) + '"/>';
  const v = q.expectedValue;
  if (q.compareType === 'between' && Array.isArray(v)) return '<customFilters and="1">' + one('greaterThanOrEqual', Math.min(...v)) + one('lessThanOrEqual', Math.max(...v)) + '</customFilters>';
  if (Array.isArray(v) || v == null) return '';
  if (CMP[q.compareType]) return '<customFilters>' + one(CMP[q.compareType], v) + '</customFilters>';
  const w = WILD[q.compareType];
  return w ? '<customFilters>' + one(w[0], w[1] + v + w[2]) + '</customFilters>' : '';
}

const OKNAME = /^[\p{L}_\\][\p{L}\p{N}\p{M}_.\\]*$/u;
const plain = (c) => { if (!c) return ''; if (c.v != null) return String(c.v); const d = c.p && c.p.body && c.p.body.dataStream; return d ? d.replace(/\r\n$/, '').replace(/\r/g, '\n') : ''; };
// 저장 준비: 머리글 칸을 열 이름과 맞추고(다르면 엑셀이 파일을 고치려 든다), 거른 줄을 숨긴다. -> { snap, list }
// 시트의 자동 필터(표가 아닌 것). ExcelJS 는 범위만 옮기므로 조건을 따로 읽고 쓴다
export async function readFilters(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const found = new Map();
  const kept = new Map(); // 화면에서 다시 걸 수 없는 조건은 XML 그대로 두었다가 저장할 때 적는다
  const dxfs = await dxfList(zip);
  let lost = 0;
  for (const [sheet, path] of await sheetPaths(zip)) {
    const f = path && zip.file(path);
    if (!f) continue;
    const body = (/<\/sheetData>[\s\S]*?<autoFilter\b[^>]*[^/]>([\s\S]*?)<\/autoFilter>/.exec(await f.async('string')) || [])[1];
    if (!body) continue;
    const cols = [];
    const own1 = [];
    let bad = 0;
    for (const [, a, inner = ''] of body.matchAll(/<filterColumn\b([^>]*?)(?:\/>|>([\s\S]*?)<\/filterColumn>)/g)) {
      if (!inner.trim()) continue;
      const colId = Number(raw(a, 'colId'));
      const own2 = { colId, rule: rawRule(inner, dxfs) };
      own1.push(own2);
      const vals = /^\s*<filters\b([^>]*?)(?:\/>|>([\s\S]*?)<\/filters>)\s*$/.exec(inner);
      const own = /^\s*<customFilters\b([^>]*)>([\s\S]*?)<\/customFilters>\s*$/.exec(inner);
      if (vals && !/<dateGroupItem\b/.test(vals[2] || '')) {
        const list = [...(vals[2] || '').matchAll(/<filter\b[^>]*>/g)].map((x) => attr(x[0], 'val') || '');
        own2.values = list.concat(yes(raw(vals[1], 'blank')) ? [EMPTY] : []);
        cols.push({ colId, filters: { ...(yes(raw(vals[1], 'blank')) ? { blank: true } : {}), ...(list.length ? { filters: list } : {}) } });
      } else if (own) {
        const list = [...own[2].matchAll(/<customFilter\b[^>]*>/g)].map((x) => { const v = attr(x[0], 'val') || ''; const op = raw(x[0], 'operator'); return { val: v !== '' && op && op !== 'notEqual' && Number.isFinite(Number(v)) ? Number(v) : v, ...(op ? { operator: op } : {}) }; });
        cols.push({ colId, customFilters: { ...(yes(raw(own[1], 'and')) ? { and: 1 } : {}), customFilters: list } });
      } else bad++;
    }
    if (cols.length && !bad && own1.every((x) => x.rule && x.values)) kept.set(sheet, own1); // 모두 값 목록
    else if (cols.length && !bad) found.set(sheet, cols); // 일부만 옮기면 숨은 줄이 달라지므로 모두 될 때만
    else if (bad) { if (own1.every((x) => x.rule)) kept.set(sheet, own1); else lost += own1.length; }
  }
  return { found, lost, kept };
}
export function filtersToSnapshot(snap, found, sidOf) {
  const res = (snap.resources || []).find((x) => x.name === 'SHEET_FILTER_PLUGIN');
  if (!res) return;
  const data = JSON.parse(res.data);
  for (const [sheet, cols] of found) {
    const f = data[sidOf(sheet)];
    if (!f) continue;
    const rows = snap.sheets[sidOf(sheet)].rowData || {}; const folded = foldedRows(snap.sheets[sidOf(sheet)]);
    f.filterColumns = cols.map((c) => ({ ...c, colId: c.colId + f.ref.startColumn })); // 엑셀은 범위 안의 순서, Univer 는 시트의 열 번호
    f.cachedFilteredOut = [];
    for (let r = f.ref.startRow + 1; r <= f.ref.endRow; r++) if (rows[r] && rows[r].hd) { f.cachedFilteredOut.push(r); if (!folded.has(r)) rows[r] = { ...rows[r], hd: 0 }; }
  }
  res.data = JSON.stringify(data);
}
const columnXml = (c) => {
  if (c.filters) return '<filters' + (c.filters.blank ? ' blank="1"' : '') + '>' + (c.filters.filters || []).map((v) => '<filter val="' + escapeAttr(String(v)) + '"/>').join('') + '</filters>';
  const q = c.customFilters;
  return q ? '<customFilters' + (q.and ? ' and="1"' : '') + '>' + q.customFilters.map((x) => '<customFilter' + (x.operator && x.operator !== 'equal' ? ' operator="' + escapeAttr(x.operator) + '"' : '') + ' val="' + escapeAttr(String(x.val)) + '"/>').join('') + '</customFilters>' : '';
};
// 그대로 들고 있던 조건을 아직 쓸 수 있나: 앱에서 새로 거르지 않았고, 열이 그대로이고, 숨은 줄이 남아 있을 때
const keptFor = (snap, kept, sid, f) => {
  const k = kept && kept[sid];
  const now = f.filterColumns || [];
  if (!k || !f.ref || f.ref.endColumn - f.ref.startColumn !== k.to - k.from) return null;
  const by = f.ref.startColumn - k.from; // 왼쪽에 열을 넣거나 지웠으면 통째로 밀린다
  if (k.view ? !sameView(now, k.view.map((c) => ({ ...c, colId: c.colId + by }))) : now.length) return null;
  const rows = snap.sheets[sid].rowData || {};
  for (let r = f.ref.startRow + 1; r <= f.ref.endRow; r++) if (rows[r] && rows[r].hd) return k.cols;
  return null;
};
export async function writeFilters(bytes, snap, titleOf, kept) {
  const rulesOf = (sid, f) => keptFor(snap, kept, sid, f) || (f.filterColumns || []).map((c) => { const x = columnXml(c); return { colId: c.colId - f.ref.startColumn, rule: x ? { fx: x } : colorRule(c.colorFilters) }; }).filter((x) => x.rule).sort((a, b) => a.colId - b.colId);
  const todo = Object.entries(resource(snap, 'SHEET_FILTER_PLUGIN') || {}).filter(([sid, f]) => snap.sheets[sid] && f && rulesOf(sid, f).length);
  if (!todo.length) return bytes;
  const zip = await JSZip.loadAsync(bytes);
  const paths = await sheetPaths(zip);
  const dx = await dxfWriter(zip);
  for (const [sid, f] of todo) {
    const path = paths.get(titleOf(sid));
    if (!path || !zip.file(path)) continue;
    const cols = rulesOf(sid, f).map((c) => '<filterColumn colId="' + c.colId + '">' + dx.put(c.rule.fx, c.rule.dxf) + '</filterColumn>').join('');
    zip.file(path, (await zip.file(path).async('string')).replace(/<autoFilter\b([^>]*?)\/>/, (_, a) => '<autoFilter' + a + '>' + cols + '</autoFilter>'));
  }
  dx.done();
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export function planTables(snap, styleOfValue = (sid, r, c, cell) => plain(cell), kept = null) {
  const data = resource(snap, PLUGIN);
  const list = [];
  let dropped = 0;
  let rules = 0;
  const sheets = { ...snap.sheets };
  for (const [sid, f] of Object.entries(resource(snap, 'SHEET_FILTER_PLUGIN') || {})) {
    if (sheets[sid] && f) rules += (f.filterColumns || []).filter((c) => !columnXml(c) && !colorRule(c.colorFilters)).length;
    const k = sheets[sid] && f && f.ref && kept && kept[sid]; // 들고 있던 조건을 더는 쓸 수 없게 됐는데 줄은 숨어 있으면 알린다
    if (k && !k.view && !(f.filterColumns || []).length && !keptFor(snap, kept, sid, f)) {
      const rows = snap.sheets[sid].rowData || {};
      for (let r = f.ref.startRow + 1; r <= f.ref.endRow; r++) if (rows[r] && rows[r].hd) { rules += k.cols.length; break; }
    }
    if (!sheets[sid] || !f || !(f.cachedFilteredOut || []).length) continue;
    const rowData = { ...sheets[sid].rowData };
    for (const r of f.cachedFilteredOut) rowData[r] = { ...rowData[r], hd: 1 };
    sheets[sid] = { ...sheets[sid], rowData };
  }
  if (!data) return { snap: { ...snap, sheets }, list, dropped, rules };
  const used = new Set();
  for (const [sid, own] of Object.entries(data)) {
    const src = sheets[sid];
    if (!src || !own || !own.tables) continue;
    const sh = { ...src, cellData: { ...src.cellData }, rowData: { ...src.rowData } };
    sheets[sid] = sh;
    const taken = [];
    for (const tb of own.tables) {
      const g = tb.range;
      const meta = tb.meta || {};
      const hit = (a) => a.startRow <= g.endRow && a.endRow >= g.startRow && a.startColumn <= g.endColumn && a.endColumn >= g.startColumn;
      if (g.endRow <= g.startRow || taken.some(hit) || (sh.mergeData || []).some(hit)) { dropped++; continue; } // 엑셀이 받지 않는 표
      const below = sh.cellData[g.endRow + 1] || {};
      const foot = { ...g, startRow: g.endRow + 1, endRow: g.endRow + 1 };
      const onFoot = (a) => a.startRow <= foot.endRow && a.endRow >= foot.startRow && a.startColumn <= g.endColumn && a.endColumn >= g.startColumn;
      let totals = false;
      if (meta.totals && !taken.some(onFoot) && !(sh.mergeData || []).some(onFoot)) for (let c = g.startColumn; c <= g.endColumn; c++) { const x = below[c]; if (x && (plain(x) || x.f || x.si)) totals = true; }
      taken.push(totals ? { ...g, endRow: g.endRow + 1 } : g);
      rules += ((tb.filters && tb.filters.tableColumnFilterList) || []).filter((f) => f && !(f.filterType === 'manual' && f.isAllSelected) && !filterXml(f)).length;
      let name = String(tb.name || '').replace(/[^\p{L}\p{N}\p{M}_.\\]/gu, '_');
      if (!OKNAME.test(name) || /^[A-Za-z]{1,3}\d+$/.test(name) || /^(?:[rc]|r\d*c\d*)$/i.test(name)) name = '_' + name;
      const base = name; for (let k = 2; used.has(name.toLowerCase()); k++) name = base + '_' + k;
      used.add(name.toLowerCase());
      const row = { ...sh.cellData[g.startRow] };
      sh.cellData[g.startRow] = row;
      const seen = new Set();
      const cols = [];
      const cj = tb.columns || [];
      for (let c = g.startColumn; c <= g.endColumn; c++) {
        const j = cj[c - g.startColumn] || {};
        const now = styleOfValue(sid, g.startRow, c, row[c]);
        let nm = now || j.displayName || '열' + (c - g.startColumn + 1);
        const b = nm; for (let k = 2; seen.has(nm.toLowerCase()); k++) nm = b + k;
        seen.add(nm.toLowerCase());
        const cell = row[c] || {};
        if (typeof cell.v !== 'string' || cell.v !== nm || cell.f || cell.si) { if (!(cell.p && nm === now)) { const { f, si, p, ...rest } = cell; row[c] = { ...rest, v: nm, t: 1 }; } }
        cols.push({ name: nm, old: j.displayName || nm, meta: j.meta || {}, filter: (tb.filters && tb.filters.tableColumnFilterList || [])[c - g.startColumn] });
      }
      list.push({ sid, name, old: String(tb.name || ''), range: g, cols, meta, totals, styleId: (tb.options && tb.options.tableStyleId) || '' });
    }
    for (const r of own.tableFilteredOutRows || []) sh.rowData[r] = { ...sh.rowData[r], hd: 1 };
  }
  return { snap: { ...snap, sheets }, list, dropped, rules };
}

// 수식 속 표 주소를 저장할 모양으로: 바뀐 표와 열 이름을 따라가고, 없는 것은 #REF! 로 적는다(그대로 두면 엑셀이 파일이 손상되었다고 본다)
export function tableRefs(f, list, sid, r, c) {
  const text = String(f);
  if (!text.includes('[')) return text;
  const un = (s) => s.replace(/'(.)/g, '$1');
  const esc = (s) => s.replace(/['[\]#@]/g, "'$&");
  const here = () => list.find((t) => t.sid === sid && r >= t.range.startRow && r <= t.range.endRow + 1 && c >= t.range.startColumn && c <= t.range.endColumn);
  const re = /("(?:[^"]|"")*")|('(?:[^']|'')*'!)|([\p{L}_\\][\p{L}\p{N}\p{M}_.\\]*)?\[((?:[^[\]']|'.|\[(?:[^[\]']|'.)*\])*)\]/gu;
  return text.replace(re, (all, str, sheet, name, body) => {
    if (str || sheet || /^\d+$/.test(body)) return all;
    const t = name ? list.find((x) => x.old.toLowerCase() === name.toLowerCase() || x.name.toLowerCase() === name.toLowerCase()) : here();
    if (!t) return '#REF!';
    const col = (s) => { const k = un(s).toLowerCase(); const x = t.cols.find((q) => q.old.toLowerCase() === k) || t.cols.find((q) => q.name.toLowerCase() === k); return x ? esc(x.name) : null; };
    let b = body.trim();
    let own = false;
    if (b.startsWith('@')) { own = true; b = b.slice(1).trim(); if (!b) return t.name + '[#This Row]'; }
    if (!b) return t.name + '[]';
    if (!b.startsWith('[')) { if (b.startsWith('#')) return t.name + '[' + b + ']'; const x = col(b); return x == null ? '#REF!' : own ? t.name + '[[#This Row],[' + x + ']]' : t.name + '[' + x + ']'; }
    let bad = false;
    const parts = b.replace(/\[((?:[^[\]']|'.)*)\]/g, (_, s) => { if (s.startsWith('#')) return '[' + s + ']'; const x = col(s); if (x == null) bad = true; return '[' + x + ']'; });
    return bad ? '#REF!' : t.name + '[' + (own ? '[#This Row],' : '') + parts + ']';
  });
}

// 만들어진 xlsx 에 표를 넣는다. cellFormula(sid, r, c) 는 합계 행의 수식
export async function writeTables(bytes, list, titleOf, cellAt) {
  if (!list.length) return bytes;
  const zip = await JSZip.loadAsync(bytes);
  const paths = await sheetPaths(zip);
  let ct = await zip.file('[Content_Types].xml').async('string');
  const parts = new Map();
  const dx = await dxfWriter(zip);
  list.forEach((t, i) => {
    const path = paths.get(titleOf(t.sid));
    if (!path || !zip.file(path)) return;
    const n = i + 1;
    const whole = t.totals ? { ...t.range, endRow: t.range.endRow + 1 } : t.range;
    const same = t.cols.every((c) => c.old === c.name);
    const cols = t.cols.map((c, k) => {
      let a = ''; let kids = '';
      let calc = c.meta.calc && same ? tableRefs(c.meta.calc, list, t.sid, t.range.startRow + 1, t.range.startColumn) : '';
      // 칸이나 시트를 가리키는 수식은 행, 열, 시트가 바뀌면 낡는다. 첫 줄의 수식이 같은 모양이면 그것을, 아니면 적지 않는다
      if (calc && /!|\$?[A-Z]{1,3}\$?\d/i.test(calc.replace(/"[^"]*"/g, ''))) {
        const shape = (s) => s.replace(/(?:'[^']*'|[\p{L}\p{N}_.]+)!/gu, '!').replace(/\$?[A-Z]{1,3}\$?\d+/gi, '#').replace(/\s/g, '').toLowerCase();
        const now = cellAt(t.sid, t.range.startRow + 1, t.range.startColumn + k).f || '';
        calc = shape(now) === shape(calc) ? now : '';
      }
      if (calc) kids += '<calculatedColumnFormula>' + escapeText(calc) + '</calculatedColumnFormula>';
      if (t.totals) {
        const x = cellAt(t.sid, t.range.endRow + 1, t.range.startColumn + k);
        if (x.f) {
          const keep = c.meta.fn && c.meta.fn !== 'custom' && /^SUBTOTAL\(/i.test(x.f);
          a = ' totalsRowFunction="' + (keep ? c.meta.fn : 'custom') + '"';
          if (!keep) kids += '<totalsRowFormula>' + escapeText(x.f) + '</totalsRowFormula>';
        } else if (x.v) a = ' totalsRowLabel="' + escapeAttr(x.v) + '"';
      }
      const nm = escapeAttr(c.name.replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')).replace(/\r?\n|&#10;/g, '_x000a_');
      return '<tableColumn id="' + (k + 1) + '" name="' + nm + '"' + a + (kids ? '>' + kids + '</tableColumn>' : '/>');
    }).join('');
    const mode = t.meta.filter || 'on';
    const fcs = t.cols.map((c, k) => { const own = c.meta.fx && (c.meta.view ? c.filter && c.filter.filterType === 'manual' && JSON.stringify(c.filter.values) === c.meta.view : !c.filter); const x = own ? dx.put(c.meta.fx, c.meta.dxf) : filterXml(c.filter); return x || mode === 'hidden' ? '<filterColumn colId="' + k + '"' + (mode === 'hidden' ? ' hiddenButton="1"' : '') + (x ? '>' + x + '</filterColumn>' : '/>') : ''; }).join('');
    const af = mode === 'none' && !fcs ? '' : '<autoFilter ref="' + refText(t.range) + '"' + (fcs ? '>' + fcs + '</autoFilter>' : '/>');
    const own = t.styleId.startsWith(PRE) ? t.styleId.slice(PRE.length).replace(/~$/, '') : null;
    const style = own != null ? (own === 'none' ? '' : own) : NEAR[Number((/^table-default-(\d)$/.exec(t.styleId) || [])[1])] || NEAR[0];
    const o = t.meta.opts || { showFirstColumn: 0, showLastColumn: 0, showRowStripes: 1, showColumnStripes: 0 };
    zip.file('xl/tables/table' + n + '.xml', X + '<table xmlns="' + NS + '" id="' + n + '" name="' + escapeAttr(t.name) + '" displayName="' + escapeAttr(t.name) + '" ref="' + refText(whole) + '" ' + (t.totals ? 'totalsRowCount="1"' : 'totalsRowShown="0"') + '>' + af + '<tableColumns count="' + t.cols.length + '">' + cols + '</tableColumns><tableStyleInfo' + (style ? ' name="' + escapeAttr(style) + '"' : '') + Object.entries(o).map(([k, v]) => ' ' + k + '="' + (v ? 1 : 0) + '"').join('') + '/></table>');
    ct = ct.replace('</Types>', '<Override PartName="/xl/tables/table' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>');
    if (!parts.has(path)) parts.set(path, []);
    parts.get(path).push(n);
  });
  for (const [path, ns] of parts) {
    const rp = path.replace(/([^/]+)$/, '_rels/$1.rels');
    const add = ns.map((n) => '<Relationship Id="rIdAllDocTable' + n + '" Type="' + REL + '/table" Target="../tables/table' + n + '.xml"/>').join('');
    const old = zip.file(rp) ? await zip.file(rp).async('string') : '';
    zip.file(rp, old.includes('</Relationships>') ? old.replace('</Relationships>', add + '</Relationships>') : X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + add + '</Relationships>');
    const xml = await zip.file(path).async('string');
    const tp = '<tableParts count="' + ns.length + '">' + ns.map((n) => '<tablePart xmlns:r="' + REL + '" r:id="rIdAllDocTable' + n + '"/>').join('') + '</tableParts>';
    // tableParts 는 extLst 바로 앞, 나머지 모두의 뒤
    const at = /<extLst>(?:(?!<\/extLst>)[\s\S])*<\/extLst>\s*<\/worksheet>\s*$/.exec(xml);
    zip.file(path, at ? xml.slice(0, at.index) + tp + xml.slice(at.index) : xml.replace(/<\/worksheet>\s*$/, tp + '</worksheet>'));
  }
  dx.done();
  zip.file('[Content_Types].xml', ct);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
