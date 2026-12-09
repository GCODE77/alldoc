// 1단계 PDF 샘플 생성 스크립트. 실행: npm run samples:pdf
// samples/pdf 폴더 안에만 파일을 만든다. 모두 직접 생성하며 외부 문서와 개인정보는 없다.
import { PDFDocument, StandardFonts, rgb, PDFName } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'samples', 'pdf');
mkdirSync(outDir, { recursive: true });
const fontBytes = readFileSync(path.join(root, 'src', 'assets', 'fonts', 'NanumGothic-Regular.ttf'));

import { makePng } from '../tests/lib/png.js';

async function newDoc() {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  return doc;
}
function save(name, bytes) {
  writeFileSync(path.join(outDir, name), bytes);
  console.log(name, bytes.length);
}

// 글꼴은 전체 임베딩한다. pdf-lib 서브셋(subset:true)이 나눔고딕 글자 모양을 빠뜨리는 것을 확인했다(reports/stage1.md).
// 1) 한글 텍스트형
{
  const doc = await newDoc();
  const font = await doc.embedFont(fontBytes, { subset: false });
  const page = doc.addPage([595, 842]);
  page.drawText('한글 본문 샘플 문서', { x: 60, y: 780, size: 22, font });
  for (let i = 0; i < 20; i++) page.drawText('가나다라마바사 아자차카타파하 ' + (i + 1) + '번째 줄입니다.', { x: 60, y: 740 - i * 24, size: 13, font });
  save('ko_text.pdf', await doc.save());
}
// 2) 영문 텍스트형
{
  const doc = await newDoc();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText('English sample document', { x: 60, y: 780, size: 22, font });
  for (let i = 0; i < 20; i++) page.drawText('The quick brown fox jumps over the lazy dog. Line ' + (i + 1), { x: 60, y: 740 - i * 24, size: 13, font });
  save('en_text.pdf', await doc.save());
}
// 3) 이미지형 (글자 없이 그림만 있는 한 장, 스캔 문서 모양)
{
  const doc = await newDoc();
  const w = 400, h = 560;
  const png = makePng(w, h, (x, y) => {
    const band = Math.floor(y / 40) % 2;
    const edge = x < 10 || y < 10 || x >= w - 10 || y >= h - 10;
    const v = edge ? 0 : band ? 235 : 250;
    return [v, v, v, 255];
  });
  const img = await doc.embedPng(png);
  const page = doc.addPage([595, 842]);
  page.drawImage(img, { x: 97, y: 141, width: 400, height: 560 });
  save('image_only.pdf', await doc.save());
}
// 4) 25쪽 (20쪽 이상)
{
  const doc = await newDoc();
  const font = await doc.embedFont(fontBytes, { subset: false });
  for (let p = 1; p <= 25; p++) {
    const page = doc.addPage([595, 842]);
    page.drawText(p + '쪽 / 총 25쪽', { x: 60, y: 780, size: 20, font });
    for (let i = 0; i < 15; i++) page.drawText('페이지 ' + p + ' 본문 ' + (i + 1) + '번째 줄. 시험용 문장입니다.', { x: 60, y: 730 - i * 26, size: 12, font });
  }
  save('pages25.pdf', await doc.save());
}
// 5) 가로 방향
{
  const doc = await newDoc();
  const font = await doc.embedFont(fontBytes, { subset: false });
  const page = doc.addPage([842, 595]);
  page.drawText('가로 방향 샘플', { x: 60, y: 520, size: 22, font });
  for (let i = 0; i < 12; i++) page.drawText('가로 페이지 ' + (i + 1) + '번째 줄 landscape line', { x: 60, y: 470 - i * 28, size: 13, font });
  save('landscape.pdf', await doc.save());
}
// 6) 대용량 (20MB 이상, 압축되지 않는 난수 그림 데이터 한 장)
{
  const doc = await newDoc();
  const font = await doc.embedFont(fontBytes, { subset: false });
  const side = 4600; // 4600 x 4600 8비트 회색 = 21,160,000 바이트
  const data = new Uint8Array(side * side);
  let s = 123456789;
  for (let i = 0; i < data.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    data[i] = s >>> 24;
  }
  const stream = doc.context.stream(data, { Type: 'XObject', Subtype: 'Image', Width: side, Height: side, ColorSpace: 'DeviceGray', BitsPerComponent: 8 });
  const ref = doc.context.register(stream);
  const page = doc.addPage([595, 842]);
  page.drawText('대용량 20MB 샘플 (난수 그림 포함)', { x: 60, y: 780, size: 18, font });
  const xo = doc.context.obj({ Big: ref });
  page.node.Resources().set(PDFName.of('XObject'), xo);
  const content = doc.context.stream('q 300 0 0 300 150 300 cm /Big Do Q');
  page.node.addContentStream(doc.context.register(content));
  save('large_20mb.pdf', await doc.save({ useObjectStreams: false }));
}
