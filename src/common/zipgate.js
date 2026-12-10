// zip 폭탄 방지 관문. xlsx, pptx, hwpx(이후 docx)를 열기 전에 메모리의 zip 바이트를 검사한다.
// 설계 참고: 이음오피스(IeumOffice, Apache-2.0)의 packages/zip-gate 방식(선언 크기를 믿지 않고 스트림으로 풀어 선언값을 넘으면 중단).
// 이 파일은 그 코드를 복사하지 않고 같은 방식으로 새로 썼다(2026-12-10, AllDoc). 그래서 원본 파일 머리말과 변경 표시 대상이 아니다.
// 검사: 항목 수, 항목당 풀린 크기, 풀린 크기 합계, 압축비. 암호, zip64, 지원하지 않는 압축 방식, 범위를 벗어난 위치는 거절한다.
import { t } from './i18n.js';
// 거절 오류의 message 는 'zip rejected:' 로 시작하고 userMessage 에 화면에 보일 한국어 문구가 있다. DOM 과 Node 에 의존하지 않는다.

export const ZIP_LIMITS = {
  maxParts: 3000, // 항목 수(폴더 제외)
  maxPartBytes: 128 * 1024 * 1024, // 항목 하나가 풀린 크기
  maxTotalBytes: 400 * 1024 * 1024, // 풀린 크기 합계(폰 메모리 보호)
  maxRatio: 300, // 풀린 크기 / 압축 크기. 작은 항목(1MiB 이하)은 따지지 않는다
};

function reject(msg, user) {
  const e = new Error('zip rejected: ' + msg);
  e.userMessage = user || t('이 파일은 안전하게 열 수 없어 거절했습니다(압축이 비정상적으로 크거나 복잡합니다).');
  return e;
}
function broken(msg) {
  const e = new Error('zip: ' + msg);
  e.userMessage = t('파일 구조가 손상되었거나 올바른 문서 형식이 아닙니다.');
  return e;
}

// 중앙 디렉터리에서 검사에 필요한 필드만 읽는다. 모든 위치는 파일 길이와 맞춰 본다.
export function readZipParts(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = bytes.length;
  let eocd = -1;
  for (let i = len - 22; i >= Math.max(0, len - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw broken('끝 기록 없음');
  const count = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  const cdOff = dv.getUint32(eocd + 16, true);
  if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) throw reject('zip64 미지원');
  if (cdOff + cdSize > len) throw broken('중앙 디렉터리 범위');
  const parts = [];
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (p + 46 > len || dv.getUint32(p, true) !== 0x02014b50) throw broken('중앙 디렉터리 항목');
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    if (p + 46 + nameLen > len) throw broken('이름 범위');
    const name = new TextDecoder('utf-8').decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // 폴더 항목은 수에 넣지 않는다
    if (csize === 0xffffffff || usize === 0xffffffff) throw reject('zip64 항목');
    if (flags & 1) throw reject('암호 항목', t('암호가 걸린 파일은 열 수 없습니다.'));
    if (method !== 0 && method !== 8) throw reject('지원하지 않는 압축 방식 ' + method);
    // 데이터 시작은 로컬 헤더 길이로 다시 계산한다(중앙 디렉터리 값과 다를 수 있다)
    if (lho + 30 > len || dv.getUint32(lho, true) !== 0x04034b50) throw broken('로컬 헤더');
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    if (start + csize > len) throw broken('데이터 범위');
    parts.push({ name, method, csize, usize, start });
  }
  return parts;
}

// 압축을 풀어 보며 길이를 센다. cap 을 넘는 순간 중단하고 null 을 돌려준다.
async function inflatedLength(data, cap) {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  let seen = 0;
  let over = false;
  const feed = (async () => {
    try {
      for (let o = 0; o < data.length && !over; o += 65536) await writer.write(data.subarray(o, Math.min(o + 65536, data.length)));
      if (!over) await writer.close();
    } catch {
      /* 읽는 쪽이 중단하면 쓰기도 실패한다 */
    }
  })();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      seen += value.length;
      if (seen > cap) {
        over = true;
        await reader.cancel();
        break;
      }
    }
  } catch {
    throw broken('압축 해제 실패');
  }
  await feed;
  return over ? null : seen;
}

export async function assertZipSafe(bytes, limits = ZIP_LIMITS) {
  const parts = readZipParts(bytes);
  if (parts.length > limits.maxParts) throw reject(parts.length + '개 항목, 한도 ' + limits.maxParts);
  // 1) 선언값 사전 검사(값싼 검사, 이것만으로 허용하지 않는다)
  let declared = 0;
  for (const q of parts) {
    if (q.usize > limits.maxPartBytes) throw reject(q.name + ' 선언 크기 ' + q.usize + ' 초과');
    if (q.usize > 1048576 && q.csize > 0 && q.usize / q.csize > limits.maxRatio) throw reject(q.name + ' 압축비 초과');
    declared += q.usize;
  }
  if (declared > limits.maxTotalBytes) throw reject('선언 합계 ' + declared + ' 초과');
  // 2) 실제 확인: 선언을 믿지 않고 풀어 보며 선언값을 넘는 순간 멈춘다. 합계는 실제로 센 길이로 낸다.
  let total = 0;
  for (const q of parts) {
    const data = bytes.subarray(q.start, q.start + q.csize);
    if (q.method === 0) {
      if (q.csize !== q.usize) throw reject(q.name + ' 저장 항목 크기 불일치');
      total += q.csize;
    } else {
      const n = await inflatedLength(data, q.usize);
      if (n === null) throw reject(q.name + ' 실제 크기가 선언보다 큼(거짓 선언)');
      if (n > 1048576 && q.csize > 0 && n / q.csize > limits.maxRatio) throw reject(q.name + ' 압축비 초과');
      total += n;
    }
    if (total > limits.maxTotalBytes) throw reject('실제 합계 ' + total + ' 초과');
  }
  return { parts: parts.length, declared, total };
}
