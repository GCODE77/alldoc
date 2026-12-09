import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function sample(rel) {
  const p = path.join(root, 'samples', rel);
  const buf = readFileSync(p);
  return { name: path.basename(p), size: buf.length, bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.length) };
}

export const KO = '안녕하세요. 통합 문서 편집기 시험 문장입니다.\n두 번째 줄: 가나다라마바사 ABC 123.\n세 번째 줄: 한글과 English 혼합.\n';
