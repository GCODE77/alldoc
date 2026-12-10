// PDF 쪽 관리의 순수 로직(DOM 없음). 병합, 분할, 쪽 추출, 회전, 삭제, 순서 바꾸기는 모두
// "쪽 목록(list)"을 바꾸고 buildPdf 로 새 PDF 를 만드는 방식이다. 쪽 안의 글자와 그림은 pdf-lib 가 그대로 복사한다.
// list 의 원소: { src: 원본 번호(sources 배열 위치), idx: 그 원본의 쪽 번호(0부터), rot: 추가 회전(0, 90, 180, 270) }
import { t } from '../common/i18n.js';
import { PDFDocument, degrees } from 'pdf-lib';

export function identityList(src, count) {
  return Array.from({ length: count }, (_, idx) => ({ src, idx, rot: 0 }));
}

export function isIdentity(list, count) {
  return list.length === count && list.every((p, i) => p.src === 0 && p.idx === i && p.rot === 0);
}

// "1-3, 5, 8-10" 형태를 [[1,3],[5,5],[8,10]](1부터)로 바꾼다. 오류 문구는 사용자에게 그대로 보인다.
export function parseRanges(text, n) {
  const parts = String(text || '').split(/[,\s]+/).filter(Boolean);
  if (parts.length === 0) return { ok: false, message: t('쪽 범위를 입력해 주세요. 예: 1-3, 5') };
  const ranges = [];
  for (const s of parts) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(s);
    if (!m) return { ok: false, message: t('"{s}" 을 읽지 못했습니다. 예: 1-3, 5', { s }) };
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    if (a < 1 || b < 1 || a > n || b > n) return { ok: false, message: t('쪽 번호는 1부터 {n} 사이여야 합니다({s}).', { n, s }) };
    if (a > b) return { ok: false, message: t('"{s}" 은 시작이 끝보다 큽니다.', { s }) };
    ranges.push([a, b]);
  }
  return { ok: true, ranges };
}

// 목록에서 범위(1부터, 목록 순서 기준)에 해당하는 쪽만 꺼낸다
export function sliceRange(list, [a, b]) {
  return list.slice(a - 1, b);
}

export function rotateItems(list, picked, delta) {
  return list.map((p, i) => (picked.has(i) ? { ...p, rot: (((p.rot + delta) % 360) + 360) % 360 } : p));
}

// 고른 쪽을 지운다. 모든 쪽을 지울 수는 없다(null).
export function deleteItems(list, picked) {
  const out = list.filter((_, i) => !picked.has(i));
  return out.length === 0 ? null : out;
}

// 고른 쪽을 한 칸 위(dir -1)나 아래(+1)로 옮긴다. 새 목록과 새 선택 위치를 돌려준다.
export function moveItems(list, picked, dir) {
  const out = list.slice();
  const idxs = [...picked].sort((a, b) => a - b);
  const next = new Set();
  if (dir < 0) {
    for (const i of idxs) {
      if (i > 0 && !next.has(i - 1)) {
        [out[i - 1], out[i]] = [out[i], out[i - 1]];
        next.add(i - 1);
      } else next.add(i);
    }
  } else {
    for (const i of idxs.reverse()) {
      if (i < out.length - 1 && !next.has(i + 1)) {
        [out[i + 1], out[i]] = [out[i], out[i + 1]];
        next.add(i + 1);
      } else next.add(i);
    }
  }
  return { list: out, picked: next };
}

export async function buildPdf(sources, list) {
  if (list.length === 0) throw new Error(t('쪽이 없습니다'));
  const loaded = new Map();
  const getSrc = async (i) => {
    if (!loaded.has(i)) loaded.set(i, await PDFDocument.load(sources[i], { updateMetadata: false }));
    return loaded.get(i);
  };
  const out = await PDFDocument.create();
  // 같은 원본의 쪽은 한 번에 복사한다. 쪽마다 따로 복사하면 공유 글꼴과 그림이 쪽 수만큼 중복되어 파일이 커진다.
  const copied = new Map(); // "src:idx" -> 복사된 쪽
  const bySrc = new Map();
  for (const it of list) {
    if (!bySrc.has(it.src)) bySrc.set(it.src, new Set());
    bySrc.get(it.src).add(it.idx);
  }
  for (const [s, idxSet] of bySrc) {
    const doc = await getSrc(s);
    const idxs = [...idxSet].sort((a, b) => a - b);
    const pages = await out.copyPages(doc, idxs);
    idxs.forEach((ix, k) => copied.set(s + ':' + ix, pages[k]));
  }
  for (const it of list) {
    const page = copied.get(it.src + ':' + it.idx);
    if (it.rot) page.setRotation(degrees((page.getRotation().angle + it.rot) % 360));
    out.addPage(page);
  }
  return out.save();
}
