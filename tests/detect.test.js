import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFile, detectContentKind } from '../src/common/detect.js';
import { DEFAULT_MAX_BYTES } from '../src/common/fileio.js';
import { sample } from './helpers.js';

const MAX = { maxBytes: DEFAULT_MAX_BYTES };

// 확장자와 내용이 다른 파일 5개: 모두 mismatch 로 거절되어야 하고 안내문에 확장자 정보가 들어 있어야 한다.
const MISMATCH = [
  ['mismatch/fake_pdf.txt', 'pdf', '.txt'],
  ['mismatch/fake_xlsx.pdf', 'xlsx', '.pdf'],
  ['mismatch/fake_pptx.xlsx', 'pptx', '.xlsx'],
  ['mismatch/fake_hwp.hwpx', 'ole', '.hwpx'],
  ['mismatch/binary_noise.txt', 'binary', '.txt'],
];
for (const [rel, kind, ext] of MISMATCH) {
  test('불일치 거절: ' + rel, () => {
    const r = validateFile(sample(rel), MAX);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'mismatch');
    assert.equal(r.contentKind, kind);
    assert.ok(r.message.includes('확장자(' + ext + ')'), r.message);
  });
}

// 형식 판별 전용 최소 파일 5개: 모두 통과하고 형식이 맞아야 한다.
const OK = [
  ['detect_ok/ok.pdf', 'pdf'],
  ['detect_ok/ok.xlsx', 'xlsx'],
  ['detect_ok/ok.pptx', 'pptx'],
  ['detect_ok/ok.hwpx', 'hwpx'],
  ['detect_ok/ok.hwp', 'hwp'],
];
for (const [rel, format] of OK) {
  test('형식 판별 통과: ' + rel, () => {
    const r = validateFile(sample(rel), MAX);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.format, format);
  });
}

for (const rel of ['txt/en_ascii.txt', 'txt/ko_utf8.txt', 'txt/ko_long_utf8.txt', 'txt/ko_cp949.txt', 'txt/ko_crlf_bom.txt', 'txt/empty.txt']) {
  test('텍스트 판별 통과: ' + rel, () => {
    const r = validateFile(sample(rel), MAX);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.format, 'txt');
  });
}

test('지원하지 않는 확장자(구형 워드 .doc 포함)', () => {
  const r = validateFile({ name: 'a.doc', size: 10, bytes: new Uint8Array(10) }, MAX);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'unsupported_ext');
});

test('확장자 없음', () => {
  const r = validateFile({ name: 'README', size: 10, bytes: new Uint8Array(10) }, MAX);
  assert.equal(r.code, 'unsupported_ext');
});

test('대문자 확장자도 판별', () => {
  const s = sample('detect_ok/ok.pdf');
  const r = validateFile({ ...s, name: 'DOC.PDF' }, MAX);
  assert.equal(r.ok, true);
});

// 크기 상한 초과 3건 (P4): 임시 상한 50MB
for (const size of [DEFAULT_MAX_BYTES + 1, 60 * 1024 * 1024, 120 * 1024 * 1024]) {
  test('크기 상한 초과 거절: ' + size, () => {
    const r = validateFile({ name: 'big.pdf', size, bytes: new Uint8Array(0) }, MAX);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'too_large');
  });
}

test('상한과 같은 크기는 통과(내용 검사 단계로 넘어감)', () => {
  const s = sample('detect_ok/ok.pdf');
  const r = validateFile({ ...s, size: DEFAULT_MAX_BYTES }, MAX);
  assert.equal(r.ok, true);
});

test('빈 파일은 txt 만 허용', () => {
  assert.equal(detectContentKind(new Uint8Array(0)).kind, 'empty');
  assert.equal(validateFile({ name: 'a.pdf', size: 0, bytes: new Uint8Array(0) }, MAX).ok, false);
});

test('docx 는 확장자와 내용이 맞으면 열 수 있고, 다른 형식 내용이면 불일치', () => {
  const ok = validateFile(sample('docx/ko_text.docx'), MAX);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.format, 'docx');
  const bad = validateFile({ ...sample('xlsx/formulas.xlsx'), name: 'a.docx' }, MAX);
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'mismatch');
});
