// 65단계: 앱에서 고치는 화면은 없지만 저장해도 남아야 하는 설정(DOM 없음).
// 시트·통합 문서 보호, 묶기(윤곽), 페이지 나누기, 보기 설정, 활성 시트, 문서 정보, 칸의 특수 서식. ExcelJS 가 다루지 못하는 것은 XML 을 직접 읽고 쓴다.
// 행·열·칸에 딸린 것은 rowData·columnData·cellData 의 custom.xl 에 실어서, 줄을 넣고 지우거나 옮길 때 같이 움직이게 한다.
import JSZip from 'jszip';
import { decodeEntities } from '../../mindmap/xmlmini.js';
import { sheetPaths } from '../chart/chartxml.js';

const attrOf = (tag, k) => { const m = new RegExp('\\s' + k + '="([^"]*)"').exec(tag || ''); return m ? decodeEntities(m[1]) : null; };
const on = (v) => v === '1' || v === 'true';
const off = (v) => v === '0' || v === 'false';
const breaks = (xml, tag) => { const m = new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)</' + tag + '>').exec(xml); return m ? [...m[1].matchAll(/<brk\b[^>]*>/g)].filter((b) => on(attrOf(b[0], 'man'))).map((b) => Number(attrOf(b[0], 'id'))).filter((n) => n > 0) : []; };

// 보호된 시트의 편집 허용 범위를 담는 숨긴 이름. 파일에는 이름으로 적지 않는다
const EDIT = '_xlnm._AllDocEdit';
export const isEditName = (n) => String(n).startsWith(EDIT);
const absRef = (s) => { const m = /^\$?([A-Z]{1,3})?\$?(\d+)?(?::\$?([A-Z]{1,3})?\$?(\d+)?)?$/.exec(s); const p = (c, r) => (c ? '$' + c : '') + (r ? '$' + r : ''); return !m || !(m[1] || m[2]) ? '' : p(m[1], m[2]) + (m[3] || m[4] ? ':' + p(m[3], m[4]) : ''); };

export async function readKeep(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const text = async (p) => { const f = p && zip.file(p); return f ? f.async('string') : ''; };
  const wb = await text('xl/workbook.xml');
  const tags = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]);
  const names = tags.map((x) => attrOf(x, 'name'));
  const wp = /<workbookProtection\s[^>]*\block\w+="(?:1|true)"[^>]*>/.exec(wb);
  const out = { protect: wp ? wp[0].replace(/\s*\/?>$/, '/>') : '', active: names[Number(attrOf((/<workbookView\b[^>]*>/.exec(wb) || [])[0], 'activeTab') || 0)] || '', sheets: {}, prints: [] };
  const xf = /<cellXfs\b[^>]*>\s*<xf\b(?:[^>]*\/>|[^>]*>([\s\S]*?)<\/xf>)/.exec(await text('xl/styles.xml'));
  out.middle = !!(xf && xf[1] && /<alignment\b[^>]*\bvertical="center"/.test(xf[1]));
  for (const [, a, body] of wb.matchAll(/<definedName\b([^>]*)>([^<]*)<\/definedName>/g)) {
    const nm = attrOf(a, 'name'); const id = attrOf(a, 'localSheetId');
    if (/^_xlnm\.Print_(?:Area|Titles)$/.test(nm) && names[id] && !/#REF!|\[\d+\]/.test(body)) out.prints.push({ name: nm, ref: decodeEntities(body).trim(), sheet: names[id], hidden: true });
  }
  for (const [name, path] of await sheetPaths(zip)) {
    const xml = await text(path);
    if (!xml) continue;
    const at = xml.search(/<sheetData\b/);
    const head = at < 0 ? xml : xml.slice(0, at); const tail = xml.slice(Math.max(0, xml.lastIndexOf('</sheetData>')));
    const sv = (/<sheetView\b[^>]*>/.exec(head) || [])[0] || '';
    const s = { view: {}, rows: breaks(tail, 'rowBreaks'), cols: breaks(tail, 'colBreaks'), setup: /<pageSetup\b/.test(tail) };
    if (off(attrOf(sv, 'showZeros'))) s.view.showZeros = '0';
    if (off(attrOf(sv, 'showRowColHeaders'))) s.view.showRowColHeaders = '0';
    if (/^(?:pageBreakPreview|pageLayout)$/.test(attrOf(sv, 'view') || '')) s.view.view = attrOf(sv, 'view');
    const sp = /<sheetProtection\s[^>]*\bsheet="(?:1|true)"[^>]*>/.exec(tail);
    if (sp) s.protect = sp[0].replace(/\s*\/?>$/, '/>');
    // 66단계: 보호된 시트에서 고칠 수 있게 정한 범위. 자리는 숨긴 이름으로 두어 행·열을 따라가게 한다
    for (const [, , a, body = ''] of tail.matchAll(/<(protectedRange)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g)) {
      const refs = (attrOf(a, 'sqref') || '').split(/\s+/).map(absRef).filter(Boolean);
      if (!refs.length) continue;
      const nm = EDIT + (out.prints.length + 1);
      (s.edits ||= []).push({ nm, a: a.replace(/\s+sqref="[^"]*"/, ''), body });
      out.prints.push({ name: nm, ref: refs.map((r) => "'" + name.replace(/'/g, "''") + "'!" + r).join(','), sheet: name, hidden: true });
    }
    if (attrOf(tags[names.indexOf(name)], 'state') === 'veryHidden') s.veryHidden = true;
    if (/\bcollapsed="(?:1|true)"/.test(xml)) {
      s.shutRows = [...xml.matchAll(/<row\b[^>]*>/g)].filter((m) => on(attrOf(m[0], 'collapsed'))).map((m) => Number(attrOf(m[0], 'r')) - 1);
      s.shutCols = [...head.matchAll(/<col\b[^>]*>/g)].filter((m) => on(attrOf(m[0], 'collapsed')) && attrOf(m[0], 'min') === attrOf(m[0], 'max')).map((m) => Number(attrOf(m[0], 'min')) - 1);
    }
    out.sheets[name] = s;
  }
  return out;
}

const put = (map, i, k) => { const x = (map[i] ||= {}); x.custom = { ...(x.custom || {}), xl: { ...((x.custom || {}).xl || {}), [k]: 1 } }; };
// 읽어 둔 것을 스냅숏에 싣는다
export function applyKeep(snap, keep) {
  snap.custom = { ...(snap.custom || {}), xlBook: { protect: keep.protect } };
  for (const sh of Object.values(snap.sheets)) {
    const s = keep.sheets[sh.name];
    if (!s) continue;
    if (keep.active === sh.name) snap.custom.xlBook.active = sh.id;
    const { view, protect = '', veryHidden = false, setup, edits } = s;
    sh.custom = { ...(sh.custom || {}), xlKeep: { view, protect, veryHidden, setup, ...(edits ? { edits } : {}) } };
    for (const r of s.rows) if (r < sh.rowCount) put(sh.rowData, r, 'br');
    for (const c of s.cols) if (c < sh.columnCount) put(sh.columnData, c, 'br');
    for (const r of s.shutRows || []) if (r < sh.rowCount) put(sh.rowData, r, 'shut');
    for (const c of s.shutCols || []) if (c < sh.columnCount) put(sh.columnData, c, 'shut');
  }
}

// 인쇄 영역은 숨긴 이름으로 움직인다. 인쇄에 쓰는 설정을 지금 이름에 맞춘다
export function livePrint(snap, sid, names) {
  const own = snap.sheets[sid]; const xl = (own.custom && own.custom.xl) || {};
  const at = (n) => { const x = names.find((y) => y.name === n && y.sid === sid); return x && !/#REF!/.test(x.ref) ? x.ref.replace(/^=/, '').replace(/(?:'(?:[^']|'')*'|[^'!,]+)!/g, '').split(',') : []; };
  const area = at('_xlnm.Print_Area'); const row = at('_xlnm.Print_Titles').find((x) => /^\$?\d+:\$?\d+$/.test(x));
  return { ...snap, sheets: { ...snap.sheets, [sid]: { ...own, custom: { ...(own.custom || {}), xl: { ...xl, pageSetup: { ...(xl.pageSetup || {}), printArea: area.join('&&') || undefined, printTitlesRow: row } } } } } };
}

export const extraOf = (x) => (x && x.custom && x.custom.xl) || null;
const flagged = (map, k) => Object.entries(map || {}).filter(([, x]) => (extraOf(x) || {})[k]).map(([i]) => Number(i)).sort((a, b) => a - b);
const brk = (tag, list, max) => (list.length ? '<' + tag + ' count="' + list.length + '" manualBreakCount="' + list.length + '">' + list.map((i) => '<brk id="' + i + '" max="' + max + '" man="1"/>').join('') + '</' + tag + '>' : '');

export async function writeKeep(bytes, snap, titleOf, names = []) {
  const zip = await JSZip.loadAsync(bytes);
  const paths = await sheetPaths(zip);
  const book = (snap.custom && snap.custom.xlBook) || {};
  const ids = (snap.sheetOrder && snap.sheetOrder.length ? snap.sheetOrder : Object.keys(snap.sheets)).filter((id) => snap.sheets[id]);
  const active = ids.includes(book.active) && !snap.sheets[book.active].hidden ? book.active : null;
  for (const sid of ids) {
    const sh = snap.sheets[sid];
    const f = zip.file(paths.get(titleOf(sid)) || '');
    if (!f) continue;
    const src = await f.async('string');
    const k = (sh.custom && sh.custom.xlKeep) || {};
    let xml = src.replace(/(<pageSetUpPr\b[^>]*\/>)(<outlinePr\b[^>]*\/>)/, '$2$1'); // ExcelJS 가 순서를 바꿔 적어 엑셀이 열지 못한다
    const view = Object.entries({ ...(k.view || {}), ...(sid === active ? { tabSelected: '1' } : {}) }).map(([a, v]) => ' ' + a + '="' + v + '"').join('');
    if (view) xml = xml.replace(/<sheetView\b/, (m) => m + view);
    if (/\bcollapsed="1"/.test(xml) || flagged(sh.rowData, 'shut').length || flagged(sh.columnData, 'shut').length) {
      // ExcelJS 는 묶인 줄마다 "접힘"을 적는다. 원래 접힌 자리에만 남긴다
      const mark = (set, key) => (tag) => { const bare = tag.replace(/ collapsed="1"/, ''); const i = Number(attrOf(tag, key)) - 1; return set.has(i) && (key === 'r' || attrOf(tag, 'min') === attrOf(tag, 'max')) ? bare.replace(/\s*(\/?)>$/, ' collapsed="1"$1>') : bare; };
      xml = xml.replace(/<row\b[^>]*>/g, mark(new Set(flagged(sh.rowData, 'shut')), 'r')).replace(/<col\b[^>]*>/g, mark(new Set(flagged(sh.columnData, 'shut')), 'min'));
    }
    const edits = (k.edits || []).map(({ nm, a, body }) => {
      const n = names.find((x) => x.name === nm && x.index === ids.indexOf(sid));
      const at = n ? n.ref.replace(/(?:'(?:[^']|'')*'|[^'!,]+)!/g, '').split(',').filter((x) => absRef(x)).join(' ').replace(/\$/g, '') : '';
      return at ? '<protectedRange' + a.replace(/\s*$/, '') + ' sqref="' + at + '"' + (body ? '>' + body + '</protectedRange>' : '/>') : '';
    }).join('');
    const guard = (k.protect || '') + (edits ? '<protectedRanges>' + edits + '</protectedRanges>' : '');
    if (guard) xml = xml.replace(/<sheetData\s*\/>|<\/sheetData>/, (m) => m + guard);
    const br = brk('rowBreaks', flagged(sh.rowData, 'br').filter((r) => r > 0), 16383) + brk('colBreaks', flagged(sh.columnData, 'br').filter((c) => c > 0), 1048575);
    if (br) { const from = Math.max(xml.search(/<\/sheetData>|<sheetData\s*\/>/), xml.lastIndexOf('</conditionalFormatting>')); // 데이터 막대 안에도 extLst 가 있다
      xml = xml.slice(0, from) + xml.slice(from).replace(/<(?:drawing|legacyDrawing|legacyDrawingHF|picture|oleObjects|controls|tableParts|extLst)\b|<\/worksheet>/, (m) => br + m); }
    if (xml !== src) zip.file(f.name, xml);
  }
  const w = zip.file('xl/workbook.xml');
  let wb = await w.async('string'); const was = wb;
  if (book.protect) wb = wb.replace(/<bookViews\b|<sheets\b/, (m) => book.protect + m);
  if (active) { const i = ids.indexOf(active); wb = /<workbookView\b/.test(wb) ? wb.replace(/<workbookView\b[^>]*>/, (m) => m.replace(/ (?:activeTab|firstSheet)="[^"]*"/g, '').replace('<workbookView', '<workbookView activeTab="' + i + '"')) : wb.replace('<sheets', '<bookViews><workbookView activeTab="' + i + '"/></bookViews><sheets'); }
  if (wb !== was) zip.file(w.name, wb);
  if (snap.custom && snap.custom.xlMiddle) {
    const st = zip.file('xl/styles.xml'); const x = await st.async('string');
    const mid = (m, a, b) => a + b.replace(/\s*\/>$/, ' applyAlignment="1"><alignment vertical="center"/></xf>');
    zip.file(st.name, x.replace(/(<cellStyleXfs\b[^>]*>\s*)(<xf\b[^>]*\/>)/, mid).replace(/(<cellXfs\b[^>]*>\s*)(<xf\b[^>]*\/>)/, mid));
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ---------- 칸의 특수 서식: 화면에는 비슷하게 보이고 저장할 때 원래 것으로 ----------
// st: ExcelJS 서식, u: 화면에 쓰는 비슷한 서식. 남길 것이 없으면 null
export function styleExtra(st, u) {
  if (!st) return null;
  const x = {}; const a = st.alignment || {}; const v = u || {};
  if (['fill', 'centerContinuous'].includes(a.horizontal)) x.h = [a.horizontal, v.ht];
  if (['justify', 'distributed'].includes(a.vertical)) x.v = [a.vertical, v.vt];
  if (a.shrinkToFit && !a.wrapText) x.shrink = 1;
  if (a.readingOrder) x.ro = a.readingOrder;
  if (st.font && typeof st.font.underline === 'string' && !['single', 'none'].includes(st.font.underline)) x.ul = st.font.underline;
  if (st.fill && (st.fill.type === 'gradient' || (st.fill.type === 'pattern' && !['solid', 'none'].includes(st.fill.pattern)))) x.fill = [st.fill, v.bg && v.bg.rgb];
  if (st.border && st.border.diagonal && st.border.diagonal.style) x.diag = st.border.diagonal;
  if (st.protection && (st.protection.locked === false || st.protection.hidden)) x.lock = { locked: st.protection.locked !== false, hidden: !!st.protection.hidden };
  return Object.keys(x).length ? JSON.parse(JSON.stringify(x)) : null;
}
// 앱에서 그 서식을 바꿨으면 바꾼 것을 따른다
export function withExtra(st, u, x) {
  if (!x || !['h', 'v', 'shrink', 'ro', 'ul', 'fill', 'diag', 'lock'].some((k) => x[k])) return st;
  const o = { ...(st || {}) }; const v = u || {}; const al = { ...(o.alignment || {}) };
  if (x.h && (v.ht || 0) === (x.h[1] || 0)) al.horizontal = x.h[0];
  if (x.v && (v.vt || 0) === (x.v[1] || 0)) al.vertical = x.v[0];
  if (x.shrink && v.tb !== 3) al.shrinkToFit = true;
  if (x.ro) al.readingOrder = x.ro;
  if (Object.keys(al).length) o.alignment = al;
  if (x.ul && v.ul && v.ul.s) o.font = { ...(o.font || {}), underline: x.ul };
  if (x.fill && ((v.bg && v.bg.rgb) || null) === (x.fill[1] || null)) [o.fill] = x.fill;
  if (x.diag) o.border = { ...(o.border || {}), diagonal: x.diag };
  if (x.lock) o.protection = x.lock;
  return o;
}
