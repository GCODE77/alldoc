// 형식 판별 모듈. DOM에 의존하지 않아 Node 단위 시험에서도 그대로 쓴다.
// 확장자와 파일 내용(시그니처)을 함께 보고, 서로 다르면 열지 않고 오류를 돌려준다.

import { t } from './i18n.js';

// 확장자 -> 앱이 다루는 형식
export const EXT_MAP = {
  txt: 'txt',
  text: 'txt',
  md: 'md',
  markdown: 'md',
  html: 'html',
  htm: 'html',
  csv: 'csv',
  tsv: 'tsv',
  log: 'txt',
  pdf: 'pdf',
  xlsx: 'xlsx',
  pptx: 'pptx',
  docx: 'docx',
  hwpx: 'hwpx',
  hwp: 'hwp',
  epub: 'epub',
  xmind: 'xmind',
  mm: 'mm',
  opml: 'opml',
  drawio: 'drawio',
  xml: 'drawio', // 루트가 mxfile 인 .xml 만(validateFile 에서 내용 확인)
  mmd: 'mermaid',
  mermaid: 'mermaid',
  excalidraw: 'excalidraw', // .excalidraw 와 .excalidraw.json(extOf 가 따로 처리)
  // 34A단계
  xls: 'xls', // 구형 엑셀(BIFF): xlsx 로 바꿔 연다
  json: 'json',
  dio: 'drawio',
  'drawio.svg': 'drawiosvg',
  'drawio.png': 'drawiopng',
  vsdx: 'vsdx',
  twd: 'twd',
  whiteboard: 'whiteboard',
};

export const KIND_LABEL = {
  txt: t('텍스트'),
  md: t('마크다운'),
  html: 'HTML',
  pdf: 'PDF',
  xlsx: t('엑셀(xlsx)'),
  pptx: t('파워포인트(pptx)'),
  hwpx: t('한글(HWPX)'),
  hwp: t('한글(HWP)'),
  ole: t('OLE 복합 문서(구형 오피스, HWP 포함)'),
  docx: t('워드(docx)'),
  epub: t('전자책(epub)'),
  xmind: t('마인드맵(xmind)'),
  drawio: t('drawio 도형'),
  excalidraw: t('화이트보드(excalidraw)'),
  mermaid: t('Mermaid 다이어그램'),
  vsdx: t('비지오(vsdx)'),
  whiteboard: t('화이트보드(whiteboard)'),
  png: t('PNG 그림'),
  zip: t('알 수 없는 zip 압축 파일'),
  binary: t('바이너리(글자 아닌 데이터)'),
  empty: t('빈 파일'),
};

export function extOf(name) {
  if (/\.excalidraw\.json$/i.test(String(name || ''))) return 'excalidraw';
  const dm = /\.drawio\.(svg|png)$/i.exec(String(name || ''));
  if (dm) return 'drawio.' + dm[1].toLowerCase();
  const m = /\.([^./\\]+)$/.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
}

export const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const OLE_SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function startsWith(bytes, sig, offset = 0) {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (bytes[offset + i] !== sig[i]) return false;
  return true;
}

// zip 중앙 디렉터리에서 항목 이름만 읽는다(압축 해제 없음). 읽을 수 없으면 null.
export function listZipEntries(bytes) {
  if (bytes.length < 22) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minPos = Math.max(0, bytes.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || cdOffset === 0xffffffff) return null; // zip64는 0단계 범위 밖
  const names = [];
  let pos = cdOffset;
  const decoder = new TextDecoder('utf-8');
  for (let n = 0; n < count; n++) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) return null;
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    if (pos + 46 + nameLen > bytes.length) return null;
    names.push(decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen)));
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

function looksBinary(bytes) {
  const n = Math.min(bytes.length, 8192);
  let control = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i];
    if (b === 0) return true;
    // 탭(9), 줄바꿈(10), 캐리지리턴(13), ESC(27) 외의 제어 문자
    if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 27) control++;
  }
  return n > 0 && control / n > 0.1;
}

// 내용만 보고 종류를 돌려준다.
export function detectContentKind(bytes) {
  if (bytes.length === 0) return { kind: 'empty' };
  const head = bytes.subarray(0, Math.min(bytes.length, 1024));
  for (let i = 0; i + 4 <= head.length; i++) {
    if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46) {
      return { kind: 'pdf' };
    }
  }
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    const names = listZipEntries(bytes);
    if (!names) return { kind: 'zip', detail: 'zip 목록을 읽지 못함' };
    const set = new Set(names);
    if (set.has('xl/workbook.xml')) return { kind: 'xlsx' };
    if (set.has('ppt/presentation.xml')) return { kind: 'pptx' };
    if (set.has('word/document.xml')) return { kind: 'docx' };
    if (set.has('Contents/header.xml') || set.has('Contents/content.hpf') || (set.has('mimetype') && set.has('Contents/section0.xml'))) {
      return { kind: 'hwpx' };
    }
    if (set.has('mimetype') && set.has('META-INF/container.xml')) return { kind: 'epub' };
    // XMind: 새 형식은 content.json, XMind 8 이하는 content.xml(mimetype 없음, odt 와 구분)
    if (set.has('content.json') && (set.has('metadata.json') || set.has('manifest.json') || set.has('META-INF/manifest.xml'))) return { kind: 'xmind' };
    if (set.has('content.xml') && set.has('META-INF/manifest.xml') && !set.has('mimetype')) return { kind: 'xmind' };
    if (set.has('visio/document.xml')) return { kind: 'vsdx' };
    if (set.has('board.json')) return { kind: 'whiteboard' };
    return { kind: 'zip', detail: 'zip 항목 ' + names.length + '개' };
  }
  if (startsWith(bytes, OLE_SIG)) return { kind: 'ole' };
  if (startsWith(bytes, PNG_SIG)) return { kind: 'png' };
  if (startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff])) return { kind: 'txt', detail: 'UTF-16' };
  if (looksBinary(bytes)) return { kind: 'binary' };
  return { kind: 'txt' };
}

// 글 파일의 첫 요소 이름(BOM, xml 선언, 주석, 공백 건너뜀). 앞 64KB 만 본다.
export function drawioRoot(bytes) {
  let head = '';
  try {
    head = new TextDecoder('utf-8').decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
  } catch {
    return '';
  }
  const m = /^﻿?(?:\s|<\?[\s\S]*?\?>|<!--[\s\S]*?-->)*<([A-Za-z_][\w:.-]*)/.exec(head);
  return m ? m[1] : '';
}

// 앱이 열어도 되는지 판정한다.
// 결과: { ok:true, format, ext, contentKind } 또는 { ok:false, code, message }
export function validateFile({ name, size, bytes }, { maxBytes } = {}) {
  const ext = extOf(name);
  if (typeof maxBytes === 'number' && size > maxBytes) {
    return { ok: false, code: 'too_large', ext, message: t('파일이 너무 큽니다. 열 수 있는 최대 크기를 넘었습니다.') };
  }
  const extFormat = EXT_MAP[ext];
  if (!extFormat) {
    const shown = ext ? '.' + ext : t('(확장자 없음)');
    return { ok: false, code: 'unsupported_ext', ext, message: t('지원하지 않는 파일 형식입니다: {shown}. 지원 형식은 txt, md, html, pdf, xlsx, pptx, docx, epub, xmind, mm, opml, drawio, mmd(mermaid), excalidraw(화이트보드), hwpx, hwp, xls, json, dio, drawio.svg, drawio.png, vsdx, twd(씽크와이즈), whiteboard 입니다. 구형 워드(.doc)는 지원하지 않습니다.', { shown }) };
  }
  const { kind } = detectContentKind(bytes);
  let match = false;
  if (extFormat === 'drawiosvg') {
    // drawio 를 품은 SVG: 글 파일, 첫 요소 svg, 첫 요소에 content 속성
    const head = kind === 'txt' ? new TextDecoder('utf-8').decode(bytes.subarray(0, Math.min(bytes.length, 65536))) : '';
    if (drawioRoot(bytes) === 'svg' && /<svg\b[^>]*?\scontent\s*=/.test(head)) return { ok: true, format: extFormat, ext, contentKind: kind };
    return { ok: false, code: 'mismatch', ext, contentKind: kind, message: t('이 SVG 파일에는 drawio 도형 정보가 들어 있지 않아 열 수 없습니다.') };
  }
  if (extFormat === 'twd') {
    // 씽크와이즈 0407 형식: gzip 으로 감싼 OLE 파일
    if (bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) return { ok: true, format: extFormat, ext, contentKind: 'binary' };
    return { ok: false, code: 'mismatch', ext, contentKind: kind, message: t('지원하지 않는 씽크와이즈 파일입니다. 예전(0407) 형식만 열 수 있습니다.') };
  }
  if (extFormat === 'txt' || extFormat === 'json' || extFormat === 'csv' || extFormat === 'tsv' || extFormat === 'md' || extFormat === 'html' || extFormat === 'mm' || extFormat === 'opml' || extFormat === 'mermaid') match = kind === 'txt' || kind === 'empty';
  else if (extFormat === 'drawio') {
    // drawio: 글 파일이면서 첫 요소가 mxfile(.xml 은 mxfile 만, .drawio 는 mxGraphModel 도 허용)
    const root = kind === 'txt' ? drawioRoot(bytes) : '';
    match = root === 'mxfile' || (ext !== 'xml' && root === 'mxGraphModel');
    if (!match && kind === 'txt') {
      return { ok: false, code: 'mismatch', ext, contentKind: kind, message: ext === 'xml' ? t('이 XML 파일은 drawio 파일(루트가 mxfile)이 아니라 열 수 없습니다. 지원하는 XML 은 drawio 뿐입니다.') : t('확장자(.{ext})와 파일 내용이 서로 다릅니다. drawio 파일이 아닙니다.', { ext }) };
    }
  }
  else if (extFormat === 'excalidraw') {
    // 화이트보드: 글 파일이면서 첫 글자가 { (BOM, 공백 허용). 내용 검사(type)는 열 때 한다.
    const head = kind === 'txt' ? new TextDecoder('utf-8').decode(bytes.subarray(0, Math.min(bytes.length, 64))) : '';
    match = /^﻿?\s*\{/.test(head);
    if (!match) return { ok: false, code: 'mismatch', ext, contentKind: kind, message: t('확장자(.{ext})와 파일 내용이 서로 다릅니다. Excalidraw 파일(JSON)이 아닙니다.', { ext }) };
  }
  else if (extFormat === 'hwp' || extFormat === 'xls') match = kind === 'ole';
  else if (extFormat === 'drawiopng') match = kind === 'png';
  else match = kind === extFormat;
  if (!match) {
    const label = KIND_LABEL[kind] || kind;
    return {
      ok: false,
      code: 'mismatch',
      ext,
      contentKind: kind,
      message: t('확장자(.{ext})와 파일 내용({label})이 서로 다릅니다. 파일 이름의 확장자를 확인해 주세요.', { ext, label }),
    };
  }
  return { ok: true, format: extFormat, ext, contentKind: kind };
}
