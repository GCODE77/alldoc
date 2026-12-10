// 20단계 보관함: 순수 논리(이름 검사, 거르기, 정렬, 폴더 트리, 용량)와 저장소(메모리 백엔드) 시험.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLibrary, memoryBackend, LibraryError } from '../src/library/libstore.js';
import {
  validateName, keepExtension, uniqueName, wouldExceed, filterSort, recentItems, countByGroup, flattenFolders, folderPath, descendantIds,
  validateFolderName, typeOfName, typeInfo, formatDate, LIB_CAP_BYTES, GROUPS,
} from '../src/library/libcore.js';
import { createShellState, visibleItems } from '../src/shell/shellstate.js';
import { buildOfficeDoc } from '../src/newdoc/officedocs.js';
import { validateFile } from '../src/common/detect.js';
import { openDocx } from '../src/docx/docxmodel.js';
import { loadModel } from '../src/xlsx/model.js';

const b = (n) => new Uint8Array(n).fill(7);
const mk = (o) => ({ id: o.name, name: 'a.md', type: 'md', size: 1, folderId: null, updatedAt: 1, favorite: false, lastOpened: 0, ...o });

test('이름 검사: 빈 값, 길이, 금지 문자, 제어 문자 제거, 앞뒤 공백', () => {
  assert.equal(validateName('').ok, false);
  assert.equal(validateName('   ').ok, false);
  assert.equal(validateName('a/b.md').ok, false);
  assert.equal(validateName('a<b>.md').ok, false);
  assert.equal(validateName('..').ok, false);
  assert.equal(validateName('x'.repeat(121)).ok, false);
  assert.equal(validateName('x'.repeat(120)).ok, true);
  const r = validateName('  보고서\u0000.docx ');
  assert.equal(r.ok, true);
  assert.equal(r.name, '보고서.docx');
  // 스크립트 모양 이름은 글자 그대로 허용된다(표시는 항상 textContent 로만 하므로 해석되지 않는다)
  assert.equal(validateName('<img src=x onerror=alert(1)>.md').ok, false);
  assert.equal(validateName('&lt;b&gt;.md').ok, true);
});

test('확장자 유지, 겹치지 않는 이름, 형식 판별', () => {
  assert.equal(keepExtension('a.docx', '새이름'), '새이름.docx');
  assert.equal(keepExtension('a.docx', '새이름.docx'), '새이름.docx');
  assert.equal(uniqueName('a.md', ['a.md']), 'a (2).md');
  assert.equal(uniqueName('a.md', ['a.md', 'a (2).md']), 'a (3).md');
  assert.equal(uniqueName('a.md', ['b.md']), 'a.md');
  assert.equal(uniqueName('noext', ['noext']), 'noext (2)');
  assert.equal(typeOfName('x.XLSX'), 'xlsx');
  assert.equal(typeOfName('x.excalidraw.json'), 'excalidraw');
  assert.equal(typeOfName('x.zzz'), null);
  assert.equal(typeInfo('pdf').group, 'pdf');
  assert.equal(typeInfo('nope').group, 'other');
  assert.ok(GROUPS.length >= 10);
});

test('용량 한도: 새로 넣기와 같은 id 교체', () => {
  const items = [mk({ id: '1', size: 400 }), mk({ id: '2', size: 100 })];
  assert.equal(wouldExceed(items, 100, null, 600), false);
  assert.equal(wouldExceed(items, 101, null, 600), true);
  assert.equal(wouldExceed(items, 500, '1', 600), false); // 1번을 500으로 바꾸면 합 600
  assert.equal(wouldExceed(items, 501, '1', 600), true);
  assert.equal(LIB_CAP_BYTES, 500 * 1024 * 1024);
});

test('거르기와 정렬: 형식 묶음, 이름 검색(대소문자 무시), 폴더, 즐겨찾기, 방향', () => {
  const items = [
    mk({ id: '1', name: 'Report.docx', type: 'docx', size: 30, updatedAt: 10 }),
    mk({ id: '2', name: 'budget.xlsx', type: 'xlsx', size: 20, updatedAt: 30, favorite: true }),
    mk({ id: '3', name: '노트.md', type: 'md', size: 10, updatedAt: 20, folderId: 'f1' }),
    mk({ id: '4', name: 'deck.pptx', type: 'pptx', size: 40, updatedAt: 5 }),
  ];
  const ids = (l) => l.map((x) => x.id).join(',');
  assert.equal(ids(filterSort(items, {})), '2,3,1,4'); // 기본: 수정 날짜 내림차순
  assert.equal(ids(filterSort(items, { sortKey: 'updatedAt', dir: 'asc' })), '4,1,3,2');
  assert.equal(ids(filterSort(items, { sortKey: 'size', dir: 'desc' })), '4,1,2,3');
  assert.equal(ids(filterSort(items, { sortKey: 'name', dir: 'asc' })), '2,4,1,3'); // budget, deck, report, 노트
  assert.equal(ids(filterSort(items, { group: 'sheet' })), '2');
  assert.equal(ids(filterSort(items, { query: 'REPORT' })), '1');
  assert.equal(ids(filterSort(items, { query: '노트' })), '3');
  assert.equal(ids(filterSort(items, { favoritesOnly: true })), '2');
  assert.equal(ids(filterSort(items, { folderId: 'f1' })), '3');
  assert.equal(ids(filterSort(items, { folderId: null })), '2,1,4');
  assert.equal(ids(filterSort(items, { group: 'doc', query: 'zzz' })), '');
  const c = countByGroup(items);
  assert.equal(c.all, 4);
  assert.equal(c.sheet, 1);
});

test('최근 사용: 열어 본 것만, 최근 순', () => {
  const items = [mk({ id: '1', lastOpened: 5 }), mk({ id: '2', lastOpened: 0 }), mk({ id: '3', lastOpened: 9 })];
  assert.deepEqual(recentItems(items).map((x) => x.id), ['3', '1']);
  assert.deepEqual(recentItems(items, 1).map((x) => x.id), ['3']);
});

test('셸 상태: 보기별 목록, 정렬 토글, 선택 초기화', () => {
  const items = [mk({ id: '1', name: 'b.md', lastOpened: 3, favorite: true }), mk({ id: '2', name: 'a.md', lastOpened: 8, folderId: 'f' })];
  const st = createShellState();
  assert.equal(visibleItems(items, st).length, 2);
  st.set({ view: 'favorites' });
  assert.deepEqual(visibleItems(items, st).map((x) => x.id), ['1']);
  st.set({ view: 'folder', folderId: 'f' });
  assert.deepEqual(visibleItems(items, st).map((x) => x.id), ['2']);
  st.set({ view: 'recent', sortKey: 'lastOpened', dir: 'desc' });
  assert.deepEqual(visibleItems(items, st).map((x) => x.id), ['2', '1']);
  st.set({ view: 'all' });
  st.toggleSort('name');
  assert.equal(st.sortKey, 'name');
  assert.equal(st.dir, 'asc');
  st.toggleSort('name');
  assert.equal(st.dir, 'desc');
  st.toggleSort('size');
  assert.equal(st.dir, 'desc');
  st.selected = new Set(['1']);
  st.set({ group: 'md' });
  assert.equal(st.selected.size, 0);
});

test('폴더 트리: 평탄화, 경로, 자손, 이름 검사', () => {
  const f = [{ id: 'b', name: '나', parentId: null }, { id: 'a', name: '가', parentId: null }, { id: 'c', name: '하위', parentId: 'a' }, { id: 'd', name: '더', parentId: 'c' }];
  assert.deepEqual(flattenFolders(f).map((x) => x.id + x.depth), ['a0', 'c1', 'd2', 'b0']);
  assert.equal(folderPath(f, 'd'), '내 문서 / 가 / 하위 / 더');
  assert.equal(folderPath(f, null), '내 문서');
  assert.deepEqual([...descendantIds(f, 'a')].sort(), ['a', 'c', 'd']);
  assert.equal(validateFolderName('가', ['가']).ok, false);
  assert.equal(validateFolderName('다', ['가']).ok, true);
  // 순환 참조가 있어도 끝난다
  const cyc = [{ id: 'x', name: 'x', parentId: 'y' }, { id: 'y', name: 'y', parentId: 'x' }];
  assert.ok(Array.isArray(flattenFolders(cyc)));
});

test('날짜 표시: 오늘은 시각, 그 밖은 날짜', () => {
  const now = new Date(2026, 11, 10, 15, 0).getTime();
  assert.match(formatDate(new Date(2026, 11, 10, 9, 5).getTime(), now), /09:05$/);
  assert.equal(formatDate(new Date(2026, 10, 3, 9, 5).getTime(), now), '2026-11-03');
  assert.equal(formatDate(0, now), '');
});

test('저장소: 추가, 이름 겹침, 교체 저장, 이름 바꾸기, 이동, 즐겨찾기, 삭제, 비우기', async () => {
  let clock = 100;
  const lib = createLibrary(memoryBackend(), { cap: 1000, now: () => clock++ });
  await lib.init();
  const a = await lib.add({ name: 'a.md', bytes: b(10) });
  const a2 = await lib.add({ name: 'a.md', bytes: b(20) });
  assert.equal(a.type, 'md');
  assert.equal(a2.name, 'a (2).md');
  assert.equal(lib.total(), 30);
  assert.equal((await lib.getBytes(a.id)).length, 10);
  // 저장: 같은 id 바이트 교체, 크기와 수정 시각 갱신
  const up = await lib.updateBytes(a.id, b(50));
  assert.equal(up.size, 50);
  assert.ok(up.updatedAt > a.updatedAt);
  assert.equal((await lib.getBytes(a.id)).length, 50);
  // 이름 바꾸기: 확장자 유지, 겹치면 번호
  const r = await lib.rename(a.id, '보고서');
  assert.equal(r.name, '보고서.md');
  await assert.rejects(() => lib.rename(a.id, 'x/y'), (e) => e instanceof LibraryError && e.code === 'name');
  // 폴더와 이동
  const f = await lib.createFolder('업무');
  await assert.rejects(() => lib.createFolder('업무'), (e) => e.code === 'name');
  await lib.move(a.id, f.id);
  assert.equal(lib.get(a.id).folderId, f.id);
  await assert.rejects(() => lib.move(a.id, 'nope'), (e) => e.code === 'folder');
  await lib.setFavorite(a.id, true);
  assert.equal(lib.get(a.id).favorite, true);
  await lib.touchOpened(a2.id);
  assert.ok(lib.get(a2.id).lastOpened > a2.updatedAt);
  // 폴더 삭제: 파일은 최상위로
  await lib.deleteFolder(f.id);
  assert.equal(lib.get(a.id).folderId, null);
  assert.equal(lib.folders().length, 0);
  // 삭제
  assert.equal(await lib.remove([a.id, 'nope']), 1);
  assert.equal(await lib.getBytes(a.id), null);
  assert.equal(lib.list().length, 1);
  await lib.clearAll();
  assert.equal(lib.list().length, 0);
});

test('저장소: 한도 초과는 아무것도 쓰지 않는다(원본 사본 유지)', async () => {
  const lib = createLibrary(memoryBackend(), { cap: 100 });
  await lib.init();
  const a = await lib.add({ name: 'a.txt', bytes: b(60) });
  await assert.rejects(() => lib.add({ name: 'b.txt', bytes: b(50) }), (e) => e instanceof LibraryError && e.code === 'cap' && /100|MB/.test(e.userMessage));
  assert.equal(lib.list().length, 1);
  await assert.rejects(() => lib.updateBytes(a.id, b(101)), (e) => e.code === 'cap');
  assert.equal((await lib.getBytes(a.id)).length, 60); // 저장 실패해도 이전 사본 그대로
  assert.equal(lib.get(a.id).size, 60);
  const ok = await lib.updateBytes(a.id, b(100));
  assert.equal(ok.size, 100);
});

test('저장소: 백엔드 쓰기 실패 시 메모리 목록도 바뀌지 않는다', async () => {
  const be = memoryBackend();
  const lib = createLibrary(be);
  await lib.init();
  const a = await lib.add({ name: 'a.txt', bytes: b(5) });
  be.write = async () => { throw new Error('quota'); };
  await assert.rejects(() => lib.updateBytes(a.id, b(9)));
  await assert.rejects(() => lib.add({ name: 'c.txt', bytes: b(1) }));
  await assert.rejects(() => lib.rename(a.id, 'z.txt'));
  assert.equal(lib.get(a.id).size, 5);
  assert.equal(lib.get(a.id).name, 'a.txt');
  assert.equal(lib.list().length, 1);
});

test('저장소: 다시 열면(init) 저장한 목록과 바이트가 그대로', async () => {
  const be = memoryBackend();
  const l1 = createLibrary(be);
  await l1.init();
  const m = await l1.add({ name: '문서.docx', bytes: b(8) });
  await l1.createFolder('폴더');
  const l2 = createLibrary(be);
  await l2.init();
  assert.equal(l2.list().length, 1);
  assert.equal(l2.get(m.id).name, '문서.docx');
  assert.equal(l2.folders().length, 1);
  assert.equal((await l2.getBytes(m.id)).length, 8);
});

test('저장소: 구독자 알림과 구독 해제', async () => {
  const lib = createLibrary(memoryBackend());
  await lib.init();
  let n = 0;
  const off = lib.onChange(() => n++);
  await lib.add({ name: 'a.txt', bytes: b(1) });
  assert.equal(n, 1);
  off();
  await lib.add({ name: 'b.txt', bytes: b(1) });
  assert.equal(n, 1);
});

test('홈 카드의 빈 워드·엑셀은 평소 파일처럼 열기 검증을 통과하고 다시 열린다', async () => {
  const d = await buildOfficeDoc('docx', ['새 문서.docx']);
  assert.equal(d.name, '새 문서 (2).docx');
  assert.equal(validateFile({ name: d.name, size: d.bytes.length, bytes: d.bytes }, { maxBytes: 1e8 }).format, 'docx');
  const dm = await openDocx(d.bytes);
  assert.ok(dm.paras.length >= 3);
  const x = await buildOfficeDoc('xlsx', []);
  assert.equal(x.name, '새 문서.xlsx');
  assert.equal(validateFile({ name: x.name, size: x.bytes.length, bytes: x.bytes }, { maxBytes: 1e8 }).format, 'xlsx');
  const xm = await loadModel(x.bytes);
  assert.equal(xm.wb.sheets.length, 1);
});
