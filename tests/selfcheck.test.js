// 검증 독립성 점검(규칙 5.4): 일부러 틀린 기대값을 넣으면 단정이 실제로 실패해야 한다.
// 이 시험이 통과한다는 것은 다른 시험이 틀린 입력을 걸러낼 수 있다는 뜻이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFile } from '../src/common/detect.js';
import { decodeText, encodeText } from '../src/txt/txt.js';
import { sample } from './helpers.js';

test('틀린 기대값(PDF 내용을 txt 로 통과시켜야 한다고 단정)은 실패해야 한다', () => {
  const r = validateFile(sample('mismatch/fake_pdf.txt'), { maxBytes: 1e9 });
  assert.throws(() => assert.equal(r.ok, true));
});

test('틀린 기대값(수정한 내용이 수정 전 원문과 같다고 단정)은 실패해야 한다', () => {
  const a = decodeText(sample('txt/ko_utf8.txt').bytes);
  const b = decodeText(encodeText(a.text + 'X', a.eol));
  assert.throws(() => assert.equal(b.text, a.text));
});
