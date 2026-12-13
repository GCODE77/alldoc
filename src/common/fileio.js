// 파일 열기와 저장 공통 모듈.
// 열기: 파일 선택기(input type=file)가 필수 경로, 드래그 앤 드롭은 데스크톱 보조.
// 저장: 다운로드(a download). 원본은 덮어쓰지 않고 "_edited_YYYYMMDD_HHMM" 이름으로 저장한다.

// 임시 상한 50MB (plan.md 3.2절 P4, 오너 결정 전까지 적용)
export const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;

export function formatSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

function pad(n) {
  return String(n).padStart(2, '0');
}

// 원본이름.확장자 -> 원본이름_edited_YYYYMMDD_HHMM.확장자 (기기 현지 시각)
export function makeEditedName(name, now = new Date()) {
  const stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + '_' + pad(now.getHours()) + pad(now.getMinutes());
  const base = String(name || 'document');
  const ex = /\.(excalidraw\.json|drawio\.svg|drawio\.png)$/i.exec(base);
  if (ex) return base.slice(0, ex.index) + '_edited_' + stamp + ex[0];
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return base + '_edited_' + stamp;
  return base.slice(0, dot) + '_edited_' + stamp + base.slice(dot);
}

// 큰 파일은 읽기 전에 크기만으로 거절할 수 있도록 file.size를 먼저 본다.
export function isTooLarge(file, maxBytes = DEFAULT_MAX_BYTES) {
  return file.size > maxBytes;
}

export async function readFileBytes(file) {
  const buf = await file.arrayBuffer();
  return new Uint8Array(buf);
}

// 브라우저 전용. 다운로드로 저장한다.
export function saveBytes(name, bytes, mime = 'application/octet-stream') {
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
