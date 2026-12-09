// 4단계 pptx 샘플 생성 (실행: npm run samples:pptx). PptxGenJS(개발용)로 직접 생성, 외부 문서 없음.
// expected.json: { 파일: { slides, media, texts: [[슬라이드별 문단...]], edits: [{slide, para, text}], after: [[...]] } }
// 기대값은 생성 입력(문단 문자열)에서 기록하며 파일을 다시 해석한 값이 아니다. 슬라이드 번호는 0부터, 문단 번호는 슬라이드 안 순서(0부터).
import PptxGenJS from 'pptxgenjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePng } from '../tests/lib/png.js';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pptx');
fs.mkdirSync(OUT, { recursive: true });
const expected = {};

function png(w, h, rgb) {
  const b = makePng(w, h, (x, y) => (x < 6 || y < 6 || x >= w - 6 || y >= h - 6 ? [0, 0, 0, 255] : [rgb[0], rgb[1], rgb[2] - ((y * 40) / h) | 0, 255]));
  return 'image/png;base64,' + b.toString('base64');
}

// spec: { name, slides: [ fn(slide) => 문단 문자열 배열 ], edits, media }
async function make(file, fns, edits, media, font) {
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_16x9';
  const texts = [];
  for (const fn of fns) {
    const s = p.addSlide();
    texts.push(fn(s, p));
  }
  const buf = await p.write({ outputType: 'nodebuffer' });
  fs.writeFileSync(path.join(OUT, file), buf);
  const after = JSON.parse(JSON.stringify(texts));
  for (const e of edits) after[e.slide][e.para] = e.text;
  expected[file] = { slides: fns.length, media, texts, edits, after };
}
const F = (font) => ({ fontFace: font, color: '222222' });

// 1 텍스트만
await make(
  'text_only.pptx',
  [
    (s) => {
      s.addText('분기 보고', { x: 0.5, y: 0.5, w: 9, h: 1, fontSize: 32, bold: true, ...F('Arial') });
      s.addText('Quarterly report', { x: 0.5, y: 1.6, w: 9, h: 0.6, fontSize: 18, ...F('Arial') });
      return ['분기 보고', 'Quarterly report'];
    },
    (s) => {
      s.addText([{ text: 'First point', options: { bullet: true, breakLine: true } }, { text: 'Second point', options: { bullet: true, breakLine: true } }, { text: 'Third point', options: { bullet: true } }], { x: 0.5, y: 0.8, w: 9, h: 3, fontSize: 20, ...F('Arial') });
      return ['First point', 'Second point', 'Third point'];
    },
    (s) => {
      s.addText('Plain closing text.', { x: 1, y: 2, w: 8, h: 1, fontSize: 24, ...F('Arial') });
      return ['Plain closing text.'];
    },
  ],
  [{ slide: 0, para: 1, text: 'Q4 report & outlook <final>' }, { slide: 1, para: 2, text: '세 번째 항목 수정' }],
  0,
);
// 2 이미지 포함 (이미지 3개)
await make(
  'with_images.pptx',
  [
    (s) => {
      s.addText('Images', { x: 0.5, y: 0.3, w: 9, h: 0.8, fontSize: 28, ...F('Arial') });
      s.addImage({ data: png(200, 120, [200, 60, 60]), x: 0.8, y: 1.4, w: 3.5, h: 2.1 });
      s.addImage({ data: png(200, 120, [60, 160, 90]), x: 5, y: 1.4, w: 3.5, h: 2.1 });
      return ['Images'];
    },
    (s) => {
      s.addText('Picture caption', { x: 0.5, y: 0.3, w: 9, h: 0.8, fontSize: 24, ...F('Arial') });
      s.addImage({ data: png(240, 160, [70, 90, 210]), x: 2.5, y: 1.3, w: 5, h: 3.3 });
      return ['Picture caption'];
    },
  ],
  [{ slide: 1, para: 0, text: 'Edited caption' }],
  3,
);
// 3 표 포함
await make(
  'with_table.pptx',
  [
    (s) => {
      s.addText('Sales table', { x: 0.5, y: 0.3, w: 9, h: 0.8, fontSize: 28, ...F('Arial') });
      const rows = [
        [{ text: 'Region' }, { text: 'Q1' }, { text: 'Q2' }],
        [{ text: 'East' }, { text: '120' }, { text: '150' }],
        [{ text: 'West' }, { text: '90' }, { text: '110' }],
      ];
      s.addTable(rows, { x: 0.8, y: 1.4, w: 8, colW: [3, 2.5, 2.5], fontSize: 16, border: { type: 'solid', color: '888888', pt: 1 }, fontFace: 'Arial' });
      return ['Sales table', 'Region', 'Q1', 'Q2', 'East', '120', '150', 'West', '90', '110'];
    },
    (s) => {
      s.addText('Notes', { x: 0.5, y: 0.5, w: 9, h: 0.8, fontSize: 28, ...F('Arial') });
      return ['Notes'];
    },
  ],
  [{ slide: 0, para: 4, text: 'North' }, { slide: 0, para: 6, text: '175' }],
  0,
);
// 4 한글 다수
const KO = '맑은 고딕';
await make(
  'korean_many.pptx',
  [
    (s) => {
      s.addText('2026년 사업 계획', { x: 0.5, y: 0.4, w: 9, h: 1, fontSize: 32, bold: true, ...F(KO) });
      s.addText('통합 문서 편집기 개발 일정', { x: 0.5, y: 1.6, w: 9, h: 0.6, fontSize: 20, ...F(KO) });
      return ['2026년 사업 계획', '통합 문서 편집기 개발 일정'];
    },
    (s) => {
      s.addText([{ text: '가나다라마바사 아자차카타파하', options: { breakLine: true } }, { text: '대한민국 서울특별시 종로구', options: { breakLine: true } }, { text: '읽기와 편집, 저장을 한 앱에서', options: {} }], { x: 0.5, y: 1, w: 9, h: 3, fontSize: 22, ...F(KO) });
      return ['가나다라마바사 아자차카타파하', '대한민국 서울특별시 종로구', '읽기와 편집, 저장을 한 앱에서'];
    },
    (s) => {
      s.addText([{ text: '첫째, 문서는 기기 안에서만 처리한다', options: { bullet: true, breakLine: true } }, { text: '둘째, 서버 없이 동작한다', options: { bullet: true, breakLine: true } }, { text: '셋째, 오프라인에서도 열린다', options: { bullet: true } }], { x: 0.5, y: 1, w: 9, h: 3, fontSize: 22, ...F(KO) });
      return ['첫째, 문서는 기기 안에서만 처리한다', '둘째, 서버 없이 동작한다', '셋째, 오프라인에서도 열린다'];
    },
    (s) => {
      s.addText('한글 긴 문장 시험: 이 문장은 슬라이드 폭을 넘어 줄바꿈이 일어나는지 확인하기 위해 일부러 길게 쓴 한글 문장입니다.', { x: 0.7, y: 1, w: 8.6, h: 2, fontSize: 20, ...F(KO) });
      return ['한글 긴 문장 시험: 이 문장은 슬라이드 폭을 넘어 줄바꿈이 일어나는지 확인하기 위해 일부러 길게 쓴 한글 문장입니다.'];
    },
    (s) => {
      s.addText('감사합니다', { x: 0.5, y: 2, w: 9, h: 1.2, fontSize: 40, bold: true, align: 'center', ...F(KO) });
      return ['감사합니다'];
    },
  ],
  [{ slide: 0, para: 0, text: '2027년 사업 계획 (수정)' }, { slide: 4, para: 0, text: '고맙습니다 & 감사' }],
  0,
);
// 5 12장
await make(
  'slides12.pptx',
  Array.from({ length: 12 }, (_, i) => (s) => {
    s.addText('Slide ' + (i + 1), { x: 0.5, y: 0.4, w: 9, h: 0.9, fontSize: 30, bold: true, ...F('Arial') });
    s.addText('Body text of slide ' + (i + 1), { x: 0.5, y: 1.6, w: 9, h: 1, fontSize: 20, ...F('Arial') });
    return ['Slide ' + (i + 1), 'Body text of slide ' + (i + 1)];
  }),
  [{ slide: 0, para: 1, text: 'Edited first body' }, { slide: 11, para: 0, text: 'Last slide edited' }],
  0,
);
fs.writeFileSync(path.join(OUT, 'expected.json'), JSON.stringify(expected, null, 1));
for (const f of fs.readdirSync(OUT)) console.log(f, fs.statSync(path.join(OUT, f)).size);
