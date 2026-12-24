// 55단계: 이름 정의(DOM 없음). ExcelJS 는 "칸 범위"인 이름만 다룬다. 값(세율=0.1), 수식, 여러 범위, 시트 한정 이름도 지키려고 workbook.xml 을 직접 읽고 쓴다.
import JSZip from 'jszip';
import { decodeEntities, escapeAttr, escapeText } from '../../mindmap/xmlmini.js';

const WB = 'xl/workbook.xml';
const NAME = /<definedName\b([^>]*)>([^<]*)<\/definedName>/g;
const attr = (s, k) => { const m = new RegExp('\\s' + k + '="([^"]*)"').exec(s); return m ? decodeEntities(m[1]) : ''; };
const on = (v) => v === '1' || v === 'true';

// -> [{ name, ref, sheet(시트 이름 또는 ''), hidden }]. 다른 파일을 가리키는 이름과 매크로 이름은 뺀다
export async function readNames(bytes) {
  const f = (await JSZip.loadAsync(bytes)).file(WB);
  const xml = f ? await f.async('string') : '';
  const sheets = [...xml.matchAll(/<sheet\b([^>]*)>/g)].map((m) => attr(m[1], 'name'));
  const out = [];
  for (const [, a, body] of xml.matchAll(NAME)) {
    const name = attr(a, 'name');
    const ref = decodeEntities(body).trim();
    const id = attr(a, 'localSheetId');
    if (!name || !ref || /^_xlnm\./i.test(name) || /\[\d+\]/.test(ref) || ['function', 'vbProcedure', 'xlm'].some((k) => on(attr(a, k)))) continue;
    if (id !== '' && !sheets[id]) continue;
    out.push({ name, ref, sheet: id === '' ? '' : sheets[id], hidden: on(attr(a, 'hidden')) });
  }
  return out;
}

// 엑셀이 "손상된 파일"로 보지 않을 이름과 내용인지
export function okName({ name, ref }, sheetNames, tablesOk = false) {
  if (!/^[\p{L}_\\][\p{L}\p{N}\p{M}_.?\\]*$/u.test(name) || name.length > 255 || /^[A-Za-z]{1,3}\d+$/.test(name) || /^(?:[rc]|r\d*c\d*)$/i.test(name)) return false;
  const bare = ref.replace(/"(?:[^"]|"")*"/g, '""');
  if (!tablesOk && /\[/.test(bare.replace(/'(?:[^']|'')*'/g, ''))) return false; // 표 주소는 tables.js 의 tableRefs 를 거친 것만 받는다
  if (!ref || ref.length > 8000 || (bare.match(/"/g) || []).length % 2 || /^\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?$/.test(ref)) return false;
  const noQuote = bare.replace(/'(?:[^']|'')*'/g, 'x');
  let depth = 0;
  for (const c of noQuote) { if (c === '(') depth++; else if (c === ')' && --depth < 0) return false; }
  if (depth || noQuote.includes("'")) return false;
  const known = new Set(sheetNames.map((n) => n.toLowerCase()));
  for (const m of bare.matchAll(/'((?:[^']|'')*)'!|([\p{L}\p{N}_.]+)!/gu)) {
    const n = m[1] != null ? m[1].replace(/''/g, "'") : m[2];
    if (n === 'REF' || known.has(n.toLowerCase())) continue; // #REF!
    return false;
  }
  return true;
}

// list: [{ name, ref, index(시트 한정이면 시트 차례), hidden }]
export async function writeNames(bytes, list) {
  const zip = await JSZip.loadAsync(bytes);
  const f = zip.file(WB);
  if (!f) return bytes;
  const xml = await f.async('string');
  const titles = [...xml.matchAll(/<sheet\b([^>]*)>/g)].map((m) => attr(m[1], 'name'));
  const own = [...xml.matchAll(NAME)].filter((m) => /^_xlnm\./i.test(attr(m[1], 'name')) && !list.some((n) => n.name === attr(m[1], 'name') && String(n.index) === attr(m[1], 'localSheetId'))).map((m) => {
    // ExcelJS 는 시트 이름 속 작은따옴표를 겹쳐 적지 않아 파일이 깨진다
    const nm = titles[attr(m[1], 'localSheetId')] || '';
    if (!nm.includes("'")) return m[0];
    const ref = decodeEntities(m[2]);
    return '<definedName' + m[1] + '>' + escapeText(ref.split("'" + nm + "'!").join("'" + nm.replace(/'/g, "''") + "'!")) + '</definedName>';
  });
  const all = own.concat(list.map((n) => '<definedName name="' + escapeAttr(n.name) + '"' + (n.index != null ? ' localSheetId="' + n.index + '"' : '') + (n.hidden ? ' hidden="1"' : '') + '>' + escapeText(n.ref) + '</definedName>'));
  const out = xml.replace(/<definedNames\b(?:[^>]*\/>|[\s\S]*?<\/definedNames>)/, '').replace('</sheets>', () => '</sheets>' + (all.length ? '<definedNames>' + all.join('') + '</definedNames>' : ''));
  if (out === xml) return bytes;
  zip.file(WB, out);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
