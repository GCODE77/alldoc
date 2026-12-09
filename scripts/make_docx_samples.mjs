// 시험용 docx 샘플 생성(개발 의존성 docx, MIT). 사용: node scripts/make_docx_samples.mjs  → samples/docx/
// 실제 워드로 만든 파일이 아니라 라이브러리가 만든 파일이므로 "실제 한글/워드 프로그램 호환" 근거로는 쓰지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ImageRun, Header, Footer, HeadingLevel, AlignmentType } from 'docx';
import { makePng } from '../tests/lib/png.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'samples', 'docx');
fs.mkdirSync(out, { recursive: true });

const P = (t, o = {}) => new Paragraph({ children: [new TextRun({ text: t, font: o.font, bold: o.bold, italics: o.italics, size: o.size })], heading: o.heading });
const write = async (name, doc) => {
  const buf = await Packer.toBuffer(doc);
  fs.writeFileSync(path.join(out, name), buf);
  console.log(name, buf.length);
};

// 1) 한글 본문, 제목, 한글 글꼴 지정, 머리글과 바닥글
await write(
  'ko_text.docx',
  new Document({
    sections: [
      {
        headers: { default: new Header({ children: [P('머리글: 모두문서 시험 문서')] }) },
        footers: { default: new Footer({ children: [P('바닥글: 1쪽')] }) },
        children: [
          P('시험 문서 제목', { heading: HeadingLevel.HEADING_1, font: '맑은 고딕' }),
          P('첫째 문단입니다. 한글 글자가 제대로 보이는지 확인합니다.', { font: '맑은 고딕' }),
          P('둘째 문단입니다. 바탕체 글꼴을 지정했습니다.', { font: '바탕' }),
          P('셋째 문단 English mixed 한글 123.'),
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun('가운데 정렬 문단')] }),
        ],
      },
    ],
  }),
);

// 2) 표
const cell = (t) => new TableCell({ width: { size: 3000, type: WidthType.DXA }, children: [P(t)] });
await write(
  'table.docx',
  new Document({
    sections: [
      {
        children: [
          P('표 앞 문단'),
          new Table({
            width: { size: 9000, type: WidthType.DXA },
            rows: [
              new TableRow({ children: [cell('이름'), cell('수량'), cell('비고')] }),
              new TableRow({ children: [cell('사과'), cell('3'), cell('빨강')] }),
              new TableRow({ children: [cell('포도'), cell('10'), cell('보라')] }),
            ],
          }),
          P('표 뒤 문단'),
        ],
      },
    ],
  }),
);

// 3) 이미지(PNG)
const png = new Uint8Array(makePng(120, 80, (x, y) => [(x * 2) % 256, (y * 3) % 256, 150, 255]));
await write(
  'image.docx',
  new Document({
    sections: [
      {
        children: [P('그림 앞 문단'), new Paragraph({ children: [new ImageRun({ type: 'png', data: png, transformation: { width: 120, height: 80 } })] }), P('그림 뒤 문단')],
      },
    ],
  }),
);

// 4) 서식이 섞인 문단(굵게, 기울임, 크기가 다른 조각)
await write(
  'mixed.docx',
  new Document({
    sections: [
      {
        children: [
          new Paragraph({
            children: [new TextRun({ text: '굵은 ', bold: true }), new TextRun({ text: '기울인 ', italics: true }), new TextRun({ text: '큰 글자 ', size: 40 }), new TextRun('보통 글자')],
          }),
          P('서식이 하나뿐인 문단'),
        ],
      },
    ],
  }),
);

// 5) 긴 문서(60문단)
await write('long.docx', new Document({ sections: [{ children: Array.from({ length: 60 }, (_, i) => P((i + 1) + '번째 문단입니다. 긴 문서 시험용 문장입니다.')) }] }));
