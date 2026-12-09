import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TABS, MAX_TOTAL_BYTES, activeTab, addTab, anyDirty, canOpen, createTabState, dirtyTabs, neighborId, removeTab, setActive, setDirty, tabLabel, totalBytes } from '../src/common/tabs.js';

const MB = 1024 * 1024;

test('탭 추가: 새 탭이 활성이 되고 id 는 겹치지 않는다', () => {
  const s = createTabState();
  const a = addTab(s, { name: 'a.pdf', size: 10 });
  const b = addTab(s, { name: 'b.txt', size: 20 });
  assert.notEqual(a.id, b.id);
  assert.equal(activeTab(s).id, b.id);
  assert.equal(totalBytes(s), 30);
  assert.equal(a.dirty, false);
});

test('탭 6개 한도: 일곱 번째는 거부하고 한국어 안내', () => {
  const s = createTabState();
  for (let i = 0; i < MAX_TABS; i++) addTab(s, { name: i + '.txt', size: 1 });
  const c = canOpen(s, 1);
  assert.equal(c.ok, false);
  assert.equal(c.reason, 'tabs');
  assert.match(c.message, /6개/);
  assert.throws(() => addTab(s, { name: 'x.txt', size: 1 }));
  assert.equal(s.tabs.length, 6);
});

test('크기 합 300MB 한도: 넘기면 거부, 딱 맞으면 허용', () => {
  const s = createTabState();
  addTab(s, { name: 'big.pdf', size: 200 * MB });
  assert.equal(canOpen(s, 100 * MB).ok, true);
  const c = canOpen(s, 100 * MB + 1);
  assert.equal(c.ok, false);
  assert.equal(c.reason, 'bytes');
  assert.match(c.message, /너무 큽니다/);
  assert.throws(() => addTab(s, { name: 'x.pdf', size: 101 * MB }));
  assert.equal(MAX_TOTAL_BYTES, 300 * MB);
});

test('탭을 닫으면 닫은 크기만큼 여유가 생긴다', () => {
  const s = createTabState();
  const a = addTab(s, { name: 'a', size: 250 * MB });
  assert.equal(canOpen(s, 100 * MB).ok, false);
  removeTab(s, a.id);
  assert.equal(canOpen(s, 100 * MB).ok, true);
});

test('활성 탭 닫기: 오른쪽 이웃, 없으면 왼쪽, 모두 닫으면 null', () => {
  const s = createTabState();
  const [a, b, c] = ['a', 'b', 'c'].map((n) => addTab(s, { name: n, size: 1 }));
  setActive(s, b.id);
  removeTab(s, b.id);
  assert.equal(s.activeId, c.id);
  removeTab(s, c.id);
  assert.equal(s.activeId, a.id);
  removeTab(s, a.id);
  assert.equal(s.activeId, null);
  assert.equal(activeTab(s), null);
});

test('비활성 탭 닫기는 활성을 바꾸지 않는다, 없는 id 는 무시', () => {
  const s = createTabState();
  const a = addTab(s, { name: 'a', size: 1 });
  const b = addTab(s, { name: 'b', size: 1 });
  assert.equal(removeTab(s, a.id).name, 'a');
  assert.equal(s.activeId, b.id);
  assert.equal(removeTab(s, 999), null);
  assert.equal(setActive(s, 999), false);
  assert.equal(s.activeId, b.id);
});

test('변경 여부는 탭마다 따로, 표시는 ●', () => {
  const s = createTabState();
  const a = addTab(s, { name: 'a.docx', size: 1 });
  const b = addTab(s, { name: 'b.xlsx', size: 1 });
  assert.equal(anyDirty(s), false);
  setDirty(s, a.id, true);
  assert.equal(anyDirty(s), true);
  assert.deepEqual(dirtyTabs(s).map((t) => t.name), ['a.docx']);
  assert.equal(tabLabel(a), '● a.docx');
  assert.equal(tabLabel(b), 'b.xlsx');
  setDirty(s, a.id, false);
  assert.equal(anyDirty(s), false);
  assert.equal(setDirty(s, 999, true), false);
});

test('같은 이름 파일을 두 번 열어도 별개 탭이다', () => {
  const s = createTabState();
  const a = addTab(s, { name: 'same.txt', size: 1 });
  const b = addTab(s, { name: 'same.txt', size: 1 });
  setDirty(s, a.id, true);
  assert.equal(b.dirty, false);
});

test('이웃 탭 이동은 끝에서 순환한다', () => {
  const s = createTabState();
  const [a, , c] = ['a', 'b', 'c'].map((n) => addTab(s, { name: n, size: 1 }));
  assert.equal(neighborId(s, 1), a.id);
  setActive(s, a.id);
  assert.equal(neighborId(s, -1), c.id);
  assert.equal(neighborId(createTabState(), 1), null);
});

test('size 가 비정상이어도 합계가 깨지지 않는다', () => {
  const s = createTabState();
  addTab(s, { name: 'a', size: undefined });
  assert.equal(totalBytes(s), 0);
  assert.equal(canOpen(s, NaN).ok, true);
});
