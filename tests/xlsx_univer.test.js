// 25단계: ExcelJS <-> Univer 스냅숏 변환 왕복, CSV/TSV, 저장 전에 알려 줄 손실 목록(lossy), 라이선스·번들 지연 검사.
// Univer 자체(브라우저)는 내장 브라우저로 확인했고, 여기서는 앞뒤 변환이 값/수식/서식/병합/크기/틀 고정을 지키는지 Node 에서 고정한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { excelToSnapshot, snapshotToExcel, snapshotToXlsxBytes, sheetToRows, resolveColor, parseThemeColors, toArgb, addFnPrefix, stripFnPrefix, parseRef, rangeText, safeUrl } from '../src/xlsx/univer/convert.js';
import { csvToSnapshot, snapshotToCsvBytes, parseDelimited, detectDelimiter, toDelimited } from '../src/xlsx/univer/csv.js';
import { scanLossy } from '../src/xlsx/univer/lossy.js';
import { lossLabel, mergeLoss, isDatePattern } from '../src/xlsx/sheetview.js';

const DIR = path.resolve('samples/xlsx');
const FILES = fs.readdirSync(DIR).filter((f) => f.endsWith('.xlsx') && !f.startsWith('large'));
const load = async (bytes) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(bytes); return wb; };
const sampleBytes = (f) => new Uint8Array(fs.readFileSync(path.join(DIR, f)));

function plain(cell) {
  const v = cell.value;
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return { d: v.getTime() };
  if (typeof v === 'object') {
    if ('formula' in v || 'sharedFormula' in v) return { f: cell.formula, r: cell.result instanceof Date ? cell.result.getTime() : (cell.result && cell.result.error) || cell.result };
    if (v.richText) return v.richText.map((x) => x.text).join('');
    if (v.error) return { e: v.error };
    if (v.text !== undefined) return { text: v.text, link: v.hyperlink };
  }
  return v;
}
function styleSig(cell) {
  const s = cell.style || {};
  const f = s.font || {};
  const col = (c) => (c && (c.argb || (c.theme !== undefined ? 'theme' + c.theme : '')) ? (c.argb || '') : '');
  return JSON.stringify({
    b: !!f.bold, i: !!f.italic, u: !!f.underline, sz: f.size || 0, fc: col(f.color).slice(-6),
    fill: s.fill && s.fill.type === 'pattern' && s.fill.pattern === 'solid' ? col(s.fill.fgColor).slice(-6) : '',
    bd: ['top', 'bottom', 'left', 'right'].map((k) => (s.border && s.border[k] ? s.border[k].style : '')).join(','),
    h: s.alignment ? s.alignment.horizontal || '' : '', v: s.alignment ? s.alignment.vertical || '' : '', w: !!(s.alignment && s.alignment.wrapText),
    nf: s.numFmt && s.numFmt !== 'General' ? s.numFmt : '',
  });
}

test('샘플 xlsx 전부: 열기->Univer 스냅숏->저장->다시 열기 후 값, 수식, 병합, 크기, 서식, 틀 고정이 같다', async () => {
  for (const f of FILES) {
    const a = await load(sampleBytes(f));
    const { snapshot } = excelToSnapshot(a, { name: f });
    const out = await snapshotToXlsxBytes(snapshot);
    const b = await load(out);
    assert.deepEqual(b.worksheets.map((w) => w.name), a.worksheets.map((w) => w.name), f + ' 시트 이름/순서');
    for (const wa of a.worksheets) {
      const wb2 = b.getWorksheet(wa.name);
      assert.ok(wb2, f + ' 시트 ' + wa.name);
      wa.eachRow({ includeEmpty: false }, (row, rn) => {
        row.eachCell({ includeEmpty: false }, (ca, cn) => {
          const cb = wb2.getCell(rn, cn);
          assert.deepEqual(plain(cb), plain(ca), f + ' ' + wa.name + '!' + ca.address + ' 값');
          if (ca.type !== 1) assert.equal(styleSig(cb), styleSig(ca), f + ' ' + wa.name + '!' + ca.address + ' 서식');
        });
      });
      assert.deepEqual([...(wb2.model.merges || [])].sort(), [...(wa.model.merges || [])].sort(), f + ' 병합');
      for (let c = 1; c <= wa.columnCount; c++) {
        const wA = wa.getColumn(c).width; const wB = wb2.getColumn(c).width;
        if (wA) assert.ok(Math.abs(wA - wB) < 0.1, f + ' 열 너비 ' + c + ': ' + wA + ' vs ' + wB);
      }
      wa.eachRow((row, rn) => { if (row.height) assert.ok(Math.abs(row.height - wb2.getRow(rn).height) < 0.1, f + ' 행 높이 ' + rn); });
      const va = wa.views && wa.views[0]; const vb = wb2.views && wb2.views[0];
      assert.equal((vb && vb.state) || 'normal', (va && va.state) || 'normal', f + ' 틀 고정 상태');
      if (va && va.state === 'frozen') { assert.equal(vb.xSplit, va.xSplit); assert.equal(vb.ySplit, va.ySplit); }
    }
  }
});

test('features.xlsx: 이름 정의, 데이터 유효성, 조건부 서식, 메모가 왕복에서 살아남는다', async () => {
  const a = await load(sampleBytes('features.xlsx'));
  const { snapshot, lost } = excelToSnapshot(a, { name: 'features.xlsx' });
  const names = snapshot.resources.map((r) => r.name);
  for (const n of ['SHEET_DATA_VALIDATION_PLUGIN', 'SHEET_CONDITIONAL_FORMATTING_PLUGIN', 'SHEET_NOTE_PLUGIN']) assert.ok(names.includes(n), n);
  assert.deepEqual(lost, [], '이 샘플에서 변환 못 하는 요소는 없다');
  // Univer 가 이름 정의를 자기 기록으로 옮겼다고 가정하고(브라우저에서 확인), 저장 쪽 경로도 확인
  const snap2 = JSON.parse(JSON.stringify(snapshot));
  snap2.resources.push({ name: 'SHEET_DEFINED_NAME_PLUGIN', data: JSON.stringify({ x1: { id: 'x1', name: '값범위', formulaOrRefString: "'기능'!$B$2:$B$4", localSheetId: 'AllDefaultWorkbook' } }) });
  const b = await load(await snapshotToXlsxBytes(snap2));
  const ws = b.getWorksheet('기능');
  assert.equal(ws.getCell('B3').dataValidation.type, 'whole');
  assert.deepEqual(ws.getCell('B3').dataValidation.formulae, [1, 100]);
  assert.equal(ws.conditionalFormattings[0].rules[0].operator, 'greaterThan');
  assert.equal(ws.conditionalFormattings[0].ref, 'B2:B4');
  assert.match(String(ws.getCell('A2').note.texts ? ws.getCell('A2').note.texts.map((x) => x.text).join('') : ws.getCell('A2').note), /메모 예시/);
  assert.deepEqual(b.definedNames.model.map((n) => n.name), ['값범위']);
  assert.equal(ws.getCell('B5').formula, 'SUM(B2:B4)');
});

test('스타일 변환: 글꼴, 채움, 테두리, 정렬, 서식 코드, 테마 색', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('S');
  const c = ws.getCell('B2');
  c.value = 1234.5;
  c.style = { font: { name: 'Malgun Gothic', size: 13, bold: true, italic: true, underline: true, strike: true, color: { argb: 'FF112233' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFABCDEF' } }, border: { top: { style: 'thin', color: { argb: 'FF000000' } }, bottom: { style: 'double' }, left: { style: 'dashed' }, right: { style: 'thick' } }, alignment: { horizontal: 'center', vertical: 'top', wrapText: true, textRotation: 45 }, numFmt: '#,##0.00' };
  ws.getCell('C3').value = 'x';
  ws.getCell('C3').font = { color: { theme: 4 } }; // accent1 4472C4
  const { snapshot } = excelToSnapshot(wb);
  const st = snapshot.styles[snapshot.sheets.sheet1.cellData[1][1].s];
  assert.equal(st.ff, 'Malgun Gothic'); assert.equal(st.fs, 13); assert.equal(st.bl, 1); assert.equal(st.it, 1);
  assert.deepEqual(st.ul, { s: 1 }); assert.deepEqual(st.st, { s: 1 });
  assert.equal(st.cl.rgb, '#112233'); assert.equal(st.bg.rgb, '#ABCDEF');
  assert.equal(st.bd.t.s, 1); assert.equal(st.bd.b.s, 7); assert.equal(st.bd.l.s, 4); assert.equal(st.bd.r.s, 13);
  assert.equal(st.ht, 2); assert.equal(st.vt, 1); assert.equal(st.tb, 3); assert.equal(st.tr.a, 45);
  assert.equal(st.n.pattern, '#,##0.00');
  const st2 = snapshot.styles[snapshot.sheets.sheet1.cellData[2][2].s];
  assert.equal(st2.cl.rgb, '#4472C4');
  const back = (await load(await snapshotToXlsxBytes(snapshot))).getWorksheet('S').getCell('B2');
  assert.equal(styleSig(back), styleSig(c));
  assert.equal(back.style.alignment.textRotation, 45);
  assert.equal(back.style.font.name, 'Malgun Gothic');
});

test('색 계산: 테마 색 + 밝기, 색인 색, argb, css 변환', () => {
  const th = parseThemeColors('<a:clrScheme><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:accent1><a:srgbClr val="123456"/></a:accent1></a:clrScheme>');
  assert.equal(th[1], '000000'); assert.equal(th[0], 'FFFFFF'); assert.equal(th[4], '123456');
  assert.equal(resolveColor({ theme: 0 }, th), '#FFFFFF');
  assert.equal(resolveColor({ theme: 0, tint: -0.5 }, th), '#808080');
  assert.equal(resolveColor({ indexed: 2 }), '#FF0000');
  assert.equal(resolveColor({ argb: 'FF00FF00' }), '#00FF00');
  assert.equal(resolveColor(undefined), undefined);
  assert.equal(toArgb('#abc'), 'FFAABBCC'); assert.equal(toArgb('rgb(1, 2, 3)'), 'FF010203'); assert.equal(toArgb('red'), undefined);
});

test('수식 접두사와 주소 도우미', () => {
  assert.equal(stripFnPrefix('_xlfn.XLOOKUP(A1,B:B,C:C)'), 'XLOOKUP(A1,B:B,C:C)');
  assert.equal(addFnPrefix('XLOOKUP(A1,B:B,C:C)+SUM(A1)'), '_xlfn.XLOOKUP(A1,B:B,C:C)+SUM(A1)');
  assert.equal(addFnPrefix('IF(A1="XLOOKUP(",1,2)'), 'IF(A1="XLOOKUP(",1,2)', '문자열 안은 건드리지 않는다');
  assert.equal(addFnPrefix('_xlfn.IFS(A1,1)'), '_xlfn.IFS(A1,1)', '이미 붙은 것은 그대로');
  assert.equal(addFnPrefix('STDEV.S(A1:A3)'), '_xlfn.STDEV.S(A1:A3)');
  assert.deepEqual(parseRef('B2:D4'), { startRow: 1, endRow: 3, startColumn: 1, endColumn: 3 });
  assert.equal(rangeText(parseRef('$A$1:$C$3')), 'A1:C3');
  assert.equal(parseRef('Sheet1!A1'), null);
});

test('하이퍼링크 주소는 http, https, mailto, 내부 참조만 통과(javascript: 등은 거름)', () => {
  assert.ok(safeUrl('https://example.com/a?b=1')); assert.ok(safeUrl('mailto:a@b.c')); assert.ok(safeUrl('#Sheet1!A1'));
  assert.ok(!safeUrl('javascript:alert(1)')); assert.ok(!safeUrl('data:text/html,<script>')); assert.ok(!safeUrl('vbscript:x')); assert.ok(!safeUrl('https://a.com/\u0001'));
});

test('하이퍼링크, 메모, 공유 수식, 불리언, 오류값, 날짜가 스냅숏을 거쳐도 유지된다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('H');
  ws.getCell('A1').value = { text: '링크', hyperlink: 'https://example.com/' };
  ws.getCell('A2').value = { text: 'bad', hyperlink: 'javascript:alert(1)' };
  ws.getCell('B1').value = true;
  ws.getCell('B2').value = { error: '#N/A' };
  ws.getCell('B3').value = new Date(Date.UTC(2026, 11, 9));
  ws.getCell('B3').numFmt = 'yyyy-mm-dd';
  ws.getCell('C1').value = 5; ws.getCell('C2').value = 6;
  ws.getCell('C3').value = { formula: 'SUM(C1:C2)', result: 11 };
  ws.getCell('C4').value = { formula: '_xlfn.IFS(C1>1,"a",TRUE,"b")', result: 'a' };
  ws.getCell('D1').value = '=SUM(1)'; // 글자
  ws.getCell('D2').value = '007';
  const { snapshot } = excelToSnapshot(wb);
  const res = Object.fromEntries(snapshot.resources.map((r) => [r.name, JSON.parse(r.data)]));
  const cd = snapshot.sheets.sheet1.cellData;
  void res;
  assert.equal(cd[0][0].p.body.customRanges[0].properties.url, 'https://example.com/', '안전한 링크는 셀 문서의 링크 범위가 된다');
  assert.equal(cd[0][0].p.body.dataStream, '링크\r\n');
  assert.equal(cd[1][0].p, undefined, '위험한 링크(javascript:)는 링크가 되지 않고 글자만 남는다');
  assert.equal(cd[1][0].v, 'bad');
  assert.deepEqual([cd[0][1].v, cd[0][1].t], [1, 3]);
  assert.equal(cd[2][2].f, '=SUM(C1:C2)');
  assert.equal(cd[3][2].f, '=IFS(C1>1,"a",TRUE,"b")', '_xlfn. 접두사는 Univer 가 모르므로 뗀다');
  assert.equal(cd[2][1].v, 46365, '날짜는 일련번호');
  assert.equal(cd[0][3].f, undefined, '=로 시작하는 글자는 수식이 되지 않는다');
  const back = await load(await snapshotToXlsxBytes(snapshot));
  const bs = back.getWorksheet('H');
  assert.equal(bs.getCell('A1').value.hyperlink, 'https://example.com/');
  assert.equal(bs.getCell('B1').value, true);
  assert.equal(bs.getCell('B2').value.error, '#N/A');
  assert.equal(bs.getCell('B3').value.getTime(), Date.UTC(2026, 11, 9));
  assert.equal(bs.getCell('C4').formula, '_xlfn.IFS(C1>1,"a",TRUE,"b")', '저장하면 접두사를 다시 붙인다');
  assert.equal(bs.getCell('D1').value, '=SUM(1)');
  assert.equal(bs.getCell('D2').value, '007');
});

test('셀 안 부분 서식(굵게, 색)과 줄바꿈이 있는 글이 스냅숏을 거쳐도 유지된다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('R');
  ws.getCell('A1').value = { richText: [{ text: '굵게', font: { bold: true, size: 12, color: { argb: 'FFFF0000' } } }, { text: ' 보통\n둘째 줄' }] };
  const { snapshot, lost } = excelToSnapshot(wb);
  assert.ok(!lost.includes('richText'));
  const p = snapshot.sheets.sheet1.cellData[0][0].p;
  assert.equal(p.body.dataStream, '굵게 보통\r둘째 줄\r\n');
  assert.deepEqual(p.body.textRuns[0], { st: 0, ed: 2, ts: { fs: 12, bl: 1, cl: { rgb: '#FF0000' } } });
  assert.equal(p.body.paragraphs.length, 2);
  const back = (await load(await snapshotToXlsxBytes(snapshot))).getWorksheet('R').getCell('A1').value;
  assert.equal(back.richText.map((r) => r.text).join(''), '굵게 보통\n둘째 줄');
  assert.equal(back.richText[0].font.bold, true);
  assert.equal(back.richText[0].font.color.argb, 'FFFF0000');
  // Univer 가 만드는 링크 문서(내장 브라우저에서 확인한 모양)도 읽는다
  const uni = { id: 'd', body: { dataStream: '링크\r\n', customRanges: [{ rangeType: 0, rangeId: 'x', properties: { url: 'https://example.com' }, startIndex: 0, endIndex: 1 }], textRuns: [], paragraphs: [{ startIndex: 2 }] } };
  const snap2 = { id: 'a', name: 'a', styles: {}, sheetOrder: ['s'], sheets: { s: { id: 's', name: 'S', cellData: { 0: { 0: { p: uni }, 1: { p: { body: { dataStream: '유니\r\n', textRuns: [], paragraphs: [] } } } } } } }, resources: [] };
  const b2 = (await load(await snapshotToXlsxBytes(snap2))).getWorksheet('S');
  assert.equal(b2.getCell('A1').value.hyperlink, 'https://example.com');
  assert.equal(b2.getCell('A1').value.text, '링크');
  assert.equal(b2.getCell('B1').value, '유니');
});

test('값 없는 칸에 달린 메모도 저장된다', async () => {
  const snap = { id: 'a', name: 'a', styles: {}, sheetOrder: ['s'], sheets: { s: { id: 's', name: 'S', cellData: {} } }, resources: [{ name: 'SHEET_NOTE_PLUGIN', data: JSON.stringify({ s: { 1: { 7: { note: '새 메모', id: 'n', row: 1, col: 7 } } } }) }] };
  const b = (await load(await snapshotToXlsxBytes(snap))).getWorksheet('S');
  assert.equal(String(b.getCell('H2').note.texts ? b.getCell('H2').note.texts.map((x) => x.text).join('') : b.getCell('H2').note), '새 메모');
});

test('저장할 때 Univer 스냅숏 규칙: 공유 수식 칸은 formulaOf, 서식 있는 글(p)은 글자만, 열/행 숨김과 시트 이름 정리', async () => {
  const snap = {
    id: 'x', name: 'x', appVersion: '0.25.1', locale: 'koKR', styles: { a: { bl: 1 } }, sheetOrder: ['s1', 's2'],
    sheets: {
      s1: { id: 's1', name: 'A/B:C', rowCount: 10, columnCount: 5, cellData: { 0: { 0: { v: 1, t: 2, f: '=B1', si: 'k' }, 1: { si: 'k', v: 2, t: 2 }, 2: { p: { id: 'd', body: { dataStream: '줄1\r줄2\r\n' } } } } }, rowData: { 1: { hd: 1 } }, columnData: { 2: { hd: 1, w: 105 } }, hidden: 0 },
      s2: { id: 's2', name: 'A/B:C', rowCount: 3, columnCount: 3, cellData: {}, hidden: 1 },
    },
    resources: [],
  };
  const b = await load(await snapshotToXlsxBytes(snap, { formulaOf: (sid, r, c) => (sid === 's1' && r === 0 && c === 1 ? '=C1' : null) }));
  assert.equal(b.worksheets.length, 2);
  assert.equal(b.worksheets[0].name, 'A_B_C'); assert.equal(b.worksheets[1].name, 'A_B_C_2');
  assert.equal(b.worksheets[1].state, 'hidden');
  assert.equal(b.worksheets[0].getCell('B1').formula, 'C1');
  assert.equal(b.worksheets[0].getCell('C1').value, '줄1\n줄2');
  assert.equal(b.worksheets[0].getRow(2).hidden, true);
  assert.equal(b.worksheets[0].getColumn(3).hidden, true);
});

test('병합된 칸의 값은 한 번만, 틀 고정/확대/눈금/시트 색이 스냅숏에 담긴다', async () => {
  const a = await load(sampleBytes('merged.xlsx'));
  const { snapshot } = excelToSnapshot(a);
  const sh = snapshot.sheets.sheet1;
  assert.equal(sh.mergeData.length, 2);
  assert.equal(sh.cellData[0][1].v, undefined, '덮인 칸에는 값이 없다');
  const f = await load(sampleBytes('features.xlsx'));
  const sn = excelToSnapshot(f).snapshot.sheets.sheet1;
  assert.deepEqual(sn.freeze, { xSplit: 0, ySplit: 1, startRow: 1, startColumn: 0 });
  assert.equal(sn.zoomRatio, 1); assert.equal(sn.showGridlines, 1);
});

test('큰 파일(약 3만 행)도 열 수 있고, 시간이 합리적이다', async () => {
  const t0 = Date.now();
  const a = await load(sampleBytes('large_5mb.xlsx'));
  const { snapshot, cellCount } = excelToSnapshot(a);
  assert.ok(cellCount > 100000, '셀 수 ' + cellCount);
  assert.ok(Date.now() - t0 < 30000);
  const rows = sheetToRows(snapshot, 'sheet1');
  assert.ok(rows.length > 30000);
});

// ---------- CSV / TSV ----------
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b);

test('CSV 읽기: 따옴표, 쉼표, 줄바꿈, 숫자, 앞 0, 수식처럼 보이는 글', () => {
  const src = 'name,qty,price\n사과,1,1.50\n"배, 큰것",2,250\n=SUM(1),007,"x ""q"""\n"줄\n바꿈",-3,1e3\n';
  const { snapshot, meta } = csvToSnapshot(enc(src), { name: 't.csv', ext: 'csv' });
  const cd = snapshot.sheets.sheet1.cellData;
  assert.equal(meta.delim, ','); assert.equal(meta.rows, 5);
  assert.deepEqual([cd[1][0].v, cd[1][1].v, cd[1][1].t, cd[1][2].v], ['사과', 1, 2, 1.5]);
  assert.equal(cd[2][0].v, '배, 큰것');
  assert.equal(cd[3][0].v, '=SUM(1)'); assert.equal(cd[3][0].f, undefined);
  assert.equal(cd[3][1].v, '007'); assert.equal(cd[3][1].t, 1);
  assert.equal(cd[3][2].v, 'x "q"');
  assert.equal(cd[4][0].v, '줄\n바꿈'); assert.equal(cd[4][1].v, -3); assert.equal(cd[4][2].v, '1e3');
});

test('CSV 왕복: 읽은 그대로 다시 저장된다(구분자, 줄바꿈, BOM, 1.50, 따옴표)', () => {
  for (const [src, ext] of [['a,b,c\r\n1,"x,y",1.50\r\n"q""uote",007,\r\n', 'csv'], ['a;b\n1;2,5\n', 'csv'], ['a\tb\n1\t2\n', 'tsv']]) {
    const { snapshot, meta } = csvToSnapshot(enc(src), { name: 't', ext });
    assert.equal(dec(snapshotToCsvBytes(snapshot, 'sheet1', meta)), src);
  }
  const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc('가,나\n1,2\n')]);
  const { snapshot, meta } = csvToSnapshot(bom, { name: 't', ext: 'csv' });
  assert.equal(meta.bom, true);
  assert.equal(dec(snapshotToCsvBytes(snapshot, 'sheet1', meta)), '﻿가,나\n1,2\n');
});

test('CSV: CP949 파일은 읽고 UTF-8(BOM 포함)로 저장한다. 수식 결과는 CSV 주입을 막는다', () => {
  const cp949 = new Uint8Array([0xb0, 0xa1, 0x2c, 0xb3, 0xaa, 0x0a]); // "가,나"
  const { snapshot, meta } = csvToSnapshot(cp949, { name: 't', ext: 'csv' });
  assert.equal(meta.encoding, 'cp949');
  assert.equal(snapshot.sheets.sheet1.cellData[0][0].v, '가');
  const out = dec(snapshotToCsvBytes(snapshot, 'sheet1', meta));
  assert.ok(out.startsWith('﻿가,나'));
  const snap = JSON.parse(JSON.stringify(snapshot));
  snap.sheets.sheet1.cellData[1] = { 0: { f: '="=cmd"', v: '=cmd', t: 1 }, 1: { v: '=plain', t: 1 } };
  const o2 = dec(snapshotToCsvBytes(snap, 'sheet1', meta));
  assert.ok(o2.includes("'=cmd"), '수식 결과 글자는 보호');
  assert.ok(o2.includes(',=plain'), '읽어 온 일반 글자는 그대로(원본 보존)');
});

test('CSV 구분자 감지와 파서 경계 조건', () => {
  assert.equal(detectDelimiter('a;b;c\n1;2;3', 'csv'), ';');
  assert.equal(detectDelimiter('a,b;c\n1,2;3', 'csv'), ',');
  assert.equal(detectDelimiter('a\tb', 'csv'), '\t');
  assert.equal(detectDelimiter('"a;b;c",d\n', 'csv'), ',');
  assert.equal(detectDelimiter('a,b', 'tsv'), '\t');
  assert.deepEqual(parseDelimited('', ','), []);
  assert.deepEqual(parseDelimited('a,b', ','), [['a', 'b']]);
  assert.deepEqual(parseDelimited('a,,\n\n', ','), [['a', '', ''], ['']]);
  assert.equal(toDelimited([['a b ', 'c']], { delim: ',', eol: '\n' }), '"a b ",c\n');
});

test('CSV 변환 상한과 빈 파일', () => {
  const { snapshot } = csvToSnapshot(enc(''), { name: 'e.csv', ext: 'csv' });
  assert.deepEqual(snapshot.sheets.sheet1.cellData, {});
  assert.ok(snapshot.sheets.sheet1.rowCount >= 200);
});

// ---------- 손실 목록 ----------
async function zipWith(entries) {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<Types/>');
  z.file('xl/workbook.xml', '<workbook/>');
  for (const [k, v] of Object.entries(entries)) z.file(k, v);
  return new Uint8Array(await z.generateAsync({ type: 'uint8array' }));
}
test('lossy: 차트, 그림, 도형, 피벗, 매크로, 스파크라인, 보호를 찾아낸다', async () => {
  const bytes = await zipWith({
    'xl/charts/chart1.xml': '<c/>', 'xl/charts/chart2.xml': '<c/>', 'xl/media/image1.png': 'x', 'xl/pivotTables/pivotTable1.xml': '<p/>',
    'xl/vbaProject.bin': 'x', 'xl/drawings/drawing1.xml': '<xdr:wsDr><xdr:sp macro=""></xdr:sp><xdr:cxnSp/></xdr:wsDr>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetProtection sheet="1"/><extLst><x14:sparklineGroup type="line"/></extLst></worksheet>',
  });
  const got = Object.fromEntries((await scanLossy(bytes)).map((x) => [x.code, x.n]));
  assert.equal(got.charts, 2); assert.equal(got.images, 1); assert.equal(got.pivots, 1); assert.equal(got.macros, 0);
  assert.equal(got.shapes, 2); assert.equal(got.sparklines, 1); assert.equal(got.protection, 1);
  assert.deepEqual(await scanLossy(await zipWith({})), []);
  assert.deepEqual(await scanLossy(new Uint8Array([1, 2, 3])), []);
});
test('lossy: 샘플 파일 중 손실 요소가 있는 것은 features.xlsx(차트)뿐이다', async () => {
  const found = {};
  for (const f of FILES) { const l = await scanLossy(sampleBytes(f)); if (l.length) found[f] = l.map((x) => x.code); }
  assert.deepEqual(found, { 'features.xlsx': ['charts'] });
});
test('lossy 문구와 병합, 날짜 서식 판별', () => {
  assert.equal(lossLabel('charts', 2), '차트 2개');
  assert.equal(lossLabel('macros', 0), '매크로(VBA)');
  const m = mergeLoss([{ code: 'tables', n: 1 }], ['tables', 'richText'], [{ code: 'tables', n: 3 }]);
  assert.deepEqual(m.map((x) => x.code).sort(), ['richText', 'tables']);
  assert.equal(m.find((x) => x.code === 'tables').n, 3);
  assert.ok(isDatePattern('yyyy-mm-dd')); assert.ok(isDatePattern('h:mm:ss AM/PM')); assert.ok(isDatePattern('[$-412]yyyy"년" m"월"'));
  assert.ok(!isDatePattern('#,##0.00')); assert.ok(!isDatePattern('0.0%')); assert.ok(!isDatePattern('"₩"#,##0')); assert.ok(!isDatePattern('0.00E+00'));
});

// ---------- 번들/라이선스 보호 ----------
test('다른 프로젝트에서 옮긴 코드는 씽크와이즈 읽기 하나이고, 그 파일에는 출처 머리말이 있다', () => {
  const files = fs.readdirSync('src', { recursive: true }).map((f) => 'src/' + String(f).replace(/\\/g, '/')).filter((f) => f.endsWith('.js') && !f.includes('/locales/') && !f.includes('/licenses/'));
  assert.deepEqual(files.filter((f) => /Mainfunc/.test(fs.readFileSync(f, 'utf8'))), ['src/mindmap/thinkwise.js']);
});
test('presets 메타 패키지와 독점 패키지가 설치/의존성에 없다', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const all = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.ok(!('@univerjs/presets' in all));
  assert.ok(!Object.keys(all).some((k) => k.startsWith('@univerjs-pro/')));
  assert.ok(!fs.existsSync('node_modules/@univerjs-pro'));
  assert.equal(pkg.dependencies['@univerjs/preset-sheets-core'], '0.25.1', '정확한 버전으로 고정');
});
test('Univer 는 엑셀/CSV 뷰어 안에서만 동적 import 된다(첫 화면 번들에 없음)', () => {
  const main = fs.readFileSync('src/main.js', 'utf8');
  assert.ok(!/@univerjs/.test(main));
  const viewers = fs.readFileSync('src/common/viewers.js', 'utf8');
  assert.ok(!/@univerjs/.test(viewers) && /import\('\.\.\/xlsx\/sheetview\.js'\)/.test(viewers));
  const sv = fs.readFileSync('src/xlsx/sheetview.js', 'utf8');
  assert.ok(!/^import .*@univerjs/m.test(sv) && /import\('\.\/univer\/host\.js'\)/.test(sv));
});
test('스냅숏 변환은 셀 글자를 HTML 로 다루지 않는다(innerHTML 사용 없음)', () => {
  for (const f of ['convert.js', 'csv.js', 'host.js', 'lossy.js']) assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(fs.readFileSync('src/xlsx/univer/' + f, 'utf8')), f);
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(fs.readFileSync('src/xlsx/sheetview.js', 'utf8')));
});
test('원격 주소 호출 코드가 없다(fetch, XMLHttpRequest, WebSocket, sendBeacon)', () => {
  for (const f of ['convert.js', 'csv.js', 'host.js', 'lossy.js', 'createuniver.js']) assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/.test(fs.readFileSync('src/xlsx/univer/' + f, 'utf8')), f);
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/.test(fs.readFileSync('src/xlsx/sheetview.js', 'utf8')));
});
test('스냅숏 -> ExcelJS 변환은 ExcelJS 통합문서를 돌려주고 시트 순서를 지킨다', () => {
  const ex = snapshotToExcel({ id: 'a', name: 'a', styles: {}, sheetOrder: ['b', 'a'], sheets: { a: { id: 'a', name: 'A', cellData: {} }, b: { id: 'b', name: 'B', cellData: {} } }, resources: [] });
  assert.deepEqual(ex.worksheets.map((w) => w.name), ['B', 'A']);
});
