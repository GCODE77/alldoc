import { t } from '../common/i18n.js';
// 텍스트 해석과 저장용 변환. DOM에 의존하지 않는다.
// 열기: UTF-8(BOM 포함), UTF-16(BOM 있음), 그 외는 CP949(euc-kr 디코더)로 읽는다.
// 저장: 항상 UTF-8(BOM 없음). 줄바꿈은 원본 방식(CRLF 또는 LF)을 유지한다.
// 결정 기록(0단계): CP949 파일은 읽기를 지원하고, 저장은 UTF-8로 바뀐다는 안내를 화면에 표시한다.

function decodeWith(label, bytes, fatal) {
  return new TextDecoder(label, { fatal }).decode(bytes);
}

export function decodeText(bytes) {
  let encoding = 'utf-8';
  let text;
  let note = '';
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    encoding = 'utf-16le';
    text = decodeWith('utf-16le', bytes.subarray(2), false);
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    encoding = 'utf-16be';
    text = decodeWith('utf-16be', bytes.subarray(2), false);
  } else {
    const body = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
    try {
      text = decodeWith('utf-8', body, true);
    } catch {
      encoding = 'cp949';
      text = decodeWith('euc-kr', bytes, false);
    }
  }
  const lossy = text.includes('�');
  if (encoding !== 'utf-8') note = t('원본 인코딩은 {enc} 입니다. 저장하면 UTF-8로 저장됩니다.', { enc: encoding.toUpperCase() });
  if (lossy) note += ' ' + t('일부 글자를 읽지 못해 대체 문자가 있습니다.');
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/(?<!\r)\n/g) || []).length;
  const eol = crlf > 0 && crlf >= lf ? '\r\n' : '\n';
  return { text: text.replace(/\r\n/g, '\n'), encoding, eol, lossy, note: note.trim() };
}

// 화면의 텍스트(줄바꿈은 \n)를 저장용 UTF-8 바이트로 바꾼다.
export function encodeText(text, eol = '\n') {
  const out = eol === '\r\n' ? text.replace(/\r?\n/g, '\r\n') : text.replace(/\r\n/g, '\n');
  return new TextEncoder().encode(out);
}
