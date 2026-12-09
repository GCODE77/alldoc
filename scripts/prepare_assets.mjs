// 5단계: PWA 자산 준비. public/ 아래에 pdf.js 글꼴 자산(CMap, Foxit 표준 글꼴, wasm 3개)과 PWA 아이콘을 만든다.
// 라이선스 결정: Liberation 글꼴(GPL-2.0 + 글꼴 예외)은 정책상 오너 승인 전에는 번들하지 않는다. 사용 안 하는 quickjs 도 제외한다.
// 실행: npm run prepare:assets (dev, build 전에 자동 실행)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePng } from '../tests/lib/png.js';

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

// 아이콘 (파란 바탕에 흰 문서 모양, 직접 생성). maskable 은 안전 영역(가운데 80%) 안에 그린다.
fs.mkdirSync(path.join(pub, 'icons'), { recursive: true });
function icon(size, maskable) {
  const s = size;
  return makePng(s, s, (x, y) => {
    const u = x / s, v = y / s;
    const rr = maskable ? 0 : 0.16; // any 아이콘은 모서리를 둥글게
    const cx = Math.min(u, 1 - u), cy = Math.min(v, 1 - v);
    if (!maskable && cx < rr && cy < rr && Math.hypot(rr - cx, rr - cy) > rr) return [0, 0, 0, 0];
    const k = maskable ? 0.8 : 1, o = (1 - k) / 2;
    const a = (u - o) / k, b = (v - o) / k; // 안전 영역 좌표
    // 문서(흰색), 접힌 모서리, 가로 줄
    const doc = a > 0.28 && a < 0.72 && b > 0.18 && b < 0.82;
    const fold = a > 0.58 && b < 0.32 && (a - 0.58) + (0.32 - b) > 0.14;
    if (doc && !fold) {
      const line = [0.42, 0.52, 0.62, 0.72].some((t) => Math.abs(b - t) < 0.012) && a > 0.34 && a < 0.66;
      return line ? [31, 95, 209, 255] : [255, 255, 255, 255];
    }
    return [31, 95, 209, 255];
  });
}
fs.writeFileSync(path.join(pub, 'icons/icon-192.png'), icon(192, false));
fs.writeFileSync(path.join(pub, 'icons/icon-512.png'), icon(512, false));
fs.writeFileSync(path.join(pub, 'icons/icon-maskable-512.png'), icon(512, true));
console.log('pdf.js 자산', files, '개', bytes, '바이트 -> public/pdfjs, 아이콘 3개 -> public/icons');
