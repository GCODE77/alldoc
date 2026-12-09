import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, evalLicense } from '../scripts/check_licenses.mjs';

test('라이선스 식 평가: 허용, OR 선택, 금지', () => {
  assert.equal(evalLicense('MIT').ok, true);
  assert.equal(evalLicense('(MIT OR GPL-3.0-or-later)').chosen, 'MIT');
  assert.equal(evalLicense('(MPL-2.0 OR Apache-2.0)').chosen, 'Apache-2.0');
  assert.equal(evalLicense('BSD-3-Clause').ok, true);
  assert.equal(evalLicense('0BSD').ok, true);
  assert.equal(evalLicense('OFL-1.1').ok, true);
  assert.equal(evalLicense('GPL-3.0').ok, false);
  assert.equal(evalLicense('AGPL-3.0-only').ok, false);
  assert.equal(evalLicense('(EPL-2.0 OR GPL-3.0-or-later)').ok, false);
  assert.equal(evalLicense('MIT AND Zlib').ok, false);
  assert.equal(evalLicense('MIT AND ISC').ok, true);
  assert.equal(evalLicense('').ok, false);
  assert.equal(evalLicense(undefined).ok, false);
  assert.equal(evalLicense('SEE LICENSE IN LICENSE.txt').ok, false);
});

test('배포 의존성 전체가 라이선스 정책을 통과한다(예외는 scripts/check_licenses.mjs 의 OVERRIDES 에 이유와 함께 기록)', () => {
  const { results, missing } = collect();
  assert.deepEqual(missing, []);
  assert.ok(results.length > 50, '검사 수가 너무 적다: ' + results.length);
  const bad = results.filter((r) => !r.ok).map((r) => r.name + '@' + r.version + ' ' + r.reason);
  assert.deepEqual(bad, []);
  for (const r of results.filter((x) => x.override)) assert.ok(r.override.length > 10);
});
