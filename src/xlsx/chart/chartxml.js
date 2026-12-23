// 45단계 엑셀 차트: 차트 정보(spec) 만들기, 주소 옮기기, xlsx 부품 읽고 쓰기(DOM 없음).
// spec = { type: 'col'|'bar'|'line'|'pie'|'other', title, refs: [{ sid, r0, c0, r1, c1 } | { text }], cat: refs 번호(-1 없음),
//          series: [{ name: refs 번호(-1 없음), text, val: refs 번호 }], raw? }
// raw 는 파일에 있던 차트 XML. 앱에서 종류나 범위를 바꾸지 않는 한 모양을 그대로 두고 주소와 값만 새로 적는다.
import JSZip from 'jszip';
import { escapeAttr, escapeText, decodeEntities } from '../../mindmap/xmlmini.js';

export const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const MAX_SERIES = COLORS.length;
const MAX_POINTS = 2000;
export const TYPES = ['col', 'bar', 'line', 'pie'];
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
export const EMU = 9525;

const colName = (c) => { let s = ''; for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const colNum = (s) => [...s.toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;

// "A1:C5" -> 범위(0부터). 한 칸이나 틀린 글이면 null
export function parseBlock(s) {
  const m = /^\s*\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})\s*:\s*\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})\s*$/.exec(s);
  if (!m) return null;
  const [a, b, c, d] = [colNum(m[1]), m[2] - 1, colNum(m[3]), m[4] - 1];
  const r = { r0: Math.min(b, d), r1: Math.max(b, d), c0: Math.min(a, c), c1: Math.max(a, c) };
  return r.r1 < 1048576 && r.c1 < 16384 ? r : null;
}
export const blockText = (b) => colName(b.c0) + (b.r0 + 1) + ':' + colName(b.c1) + (b.r1 + 1);

export function parseRef(text, sidOf) {
  const m = /^(?:'((?:[^']|'')+)'|([^'!:,()]+))!\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/i.exec(text.trim());
  const sid = m && sidOf((m[1] || m[2]).replace(/''/g, "'"));
  if (!sid) return { text };
  const c = colNum(m[3]); const r = m[4] - 1;
  const c2 = m[5] ? colNum(m[5]) : c; const r2 = m[6] ? m[6] - 1 : r;
  return { sid, r0: Math.min(r, r2), r1: Math.max(r, r2), c0: Math.min(c, c2), c1: Math.max(c, c2) };
}
export function refText(ref, nameOf) {
  if (ref.text != null) return ref.text;
  const nm = ref.dead ? null : nameOf(ref.sid);
  if (!nm) return '#REF!';
  const a = '$' + colName(ref.c0) + '$' + (ref.r0 + 1);
  const b = '$' + colName(ref.c1) + '$' + (ref.r1 + 1);
  return "'" + nm.replace(/'/g, "''") + "'!" + a + (a === b ? '' : ':' + b);
}

// 행(axis 'r')이나 열('c')을 at 자리에 n 개 넣거나(n>0) 지운(n<0) 뒤의 주소
export function shiftRef(ref, sid, axis, at, n) {
  if (ref.text != null || ref.dead || ref.sid !== sid) return ref;
  const [k0, k1] = axis === 'r' ? ['r0', 'r1'] : ['c0', 'c1'];
  let a = ref[k0]; let b = ref[k1];
  if (n > 0) { if (a >= at) a += n; if (b >= at) b += n; } else {
    const end = at - n; // 지우는 구간 [at, end)
    if (a >= at && b < end) return { ...ref, dead: true };
    a = a >= end ? a + n : a > at ? at : a;
    b = b >= end ? b + n : b >= at ? at - 1 : b;
  }
  return a === ref[k0] && b === ref[k1] ? ref : { ...ref, [k0]: a, [k1]: b };
}

// 고른 범위로 차트를 만든다. at(r, c) 는 칸 값(숫자, 글, null). 첫 열은 항목 이름, 첫 행은 계열 이름으로 본다.
// 만들 수 없으면 { error: 'empty' | 'series' | 'slices' | 'size' }
export function specFromBlock(type, title, sid, b, at) {
  if (!TYPES.includes(type)) return { error: 'empty' };
  if (b.r1 - b.r0 >= MAX_POINTS) return { error: 'size' };
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const hasCat = b.c1 > b.c0;
  const vc0 = hasCat ? b.c0 + 1 : b.c0;
  let head = false;
  for (let c = vc0; c <= Math.min(b.c1, vc0 + 200); c++) { const v = at(b.r0, c); if (v != null && v !== '' && !isNum(v)) head = true; }
  const r0 = head ? b.r0 + 1 : b.r0;
  if (r0 > b.r1) return { error: 'empty' };
  const refs = [];
  const add = (r) => refs.push({ sid, ...r }) - 1;
  const cat = hasCat ? add({ r0, r1: b.r1, c0: b.c0, c1: b.c0 }) : -1;
  const series = [];
  for (let c = vc0; c <= Math.min(b.c1, vc0 + 200); c++) {
    let any = false;
    for (let r = r0; r <= b.r1 && !any; r++) any = isNum(at(r, c));
    if (!any) continue;
    series.push({ name: head ? add({ r0: b.r0, r1: b.r0, c0: c, c1: c }) : -1, text: '', val: add({ r0, r1: b.r1, c0: c, c1: c }) });
  }
  if (!series.length) return { error: 'empty' };
  if (series.length > MAX_SERIES) return { error: 'series' };
  if (type === 'pie') {
    if (b.r1 - r0 + 1 > MAX_SERIES) return { error: 'slices' };
    series.length = 1;
  }
  return { spec: { type, title: String(title || '').slice(0, 200), refs, cat, series } };
}

// 46단계: 차트의 주소를 한 네모 범위로 나타낼 수 있으면 { sid, block }, 아니면 null(흩어진 범위, 지워진 칸, 다른 파일)
export function blockOf(spec, atOf) {
  const used = [spec.cat, ...spec.series.flatMap((s) => [s.name, s.val])].filter((i) => i >= 0).map((i) => spec.refs[i]);
  if (!used.length || used.some((r) => r.text != null || r.dead || r.sid !== used[0].sid)) return null;
  const { sid } = used[0];
  const block = { r0: Math.min(...used.map((r) => r.r0)), r1: Math.max(...used.map((r) => r.r1)), c0: Math.min(...used.map((r) => r.c0)), c1: Math.max(...used.map((r) => r.c1)) };
  // 그 범위로 다시 만들었을 때 같은 계열이 나와야 한다
  const { spec: again } = specFromBlock('col', '', sid, block, atOf(sid));
  const sig = (s) => JSON.stringify([s.cat, ...s.series.flatMap((x) => [x.name, x.val])].map((i) => { const r = s.refs[i]; return r ? [r.r0, r.r1, r.c0, r.c1] : 0; }));
  return again && sig(again) === sig(spec) ? { sid, block } : null;
}
// 차트의 종류, 제목, 범위를 바꾼 새 spec. block 이 null 이면 지금 주소를 그대로 쓴다. { spec } 또는 { error }
export function editSpec(old, { type, title, block, sid }, atOf) {
  if (block) return specFromBlock(type, title, sid, block, atOf(sid));
  const series = old.series.filter((s) => old.refs[s.val] && old.refs[s.val].text == null && !old.refs[s.val].dead);
  if (!TYPES.includes(type) || !series.length) return { error: 'empty' };
  if (series.length > MAX_SERIES) return { error: 'series' };
  if (type === 'pie') {
    const r = old.refs[series[0].val];
    if (Math.max(r.r1 - r.r0, r.c1 - r.c0) + 1 > MAX_SERIES) return { error: 'slices' };
    series.length = 1;
  }
  return { spec: { type, title: String(title || '').slice(0, 200), refs: old.refs.map((r) => ({ ...r })), cat: old.cat, series: series.map((s) => ({ ...s })) } };
}

// spec 의 값 읽기. cellOf(sid, r, c) -> { v: 숫자|글|null, s: 보이는 글 }
export function readData(spec, cellOf) {
  const list = (i) => {
    const ref = i >= 0 ? spec.refs[i] : null;
    if (!ref || ref.text != null || ref.dead) return [];
    const out = [];
    for (let r = ref.r0; r <= ref.r1; r++) for (let c = ref.c0; c <= ref.c1 && out.length < MAX_POINTS; c++) out.push(cellOf(ref.sid, r, c));
    return out;
  };
  const num = (x) => (typeof x.v === 'number' && Number.isFinite(x.v) ? x.v : null);
  const series = spec.series.map((s, i) => ({ dead: !!(spec.refs[s.val] || {}).dead, name: s.name >= 0 ? list(s.name).map((x) => x.s).join(' ') : s.text, i, values: list(s.val).map(num) })).filter((s) => !s.dead);
  const n = Math.max(0, ...series.map((s) => s.values.length));
  const cats = list(spec.cat).map((x) => x.s);
  return { cats: Array.from({ length: n }, (_, i) => cats[i] ?? String(i + 1)), series };
}

// ---- XML 쓰기
const fRef = (spec, i, env) => escapeText(refText(spec.refs[i], env.nameOf));
function cacheOf(kind, ref, cellOf, fmt) {
  if (!ref || ref.text != null || ref.dead) return '';
  let pts = ''; let n = 0;
  for (let r = ref.r0; r <= ref.r1; r++) for (let c = ref.c0; c <= ref.c1 && n < MAX_POINTS; c++, n++) {
    const x = cellOf(ref.sid, r, c);
    const v = kind === 'num' ? (typeof x.v === 'number' && Number.isFinite(x.v) ? String(x.v) : null) : (x.s === '' ? null : x.s);
    if (v !== null) pts += '<c:pt idx="' + n + '"><c:v>' + escapeText(v) + '</c:v></c:pt>';
  }
  return '<c:' + kind + 'Cache>' + (kind === 'num' ? '<c:formatCode>' + (fmt || 'General') + '</c:formatCode>' : '') + '<c:ptCount val="' + n + '"/>' + pts + '</c:' + kind + 'Cache>';
}
const fill = (hex) => '<a:solidFill><a:srgbClr val="' + hex.slice(1).toUpperCase() + '"/></a:solidFill>';
// env: { nameOf(sid), cellOf(sid, r, c) }
export function buildChartXml(spec, env) {
  if (spec.raw) {
    let i = 0;
    return spec.raw.replace(/<c:f>([^<]*)<\/c:f>(\s*<c:(num|str)Cache>([\s\S]*?)<\/c:\3Cache>)?/g, (m, old, cache, kind, body) => {
      const k = i++;
      const ref = spec.refs[k];
      if (!ref || ref.text != null) return m;
      const fm = body && /<c:formatCode>([^<]*)<\/c:formatCode>/.exec(body);
      return '<c:f>' + fRef(spec, k, env) + '</c:f>' + (cache ? cacheOf(kind, ref, env.cellOf, fm && fm[1]) : '');
    });
  }
  const ref = (kind, i) => '<c:' + kind + 'Ref><c:f>' + fRef(spec, i, env) + '</c:f>' + cacheOf(kind, spec.refs[i], env.cellOf) + '</c:' + kind + 'Ref>';
  const pie = spec.type === 'pie';
  const line = spec.type === 'line';
  const alive = (i) => i >= 0 && !spec.refs[i].dead;
  const ser = spec.series.map((s, i) => {
    if (!alive(s.val)) return ''; // 가리키던 칸이 모두 지워진 계열
    const col = COLORS[i % COLORS.length];
    const v = spec.refs[s.val];
    const n = v && v.r1 !== undefined ? v.r1 - v.r0 + 1 : 0;
    const look = line ? '<c:spPr><a:ln w="28575" cap="rnd">' + fill(col) + '<a:round/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>' + fill(col) + '</c:spPr></c:marker>'
      : pie ? Array.from({ length: Math.min(n, 200) }, (_, k) => '<c:dPt><c:idx val="' + k + '"/><c:bubble3D val="0"/><c:spPr>' + fill(COLORS[k % COLORS.length]) + '<a:ln w="19050">' + fill('#ffffff') + '</a:ln></c:spPr></c:dPt>').join('')
        : '<c:spPr>' + fill(col) + '</c:spPr><c:invertIfNegative val="0"/>';
    const tx = alive(s.name) ? '<c:tx>' + ref('str', s.name) + '</c:tx>' : s.text ? '<c:tx><c:v>' + escapeText(s.text) + '</c:v></c:tx>' : '';
    return '<c:ser><c:idx val="' + i + '"/><c:order val="' + i + '"/>' + tx + look + (alive(spec.cat) ? '<c:cat>' + ref('str', spec.cat) + '</c:cat>' : '') + '<c:val>' + ref('num', s.val) + '</c:val>' + (line ? '<c:smooth val="0"/>' : '') + '</c:ser>';
  }).join('');
  const horiz = spec.type === 'bar';
  // 눈금 서식: 큰 정수뿐이면 소수점을 붙이지 않는다
  const nums = readData(spec, env.cellOf).series.flatMap((s) => s.values).filter((v) => v !== null);
  const axisFmt = nums.some((v) => Math.abs(v) >= 1000) || (nums.every(Number.isInteger) && nums.some((v) => Math.abs(v) >= 5)) ? '#,##0' : 'General';
  const grid = '<c:majorGridlines><c:spPr><a:ln w="9525">' + fill('#e3e3e3') + '</a:ln></c:spPr></c:majorGridlines>';
  const axes = '<c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="' + (horiz ? 'maxMin' : 'minMax') + '"/></c:scaling><c:delete val="0"/><c:axPos val="' + (horiz ? 'l' : 'b') + '"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:crossAx val="222222222"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>'
    + '<c:valAx><c:axId val="222222222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="' + (horiz ? 'b' : 'l') + '"/>' + grid + '<c:numFmt formatCode="' + axisFmt + '" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr><c:crossAx val="111111111"/><c:crosses val="' + (horiz ? 'max' : 'autoZero') + '"/><c:crossBetween val="between"/></c:valAx>';
  const ids = '<c:axId val="111111111"/><c:axId val="222222222"/>';
  const plot = pie ? '<c:pieChart><c:varyColors val="1"/>' + ser + '<c:firstSliceAng val="0"/></c:pieChart>'
    : line ? '<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>' + ser + '<c:marker val="1"/>' + ids + '</c:lineChart>' + axes
      : '<c:barChart><c:barDir val="' + spec.type + '"/><c:grouping val="clustered"/><c:varyColors val="0"/>' + ser + '<c:gapWidth val="80"/>' + ids + '</c:barChart>' + axes;
  const title = spec.title ? '<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1400" b="1"/></a:pPr><a:r><a:rPr lang="ko-KR" sz="1400" b="1"/><a:t>' + escapeText(spec.title) + '</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>' : '';
  const legend = pie || spec.series.length > 1 ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : '';
  return X + '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' + REL + '"><c:roundedCorners val="0"/><c:chart>' + title + '<c:autoTitleDeleted val="' + (spec.title ? 0 : 1) + '"/><c:plotArea><c:layout/>' + plot + '</c:plotArea>' + legend + '<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>';
}

// ---- XML 읽기
const body = (xml, tag) => { const m = new RegExp('<c:' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</c:' + tag + '>').exec(xml); return m ? m[1] : null; };
export function parseChartXml(xml, sidOf) {
  if (!/<c:chartSpace\b/.test(xml) || xml.length > 4_000_000) return null;
  // 따로 붙은 파일을 가리키는 것은 뺀다. 그림을 쓰는 차트는 다루지 않는다
  const raw = xml.replace(/<c:externalData\b[\s\S]*?<\/c:externalData>|<c:externalData\b[^>]*\/>|<c:userShapes\b[^>]*\/>/g, '');
  if (/\br:(embed|link|id|pict)=/.test(raw)) return null;
  const refs = [];
  const mark = raw.replace(/<c:f>([^<]*)<\/c:f>/g, (_, f) => '<c:f>' + (refs.push(parseRef(decodeEntities(f), sidOf)) - 1) + '</c:f>');
  const plot = body(mark, 'plotArea') || '';
  const kinds = [...plot.matchAll(/<c:(\w+Chart)>/g)].map((m) => m[1]);
  const idx = (s) => { const m = s && /<c:f>(\d+)<\/c:f>/.exec(s); return m ? Number(m[1]) : -1; };
  let type = 'other';
  const grouping = (/<c:grouping val="(\w+)"/.exec(plot) || [])[1];
  if (kinds.length === 1 && !/tacked/.test(grouping || '')) {
    if (/^bar(3D)?Chart$/.test(kinds[0])) type = /<c:barDir val="bar"/.test(plot) ? 'bar' : 'col';
    else if (/^line(3D)?Chart$/.test(kinds[0])) type = 'line';
    else if (/^pie(3D)?Chart$/.test(kinds[0])) type = 'pie';
  }
  let cat = -1;
  const series = [...plot.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map((m) => {
    const tx = body(m[1], 'tx');
    const c = body(m[1], 'cat');
    if (cat < 0 && !/multiLvl/.test(c || '')) cat = idx(c);
    return { name: idx(tx), text: decodeEntities((/<c:v>([^<]*)<\/c:v>/.exec(tx || '') || [])[1] || ''), val: idx(body(m[1], 'val')) };
  }).filter((s) => s.val >= 0);
  if (!series.length || series.length > MAX_SERIES || series.some((s) => refs[s.val].text != null)) type = 'other';
  const head = mark.slice(0, mark.indexOf('<c:plotArea'));
  const title = [...(body(head, 'title') || '').matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decodeEntities(m[1])).join('');
  return { type, title, refs, cat, series, raw };
}

const relsOf = (path) => path.replace(/([^/]+)$/, '_rels/$1.rels');
export function resolvePart(base, target) { return new URL(target, 'http://x/' + base).pathname.slice(1); }
export async function readRels(zip, path) {
  const f = zip.file(relsOf(path));
  const out = [];
  if (f) for (const m of (await f.async('string')).matchAll(/<Relationship\b[^>]*>/g)) { const g = (k) => (new RegExp('\\b' + k + '="([^"]*)"').exec(m[0]) || [])[1] || ''; out.push({ id: g('Id'), type: g('Type').replace(/^.*\//, ''), target: decodeEntities(g('Target')), ext: g('TargetMode') === 'External' }); }
  return out;
}
// 시트 이름 -> 시트 부품 경로
export async function sheetPaths(zip) {
  const wb = zip.file('xl/workbook.xml');
  if (!wb) return new Map();
  const rels = new Map((await readRels(zip, 'xl/workbook.xml')).map((r) => [r.id, resolvePart('xl/workbook.xml', r.target)]));
  const out = new Map();
  for (const m of (await wb.async('string')).matchAll(/<sheet\b[^>]*>/g)) { const nm = /\bname="([^"]*)"/.exec(m[0]); const id = /\br:id="([^"]*)"/.exec(m[0]); if (nm && id) out.set(decodeEntities(nm[1]), rels.get(id[1])); }
  return out;
}
// xlsx 의 차트 -> [{ sheet, from, to, spec }]. 읽지 못한 차트는 세지 않는다(부르는 쪽이 전체 수와 견준다)
export async function readCharts(bytes, sidOf) {
  const zip = await JSZip.loadAsync(bytes);
  const out = [];
  if (!Object.keys(zip.files).some((n) => /^xl\/charts\/chart\d*\.xml$/.test(n))) return out;
  for (const [sheet, path] of await sheetPaths(zip)) {
    if (!path || !sidOf(sheet)) continue;
    for (const d of (await readRels(zip, path)).filter((r) => r.type === 'drawing' && !r.ext)) {
      const dp = resolvePart(path, d.target);
      const f = zip.file(dp);
      if (!f) continue;
      const rels = await readRels(zip, dp);
      for (const m of (await f.async('string')).matchAll(/<xdr:(twoCell|oneCell|absolute)Anchor\b[^>]*>([\s\S]*?)<\/xdr:\1Anchor>/g)) {
        const [, kind, x] = m;
        const id = /<c:chart\b[^>]*\br:id="([^"]+)"/.exec(x);
        const r = id && !/<xdr:grpSp>/.test(x) && rels.find((x) => x.id === id[1] && x.type === 'chart');
        const cf = r && zip.file(resolvePart(dp, r.target));
        if (!cf) continue;
        const pos = (tag) => { const b = (new RegExp('<xdr:' + tag + '>([\\s\\S]*?)</xdr:' + tag + '>').exec(x) || [])[1] || ''; const g = (k) => Number((new RegExp('<xdr:' + k + '>\\s*(-?\\d+)').exec(b) || [])[1] || 0); return { column: g('col'), columnOffset: g('colOff') / EMU, row: g('row'), rowOffset: g('rowOff') / EMU }; };
        const spec = parseChartXml(await cf.async('string'), sidOf);
        if (!spec) continue;
        if (kind === 'twoCell') { out.push({ sheet, from: pos('from'), to: pos('to'), spec }); continue; }
        // 55단계: 크기를 칸이 아니라 길이로 적은 차트(openpyxl 등)
        const px = (t, k) => Number((new RegExp('<xdr:' + t + '\\b[^>]*\\b' + k + '="(-?\\d+)"').exec(x.split('<xdr:graphicFrame')[0]) || [])[1] || 0) / EMU;
        out.push({ sheet, from: kind === 'oneCell' ? pos('from') : null, at: [px('pos', 'x'), px('pos', 'y')], size: [px('ext', 'cx'), px('ext', 'cy')], spec: { ...spec, free: true } });
      }
    }
  }
  return out;
}

// charts: [{ sheet, from, to, spec }] 를 새로 만든 xlsx(그림 부품이 없는 ExcelJS 결과)에 넣는다
// pics(47단계): [{ sheet, from, to, ext, base64, editAs, xml(id, rid) }]. 그림을 먼저, 차트를 그 위에 둔다
// shapes(49단계): [{ sheet, from, to, editAs, link, xml(id, rid, lid) }]. 맨 위에 둔다
export async function addCharts(bytes, charts, env, pics = [], shapes = []) {
  if (!charts.length && !pics.length && !shapes.length) return bytes;
  const zip = await JSZip.loadAsync(bytes);
  const paths = await sheetPaths(zip);
  let ct = await zip.file('[Content_Types].xml').async('string');
  const free = (dir, base) => { let n = 1; while (zip.file(dir + base + n + '.xml')) n++; return dir + base + n + '.xml'; };
  const over = (p, t) => { ct = ct.replace('</Types>', '<Override PartName="/' + p + '" ContentType="application/vnd.openxmlformats-officedocument.' + t + '+xml"/></Types>'); };
  const media = new Map();
  const mediaOf = (im) => {
    const key = im.ext + im.base64;
    if (!media.has(key)) {
      let n = 1; while (zip.file('xl/media/image' + n + '.' + im.ext)) n++;
      media.set(key, 'image' + n + '.' + im.ext);
      zip.file('xl/media/image' + n + '.' + im.ext, im.base64, { base64: true });
      if (!new RegExp('<Default\\b[^>]*Extension="' + im.ext + '"', 'i').test(ct)) ct = ct.replace(/<Types\b[^>]*>/, (m) => m + '<Default Extension="' + im.ext + '" ContentType="image/' + im.ext + '"/>');
    }
    return media.get(key);
  };
  for (const sheet of new Set([...pics, ...charts, ...shapes].map((c) => c.sheet))) {
    const path = paths.get(sheet);
    if (!path || !zip.file(path)) throw new Error('chart sheet missing');
    const dp = free('xl/drawings/', 'drawing');
    let anchors = ''; let rels = '';
    const pos = (tag, p) => '<xdr:' + tag + '><xdr:col>' + p.column + '</xdr:col><xdr:colOff>' + Math.max(0, Math.round(p.columnOffset * EMU)) + '</xdr:colOff><xdr:row>' + p.row + '</xdr:row><xdr:rowOff>' + Math.max(0, Math.round(p.rowOffset * EMU)) + '</xdr:rowOff></xdr:' + tag + '>';
    const mine = pics.filter((c) => c.sheet === sheet);
    mine.forEach((im, i) => {
      rels += '<Relationship Id="rId' + (i + 1) + '" Type="' + REL + '/image" Target="../media/' + mediaOf(im) + '"/>';
      if (im.link) rels += '<Relationship Id="rLink' + (i + 1) + '" Type="' + REL + '/hyperlink" Target="' + escapeAttr(im.link.target) + '"' + (im.link.ext ? ' TargetMode="External"' : '') + '/>';
      anchors += '<xdr:twoCellAnchor editAs="' + im.editAs + '">' + pos('from', im.from) + pos('to', im.to) + im.xml(i + 2, 'rId' + (i + 1), im.link ? 'rLink' + (i + 1) : '') + '<xdr:clientData/></xdr:twoCellAnchor>';
    });
    charts.filter((c) => c.sheet === sheet).forEach((c, k) => {
      const i = mine.length + k;
      const cp = free('xl/charts/', 'chart');
      zip.file(cp, buildChartXml(c.spec, env));
      over(cp, 'drawingml.chart');
      rels += '<Relationship Id="rId' + (i + 1) + '" Type="' + REL + '/chart" Target="../charts/' + cp.replace(/^.*\//, '') + '"/>';
      // 55단계: 크기를 길이로 적었던 차트는 다시 길이로 적는다(열 너비가 다르게 보이는 PC 에서도 크기가 같다)
      const [open, shut] = c.spec.free && c.size ? ['<xdr:oneCellAnchor>' + pos('from', c.from) + '<xdr:ext cx="' + Math.round(c.size[0] * EMU) + '" cy="' + Math.round(c.size[1] * EMU) + '"/>', '</xdr:oneCellAnchor>'] : ['<xdr:twoCellAnchor>' + pos('from', c.from) + pos('to', c.to), '</xdr:twoCellAnchor>'];
      anchors += open + '<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="' + (i + 2) + '" name="Chart ' + (i + 1) + '"' + (c.spec.title ? ' descr="' + escapeAttr(c.spec.title) + '"' : '') + '/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId' + (i + 1) + '"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/>' + shut;
    });
    const below = mine.length + charts.filter((c) => c.sheet === sheet).length;
    shapes.filter((c) => c.sheet === sheet).forEach((s, k) => {
      const i = below + k;
      if (s.link) rels += '<Relationship Id="rLink' + (i + 1) + '" Type="' + REL + '/hyperlink" Target="' + escapeAttr(s.link.target) + '"' + (s.link.ext ? ' TargetMode="External"' : '') + '/>';
      anchors += '<xdr:twoCellAnchor editAs="' + s.editAs + '">' + pos('from', s.from) + pos('to', s.to) + s.xml(i + 2, '', s.link ? 'rLink' + (i + 1) : '') + '<xdr:clientData/></xdr:twoCellAnchor>';
    });
    const relx = (s) => X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + s + '</Relationships>';
    zip.file(dp, X + '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' + REL + '">' + anchors + '</xdr:wsDr>');
    zip.file(relsOf(dp), relx(rels));
    over(dp, 'drawing');
    const srp = relsOf(path);
    const old = zip.file(srp) ? await zip.file(srp).async('string') : relx('');
    const rel = '<Relationship Id="rIdAllDocDrawing" Type="' + REL + '/drawing" Target="../drawings/' + dp.replace(/^.*\//, '') + '"/>';
    zip.file(srp, /<Relationships\b[^>]*\/>/.test(old) ? relx(rel) : old.replace('</Relationships>', rel + '</Relationships>'));
    let xml = await zip.file(path).async('string');
    if (/<drawing\b/.test(xml)) throw new Error('drawing exists');
    // 정해진 순서: 인쇄 설정, 쪽 나눔 뒤, legacyDrawing 과 tableParts 앞
    let at = 0;
    for (const m of xml.matchAll(/<sheetData\/>|<\/(?:sheetData|autoFilter|mergeCells|conditionalFormatting|dataValidations|hyperlinks|headerFooter|rowBreaks|colBreaks)>|<(?:sheetProtection|autoFilter|printOptions|pageMargins|pageSetup)\b[^>]*\/>/g)) at = Math.max(at, m.index + m[0].length);
    if (!at) throw new Error('sheetData missing');
    xml = xml.slice(0, at) + '<drawing xmlns:r="' + REL + '" r:id="rIdAllDocDrawing"/>' + xml.slice(at);
    zip.file(path, xml);
  }
  zip.file('[Content_Types].xml', ct);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
