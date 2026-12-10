// docx -> 안전한 HTML 문자열(mammoth 변환 + 마크다운용 허용 목록 통과). 제목, 문단, 굵게/기울임, 목록, 표, 링크(http/https/mailto), 그림(data:image)만 남는다.
import mammoth from 'mammoth';
import { allowlistHtml, safeHtmlToMd } from './core.js';

export async function docxToSafeHtml(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const buf = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
  // 브라우저 빌드의 mammoth 는 arrayBuffer, Node(시험)는 buffer 를 받는다
  const r = await mammoth.convertToHtml(typeof document === 'undefined' ? { buffer: globalThis.Buffer.from(buf) } : { arrayBuffer: buf });
  return allowlistHtml(r.value);
}

export async function docxToMd(bytes) {
  return safeHtmlToMd(await docxToSafeHtml(bytes));
}
