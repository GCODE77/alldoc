// 54단계: 표준 편차와 "이상/이하" 평균 조건, 쪽을 하나씩 만드는 PDF
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { averageToFormula } from '../src/xlsx/univer/iconset.js';
import { fullPagesToPdf } from '../src/export/pdfdoc.js';

const wrap = (ref, rule) => '<conditionalFormatting sqref="' + ref + '">' + rule + '</conditionalFormatting>';
test('표준 편차와 이상/이하 평균 조건은 같은 뜻의 수식이 되고, 보통 평균 조건은 그대로다', () => {
  const plain = wrap('A1:A5', '<cfRule type="aboveAverage" dxfId="1" priority="2" aboveAverage="0"/>');
  assert.equal(averageToFormula(plain), plain);
  assert.equal(averageToFormula(wrap('B2:B9 D2:D9', '<cfRule type="aboveAverage" dxfId="1" priority="2" stopIfTrue="1" aboveAverage="0" stdDev="2"/>')),
    wrap('B2:B9 D2:D9', '<cfRule type="expression" dxfId="1" priority="2" stopIfTrue="1"><formula>AND(ISNUMBER(B2),B2&lt;AVERAGE($B$2:$B$9,$D$2:$D$9)-2*STDEVP($B$2:$B$9,$D$2:$D$9))</formula></cfRule>'));
  assert.match(averageToFormula(wrap('A1:A5', '<cfRule type="aboveAverage" dxfId="1" priority="2" equalAverage="1"></cfRule>')), /A1&gt;=AVERAGE\(\$A\$1:\$A\$5\)\)<\/formula>/);
});
test('PDF 쪽은 하나를 그린 뒤에 다음 것을 만든다', async () => {
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const log = [];
  const pages = { length: 3, * [Symbol.iterator]() { for (let n = 0; n < 3; n++) { log.push('m' + n); yield { w: 10, h: 10, n }; } } };
  const r = await fullPagesToPdf(pages, async (p) => { log.push('d' + p.n); return png; });
  assert.deepEqual(log, ['m0', 'd0', 'm1', 'd1', 'm2', 'd2']);
  assert.equal(r.pages, 3);
  assert.equal((await PDFDocument.load(r.bytes)).getPageCount(), 3);
});
