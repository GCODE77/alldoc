import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEditedName, formatSize, isTooLarge, DEFAULT_MAX_BYTES } from '../src/common/fileio.js';

const D = new Date(2026, 11, 9, 7, 5); // 2026-12-09 07:05 현지

test('저장 파일명: 확장자 앞에 _edited_시각', () => {
  assert.equal(makeEditedName('보고서.txt', D), '보고서_edited_20261209_0705.txt');
  assert.equal(makeEditedName('a.b.pdf', D), 'a.b_edited_20261209_0705.pdf');
  assert.equal(makeEditedName('noext', D), 'noext_edited_20261209_0705');
});

test('저장 파일명은 원본 이름과 다르다 (덮어쓰기 방지)', () => {
  assert.notEqual(makeEditedName('x.txt', D), 'x.txt');
});

test('크기 표시와 상한', () => {
  assert.equal(formatSize(512), '512 B');
  assert.equal(formatSize(2048), '2.0 KB');
  assert.equal(isTooLarge({ size: DEFAULT_MAX_BYTES + 1 }), true);
  assert.equal(isTooLarge({ size: DEFAULT_MAX_BYTES }), false);
});
