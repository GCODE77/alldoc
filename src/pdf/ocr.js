// 34B 스캔 PDF 글자 인식(OCR). tesseract.js(Apache-2.0)를 기기 안에서만 돌린다.
// 작업자(worker), 엔진(wasm 이 들어 있는 .wasm.js), 한국어, 영어 학습 자료는 모두 같은 출처의 public/tesseract/ 에서 읽는다
// (scripts/prepare_assets.mjs 가 복사, 서비스 워커 미리 캐시에서는 빠지고 처음 쓸 때 받아 캐시). 외부 요청 0건.
import { ocrWords } from './edit34.js';

let workerPromise = null;

// SIMD 지원 여부(wasm-feature-detect 의 simd 검사와 같은 작은 모듈)
function hasSimd() {
  try {
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch {
    return false;
  }
}

export function ocrBase() {
  return new URL(import.meta.env.BASE_URL + 'tesseract/', document.baseURI).href;
}

async function getWorker(onStatus) {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const base = ocrBase();
      return createWorker(['kor', 'eng'], 1, {
        workerPath: base + 'worker.min.js',
        workerBlobURL: false,
        corePath: base + (hasSimd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
        langPath: base.replace(/\/$/, ''),
        gzip: true,
        cacheMethod: 'none',
        logger: (m) => { if (onStatus && m && m.status) onStatus(m.status, m.progress || 0); },
      });
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

// canvas: 쪽을 그린 그림, scale: 그림 px / 포인트, view: 쪽 [x0,y0,x1,y1], rotate: 쪽 회전(35C, 그림은 회전을 적용해 그린 것)
export async function recognizeCanvas(canvas, { scale, view, rotate = 0, onStatus }) {
  const w = await getWorker(onStatus);
  const r = await w.recognize(canvas, {}, { blocks: true, text: true });
  return ocrWords(r.data.blocks, { scale, view, rotate });
}

export async function disposeOcr() {
  if (!workerPromise) return;
  const p = workerPromise;
  workerPromise = null;
  try {
    (await p).terminate();
  } catch {
    /* 이미 끝남 */
  }
}
