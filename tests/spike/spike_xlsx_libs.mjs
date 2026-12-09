// 2단계 SheetJS 대 ExcelJS 서식 보존 비교. 같은 샘플을 각 라이브러리로 열고 저장한 뒤,
// 라이브러리와 무관한 XML 해석(tests/lib/verify_xlsx.js, JSZip)과 부분 문자열 검사로 보존 항목을 센다.
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import { readXlsx, compareCells } from '../lib/verify_xlsx.js';

const DIR = path.resolve('samples/xlsx');
const exp = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const files = ['simple_table', 'korean_sheet', 'formulas', 'multi_sheet', 'merged', 'numfmt_date', 'features'];

async function viaSheetJS(buf) {
  const wb = XLSX.read(buf, { type: 'buffer', cellStyles: true, cellNF: true, cellDates: false });
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellStyles: true }));
}
async function viaExcelJS(buf) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// 서식 항목 검사. 각 항목은 {이름, 검사(zip 파일 문자열 맵) → 개수 또는 boolean}
async function features(buf) {
  const z = await JSZip.loadAsync(buf);
  const txt = async (p) => (z.file(p) ? z.file(p).async('string') : '');
  const names = Object.keys(z.files);
  const sheets = names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  let allSheets = '';
  for (const s of sheets) allSheets += await txt(s);
  const styles = await txt('xl/styles.xml');
  const wbx = await txt('xl/workbook.xml');
  const count = (s, re) => (s.match(re) || []).length;
  return {
    '글꼴 굵게/색/크기 (fonts)': /<b\/>|<b val="1"\/>/.test(styles) && /FFFF0000/.test(styles) && /<sz val="14"\/>/.test(styles),
    '배경색 채움 (fills)': /FFFFFF00/.test(styles),
    '테두리 (borders)': /<border>[\s\S]*?<top style="thin"/.test(styles) || /<top style="thin"/.test(styles),
    '사용자 숫자 서식 (0.0%, 통화)': /0\.0%/.test(styles) && /₩/.test(styles),
    '날짜 서식 yyyy-mm-dd': /yyyy-mm-dd/.test(styles),
    '병합 셀': /<mergeCell\s/.test(allSheets),
    '열 너비': /<col\s[^>]*width=/.test(allSheets),
    '행 높이': /<row\s[^>]*ht=/.test(allSheets),
    '틀 고정': /<pane\s[^>]*state="frozen"/.test(allSheets),
    '조건부 서식': /<conditionalFormatting/.test(allSheets),
    '데이터 유효성': /<dataValidation\s/.test(allSheets),
    '이름 정의': /<definedName\s[^>]*name="값범위"/.test(wbx),
    '메모(주석)': names.some((n) => /comments\d*\.xml$/.test(n)),
    '차트': names.some((n) => /^xl\/charts\/chart\d+\.xml$/.test(n)),
    '수식 문자열 보존': /<f>/.test(allSheets),
    '수식 계산 캐시 값 보존': /<f>[^<]*<\/f><v>/.test(allSheets),
  };
}

const out = {};
for (const lib of ['SheetJS', 'ExcelJS']) {
  const fn = lib === 'SheetJS' ? viaSheetJS : viaExcelJS;
  let cellOk = 0, cellTotal = 0, open = 0;
  const bad = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(DIR, f + '.xlsx'));
    try {
      const saved = await fn(src);
      open++;
      const r = await readXlsx(saved);
      const c = compareCells(r, exp[f + '.xlsx'].original);
      cellTotal += c.checked; cellOk += c.checked - c.mismatches.length;
      if (c.mismatches.length) bad.push(f + ': ' + c.mismatches.slice(0, 3).join('; '));
    } catch (e) { bad.push(f + ' 예외 ' + e.message); }
  }
  // 기능 항목은 features.xlsx 와 numfmt_date.xlsx 두 파일을 합쳐서(OR) 본다
  const merge = (a, b) => Object.fromEntries(Object.keys(b).map((k) => [k, !!(a[k] || b[k])]));
  let srcFeat = {}, outFeat = {};
  for (const f of ['features', 'numfmt_date']) {
    const src = fs.readFileSync(path.join(DIR, f + '.xlsx'));
    srcFeat = merge(srcFeat, await features(src));
    outFeat = merge(outFeat, await features(await fn(src)));
  }
  out[lib] = { open: open + '/' + files.length, cells: cellOk + '/' + cellTotal, bad, srcFeat, outFeat };
}
const keys = Object.keys(out.SheetJS.srcFeat);
console.log('열기 후 저장 성공:', 'SheetJS', out.SheetJS.open, 'ExcelJS', out.ExcelJS.open);
console.log('셀 값 보존 (원본 기대값 대조):', 'SheetJS', out.SheetJS.cells, 'ExcelJS', out.ExcelJS.cells);
for (const l of ['SheetJS', 'ExcelJS']) if (out[l].bad.length) console.log(l, '불일치', out[l].bad);
console.log('\n항목 | 원본 | SheetJS | ExcelJS');
let lost = { SheetJS: 0, ExcelJS: 0 }, present = 0;
for (const k of keys) {
  const o = out.SheetJS.srcFeat[k];
  if (o) present++;
  const s = out.SheetJS.outFeat[k], e = out.ExcelJS.outFeat[k];
  if (o && !s) lost.SheetJS++;
  if (o && !e) lost.ExcelJS++;
  console.log(k, '|', o ? '있음' : '없음', '|', s ? '보존' : '손실', '|', e ? '보존' : '손실');
}
console.log('원본에 있던 항목', present, '손실 SheetJS', lost.SheetJS, 'ExcelJS', lost.ExcelJS);

// 속도와 메모리: 대용량 열기(읽기) 시간
for (const lib of ['SheetJS', 'ExcelJS']) {
  const buf = fs.readFileSync(path.join(DIR, 'large_5mb.xlsx'));
  const t0 = performance.now();
  if (lib === 'SheetJS') XLSX.read(buf, { type: 'buffer' });
  else { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); }
  console.log('대용량 열기', lib, Math.round(performance.now() - t0), 'ms (Node)');
}
