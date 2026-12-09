// xlsx 검증 보조: 앱과 SheetJS, ExcelJS 어느 것도 쓰지 않고 압축 파일의 XML 을 직접 해석해 셀 값과 수식을 읽는다.
// 브라우저와 Node 양쪽에서 쓴다(JSZip 만 사용).
import JSZip from 'jszip';

const unesc = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');

function textOf(xml) {
  // <t> 들을 이어 붙임(서식 있는 문자열 포함, 읽는 방법 표시 rPh 는 제외)
  const noPh = xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '');
  let out = '';
  noPh.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t\s*\/>/g, (_, t) => {
    out += t === undefined ? '' : unesc(t);
    return '';
  });
  return out;
}

export async function readXlsx(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const get = async (p) => (zip.file(p) ? zip.file(p).async('string') : null);
  const wbXml = await get('xl/workbook.xml');
  const relXml = await get('xl/_rels/workbook.xml.rels');
  if (!wbXml || !relXml) throw new Error('workbook.xml 없음');
  const rels = {};
  relXml.replace(/<Relationship\s[^>]*>/g, (tag) => {
    const id = /\bId="([^"]*)"/.exec(tag);
    const tg = /\bTarget="([^"]*)"/.exec(tag);
    if (id && tg) rels[id[1]] = tg[1];
    return '';
  });
  const sst = [];
  const ssXml = await get('xl/sharedStrings.xml');
  if (ssXml) ssXml.replace(/<si>([\s\S]*?)<\/si>|<si\s*\/>/g, (_, inner) => { sst.push(inner ? textOf(inner) : ''); return ''; });
  const sheets = {};
  const order = [];
  const sheetTags = [];
  wbXml.replace(/<sheet\s[^>]*>/g, (tag) => { sheetTags.push(tag); return ''; });
  for (const tag of sheetTags) {
    const name = unesc(/\bname="([^"]*)"/.exec(tag)[1]);
    const rid = /\br:id="([^"]*)"/.exec(tag)[1];
    let target = rels[rid];
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
    const xml = await get(target);
    const cells = {};
    xml.replace(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (_, attrs, inner) => {
      const r = /\br="([A-Z]+\d+)"/.exec(attrs)[1];
      const t = (/\bt="([^"]*)"/.exec(attrs) || [])[1];
      inner = inner || '';
      const fm = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(inner);
      const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
      let v;
      if (t === 'inlineStr') v = textOf(inner);
      else if (vm) {
        const raw = unesc(vm[1]);
        if (t === 's') v = sst[Number(raw)];
        else if (t === 'str' || t === 'e') v = raw;
        else if (t === 'b') v = raw === '1';
        else v = Number(raw);
      }
      if (v === undefined && !fm) return '';
      const cell = {};
      if (v !== undefined) cell.v = v;
      if (fm) cell.f = unesc(fm[1]);
      cells[r] = cell;
      return '';
    });
    sheets[name] = cells;
    order.push(name);
  }
  return { sheets, order, files: Object.keys(zip.files) };
}

const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)) : a === b);

// expected: {시트: {A1: {v, f?}}}. 기대에 적힌 셀만 비교하고, strict 이면 실제에만 있는 셀도 불일치로 센다.
// 반환 {checked, mismatches: [문자열]}
export function compareCells(actual, expected, { strict = false } = {}) {
  const mismatches = [];
  let checked = 0;
  for (const [sh, map] of Object.entries(expected)) {
    const act = actual.sheets[sh];
    if (!act) { mismatches.push('시트 없음: ' + sh); continue; }
    for (const [ref, e] of Object.entries(map)) {
      checked++;
      const a = act[ref];
      if (!a) { mismatches.push(sh + '!' + ref + ' 없음 (기대 ' + JSON.stringify(e.v) + ')'); continue; }
      if (!same(a.v, e.v)) mismatches.push(sh + '!' + ref + ' 값 ' + JSON.stringify(a.v) + ' != 기대 ' + JSON.stringify(e.v));
      if (e.f !== undefined && a.f !== e.f) mismatches.push(sh + '!' + ref + ' 수식 ' + JSON.stringify(a.f) + ' != 기대 ' + JSON.stringify(e.f));
    }
    if (strict) for (const ref of Object.keys(act)) if (!map[ref]) mismatches.push(sh + '!' + ref + ' 기대에 없는 셀');
  }
  return { checked, mismatches };
}
