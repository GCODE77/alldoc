// 69단계: 앱에서 새로 쓴 수식은 화면에서 본 값이 엑셀에서도 나오게 배열 수식으로 적는다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import JSZip from 'jszip';
import { ExcelJS, excelToSnapshot, needsArray, snapshotToXlsxBytes, typedSize } from '../src/xlsx/univer/convert.js';

test('배열로 적어야 하는 수식만 고른다', () => {
  for (const f of ['=SUM(A1:A3*B1:B3)', '=SUM(LEN(B1:B3))', '=SUM(IF(A1:A3>1,B1:B3,0))', '=MAX(ABS(A1:A3))', "=SUM('가 나'!A1:A3*2)", '=SUM(2*Sheet1!$A$1:$A$3)', '=SUM(매출*2)', '=SUM(판매표[금액]*판매표[개수])', '=SUM((A:A="가")*B:B)', '=SUM(-A1:A3)', '=SUM(ROUND(A1:A3,0))', '=INDEX(A1:A9,MATCH(1,(B1:B9=1)*(C1:C9=2),0))']) assert.equal(needsArray(f), true, f);
  for (const f of ['=A1+B1', '=SUM(A1:A3)', '=SUM(A1:A3)*2', '=SUM(A1:A3,B1)+C1', '=IF(A1>1,"A1:A3*2",0)', '=VLOOKUP(A1,B1:C9,2,FALSE)', '=SUMIF(A:A,">"&B1,C:C)', '=ROUND(A1,0)', '=IF(SUM(A1:A3)>0,1,2)', '=COUNTIF(A1:A3,B1)/COUNTA(A1:A3)', '=IF(A1=TRUE,1,0)', "='A1:A3*2'!A1", '=LOG10(5)', '=판매표[[#This Row],[개수]]*판매표[[#This Row],[단가]]', '=[@개수]*[@단가]', '=TODAY()-A1']) assert.equal(needsArray(f), false, f);
  const slow = Date.now(); needsArray('=' + 'IF(A1>1,'.repeat(60) + '1' + ')'.repeat(60)); needsArray('=' + '가나다라마바사'.repeat(800)); assert.ok(Date.now() - slow < 500);
});

test('파일에 있던 보통 수식은 보통 수식으로 두고, 새로 쓴 것만 배열로', async () => {
  assert.equal(typedSize('=A1:A3*2', '=A2:A4*2', [3, 1]), null); assert.deepEqual(typedSize('=A1:A3*2', '=A1:A3*2+B1', [3, 1]), [3, 1]); assert.deepEqual(typedSize(null, '=SEQUENCE(3)', [3, 1]), [3, 1]);
  const w = new ExcelJS.Workbook(); const s = w.addWorksheet('S'); for (let i = 1; i < 4; i++) s.getCell(i, 1).value = i;
  s.getCell('C1').value = { formula: 'SUM(A1:A3*2)', result: 12 }; s.getCell('D1').value = { formula: 'A1:A3*2', result: 2 }; s.getCell('I1').value = 'm'; s.mergeCells('I6:J6');
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await w.xlsx.writeBuffer()); const { snapshot } = excelToSnapshot(wb);
  const cd = snapshot.sheets.sheet1.cellData; const put = (r, c, f, v) => { (cd[r] ||= {})[c] = { f, v, t: 2 }; };
  put(0, 4, '=SUM(A1:A3*2)', 12); put(0, 5, '=A1:A3*2', 2); put(0, 6, '=SUM(A1:A3)', 6); put(4, 8, '=A1:A3*2', 2); put(4, 11, '=A1:A3*2', 2); put(5, 11, '=A1', 1);
  const spill = { '0,3': [3, 1], '0,5': [3, 1], '4,8': [3, 1], '4,11': [3, 1] };
  const b = await snapshotToXlsxBytes(snapshot, { shownValue: (q, r) => (r + 1) * 2, arrayOf: (q, r, c) => spill[r + ',' + c] || null });
  if (process.env.OUT69) fs.writeFileSync(process.env.OUT69 + '/typed.xlsx', b);
  const x = await (await JSZip.loadAsync(b)).file('xl/worksheets/sheet1.xml').async('string');
  assert.deepEqual([...x.matchAll(/<f t="array" ref="([^"]*)"/g)].map((m) => m[1]), ['E1', 'F1:F3', 'I5', 'L5']);
  assert.match(x, /<c r="F3"[^>]*><v>6</);
});

test('엑셀이 모르는 오류값은 아는 것으로 바꿔 적어 파일이 열리게 한다', async () => {
  const cellData = { 0: Object.fromEntries(['#SPILL!', '#CALC!', '#GETTING_DATA', '#REF!'].flatMap((v, i) => [[i * 2, { f: '=A9', v, t: 1 }], [i * 2 + 1, { v, t: 1 }]])) };
  const b = await snapshotToXlsxBytes({ id: 'w', sheetOrder: ['s'], styles: {}, resources: [], sheets: { s: { id: 's', name: 'S', cellData } } }, {});
  if (process.env.OUT69) fs.writeFileSync(process.env.OUT69 + '/errors.xlsx', b);
  const x = await (await JSZip.loadAsync(b)).file('xl/worksheets/sheet1.xml').async('string');
  assert.doesNotMatch(x, /SPILL|CALC|GETTING/); assert.match(x, /<v>#VALUE!<\/v>/); assert.match(x, /<v>#REF!<\/v>/);
});
