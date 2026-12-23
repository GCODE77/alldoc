// rhwp 가 저장 때 덧붙이는 zip 항목(META-INF/rhwp-byte-alpha, rhwp-hwp5-origin)을 빼서, 원본에 없던 항목이 없게 한다(한글 프로그램 호환 위험 줄이기).
// 원본에 같은 이름이 있으면 그대로 둔다. mimetype 은 맨 앞, 압축 없이 둔다. DOM 에 의존하지 않는다.
import JSZip from 'jszip';

export const RHWP_EXTRA = ['META-INF/rhwp-byte-alpha', 'META-INF/rhwp-hwp5-origin'];

export async function stripRhwpExtras(savedBytes, originalBytes) {
  // 원본이 zip 이 아니면(구형 HWP 에서 바꿔 저장) null 이 온다
  const orig = new Set(originalBytes ? Object.keys((await JSZip.loadAsync(originalBytes)).files) : []);
  const zip = await JSZip.loadAsync(savedBytes);
  let removed = 0;
  for (const n of RHWP_EXTRA) {
    if (!orig.has(n) && zip.file(n)) {
      zip.remove(n);
      removed++;
    }
  }
  if (removed === 0) return savedBytes;
  // 항목을 빼고 비어 버린, 원본에는 없던 폴더 항목도 정리한다
  for (const n of Object.keys(zip.files)) {
    if (n.endsWith('/') && !orig.has(n) && !Object.keys(zip.files).some((m) => m !== n && m.startsWith(n))) zip.remove(n);
  }
  const mime = zip.file('mimetype');
  if (mime) zip.file('mimetype', await mime.async('uint8array'), { compression: 'STORE' }); // 같은 이름 덮어쓰기: 압축 없음 유지
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 }, mimeType: 'application/hwp+zip' });
}
