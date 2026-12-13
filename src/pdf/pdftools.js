// PDF 도구의 순수 로직(DOM 없음, Node 시험 가능). 병합, 분할, 추출, 회전, 역순, 쪽 삭제, 빈 쪽, 그림->PDF.
// 쪽 목록 계산은 pages.js(buildPdf)를 그대로 쓴다. 오류는 error.userMessage 에 사용자용 문구를 담는다.
import { t } from '../common/i18n.js';
import { PDFDocument, degrees } from 'pdf-lib';
import { buildPdf, identityList, parseRanges } from './pages.js';

export const TOTAL_LIMIT = 200 * 1024 * 1024; // 입력 합계 상한
export const BLANK_INK_RATIO = 0.0003; // 어두운 점이 이보다 적으면 빈 쪽 후보
const INK_LUMA = 200; // 이보다 어두우면 "글자/그림 점"

function userError(msg) {
  const e = new Error(msg);
  e.userMessage = msg;
  return e;
}

// 합계 크기 검사. sizes: 바이트 배열
export function checkTotal(sizes, limit = TOTAL_LIMIT) {
  const sum = sizes.reduce((a, b) => a + (Number(b) || 0), 0);
  if (sum > limit) {
    return { ok: false, sum, message: t('선택한 파일의 합계가 너무 큽니다(최대 {max}MB). 파일 수를 줄여 주세요.', { max: Math.round(limit / 1048576) }) };
  }
  return { ok: true, sum, message: '' };
}

// 암호 없는 PDF 만 연다. 암호면 안내 문구와 함께 던진다.
export async function loadPlain(bytes) {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    if (e && (e.constructor && e.constructor.name === 'EncryptedPDFError' || /encrypted/i.test(String(e.message)))) {
      throw userError(t('암호가 걸린 PDF는 처리하지 않습니다. 암호를 푼 파일을 쓰세요.'));
    }
    throw userError(t('이 PDF를 읽지 못했습니다. 파일이 손상되었거나 지원하지 않는 형태일 수 있습니다.'));
  }
}

export async function pageCount(bytes) {
  return (await loadPlain(bytes)).getPageCount();
}

// "1-3, 5" -> 쪽 번호(0부터) 배열. 입력 순서를 지키고 중복은 허용한다.
export function pagesFromText(text, n) {
  const r = parseRanges(text, n);
  if (!r.ok) throw userError(r.message);
  const out = [];
  for (const [a, b] of r.ranges) for (let i = a; i <= b; i++) out.push(i - 1);
  return out;
}
// 중복을 없앤 집합(회전, 삭제용)
export function pageSetFromText(text, n) {
  return new Set(pagesFromText(text, n));
}

// 병합: files = [Uint8Array...] 순서대로 이어 붙인다
export async function mergePdfs(files) {
  if (files.length < 2) throw userError(t('병합하려면 PDF 를 2개 이상 고르세요.'));
  const list = [];
  for (let i = 0; i < files.length; i++) {
    const n = await pageCount(files[i]);
    list.push(...identityList(i, n));
  }
  return buildPdf(files, list);
}

// 분할(범위): "1-3, 5" -> 범위마다 파일 하나. 돌려주는 값: [{ label, bytes }]
export async function splitByRanges(bytes, text) {
  const n = await pageCount(bytes);
  const r = parseRanges(text, n);
  if (!r.ok) throw userError(r.message);
  const base = identityList(0, n);
  const out = [];
  for (const [a, b] of r.ranges) {
    out.push({ label: a === b ? String(a) : a + '-' + b, bytes: await buildPdf([bytes], base.slice(a - 1, b)) });
  }
  return out;
}

// 분할(N쪽마다)
export async function splitEvery(bytes, k) {
  const step = Math.floor(Number(k));
  const n = await pageCount(bytes);
  if (!(step >= 1)) throw userError(t('나눌 쪽 수는 1 이상의 숫자여야 합니다.'));
  const base = identityList(0, n);
  const out = [];
  for (let a = 1; a <= n; a += step) {
    const b = Math.min(n, a + step - 1);
    out.push({ label: a === b ? String(a) : a + '-' + b, bytes: await buildPdf([bytes], base.slice(a - 1, b)) });
  }
  return out;
}

export async function extractPages(bytes, text) {
  const n = await pageCount(bytes);
  const idx = pagesFromText(text, n);
  return buildPdf([bytes], idx.map((i) => ({ src: 0, idx: i, rot: 0 })));
}

// 회전: text 가 비어 있으면 모든 쪽. deg 는 90, 180, 270(시계 방향)
export async function rotatePages(bytes, text, deg) {
  if (![90, 180, 270].includes(Number(deg))) throw userError(t('회전 각도는 90, 180, 270 중 하나여야 합니다.'));
  const n = await pageCount(bytes);
  const set = String(text || '').trim() ? pageSetFromText(text, n) : new Set(Array.from({ length: n }, (_, i) => i));
  const list = identityList(0, n).map((p, i) => (set.has(i) ? { ...p, rot: Number(deg) } : p));
  return buildPdf([bytes], list);
}

export async function reversePages(bytes) {
  const n = await pageCount(bytes);
  return buildPdf([bytes], identityList(0, n).reverse());
}

// 쪽 삭제: 지울 쪽 번호 집합(0부터)을 받아 나머지를 남긴다. 전부 지우면 거절.
export async function deletePageSet(bytes, set) {
  const n = await pageCount(bytes);
  const keep = identityList(0, n).filter((_, i) => !set.has(i));
  if (keep.length === 0) throw userError(t('모든 쪽을 지울 수는 없습니다. 한 쪽 이상 남겨 주세요.'));
  if (keep.length === n) throw userError(t('지울 쪽이 없습니다.'));
  return buildPdf([bytes], keep);
}
export async function deletePages(bytes, text) {
  const n = await pageCount(bytes);
  return deletePageSet(bytes, pageSetFromText(text, n));
}

// 빈 쪽 판정(순수): RGBA 픽셀에서 어두운 점의 비율이 기준 미만이면 빈 쪽. 투명 픽셀은 흰색으로 본다.
export function isBlankPixels(data, width, height, ratio = BLANK_INK_RATIO) {
  const total = width * height;
  if (total <= 0) return true;
  let ink = 0;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const a = data[o + 3] / 255;
    const r = data[o] * a + 255 * (1 - a);
    const g = data[o + 1] * a + 255 * (1 - a);
    const b = data[o + 2] * a + 255 * (1 - a);
    if (0.299 * r + 0.587 * g + 0.114 * b < INK_LUMA) ink++;
  }
  return ink / total < ratio;
}

// ----- 그림 -> PDF -----
export function sniffImage(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  return null;
}

// JPEG EXIF 방향(1~8). 없으면 1.
export function jpegOrientation(bytes) {
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) return 1;
  let p = 2;
  while (p + 4 < bytes.length) {
    if (bytes[p] !== 0xff) return 1;
    const marker = bytes[p + 1];
    if (marker === 0xda || marker === 0xd9) return 1;
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    if (marker === 0xe1 && bytes[p + 4] === 0x45 && bytes[p + 5] === 0x78 && bytes[p + 6] === 0x69 && bytes[p + 7] === 0x66) {
      const t0 = p + 10; // TIFF 머리
      const le = bytes[t0] === 0x49;
      const u16 = (o) => (le ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1]);
      const u32 = (o) => (le ? (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0 : ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0);
      const ifd = t0 + u32(t0 + 4);
      if (ifd + 2 > bytes.length) return 1;
      const cnt = u16(ifd);
      for (let i = 0; i < cnt; i++) {
        const e = ifd + 2 + i * 12;
        if (e + 12 > bytes.length) return 1;
        if (u16(e) === 0x0112) {
          const v = u16(e + 8);
          return v >= 1 && v <= 8 ? v : 1;
        }
      }
      return 1;
    }
    p += 2 + len;
  }
  return 1;
}

const A4 = [595.28, 841.89];
// images: [Uint8Array], opts.size: 'image'(그림 크기 그대로, 72dpi 기준 픽셀=포인트) | 'a4'(A4 에 맞춤, 가로/세로 자동)
export async function imagesToPdf(images, { size = 'image', margin = 0 } = {}) {
  if (!images.length) throw userError(t('그림을 1개 이상 고르세요.'));
  const doc = await PDFDocument.create();
  for (const bytes of images) {
    const kind = sniffImage(bytes);
    if (!kind) throw userError(t('JPG 와 PNG 그림만 쓸 수 있습니다.'));
    let img;
    try {
      img = kind === 'jpg' ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    } catch {
      throw userError(t('그림을 읽지 못했습니다. 손상되었거나 지원하지 않는 형태일 수 있습니다.'));
    }
    const ori = kind === 'jpg' ? jpegOrientation(bytes) : 1;
    const swap = ori === 5 || ori === 6 || ori === 7 || ori === 8;
    // 2, 4, 5, 7 은 좌우 반전이 섞인 방향이다. 회전 전 쪽에서 먼저 좌우로 뒤집어 그린 뒤 쪽을 돌린다.
    // (먼저 뒤집고 시계 방향으로 돌리는 순서: 2=0도, 4=180도, 5=270도, 7=90도)
    const mirror = ori === 2 || ori === 4 || ori === 5 || ori === 7;
    const rot = { 3: 180, 4: 180, 6: 90, 7: 90, 8: 270, 5: 270 }[ori] || 0;
    // 화면에 보이는 그림 크기(방향 적용 뒤)
    const dw = swap ? img.height : img.width;
    const dh = swap ? img.width : img.height;
    let pw, ph;
    if (size === 'a4') {
      [pw, ph] = dw > dh ? [A4[1], A4[0]] : A4;
    } else {
      pw = dw + margin * 2;
      ph = dh + margin * 2;
    }
    const s = Math.min((pw - margin * 2) / dw, (ph - margin * 2) / dh, size === 'a4' ? Infinity : 1);
    // 쪽 안쪽(회전 전) 좌표계: 보이는 쪽이 (pw,ph) 이면 회전 전 쪽은 swap 이면 (ph,pw)
    const W = swap ? ph : pw;
    const H = swap ? pw : ph;
    const iw = img.width * s;
    const ih = img.height * s;
    const page = doc.addPage([W, H]);
    // 좌우 반전은 너비를 음수로 주어(오른쪽 끝에서 왼쪽으로) 그린다
    if (mirror) page.drawImage(img, { x: (W + iw) / 2, y: (H - ih) / 2, width: -iw, height: ih });
    else page.drawImage(img, { x: (W - iw) / 2, y: (H - ih) / 2, width: iw, height: ih });
    if (rot) page.setRotation(degrees(rot));
  }
  return doc.save();
}

// 결과 파일 이름
export function baseOf(name) {
  return String(name || 'document').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
}
