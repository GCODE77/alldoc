// 48단계: 열 너비 환산(DOM 없음). 엑셀의 열 너비 단위는 통합 문서 기본 글꼴의 숫자 한 글자 폭이라 글꼴마다 px 가 다르다.
// 파일에 적힌 너비에는 칸 여백이 이미 들어 있어 px = 너비 x 숫자 폭. 숫자 폭은 이 PC 의 Excel 로 잰 값(2026-12-23, 9, 10, 11, 12pt 순).
import JSZip from 'jszip';
import { averageToFormula, markOver, unmarkOver, nativeRules, wholeRanges } from './iconset.js';
import { prefixed } from './nsfix.js';
import { decodeEntities, escapeAttr } from '../../mindmap/xmlmini.js';

const DIGIT = {
  '맑은 고딕': [7, 7, 8, 9], 'malgun gothic': [7, 7, 8, 9], 함초롬바탕: [7, 7, 8, 9], arial: [7, 7, 8, 9],
  돋움: [6, 6, 9, 8], dotum: [6, 6, 9, 8],
  굴림: [6, 7, 8, 9], gulim: [6, 7, 8, 9], 바탕: [6, 7, 8, 9], batang: [6, 7, 8, 9],
  calibri: [6, 7, 7, 8], 'aptos narrow': [6, 7, 7, 8], 'times new roman': [6, 6, 7, 8],
};
// 모르는 글꼴이나 크기는 Calibri 11 과 같은 7
export const digitWidth = (font) => (font && (DIGIT[String(font.name).toLowerCase()] || [])[font.size - 9]) || 7;
export const defaultColPx = (d = 7) => 8 * d + 8;
export const widthToPx = (w, d = 7) => Math.round(w * d * 100) / 100;
export const pxToWidth = (px, d = 7) => Math.max(0, Math.round((px / d) * 10000) / 10000);

const FIRST = /(<fonts\b[^>]*>\s*)(<font\b[^>]*>[\s\S]*?<\/font>)/;
// ExcelJS 는 <i val="0"/>(기울임 아님)도 기울임으로 읽는다. 읽기 전에 "아님" 표시를 지운다. 고칠 것이 없으면 그대로
export async function dropFalseFlags(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  let hit = false;
  for (const path of ['xl/styles.xml', 'xl/sharedStrings.xml']) {
    const f = zip.file(path);
    if (!f) continue;
    const xml = await f.async('string');
    const out = xml.replace(/<((?:\w+:)?(?:b|i|strike|outline|shadow|condense|extend))\s+val="(?:0|false)"\s*(?:\/>|><\/\1>)/g, '');
    if (out !== xml) { zip.file(path, out); hit = true; }
  }
  // 55단계: 이름표 없는 그림과 차트 XML
  for (const f of zip.file(/^xl\/(?:drawings\/drawing|charts\/chart)[^/]*\.xml$/)) {
    const xml = await f.async('string');
    const out = prefixed(xml);
    if (out !== xml) { zip.file(f.name, out); hit = true; }
  }
  // 52단계: 아이콘 조건의 "초과", 53단계: 기준값이 수식인 것
  for (const f of zip.file(/^xl\/worksheets\/[^/]+\.xml$/)) {
    const xml = await f.async('string');
    const wide = wholeRanges(xml);
    const own = wide.includes('"aboveAverage"') ? averageToFormula(wide) : wide;
    const out = own.includes('cfvo') ? markOver(own) : own;
    if (out !== xml) { zip.file(f.name, out); hit = true; }
  }
  // 57단계: 표의 필터 조건. ExcelJS 는 색, 아이콘, 순위, 날짜 조건을 만나면 파일을 못 연다(조건은 readTables 가 원본에서 읽는다)
  for (const f of zip.file(/^xl\/tables\/[^/]+\.xml$/)) {
    const xml = await f.async('string');
    const out = xml.replace(/<((?:\w+:)?filterColumn)\b(?:[^>]*\/>|[\s\S]*?<\/\1>)/g, '');
    if (out !== xml) { zip.file(f.name, out); hit = true; }
  }
  return hit ? zip.generateAsync({ type: 'uint8array' }) : bytes;
}
// 통합 문서 기본 글꼴(첫 글꼴) -> { name, size, charset } 또는 null
export async function readBaseFont(bytes) {
  const f = (await JSZip.loadAsync(bytes)).file('xl/styles.xml');
  const m = f && FIRST.exec(await f.async('string'));
  const val = (t) => decodeEntities((new RegExp('<' + t + '\\b[^>]*\\bval="([^"]*)"').exec(m ? m[2] : '') || [])[1] || '');
  const name = val('name');
  const size = Number(val('sz'));
  return name && size > 0 && size < 410 ? { name: name.slice(0, 31), size, charset: Number(val('charset')) || 0, ...(/^(?:major|minor)$/.test(val('scheme')) ? { scheme: val('scheme') } : {}) } : null;
}
// 저장한 파일에 붙여 둔 "초과" 표시를 엑셀 형식으로 돌려놓는다
export async function restoreOver(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  for (const f of zip.file(/^xl\/worksheets\/[^/]+\.xml$/)) { const xml = await f.async('string'); const out = nativeRules(unmarkOver(xml)); if (out !== xml) zip.file(f.name, out); }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
// 저장한 파일의 첫 글꼴을 원래 것으로. ExcelJS 는 늘 Calibri 11 을 적는다
export async function writeBaseFont(bytes, font) {
  if (!font) return bytes;
  const zip = await JSZip.loadAsync(bytes);
  const f = zip.file('xl/styles.xml');
  const x = f && (await f.async('string'));
  if (!x || !FIRST.test(x)) return bytes;
  const own = '<font><sz val="' + Number(font.size) + '"/><color theme="1"/><name val="' + escapeAttr(font.name) + '"/>' + (font.charset ? '<charset val="' + Number(font.charset) + '"/>' : '') + (font.scheme === 'major' || font.scheme === 'minor' ? '<scheme val="' + font.scheme + '"/>' : '') + '</font>';
  zip.file('xl/styles.xml', x.replace(FIRST, (_, a) => a + own));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
