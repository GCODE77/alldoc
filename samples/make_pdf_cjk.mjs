// 5단계 시험용: 글꼴을 넣지 않은 한글(CJK) PDF. Adobe-Korea1 CMap(KSCms-UHC-H)을 써서 글자를 나타낸다.
// pdf.js 의 CMap 자산이 없으면 글자가 나오지 않으므로 오프라인 자산 번들을 시험하는 데 쓴다. "가나다" 3자(UHC 바이트 B0A1 B3AA B4D9).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pdf', 'cjk_nonembedded.pdf');
const objs = [];
objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
objs[2] = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>';
objs[3] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>';
const stream = 'BT /F1 36 Tf 30 100 Td <B0A1B3AAB4D9> Tj ET';
objs[4] = '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
objs[5] = '<< /Type /Font /Subtype /Type0 /BaseFont /HYSMyeongJo-Medium /Encoding /KSCms-UHC-H /DescendantFonts [6 0 R] >>';
objs[6] = '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HYSMyeongJo-Medium /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 1 >> /DW 1000 >>';
let pdf = '%PDF-1.4\n';
const off = [];
for (let i = 1; i < objs.length; i++) {
  off[i] = pdf.length;
  pdf += i + ' 0 obj\n' + objs[i] + '\nendobj\n';
}
const x = pdf.length;
pdf += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n';
for (let i = 1; i < objs.length; i++) pdf += String(off[i]).padStart(10, '0') + ' 00000 n \n';
pdf += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF\n';
fs.writeFileSync(out, Buffer.from(pdf, 'latin1'));
console.log('cjk_nonembedded.pdf', pdf.length);
