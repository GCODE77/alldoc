// 5단계: PWA 자산 준비. public/ 아래에 pdf.js 글꼴 자산(CMap, Foxit 표준 글꼴, wasm 3개)과 (아이콘은 scripts/make_icons.mjs 가 따로 만든다.)
// 라이선스 결정: Liberation 글꼴(GPL-2.0 + 글꼴 예외)은 정책상 오너 승인 전에는 번들하지 않는다. 사용 안 하는 quickjs 도 제외한다.
// 실행: npm run prepare:assets (dev, build 전에 자동 실행)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pdfjs = path.join(root, 'node_modules/pdfjs-dist');
const pub = path.join(root, 'public');
const out = path.join(pub, 'pdfjs');
fs.rmSync(out, { recursive: true, force: true });
for (const d of ['cmaps', 'standard_fonts', 'wasm']) fs.mkdirSync(path.join(out, d), { recursive: true });

let bytes = 0, files = 0;
const copy = (from, to) => { fs.copyFileSync(from, to); bytes += fs.statSync(to).size; files++; };
for (const f of fs.readdirSync(path.join(pdfjs, 'cmaps'))) copy(path.join(pdfjs, 'cmaps', f), path.join(out, 'cmaps', f));
for (const f of fs.readdirSync(path.join(pdfjs, 'standard_fonts'))) {
  if (/^Foxit.*\.pfb$/.test(f) || f === 'LICENSE_FOXIT') copy(path.join(pdfjs, 'standard_fonts', f), path.join(out, 'standard_fonts', f));
}
const WASM = ['openjpeg.wasm', 'jbig2.wasm', 'qcms_bg.wasm', 'LICENSE_OPENJPEG', 'LICENSE_PDFJS_OPENJPEG', 'LICENSE_JBIG2', 'LICENSE_PDFJS_JBIG2', 'LICENSE_QCMS', 'LICENSE_PDFJS_QCMS'];
for (const f of WASM) copy(path.join(pdfjs, 'wasm', f), path.join(out, 'wasm', f));

// 라이선스 원문 모음(앱 라이선스 화면용)
const read = (p) => fs.readFileSync(path.join(pdfjs, p), 'utf8').trim();
let lic = 'pdf.js 가 오프라인 표시를 위해 쓰는 자산(pdfjs-dist 6.5.438)의 라이선스 원문 모음.\n';
lic += '번들한 것: cmaps(Adobe CMap 169개), Foxit 표준 글꼴 10개, wasm 3개(openjpeg, jbig2, qcms).\n';
lic += '번들하지 않은 것: LiberationSans 글꼴 4개(GPL-2.0 + 글꼴 예외, 정책상 승인 전 제외), quickjs(PDF 스크립트용, 쓰지 않음), nowasm 대체 스크립트.\n\n';
for (const [title, p] of [['cmaps', 'cmaps/LICENSE'], ['standard_fonts Foxit (PDFium)', 'standard_fonts/LICENSE_FOXIT'], ['wasm openjpeg', 'wasm/LICENSE_OPENJPEG'], ['wasm openjpeg 래퍼(pdf.js)', 'wasm/LICENSE_PDFJS_OPENJPEG'], ['wasm jbig2', 'wasm/LICENSE_JBIG2'], ['wasm jbig2 래퍼(pdf.js)', 'wasm/LICENSE_PDFJS_JBIG2'], ['wasm qcms', 'wasm/LICENSE_QCMS'], ['wasm qcms 래퍼(pdf.js)', 'wasm/LICENSE_PDFJS_QCMS']]) lic += '==== ' + title + '\n' + read(p) + '\n\n';
fs.writeFileSync(path.join(root, 'src/assets/licenses/pdfjs-assets.LICENSE'), lic);

console.log('pdf.js 자산', files, '개', bytes, '바이트 -> public/pdfjs');

// 34B: 글자 인식(OCR) 자산. tesseract.js 작업자, 엔진(LSTM 전용 wasm 내장 .wasm.js 2종: SIMD, 일반), 한국어, 영어 학습 자료(best_int, gz)를
// public/tesseract/ 로 복사한다. 앱은 이 같은 출처 경로만 읽는다(CDN 금지). 서비스 워커 미리 캐시에서는 빠진다(vite.config.js).
{
  const tOut = path.join(pub, 'tesseract');
  fs.rmSync(tOut, { recursive: true, force: true });
  fs.mkdirSync(tOut, { recursive: true });
  const nm = path.join(root, 'node_modules');
  let tb = 0;
  for (const [from, to] of [
    ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
    ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
    ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
    ['@tesseract.js-data/kor/4.0.0_best_int/kor.traineddata.gz', 'kor.traineddata.gz'],
    ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
  ]) {
    fs.copyFileSync(path.join(nm, from), path.join(tOut, to));
    tb += fs.statSync(path.join(tOut, to)).size;
  }
  console.log('글자 인식 자산 5개', tb, '바이트 -> public/tesseract');
}

// 42C: Claude 데스크톱용 플러그인
{
  const { buildPlugin } = await import('./plugin.mjs');
  console.log('플러그인', await buildPlugin(), '바이트 -> public/plugin');
}
