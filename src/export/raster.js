// 23단계(브라우저 전용): 정리된 SVG 문자열 -> PNG 바이트. <img> 로 읽어 캔버스에 그린다(SVG 안의 스크립트는 <img> 에서 실행되지 않고, 외부 자원은 이미 검사에서 막았다).
import { svgSize } from './core.js';
import { t } from '../common/i18n.js';

const MAX_SIDE = 8192;
const MAX_PIXELS = 33_000_000;

// 배율 정하기(순수): 기본 2배, 한 변과 전체 화소 상한을 넘으면 줄인다. 너무 작아지면 null.
export function pickScale(w, h, want = 2) {
  if (!(w > 0 && h > 0)) return null;
  let s = want;
  s = Math.min(s, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_PIXELS / (w * h)));
  return s < 0.2 ? null : s;
}

export async function svgToPng(svgString, { scale = 2, background = '#ffffff' } = {}) {
  const { w, h } = svgSize(svgString);
  const s = pickScale(w, h, scale);
  if (!s) throw new Error(t('그림이 너무 커서 이미지로 만들 수 없습니다.'));
  const url = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(t('그림을 이미지로 바꾸는 데 시간이 너무 오래 걸립니다.'))), 20000);
      img.onload = () => { clearTimeout(timer); resolve(); };
      img.onerror = () => { clearTimeout(timer); reject(new Error(t('그림을 이미지로 바꾸지 못했습니다.'))); };
      img.src = url;
    });
    const cw = Math.max(1, Math.round(w * s));
    const ch = Math.max(1, Math.round(h * s));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, cw, ch); }
    ctx.drawImage(img, 0, 0, cw, ch);
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) throw new Error(t('이미지를 만들지 못했습니다.'));
    return { png: new Uint8Array(await blob.arrayBuffer()), w: cw, h: ch };
  } finally {
    URL.revokeObjectURL(url);
  }
}
// 51단계: HTML 을 품은 쪽 SVG -> PNG. blob 주소로 읽으면 캔버스가 잠기므로 data 주소를 쓴다
// 54단계: 긴 문서는 JPEG 로(jpeg). PDF 에 넣을 때 다시 압축하지 않아 훨씬 빠르다
export async function pageToPng({ svg, w, h }, { k = 2, jpeg = false } = {}) {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: w * k, height: h * k });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  // toBlob 은 브라우저가 한가해질 때까지 미뤄져 쪽마다 2초까지 걸린다
  const data = canvas.toDataURL(...(jpeg ? ['image/jpeg', 0.8] : ['image/png']));
  canvas.width = 0;
  const bin = atob(data.slice(data.indexOf(',') + 1));
  if (!bin) throw new Error(t('이미지를 만들지 못했습니다.'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
