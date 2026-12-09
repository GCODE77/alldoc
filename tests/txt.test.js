import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeText, encodeText } from '../src/txt/txt.js';
import { sample, KO } from './helpers.js';

// 열기, 수정, 저장, 다시 열기에서 수정한 내용이 그대로여야 한다 (0단계 합격 기준 3/3)
for (const rel of ['txt/en_ascii.txt', 'txt/ko_utf8.txt', 'txt/ko_long_utf8.txt']) {
  test('열기 수정 저장 재열기 일치: ' + rel, () => {
    const s = sample(rel);
    const a = decodeText(s.bytes);
    assert.equal(a.encoding, 'utf-8');
    const edited = a.text + '수정 추가 줄 abc 한글\n';
    const saved = encodeText(edited, a.eol);
    const b = decodeText(saved);
    assert.equal(b.text, edited);
    assert.equal(b.eol, a.eol);
  });
}

test('수정 없이 저장하면 원본 바이트와 같다 (UTF-8, LF)', () => {
  const s = sample('txt/ko_utf8.txt');
  const a = decodeText(s.bytes);
  assert.deepEqual(Buffer.from(encodeText(a.text, a.eol)), Buffer.from(s.bytes));
});

test('CP949 읽기 지원, 저장은 UTF-8 안내', () => {
  const a = decodeText(sample('txt/ko_cp949.txt').bytes);
  assert.equal(a.encoding, 'cp949');
  assert.equal(a.text, KO);
  assert.ok(a.note.includes('UTF-8'));
  assert.equal(a.lossy, false);
  assert.equal(decodeText(encodeText(a.text, a.eol)).text, KO);
});

test('BOM 제거와 CRLF 유지', () => {
  const a = decodeText(sample('txt/ko_crlf_bom.txt').bytes);
  assert.equal(a.text, KO);
  assert.equal(a.eol, '\r\n');
  const out = encodeText(a.text, a.eol);
  assert.ok(Buffer.from(out).includes(Buffer.from('\r\n')));
  assert.notEqual(out[0], 0xef); // 저장은 BOM 없는 UTF-8
});

test('빈 파일', () => {
  const a = decodeText(sample('txt/empty.txt').bytes);
  assert.equal(a.text, '');
  assert.equal(encodeText(a.text, a.eol).length, 0);
});

test('UTF-16 LE BOM 읽기', () => {
  const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('가나다', 'utf16le')]);
  const a = decodeText(new Uint8Array(buf));
  assert.equal(a.text, '가나다');
  assert.equal(a.encoding, 'utf-16le');
});
