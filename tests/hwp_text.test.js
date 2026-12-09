import test from 'node:test';
import assert from 'node:assert/strict';
import { replaceMiddle } from '../src/hwp/hwptext.js';

const apply = (old, r) => old.slice(0, r.at) + r.ins + old.slice(r.at + r.del);

test('replaceMiddle: 끝에 덧붙이기', () => {
  const r = replaceMiddle('가나다', '가나다라');
  assert.deepEqual(r, { at: 3, del: 0, ins: '라' });
});
test('replaceMiddle: 가운데 바꾸기는 앞뒤를 건드리지 않는다', () => {
  const r = replaceMiddle('안녕하세요 세계', '안녕하세요 우주');
  assert.equal(r.at, 6);
  assert.equal(apply('안녕하세요 세계', r), '안녕하세요 우주');
});
test('replaceMiddle: 전부 지우기와 같은 글', () => {
  assert.equal(apply('abc', replaceMiddle('abc', '')), '');
  assert.deepEqual(replaceMiddle('abc', 'abc'), { at: 3, del: 0, ins: '' });
});
test('replaceMiddle: 반복 글자도 결과가 같다(여러 경우)', () => {
  const cases = [['aaa', 'aa'], ['aa', 'aaa'], ['abab', 'ab'], ['', 'x'], ['x', ''], ['한글한글', '한글'], ['ab', 'ba']];
  for (const [a, b] of cases) assert.equal(apply(a, replaceMiddle(a, b)), b);
});
test('replaceMiddle: 서로게이트 쌍을 쪼개지 않는다', () => {
  const a = 'x\u{1F600}y';
  const b = 'x\u{1F601}y';
  const r = replaceMiddle(a, b);
  assert.equal(apply(a, r), b);
  assert.equal(r.at, 1);
});
