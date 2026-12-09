// 2단계 xlsx 샘플 생성 (실행: npm run samples:xlsx). 모두 직접 생성, 외부 문서 없음.
// 기대값은 생성 시점에 expected.json 으로 함께 기록한다(시험 코드가 파일을 다시 해석하지 않고 이 기록과 대조).
// expected.json 형식: { 파일: { original: {시트: {A1: {v, f?}}}, edits: [{sheet, ref, input}], after: {시트: {A1: {v, f?}}} } }
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import XLSX from 'xlsx';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'xlsx');
fs.mkdirSync(OUT, { recursive: true });
const serial = (y, m, d) => Date.UTC(y, m - 1, d) / 86400000 + 25569;
const expected = {};

// cells: {시트: {ref: 값 | {f, v} | {date:[y,m,d]}}}
function norm(cells) {
  const out = {};
  for (const [sh, map] of Object.entries(cells)) {
    out[sh] = {};
    for (const [ref, c] of Object.entries(map)) {
      if (c && typeof c === 'object' && c.f !== undefined) out[sh][ref] = { v: c.v, f: c.f };
      else if (c && typeof c === 'object' && c.date) out[sh][ref] = { v: serial(...c.date) };
      else out[sh][ref] = { v: c };
    }
  }
  return out;
}
// 편집과 직접 계산한 영향 셀(over)을 original 에 덮어 after 를 만든다
function after(orig, over) {
  const o = JSON.parse(JSON.stringify(orig));
  for (const [sh, map] of Object.entries(over)) for (const [ref, c] of Object.entries(map)) o[sh][ref] = { ...(o[sh][ref] || {}), ...c };
  return o;
}

async function write(file, cells, decorate, edits, over) {
  const wb = new ExcelJS.Workbook();
  for (const [shName, map] of Object.entries(cells)) {
    const ws = wb.addWorksheet(shName);
    for (const [ref, c] of Object.entries(map)) {
      if (c && typeof c === 'object' && c.f !== undefined) ws.getCell(ref).value = { formula: c.f, result: c.v };
      else if (c && typeof c === 'object' && c.date) ws.getCell(ref).value = new Date(Date.UTC(c.date[0], c.date[1] - 1, c.date[2]));
      else ws.getCell(ref).value = c;
    }
  }
  if (decorate) decorate(wb);
  await wb.xlsx.writeFile(path.join(OUT, file));
  const original = norm(cells);
  expected[file] = { original, edits, after: after(original, over) };
}

// 1 단순 표
{
  const c = { 표: { A1: '이름', B1: '수량', C1: '단가' } };
  const names = ['사과', '배', '감', '귤', '포도', '수박', '참외', '복숭아', '자두', '딸기'];
  names.forEach((n, i) => {
    c['표']['A' + (i + 2)] = n;
    c['표']['B' + (i + 2)] = i + 1;
    c['표']['C' + (i + 2)] = (i + 1) * 100 + 50;
  });
  await write(
    'simple_table.xlsx',
    c,
    (wb) => {
      wb.getWorksheet('표').getRow(1).font = { bold: true };
      wb.getWorksheet('표').getColumn(1).width = 14;
    },
    [{ sheet: '표', ref: 'B3', input: '77' }, { sheet: '표', ref: 'A12', input: '메론' }],
    { 표: { B3: { v: 77 }, A12: { v: '메론' } } },
  );
}
// 2 한글 시트 이름
{
  const c = {
    '매출 현황': { A1: '월', B1: '매출(원)', A2: '1월', B2: 1200000, A3: '2월', B3: 950000, A4: '3월', B4: 1430000 },
    비고: { A1: '메모', A2: '한글 시트 이름과 공백을 확인한다' },
  };
  await write('korean_sheet.xlsx', c, null,
    [{ sheet: '매출 현황', ref: 'B3', input: '1000000' }, { sheet: '비고', ref: 'A2', input: '수정된 메모 ✓' }],
    { '매출 현황': { B3: { v: 1000000 } }, 비고: { A2: { v: '수정된 메모 ✓' } } });
}
// 3 수식 (20개 함수 각 1건 + 연쇄). 캐시 값은 손으로 계산한 값
const F20 = {
  데이터: {
    A1: 10, A2: 20, A3: 30, A4: 40, A5: 50,
    B1: 'apple', B2: 'banana', B3: 'apple', B4: 'cherry', B5: 'apple',
    C1: 1, C2: 2, C3: 3, C4: 4, C5: 5,
    D1: 1, D2: 't', D4: 2, D5: 5,
    F1: { f: 'SUM(A1:A5)', v: 150 },
    F2: { f: 'AVERAGE(A1:A5)', v: 30 },
    F3: { f: 'MIN(A1:A5)', v: 10 },
    F4: { f: 'MAX(A1:A5)', v: 50 },
    F5: { f: 'COUNT(D1:D5)', v: 3 },
    F6: { f: 'COUNTA(D1:D5)', v: 4 },
    F7: { f: 'IF(A1>5,"big","small")', v: 'big' },
    F8: { f: 'IFERROR(1/0,"err")', v: 'err' },
    F9: { f: 'AND(A1>5,A2>5)', v: true },
    F10: { f: 'OR(A1>100,A2>5)', v: true },
    F11: { f: 'ROUND(3.14159,2)', v: 3.14 },
    F12: { f: 'ABS(-7.5)', v: 7.5 },
    F13: { f: 'SUMIF(B1:B5,"apple",A1:A5)', v: 90 },
    F14: { f: 'COUNTIF(B1:B5,"apple")', v: 3 },
    F15: { f: 'VLOOKUP("banana",B1:C5,2,FALSE)', v: 2 },
    F16: { f: 'INDEX(A1:A5,3)', v: 30 },
    F17: { f: 'MATCH(40,A1:A5,0)', v: 4 },
    F18: { f: 'CONCATENATE("가",B1,1)', v: '가apple1' },
    F19: { f: 'LEFT("안녕하세요",2)', v: '안녕' },
    F20: { f: 'DATE(2026,12,9)', v: serial(2026, 12, 9) },
    H1: { f: 'A1+1', v: 11 },
    H2: { f: 'H1+1', v: 12 },
    H3: { f: 'H2+1', v: 13 },
    H4: { f: 'H3+1', v: 14 },
    H5: { f: 'H4+1', v: 15 },
  },
};
{
  // A1 를 10 에서 100 으로: SUM=240 AVERAGE=48 MIN=20 MAX=100 SUMIF(apple: A1,A3,A5)=180, 체인 101..105
  const over = {
    데이터: {
      A1: { v: 100 }, F1: { v: 240 }, F2: { v: 48 }, F3: { v: 20 }, F4: { v: 100 }, F13: { v: 180 },
      H1: { v: 101 }, H2: { v: 102 }, H3: { v: 103 }, H4: { v: 104 }, H5: { v: 105 },
    },
  };
  await write('formulas.xlsx', F20, null, [{ sheet: '데이터', ref: 'A1', input: '100' }], over);
}
// 4 다중 시트 (시트 간 참조)
{
  const c = {
    입력: { A1: 5, A2: 7, B1: { f: '합계!A1*2', v: 24 } },
    합계: { A1: { f: '입력!A1+입력!A2', v: 12 } },
    메모: { A1: '세 번째 시트' },
  };
  await write('multi_sheet.xlsx', c, null, [{ sheet: '입력', ref: 'A2', input: '10' }],
    { 입력: { A2: { v: 10 }, B1: { v: 30 } }, 합계: { A1: { v: 15 } } });
}
// 5 병합 셀
{
  const c = { 병합: { A1: '제목 병합 A1 부터 D1', A2: '구분', B2: '값', C2: 1, D2: 2, A3: '세로 병합', B3: 'x', C3: 3, D3: 4 } };
  await write('merged.xlsx', c, (wb) => {
    const ws = wb.getWorksheet('병합');
    ws.mergeCells('A1:D1');
    ws.mergeCells('A3:A4');
    ws.getCell('A1').alignment = { horizontal: 'center' };
    ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
  }, [{ sheet: '병합', ref: 'C2', input: '99' }], { 병합: { C2: { v: 99 } } });
}
// 6 숫자 서식과 날짜
{
  const c = { 서식: { A1: 1234567.891, B1: 0.256, C1: { date: [2026, 12, 9] }, D1: 1234.5, E1: 7, A2: '천단위', B2: '퍼센트', C2: '날짜', D2: '통화', E2: '일반' } };
  await write('numfmt_date.xlsx', c, (wb) => {
    const ws = wb.getWorksheet('서식');
    ws.getCell('A1').numFmt = '#,##0.00';
    ws.getCell('B1').numFmt = '0.0%';
    ws.getCell('C1').numFmt = 'yyyy-mm-dd';
    ws.getCell('D1').numFmt = '"₩"#,##0';
  }, [{ sheet: '서식', ref: 'A1', input: '2500000.5' }, { sheet: '서식', ref: 'E1', input: '8' }],
  { 서식: { A1: { v: 2500000.5 }, E1: { v: 8 } } });
}
// 7 서식 보존 비교용 기능 모음 (스타일, 차트, 조건부 서식, 유효성, 틀 고정, 이름 정의, 메모)
{
  const c = { 기능: { A1: '항목', B1: '값', A2: '가', B2: 10, A3: '나', B3: 20, A4: '다', B4: 30, B5: { f: 'SUM(B2:B4)', v: 60 } }, 둘째: { A1: 'x' } };
  await write('features.xlsx', c, (wb) => {
    const ws = wb.getWorksheet('기능');
    ws.getCell('A1').font = { bold: true, color: { argb: 'FFFF0000' }, size: 14 };
    ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
    ws.getCell('A1').border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
    ws.getCell('B2').numFmt = '#,##0.00';
    ws.getColumn(1).width = 20;
    ws.getRow(3).height = 30;
    ws.mergeCells('D1:E1');
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.addConditionalFormatting({
      ref: 'B2:B4',
      rules: [{ type: 'cellIs', operator: 'greaterThan', formulae: [15], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFF9999' } } } }],
    });
    ws.getCell('B3').dataValidation = { type: 'whole', operator: 'between', formulae: [1, 100], allowBlank: true };
    ws.getCell('A2').note = '메모 예시';
    wb.definedNames.add('기능!$B$2:$B$4', '값범위');
  }, [{ sheet: '기능', ref: 'B2', input: '15' }], { 기능: { B2: { v: 15 }, B5: { v: 65 } } });
  // 차트는 ExcelJS 가 쓰지 못하므로 압축 파일에 직접 끼워 넣는다
  const p = path.join(OUT, 'features.xlsx');
  const z = await JSZip.loadAsync(fs.readFileSync(p));
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  z.file('xl/charts/chart1.xml', X + '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:chart><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:order val="0"/><c:cat><c:strRef><c:f>기능!$A$2:$A$4</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>기능!$B$2:$B$4</c:f></c:numRef></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>');
  z.file('xl/drawings/drawing1.xml', X + '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:twoCellAnchor><xdr:from><xdr:col>6</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>3</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>12</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>18</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="chart1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>');
  z.file('xl/drawings/_rels/drawing1.xml.rels', X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/></Relationships>');
  let ct = await z.file('[Content_Types].xml').async('string');
  ct = ct.replace('</Types>', '<Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>');
  z.file('[Content_Types].xml', ct);
  const relPath = 'xl/worksheets/_rels/sheet1.xml.rels';
  let rels = z.file(relPath) ? await z.file(relPath).async('string') : X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  rels = rels.replace('</Relationships>', '<Relationship Id="rIdChart1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>');
  z.file(relPath, rels);
  let sh = await z.file('xl/worksheets/sheet1.xml').async('string');
  if (!sh.includes('xmlns:r=')) sh = sh.replace('<worksheet ', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
  sh = sh.includes('<legacyDrawing')
    ? sh.replace('<legacyDrawing', '<drawing r:id="rIdChart1"/><legacyDrawing')
    : sh.replace('</worksheet>', '<drawing r:id="rIdChart1"/></worksheet>');
  z.file('xl/worksheets/sheet1.xml', sh);
  fs.writeFileSync(p, await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}
// 8 대용량 (약 5MB 이상). 난수 숫자와 문자열이라 압축이 잘 되지 않는다. 고정 시드.
{
  let s = 12345;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const rows = [['번호', '이름', '값1', '값2', '값3', '값4', '값5']];
  const N = 30500;
  for (let i = 1; i <= N; i++) {
    rows.push([i, 'n' + Math.floor(rnd() * 1e9).toString(36), rnd() * 1e6, rnd() * 1e6, rnd() * 1e6, rnd() * 1e6, rnd() * 1e6]);
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '대용량');
  fs.writeFileSync(path.join(OUT, 'large_5mb.xlsx'), XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true }));
  expected['large_5mb.xlsx'] = {
    original: { 대용량: { A1: { v: '번호' }, A2: { v: 1 }, A30501: { v: N }, G1: { v: '값5' } } },
    edits: [],
    after: {},
    note: '대용량은 열기 시간과 몇 개 셀 값만 본다',
  };
}
fs.writeFileSync(path.join(OUT, 'expected.json'), JSON.stringify(expected, null, 1));
for (const f of fs.readdirSync(OUT)) console.log(f, fs.statSync(path.join(OUT, f)).size);
