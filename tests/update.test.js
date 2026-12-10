import test from 'node:test';
import assert from 'node:assert/strict';
import { checkForUpdate, DOWNLOAD_PREFIX, isNewer, parseVersion, pickUpdate, shouldCheck } from '../src/common/update_logic.js';

const GOOD_URL = DOWNLOAD_PREFIX + 'v1.2.0/AllDoc-v1.2.0.apk';
const rel = (over = {}) => ({ tag_name: 'v1.2.0', draft: false, prerelease: false, assets: [{ name: 'AllDoc-v1.2.0.apk', browser_download_url: GOOD_URL }], ...over });

test('버전 파싱: 정상과 비정상', () => {
  assert.deepEqual(parseVersion('v1.2.3'), [1, 2, 3]);
  assert.deepEqual(parseVersion('1.10.0'), [1, 10, 0]);
  for (const bad of ['v1.2', '1.2.3.4', 'v1.2.3-beta', 'latest', '', null, undefined, 12, 'v-1.0.0', 'v99999.0.0']) assert.equal(parseVersion(bad), null, String(bad));
});

test('버전 비교: 새 버전만 true, 숫자 비교(1.10 > 1.9)', () => {
  assert.equal(isNewer('v1.1.1', '1.1.0'), true);
  assert.equal(isNewer('v1.10.0', '1.9.9'), true);
  assert.equal(isNewer('v2.0.0', '1.99.99'), true);
  assert.equal(isNewer('v1.1.0', '1.1.0'), false);
  assert.equal(isNewer('v1.0.9', '1.1.0'), false);
  assert.equal(isNewer('garbage', '1.1.0'), false);
});

test('릴리즈 선택: 새 버전과 안전한 apk 자산', () => {
  assert.deepEqual(pickUpdate(rel(), '1.1.0'), { version: '1.2.0', url: GOOD_URL });
  assert.equal(pickUpdate(rel(), '1.2.0'), null);
  assert.equal(pickUpdate(rel(), '1.3.0'), null);
});

test('의도적 불량: 가짜 높은 버전 응답이 위험한 주소나 이상한 형식이면 무시', () => {
  // 높은 버전이어도 설치 파일 주소가 이 저장소 릴리즈가 아니면 제안하지 않는다
  const evil = rel({ tag_name: 'v99.0.0', assets: [{ name: 'a.apk', browser_download_url: 'https://evil.example.com/a.apk' }] });
  assert.equal(pickUpdate(evil, '1.1.0'), null);
  const sneaky = rel({ tag_name: 'v99.0.0', assets: [{ name: 'a.apk', browser_download_url: 'https://github.com.evil.com/GCODE77/alldoc/releases/download/x.apk' }] });
  assert.equal(pickUpdate(sneaky, '1.1.0'), null);
  const otherRepo = rel({ tag_name: 'v99.0.0', assets: [{ name: 'a.apk', browser_download_url: 'https://github.com/someone/else/releases/download/v1/a.apk' }] });
  assert.equal(pickUpdate(otherRepo, '1.1.0'), null);
  // apk 가 아닌 자산, 자산 없음, 초안, 시험판, 형식 불량 태그, 객체가 아닌 응답
  assert.equal(pickUpdate(rel({ tag_name: 'v99.0.0', assets: [{ name: 'x.zip', browser_download_url: DOWNLOAD_PREFIX + 'v99/x.zip' }] }), '1.1.0'), null);
  assert.equal(pickUpdate(rel({ tag_name: 'v99.0.0', assets: [] }), '1.1.0'), null);
  assert.equal(pickUpdate(rel({ tag_name: 'v99.0.0', assets: undefined }), '1.1.0'), null);
  assert.equal(pickUpdate(rel({ tag_name: 'v99.0.0', draft: true }), '1.1.0'), null);
  assert.equal(pickUpdate(rel({ tag_name: 'v99.0.0', prerelease: true }), '1.1.0'), null);
  assert.equal(pickUpdate(rel({ tag_name: 'v99' }), '1.1.0'), null);
  assert.equal(pickUpdate(rel({ tag_name: 'v99.0.0-rc1' }), '1.1.0'), null);
  for (const junk of [null, undefined, 'x', 5, [], { assets: 7 }]) assert.equal(pickUpdate(junk, '1.1.0'), null);
  // 정상 주소의 높은 버전은 제안한다(대조군: 이 시험이 항상 null 을 돌려주는 것이 아님을 확인)
  assert.deepEqual(pickUpdate(rel({ tag_name: 'v99.0.0', assets: [{ name: 'AllDoc-v99.0.0.apk', browser_download_url: DOWNLOAD_PREFIX + 'v99.0.0/AllDoc-v99.0.0.apk' }] }), '1.1.0'), { version: '99.0.0', url: DOWNLOAD_PREFIX + 'v99.0.0/AllDoc-v99.0.0.apk' });
});

test('하루 1회 제한', () => {
  const now = 1_000_000_000_000;
  assert.equal(shouldCheck(null, now), true);
  assert.equal(shouldCheck(String(now - 1000), now), false);
  assert.equal(shouldCheck(String(now - 25 * 3600 * 1000), now), true);
  assert.equal(shouldCheck('abc', now), true);
  assert.equal(shouldCheck(String(now + 5 * 24 * 3600 * 1000), now), true); // 미래 시각(시계 조작)은 무시하고 다시 확인
});

function harness(fetchImpl) {
  const st = { last: null, calls: 0 };
  return {
    st,
    run: (now) => checkForUpdate({ fetchFn: async (...a) => { st.calls++; return fetchImpl(...a); }, localVersion: '1.1.0', getLast: () => st.last, setLast: (t) => { st.last = t; }, now }),
  };
}
const ok = (body) => ({ ok: true, json: async () => body });

test('확인 흐름: 새 버전, 하루 제한, 다음 날 재확인', async () => {
  const h = harness(() => ok(rel()));
  const t0 = 2_000_000_000_000;
  assert.deepEqual(await h.run(t0), { version: '1.2.0', url: GOOD_URL });
  assert.equal(h.st.calls, 1);
  assert.equal(await h.run(t0 + 3600 * 1000), null); // 하루 안: 요청 없음
  assert.equal(h.st.calls, 1);
  assert.notEqual(await h.run(t0 + 25 * 3600 * 1000), undefined); // 다음 날: 다시 요청
  assert.equal(h.st.calls, 2);
});

test('실패와 오프라인은 조용히 무시: 오프라인은 기록하지 않고 HTTP 오류와 깨진 응답은 기록', async () => {
  const off = harness(() => { throw new TypeError('Failed to fetch'); });
  assert.equal(await off.run(1_000), null);
  assert.equal(off.st.last, null); // 다음 시작 때 다시 시도
  const http = harness(() => ({ ok: false, status: 403, json: async () => ({}) }));
  assert.equal(await http.run(1_000), null);
  assert.equal(http.st.last, 1_000);
  const bad = harness(() => ({ ok: true, json: async () => { throw new SyntaxError('bad json'); } }));
  assert.equal(await bad.run(1_000), null);
  const slow = harness((_u, o) => new Promise((_res, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted')))));
  const t = Date.now();
  assert.equal(await checkForUpdate({ fetchFn: slow.st && ((u, o) => new Promise((_res, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted'))))), localVersion: '1.1.0', getLast: () => null, setLast: () => {}, now: 1, timeoutMs: 50 }), null);
  assert.ok(Date.now() - t < 2000);
});

test('PC 앱(exe): AllDoc-Setup-X.Y.Z.exe 자산만 고른다', () => {
  const exeUrl = DOWNLOAD_PREFIX + 'v1.2.0/AllDoc-Setup-1.2.0.exe';
  const r = rel({ assets: [{ name: 'AllDoc-v1.2.0.apk', browser_download_url: GOOD_URL }, { name: 'AllDoc-Setup-1.2.0.exe', browser_download_url: exeUrl }] });
  assert.deepEqual(pickUpdate(r, '1.1.0', 'exe'), { version: '1.2.0', url: exeUrl });
  assert.deepEqual(pickUpdate(r, '1.1.0'), { version: '1.2.0', url: GOOD_URL }); // 기본(apk)은 그대로
  assert.equal(pickUpdate(rel(), '1.1.0', 'exe'), null); // exe 자산이 없으면 제안 안 함
  assert.equal(pickUpdate(rel({ assets: [{ name: 'evil.exe', browser_download_url: exeUrl }] }), '1.1.0', 'exe'), null);
  assert.equal(pickUpdate(rel({ assets: [{ name: 'AllDoc-Setup-1.2.0.exe', browser_download_url: 'https://evil.example/AllDoc-Setup-1.2.0.exe' }] }), '1.1.0', 'exe'), null);
});
