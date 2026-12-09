// 의도적 zip 폭탄 시험 샘플을 만든다(AllDoc 시험용). 사용: node scripts/make_zip_bombs.mjs 출력폴더
// 만드는 것: bomb_ratio.xlsx(0으로 채운 100MB 항목 1개, 압축비 약 1000), bomb_many.xlsx(항목 4000개),
//            bomb_lying.xlsx(실제 200MB 인데 선언 크기를 1KB 로 고쳐 쓴 거짓 선언).
// 모두 .xlsx 이름의 zip 이다. 열려고 하면 앱이 "안전하게 열 수 없어 거절" 해야 한다.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const JSZip = createRequire(import.meta.url)('jszip');

const out = process.argv[2];
if (!out) {
  console.error('출력 폴더를 지정하세요');
  process.exit(1);
}
fs.mkdirSync(out, { recursive: true });

const zeros = (mb) => Buffer.alloc(mb * 1024 * 1024);

async function make(name, build, fix) {
  const z = new JSZip();
  build(z);
  let buf = await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
  if (fix) buf = fix(buf);
  fs.writeFileSync(path.join(out, name), buf);
  console.log(name, buf.length, 'bytes');
}
const base = (z) => {
  z.file('[Content_Types].xml', '<Types/>');
  z.file('xl/workbook.xml', '<workbook/>');
};

await make('bomb_ratio.xlsx', (z) => {
  base(z);
  z.file('xl/worksheets/sheet1.xml', zeros(100));
});
await make('bomb_many.xlsx', (z) => {
  base(z);
  for (let i = 0; i < 4000; i++) z.file('xl/media/f' + i + '.bin', 'a');
});
await make(
  'bomb_lying.xlsx',
  (z) => {
    base(z);
    z.file('xl/worksheets/sheet1.xml', zeros(200));
  },
  (buf) => {
    // 중앙 디렉터리와 로컬 헤더의 풀린 크기를 1KB 로 고쳐 쓴다
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.length);
    const real = 200 * 1024 * 1024;
    for (let i = 0; i < buf.length - 30; i++) {
      if (dv.getUint32(i, true) === 0x02014b50 && dv.getUint32(i + 24, true) === real) dv.setUint32(i + 24, 1024, true);
      if (dv.getUint32(i, true) === 0x04034b50 && dv.getUint32(i + 22, true) === real) dv.setUint32(i + 22, 1024, true);
    }
    return buf;
  },
);
