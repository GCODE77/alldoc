// 24단계: 자동 저장 예약·실패 간격, 복구 세션 계획, 보기 위치, 빠른 전환(퍼지) 순수 논리 + 보관함 보기 위치 저장.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTOSAVE_INTERVAL_MS, AUTOSAVE_MAX_BYTES, SESSION_LIVE_MS, autosavePref, nextDelay, shouldAutosave, backupName, BACKUP_PREFIX,
  buildSession, parseSession, isLiveSession, planRecovery, shouldOffer, sanitizeView,
} from '../src/common/autosave.js';
import { fuzzyScore, rankItems, moveIndex, buildSwitcherItems } from '../src/common/quickswitch.js';
import { createLibrary, memoryBackend } from '../src/library/libstore.js';

test('자동 저장 설정: 기본 켜짐, off 만 끔', () => {
  assert.equal(autosavePref(null), true);
  assert.equal(autosavePref(undefined), true);
  assert.equal(autosavePref('on'), true);
  assert.equal(autosavePref('off'), false);
  assert.equal(autosavePref('garbage'), true);
});

test('자동 저장 간격: 30초, 실패하면 2배씩 늘고 최대 5분', () => {
  assert.equal(AUTOSAVE_INTERVAL_MS, 30000);
  assert.equal(nextDelay(), 30000);
  assert.equal(nextDelay({ fails: 0 }), 30000);
  assert.equal(nextDelay({ fails: 1 }), 60000);
  assert.equal(nextDelay({ fails: 2 }), 120000);
  assert.equal(nextDelay({ fails: 3 }), 240000);
  assert.equal(nextDelay({ fails: 4 }), 300000);
  assert.equal(nextDelay({ fails: 99 }), 300000);
  assert.equal(nextDelay({ fails: -3 }), 30000);
  assert.equal(nextDelay({ fails: 1, interval: 1000 }), 2000);
});

test('자동 저장 판단: 켜짐 + 보관함 + 변경 있음 + 저장 중 아님 + 크기 한도 안', () => {
  const ok = { enabled: true, dirty: true, saving: false, running: false, size: 1000, libOk: true, hasGetSave: true };
  assert.deepEqual(shouldAutosave(ok), { run: true, reason: '' });
  const why = (o) => shouldAutosave({ ...ok, ...o }).reason;
  assert.equal(why({ enabled: false }), 'off');
  assert.equal(why({ libOk: false }), 'no-library');
  assert.equal(why({ dirty: false }), 'clean');
  assert.equal(why({ saving: true }), 'busy');
  assert.equal(why({ running: true }), 'busy');
  assert.equal(why({ hasGetSave: false }), 'no-save');
  assert.equal(why({ size: AUTOSAVE_MAX_BYTES + 1 }), 'too-big');
  assert.equal(why({ size: AUTOSAVE_MAX_BYTES }), '');
});

test('자동 저장 전 원본 이름: 접두어는 한 번만', () => {
  assert.equal(backupName('a.docx'), BACKUP_PREFIX + 'a.docx');
  assert.equal(backupName(BACKUP_PREFIX + 'a.docx'), BACKUP_PREFIX + 'a.docx');
  assert.ok(backupName('x'.repeat(300)).length <= 120);
});

const tabs = [
  { id: 1, libId: 'L1', name: '보고서.docx', type: 'docx', dirty: true, autosavedAt: 123, view: null },
  { id: 2, libId: null, name: '보관함 없음.txt', type: 'txt', dirty: true },
  { id: 3, libId: 'L3', name: '표.xlsx', type: 'xlsx', dirty: false, view: { sheet: 2, r: 5, c: 3 } },
];

test('세션: 보관함 사본이 있는 탭만, 활성 번호, 파일 내용은 담지 않는다', () => {
  const s = buildSession(tabs, 3, 1000);
  assert.equal(s.tabs.length, 2);
  assert.equal(s.active, 1);
  assert.equal(s.clean, false);
  assert.deepEqual(s.tabs[1].view, { sheet: 2, r: 5, c: 3 });
  assert.equal(JSON.stringify(s).includes('bytes'), false);
  assert.equal(buildSession(tabs, 99, 1000).active, -1);
  assert.equal(buildSession(tabs, 1, 5, { clean: true }).clean, true);
  // 탭은 6개까지
  const many = Array.from({ length: 10 }, (_, i) => ({ id: i, libId: 'L' + i, name: 'n' + i, type: 'txt' }));
  assert.equal(buildSession(many, 0).tabs.length, 6);
});

test('세션 읽기: 깨진·위조 값은 걸러내거나 null, 길이 제한', () => {
  const s = buildSession(tabs, 1, 1000);
  assert.deepEqual(parseSession(JSON.stringify(s)), s);
  assert.equal(parseSession('not json'), null);
  assert.equal(parseSession(null), null);
  assert.equal(parseSession('{"v":2,"tabs":[]}'), null);
  assert.equal(parseSession('{"v":1}'), null);
  const evil = parseSession(JSON.stringify({ v: 1, savedAt: 1, active: 7, tabs: [{ libId: 5, name: 'x' }, { libId: 'ok', name: 'y'.repeat(999), type: 'z'.repeat(99), view: { sheet: -1, r: 0, c: 1e9 }, extra: '<script>' }, null, 'str'] }));
  assert.equal(evil.tabs.length, 1);
  assert.equal(evil.tabs[0].name.length, 120);
  assert.equal(evil.tabs[0].type.length, 16);
  assert.equal(evil.tabs[0].view, null);
  assert.equal(evil.active, -1);
  assert.equal('extra' in evil.tabs[0], false);
});

test('다른 창이 쓰는 중인 세션은 가로채지 않는다', () => {
  const s = { ...buildSession(tabs, 1, 10_000), clean: false };
  assert.equal(isLiveSession(s, 10_000 + SESSION_LIVE_MS - 1), true);
  assert.equal(isLiveSession(s, 10_000 + SESSION_LIVE_MS), false);
  assert.equal(isLiveSession({ ...s, clean: true }, 10_001), false);
  assert.equal(isLiveSession(s, 5_000), false); // 시계가 거꾸로 간 값은 믿지 않는다
  assert.equal(isLiveSession(null), false);
});

test('복구 계획: 보관함에 있는 탭만 열 수 있고, 없어진 탭·저장 안 된 변경·자동 저장 전 손실을 센다', () => {
  const session = buildSession([
    { id: 1, libId: 'A', name: 'a.md', type: 'md', dirty: true, autosavedAt: 5 },
    { id: 2, libId: 'B', name: 'b.md', type: 'md', dirty: true, autosavedAt: 0 },
    { id: 3, libId: 'GONE', name: 'c.md', type: 'md', dirty: false },
    { id: 4, libId: 'D', name: 'd.xlsx', type: 'xlsx', dirty: false, view: { sheet: 1, r: 2, c: 3 } },
  ], 4, 100);
  const lib = [{ id: 'A', name: 'a.md', type: 'md' }, { id: 'B', name: 'b2.md', type: 'md' }, { id: 'D', name: 'd.xlsx', type: 'xlsx' }];
  const p = planRecovery(session, lib);
  assert.deepEqual(p.items.map((i) => i.libId), ['A', 'B', 'D']);
  assert.equal(p.missing, 1);
  assert.equal(p.unsaved, 2);
  assert.equal(p.lost, 1);
  assert.equal(p.items[1].name, 'b2.md'); // 이름은 보관함의 현재 이름
  assert.equal(p.items[1].lost, true);
  assert.equal(p.active, 2);
  assert.deepEqual(p.items[2].view, { sheet: 1, r: 2, c: 3 });
});

test('복구 권유: 열 탭이 있고 비정상 종료이거나 저장 안 한 변경이 있을 때만', () => {
  const lib = [{ id: 'A', name: 'a', type: 'md' }];
  const mk = (clean, dirty) => buildSession([{ id: 1, libId: 'A', name: 'a', type: 'md', dirty }], 1, 1, { clean });
  let s = mk(false, false); assert.equal(shouldOffer(s, planRecovery(s, lib)), true); // 비정상 종료
  s = mk(true, true); assert.equal(shouldOffer(s, planRecovery(s, lib)), true); // 정상 종료 + 저장 안 한 변경(자동 저장본)
  s = mk(true, false); assert.equal(shouldOffer(s, planRecovery(s, lib)), false); // 깨끗이 종료
  s = mk(false, true); assert.equal(shouldOffer(s, planRecovery(s, [])), false); // 보관함에 사본이 없음
  assert.equal(shouldOffer(null, planRecovery(null, lib)), false);
});

test('보기 위치 검사: 정수 범위만, 아니면 null', () => {
  assert.deepEqual(sanitizeView({ sheet: 0, r: 1, c: 1 }), { sheet: 0, r: 1, c: 1 });
  assert.deepEqual(sanitizeView({ sheet: 3, r: 1048576, c: 16384, x: 1 }), { sheet: 3, r: 1048576, c: 16384 });
  for (const bad of [null, undefined, 5, 'x', {}, { sheet: 0, r: 0, c: 1 }, { sheet: 0, r: 1, c: 16385 }, { sheet: -1, r: 1, c: 1 }, { sheet: 256, r: 1, c: 1 }, { sheet: 0.5, r: 1, c: 1 }, { sheet: '1', r: 1, c: 1 }, { sheet: NaN, r: 1, c: 1 }]) {
    assert.equal(sanitizeView(bad), null, JSON.stringify(bad));
  }
});

test('보관함: 보기 위치를 사본 정보에 저장하고 같은 값이면 쓰지 않으며, 이상한 값은 지운다', async () => {
  const be = memoryBackend();
  let writes = 0;
  const orig = be.write.bind(be);
  be.write = async (...a) => { writes++; return orig(...a); };
  const lib = createLibrary(be);
  await lib.init();
  const m = await lib.add({ name: 'x.xlsx', bytes: new Uint8Array([1, 2, 3]), type: 'xlsx' });
  const w0 = writes;
  await lib.setView(m.id, { sheet: 1, r: 4, c: 2 });
  assert.deepEqual(lib.get(m.id).view, { sheet: 1, r: 4, c: 2 });
  assert.equal(writes, w0 + 1);
  await lib.setView(m.id, { sheet: 1, r: 4, c: 2 });
  assert.equal(writes, w0 + 1); // 같은 값: 쓰기 없음
  // 다시 읽어도 남아 있다
  const lib2 = createLibrary(be);
  await lib2.init();
  assert.deepEqual(lib2.get(m.id).view, { sheet: 1, r: 4, c: 2 });
  await lib.setView(m.id, { sheet: -5, r: 0, c: 0 });
  assert.equal('view' in lib.get(m.id), false);
  await lib.setView('없는 id', { sheet: 0, r: 1, c: 1 }); // 던지지 않는다
});

test('퍼지 점수: 순서대로 들어 있으면 통과, 연속·단어 시작이 높다, 대소문자·한글', () => {
  assert.equal(fuzzyScore('', 'abc'), 0);
  assert.equal(fuzzyScore('xyz', 'abc'), null);
  assert.equal(fuzzyScore('cba', 'abc'), null); // 순서가 다르면 아님
  assert.ok(fuzzyScore('rep', 'Report.docx') > fuzzyScore('rep', 'a_really_extra_plan.docx'));
  assert.ok(fuzzyScore('보고', '보고서.docx') !== null);
  assert.ok(fuzzyScore('ㅂ', '보고서') === null); // 자모 분해는 지원하지 않는다(완성 글자만)
  assert.ok(fuzzyScore('RPT', 'my_report.txt') !== null);
  assert.ok(fuzzyScore('보서', '보고서.docx') !== null);
  assert.ok(fuzzyScore('보고', '보고서') > fuzzyScore('보서', '보고서')); // 연속이 더 높다
  assert.ok(fuzzyScore('a b', 'ab') !== null); // 질문의 공백은 무시
});

test('퍼지 정렬: 점수순, 같으면 원래 순서, 빈 질문은 그대로, 상한', () => {
  const items = ['alpha.md', 'beta.md', 'Alphabet.txt', 'zeta.pdf'].map((label) => ({ label }));
  assert.deepEqual(rankItems('', items).map((i) => i.label), items.map((i) => i.label));
  assert.deepEqual(rankItems('  ', items, 2).map((i) => i.label), ['alpha.md', 'beta.md']);
  const r = rankItems('alp', items).map((i) => i.label);
  assert.deepEqual(new Set(r), new Set(['alpha.md', 'Alphabet.txt']));
  assert.equal(rankItems('zzzz', items).length, 0);
  assert.equal(rankItems('a', items, 1).length, 1);
  // 같은 점수면 원래 순서를 지킨다
  const same = [{ label: 'ab1' }, { label: 'ab2' }, { label: 'ab3' }];
  assert.deepEqual(rankItems('ab', same).map((i) => i.label), ['ab1', 'ab2', 'ab3']);
});

test('방향키 이동: 처음과 끝에서 순환, 빈 목록은 -1', () => {
  assert.equal(moveIndex(0, 1, 3), 1);
  assert.equal(moveIndex(2, 1, 3), 0);
  assert.equal(moveIndex(0, -1, 3), 2);
  assert.equal(moveIndex(-1, 1, 3), 0);
  assert.equal(moveIndex(-1, -1, 3), 2);
  assert.equal(moveIndex(0, 1, 0), -1);
});

test('빠른 전환 목록: 열린 탭 먼저, 이미 열린 보관함 파일은 빼고, 최근 순으로 상한', () => {
  const tabsNow = [{ id: 1, name: 'a.md', type: 'md', libId: 'L1', dirty: true }, { id: 2, name: 'b.txt', type: 'txt', libId: null }];
  const files = [
    { id: 'L1', name: 'a.md', type: 'md', lastOpened: 5 },
    { id: 'L2', name: 'old.md', type: 'md', lastOpened: 1 },
    { id: 'L3', name: 'new.md', type: 'md', lastOpened: 9 },
    { id: 'L4', name: 'none.md', type: 'md', updatedAt: 3 },
  ];
  const items = buildSwitcherItems(tabsNow, 2, files);
  assert.deepEqual(items.map((i) => i.kind + ':' + i.label), ['tab:a.md', 'tab:b.txt', 'lib:new.md', 'lib:none.md', 'lib:old.md']);
  assert.equal(items[1].active, true);
  assert.equal(items[0].dirty, true);
  assert.equal(buildSwitcherItems(tabsNow, 1, files, { recentLimit: 1 }).length, 3);
  assert.deepEqual(buildSwitcherItems([], null, null), []);
});

test('창을 닫으며 놓아 준 세션(live:false)은 바로 복구를 권할 수 있다', () => {
  const s = buildSession(tabs, 1, 10_000, { live: false });
  assert.equal(s.live, false);
  assert.equal(isLiveSession(s, 10_001), false);
  assert.equal(parseSession(JSON.stringify(s)).live, false);
  assert.equal(parseSession(JSON.stringify({ ...buildSession(tabs, 1, 1), live: undefined })).live, true); // 옛 형식은 쓰는 중으로 본다
  assert.equal(isLiveSession(buildSession(tabs, 1, 10_000), 10_001), true);
});
