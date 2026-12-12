// 29단계 화이트보드: 크기 조절/회전 계산, 복사 붙여넣기(id 재발급), 쪽 되돌리기, 닫힌 선 안 글
import test from 'node:test';
import assert from 'node:assert/strict';
import { openWhiteboard, parseClipboard, reissue, canBindText, MAX_PAGES } from '../src/whiteboard/wbmodel.js';
import { layoutScene, buildWhiteboardSvg, textLayout } from '../src/whiteboard/wbsvg.js';
import { makeShape, makeLine, makeText, makeSticky, makeConnector } from '../src/whiteboard/wbtools.js';
import { resizeBox, rotatedAngle, angleFromPoint, handlePoint, cornersOf, rotateHandlePoint, boxOf, MIN_SIZE, HANDLES } from '../src/whiteboard/wbxform.js';

const enc = (s) => new TextEncoder().encode(s);
const blank = () => openWhiteboard(enc('{"type":"excalidraw","version":2,"source":"x","elements":[],"appState":{"viewBackgroundColor":"#ffffff"},"files":{}}'), 'x');
const reopen = (m) => openWhiteboard(m.save(), 'x');
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + ' vs ' + b);
const D = Math.PI / 180;
function fakeDoc() {
  const mk = (tag) => ({ tag, attrs: {}, children: [], textContent: '', setAttribute(k, v) { this.attrs[k] = String(v); }, appendChild(c) { this.children.push(c); return c; }, append(...cs) { for (const c of cs) this.children.push(c); } });
  return { createElementNS: (ns, tag) => mk(tag), createElement: mk };
}

// ---------------------------------------------------------------- 크기 조절, 회전 수학
test('크기 조절: 각 손잡이는 반대쪽 고정점을 그대로 두고 그쪽 변만 움직인다', () => {
  const box = { x: 100, y: 50, w: 200, h: 100 };
  assert.deepEqual(HANDLES.length, 8);
  let b = resizeBox(box, 0, 'se', 40, 30);
  assert.deepEqual(b, { x: 100, y: 50, w: 240, h: 130 });
  b = resizeBox(box, 0, 'nw', 40, 30);
  assert.deepEqual(b, { x: 140, y: 80, w: 160, h: 70 });
  b = resizeBox(box, 0, 'e', 25, 999);
  assert.deepEqual(b, { x: 100, y: 50, w: 225, h: 100 }, '가로 손잡이는 세로를 안 바꾼다');
  b = resizeBox(box, 0, 'n', 999, -20);
  assert.deepEqual(b, { x: 100, y: 30, w: 200, h: 120 }, '세로 손잡이는 가로를 안 바꾼다');
  b = resizeBox(box, 0, 'w', -50, 0);
  assert.deepEqual(b, { x: 50, y: 50, w: 250, h: 100 });
});

test('크기 조절: 최소 크기, 비율 유지(Shift), 모서리와 변 모두', () => {
  const box = { x: 0, y: 0, w: 200, h: 100 };
  const tiny = resizeBox(box, 0, 'se', -500, -500);
  assert.equal(tiny.w, MIN_SIZE);
  assert.equal(tiny.h, MIN_SIZE);
  assert.deepEqual([tiny.x, tiny.y], [0, 0]);
  // 비율 유지: 모서리는 더 크게 변한 쪽 기준
  const k = resizeBox(box, 0, 'se', 100, 10, { keep: true });
  near(k.w / k.h, 2);
  near(k.w, 300);
  // 변 손잡이 + 비율 유지: 가로를 늘리면 세로도 같은 비율로 늘고, 반대 방향 가운데를 기준으로 퍼진다
  const e = resizeBox(box, 0, 'e', 100, 0, { keep: true });
  near(e.w, 300); near(e.h, 150); near(e.x, 0); near(e.y, -25);
  // 비율을 지키면서도 최소 크기보다 작아지지 않는다
  const m = resizeBox({ x: 0, y: 0, w: 400, h: 20 }, 0, 'se', -1000, -1000, { keep: true });
  assert.ok(m.w >= MIN_SIZE && m.h >= MIN_SIZE);
  near(m.w / m.h, 20);
});

test('크기 조절: 회전한 틀에서도 반대쪽 모서리의 장면 위치가 변하지 않는다', () => {
  const box = { x: 100, y: 100, w: 200, h: 100 };
  for (const ang of [30 * D, 90 * D, 200 * D]) {
    for (const h of ['se', 'nw', 'ne', 'sw', 'e', 'w', 'n', 's']) {
      const opp = { se: 'nw', nw: 'se', ne: 'sw', sw: 'ne', e: 'w', w: 'e', n: 's', s: 'n' }[h];
      const before = handlePoint(box, ang, opp);
      const nb = resizeBox(box, ang, h, 37, -21);
      const after = handlePoint(nb, ang, opp);
      near(before.x, after.x, 1e-6);
      near(before.y, after.y, 1e-6);
    }
  }
  // 90도(시계 방향) 돌린 틀의 "아래" 방향은 장면의 왼쪽(-x)이다: 왼쪽으로 끌면 늘고 오른쪽으로 끌면 준다
  near(resizeBox(box, 90 * D, 's', -40, 0).h, 140, 1e-6);
  const n2 = resizeBox(box, 90 * D, 's', 40, 0);
  near(n2.h, 60, 1e-6);
  near(n2.w, 200, 1e-6);
});

test('회전: 위쪽이 0도, 시계 방향이 +, Shift 는 15도 단위', () => {
  const c = { x: 0, y: 0 };
  near(angleFromPoint(c, { x: 0, y: -10 }), 0);
  near(angleFromPoint(c, { x: 10, y: 0 }), 90 * D);
  near(angleFromPoint(c, { x: 0, y: 10 }), 180 * D);
  near(angleFromPoint(c, { x: -10, y: 0 }), 270 * D);
  // 시작 각도 10도에서 포인터가 위쪽에서 오른쪽으로 90도 돌면 100도
  near(rotatedAngle(c, 10 * D, { x: 0, y: -50 }, { x: 50, y: 0 }), 100 * D);
  // 스냅: 38도 -> 45도, 31도 -> 30도
  near(rotatedAngle(c, 0, { x: 0, y: -50 }, { x: Math.sin(38 * D) * 50, y: -Math.cos(38 * D) * 50 }, true), 45 * D);
  near(rotatedAngle(c, 0, { x: 0, y: -50 }, { x: Math.sin(31 * D) * 50, y: -Math.cos(31 * D) * 50 }, true), 30 * D);
  // 0 근처 음수는 360 쪽으로 되감긴다
  near(rotatedAngle(c, 0, { x: 0, y: -50 }, { x: -50 * Math.sin(10 * D), y: -50 * Math.cos(10 * D) }), 350 * D);
});

test('손잡이 위치와 모서리: 회전해도 중심은 그대로, 회전 손잡이는 위쪽 바깥', () => {
  const box = { x: 0, y: 0, w: 100, h: 60 };
  const p0 = handlePoint(box, 0, 'ne');
  assert.deepEqual([p0.x, p0.y], [100, 0]);
  const p90 = handlePoint(box, 90 * D, 'n'); // 위쪽 가운데가 오른쪽으로 간다
  near(p90.x, 50 + 30); near(p90.y, 30);
  const rh = rotateHandlePoint(box, 0, 20);
  near(rh.x, 50); near(rh.y, -20 + 0);
  const cs = cornersOf(box, 90 * D);
  assert.equal(cs.length, 4);
  near((cs[0][0] + cs[2][0]) / 2, 50); near((cs[0][1] + cs[2][1]) / 2, 30);
});

// ---------------------------------------------------------------- 모델: 크기 조절, 회전
test('resizeSelection: 사각형, 선, 글, 그룹을 비율대로 키우고 저장 왕복하며 되돌린다', () => {
  const m = blank();
  const r = makeShape('rect', 100, 100, 100, 50);
  const ln = makeLine(100, 100, 200, 150);
  const tx = makeText(120, 110, '가나다', { fontSize: 20 });
  m.addMany([r, ln, tx]);
  const g = m.group([r, ln, tx]);
  assert.ok(g);
  const fr = m.selectionFrame([r]);
  assert.deepEqual(fr.box, { x: 100, y: 100, w: 100, h: 50 }, '그룹 전체 상자');
  assert.equal(fr.angle, 0);
  const nb = { x: 100, y: 100, w: 200, h: 100 };
  assert.equal(m.resizeSelection([r], fr.box, nb), true);
  assert.deepEqual([r.x, r.y, r.width, r.height], [100, 100, 200, 100]);
  assert.deepEqual(ln.points, [[0, 0], [200, 100]]);
  assert.deepEqual([ln.width, ln.height], [200, 100]);
  assert.equal(tx.x, 140);
  assert.equal(tx.y, 120);
  assert.ok(tx.fontSize > 20 && tx.width > 0);
  // 저장 왕복
  const m2 = reopen(m);
  const r2 = m2.elements.find((e) => e.id === r.id);
  assert.deepEqual([r2.x, r2.y, r2.width, r2.height], [100, 100, 200, 100]);
  // 같은 크기는 변경 없음
  assert.equal(m.resizeSelection([r], nb, nb), false);
  // 되돌리기 한 번에 전부
  m.undo();
  const byId = (id) => m.elements.find((e) => e.id === id); // 되돌리면 요소 객체가 복원본으로 바뀐다
  assert.deepEqual([byId(r.id).x, byId(r.id).y, byId(r.id).width, byId(r.id).height], [100, 100, 100, 50]);
  assert.deepEqual(byId(ln.id).points, [[0, 0], [100, 50]]);
  assert.equal(byId(tx.id).fontSize, 20);
  m.redo();
  assert.equal(byId(r.id).width, 200);
});

test('resizeSelection: 도형 안 글은 도형을 따라가고, 잠긴 요소와 너무 작은 크기는 거절', () => {
  const m = blank();
  const [c, t] = makeSticky(0, 0, 'yellow', '안 글');
  m.addMany([c, t]);
  const fr = m.selectionFrame([t]); // 글을 골라도 도형 틀
  assert.deepEqual(fr.box, { x: 0, y: 0, w: 160, h: 120 });
  assert.equal(m.resizeSelection([t], fr.box, { x: 0, y: 0, w: 320, h: 240 }), true);
  assert.equal(c.width, 320);
  assert.equal(t.containerId, c.id, '연결 유지');
  const lay = textLayout(m, t);
  near(lay.x + lay.w / 2, 160, 1); // 글은 도형 가운데
  assert.equal(m.resizeSelection([c], fr.box, { x: 0, y: 0, w: 2, h: 2 }), false, '최소 크기 미만 거절');
  m.setLocked([c], true);
  assert.equal(m.selectionFrame([c]), null, '잠기면 틀이 없다');
  assert.equal(m.resizeSelection([c], fr.box, { x: 0, y: 0, w: 400, h: 400 }), false);
});

test('rotateSelection: angle 이 쌓이고 중심은 그대로, 그룹은 묶음 중심 둘레로 돌며, 안 글이 따라 돈다', () => {
  const m = blank();
  const [c, t] = makeSticky(100, 100, 'blue', '글');
  m.addMany([c, t]);
  const fr = m.selectionFrame([c]);
  const center = { x: fr.box.x + fr.box.w / 2, y: fr.box.y + fr.box.h / 2 };
  assert.equal(m.rotateSelection([c], 30 * D, center), true);
  near(c.angle, 30 * D, 1e-5);
  assert.deepEqual([c.x, c.y], [100, 100], '혼자 돌면 위치 그대로');
  near(t.angle, c.angle, 1e-9);
  assert.equal(m.rotateSelection([c], 0, center), false);
  // 360도 이상은 0..2pi 로 정리
  m.rotateSelection([c], 350 * D, center);
  near(c.angle, 20 * D, 1e-5);
  // 그려지면 회전 변환이 붙고, 안 글도 같이 돈다
  const svg = buildWhiteboardSvg(m, layoutScene(m), { doc: fakeDoc(), zoom: 1 });
  const rot = svg.children.filter((g) => g.attrs && g.attrs['data-kind'] === 'el' && /^rotate\(/.test(g.attrs.transform || ''));
  assert.equal(rot.length, 2, '도형과 안 글 모두 회전');
  assert.equal(rot[0].attrs.transform, rot[1].attrs.transform);
  // 저장 왕복: 표준 angle 필드
  const m2 = reopen(m);
  near(m2.elements.find((e) => e.id === c.id).angle, 20 * D, 1e-5);
  m.undo(); m.undo();
  assert.equal(m.elements.find((e) => e.id === c.id).angle, 0);
  // 그룹: 두 사각형을 (0,0)-(200,100) 상자 중심(100,50) 둘레로 180도 돌리면 서로 자리를 바꾼다
  const m3 = blank();
  const a = makeShape('rect', 0, 0, 50, 100);
  const b = makeShape('rect', 150, 0, 50, 100);
  m3.addMany([a, b]);
  m3.group([a, b]);
  const f3 = m3.selectionFrame([a]);
  assert.deepEqual(f3.box, { x: 0, y: 0, w: 200, h: 100 });
  assert.equal(f3.angle, 0);
  m3.rotateSelection([a], Math.PI, { x: 100, y: 50 });
  near(a.x, 150, 0.01); near(a.y, 0, 0.01);
  near(b.x, 0, 0.01); near(b.y, 0, 0.01);
  near(a.angle, Math.PI, 1e-5);
});

test('회전한 요소 하나의 틀은 그 요소의 각도를 따른다', () => {
  const m = blank();
  const r = makeShape('rect', 10, 20, 80, 40);
  m.add(r);
  m.rotateSelection([r], 45 * D, { x: 50, y: 40 });
  const fr = m.selectionFrame([r]);
  near(fr.angle, 45 * D, 1e-5);
  assert.deepEqual(fr.box, { x: 10, y: 20, w: 80, h: 40 }, '회전 전 틀');
  // 회전한 채로 크기를 바꿔도 장면의 고정점은 그대로
  const nb = resizeBox(fr.box, fr.angle, 'e', 60, 0);
  const anchorBefore = handlePoint(fr.box, fr.angle, 'w');
  m.resizeSelection([r], fr.box, nb);
  const after = m.selectionFrame([r]);
  const anchorAfter = handlePoint(after.box, after.angle, 'w');
  near(anchorBefore.x, anchorAfter.x, 0.02); near(anchorBefore.y, anchorAfter.y, 0.02); // 좌표는 소수 둘째 자리로 맞춘다
  near(after.box.w, 80 + 60 * Math.cos(45 * D), 0.05); // 장면 가로 60 끌기 = 틀 가로 방향 성분
});

test('회전한 화이트보드를 다시 저장해도 모르는 필드와 안 건드린 요소는 그대로', () => {
  const src = JSON.stringify({ type: 'excalidraw', version: 2, source: 'x', elements: [
    { id: 'a1', type: 'rectangle', x: 0, y: 0, width: 50, height: 30, angle: 0, isDeleted: false, customKey: { keep: [1, 2] } },
    { id: 'b1', type: 'rectangle', x: 90, y: 0, width: 50, height: 30, angle: 0, isDeleted: false, groupIds: [], future: 'z' },
  ], appState: {}, files: {} });
  const m = openWhiteboard(enc(src), 'x');
  m.rotateSelection([m.elements[0]], 30 * D, { x: 25, y: 15 });
  const out = JSON.parse(new TextDecoder().decode(m.save()));
  assert.deepEqual(out.elements[0].customKey, { keep: [1, 2] });
  assert.deepEqual(out.elements[1], JSON.parse(src).elements[1], '안 건드린 요소는 완전히 같다');
});

// ---------------------------------------------------------------- 복사/붙여넣기
test('붙여넣기: 새 id, 새 그룹 id 를 발급하고 안 글, 연결선, 그룹은 복사본끼리 이어진다', () => {
  const m = blank();
  const [c, t] = makeSticky(0, 0, 'red', '메모');
  const other = makeShape('ellipse', 300, 0, 80, 80);
  m.addMany([c, t, other]);
  const con = makeConnector(c, other);
  m.add(con);
  m.group([c, other]);
  const orig = JSON.stringify(m.elements);
  const json = m.clipboardJson([c, other]);
  const parsed = parseClipboard(json);
  assert.ok(parsed);
  assert.equal(parsed.elements.length, 3, '도형 2개 + 안 글(연결선은 선택에 없으므로 빠짐)');
  const before = new Set(m.elements.map((e) => e.id));
  const made = m.pasteClipboard(parsed, 40, 40);
  assert.equal(made.length, 3);
  for (const e of made) assert.ok(!before.has(e.id), '모두 새 id');
  assert.equal(new Set(made.map((e) => e.id)).size, 3);
  const mc = made.find((e) => e.type === 'rectangle');
  const mt = made.find((e) => e.type === 'text');
  const mo = made.find((e) => e.type === 'ellipse');
  assert.equal(mt.containerId, mc.id, '안 글은 복사본 도형에');
  assert.deepEqual(mc.boundElements.map((b) => b.id).sort(), [mt.id].sort(), '원본 연결선 id 는 남지 않는다');
  assert.deepEqual([mc.x, mc.y, mo.x, mo.y], [40, 40, 340, 40]);
  assert.equal(mc.groupIds.length, 1);
  assert.equal(mc.groupIds[0], mo.groupIds[0], '같은 그룹은 같은 새 그룹 id');
  const oldG = c.groupIds[0];
  assert.notEqual(mc.groupIds[0], oldG, '그룹 id 도 새로');
  assert.equal(made.every((e) => e.locked === false && e.version === 1), true);
  // 원본 요소는 그대로
  assert.equal(JSON.stringify(m.elements.slice(0, 4)), orig);
  assert.equal(m.countAll(), 4 + 3);
  // 되돌리기는 붙인 것 전부
  m.undo();
  assert.equal(m.countAll(), 4);
  m.redo();
  assert.equal(m.countAll(), 7);
  const r = reopen(m);
  assert.equal(r.countAll(), 7);
});

test('붙여넣기: 선택 밖을 가리키던 연결은 끊고, 같은 글을 두 번 붙이면 id 가 또 다르다', () => {
  const m = blank();
  const a = makeShape('rect', 0, 0, 50, 50);
  const b = makeShape('rect', 200, 0, 50, 50);
  m.addMany([a, b]);
  const con = makeConnector(a, b);
  m.add(con);
  const parsed = parseClipboard(m.clipboardJson([con]));
  const one = m.pasteClipboard(parsed, 10, 10)[0];
  assert.equal(one.startBinding, null);
  assert.equal(one.endBinding, null);
  const two = m.pasteClipboard(parsed, 20, 20)[0];
  assert.notEqual(one.id, two.id);
  // reissue 는 입력을 바꾸지 않는다
  const src = [{ id: 'x1', type: 'rectangle', x: 1, y: 2, groupIds: ['g1'], boundElements: [{ id: 'zz', type: 'arrow' }], locked: true, isDeleted: false }];
  const snap = JSON.stringify(src);
  const out = reissue(src, 5, 5);
  assert.equal(JSON.stringify(src), snap);
  assert.notEqual(out[0].id, 'x1');
  assert.notEqual(out[0].groupIds[0], 'g1');
  assert.equal(out[0].boundElements, null);
  assert.equal(out[0].locked, false);
  assert.deepEqual([out[0].x, out[0].y], [6, 7]);
});

test('붙여넣기 글 검사: 형식, 크기(5MB), 삭제된 요소, 종류 없는 요소', () => {
  assert.equal(parseClipboard('hello'), null);
  assert.equal(parseClipboard('{"type":"nope","elements":[]}'), null);
  assert.equal(parseClipboard('{"type":"excalidraw/clipboard","elements":[]}'), null, '빈 요소');
  assert.equal(parseClipboard('{"type":"excalidraw/clipboard","elements":"x"}'), null);
  assert.equal(parseClipboard('x'.repeat(5 * 1024 * 1024 + 1)), null);
  assert.equal(parseClipboard(null), null);
  const ok = parseClipboard(JSON.stringify({ type: 'excalidraw/clipboard', elements: [{ id: 'a', type: 'rectangle' }, { id: 'b', type: 'rectangle', isDeleted: true }, { id: 3, type: 'rectangle' }, 'zz', { id: 'c' }] }));
  assert.deepEqual(ok.elements.map((e) => e.id), ['a']);
});

test('붙여넣기: 다른 쪽에도 붙이고, 그림 파일은 안전한 data 주소만 가져온다', () => {
  const m = blank();
  const img = { id: 'im1', type: 'image', x: 0, y: 0, width: 40, height: 40, fileId: 'f1', status: 'saved', isDeleted: false };
  const bad = { id: 'im2', type: 'image', x: 0, y: 0, width: 40, height: 40, fileId: 'f2', status: 'saved', isDeleted: false };
  const clip = JSON.stringify({ type: 'excalidraw/clipboard', elements: [img, bad], files: { f1: { mimeType: 'image/png', id: 'f1', dataURL: 'data:image/png;base64,AAAA' }, f2: { mimeType: 'image/svg+xml', id: 'f2', dataURL: 'data:image/svg+xml;base64,PHN2Zz4=' } } });
  m.addPage('둘째');
  assert.equal(m.cur, 1);
  const made = m.pasteClipboard(parseClipboard(clip), 0, 0);
  assert.equal(made.length, 2);
  assert.equal(m.pages[1].elements.length, 2, '지금 쪽(둘째)에 붙음');
  assert.equal(m.pages[0].elements.length, 0);
  assert.ok(m.files.f1, '안전한 그림 파일은 들어옴');
  assert.ok(!m.files.f2, 'svg 는 거절');
  assert.equal(made[0].id === 'im1', false);
  const out = JSON.parse(new TextDecoder().decode(m.save()));
  assert.equal(out.alldocPages[0].elements.length, 2);
});

// ---------------------------------------------------------------- 쪽 되돌리기
test('쪽 추가/삭제/이름 바꾸기를 되돌리고 다시 실행한다(요소 편집과 일어난 순서대로)', () => {
  const m = blank();
  m.add(makeShape('rect', 0, 0, 10, 10));
  assert.equal(m.pageCount, 1);
  m.addPage('둘째');
  m.add(makeShape('ellipse', 0, 0, 10, 10));
  assert.equal(m.pageCount, 2);
  assert.equal(m.canUndo, true);
  // 1) 둘째 쪽의 요소 추가 먼저 되돌려진다
  assert.equal(m.undoAny(), 'edit');
  assert.equal(m.pages[1].elements.length, 0);
  // 2) 그다음 쪽 추가가 되돌려진다
  assert.equal(m.undoAny(), 'page');
  assert.equal(m.pageCount, 1);
  assert.equal(m.cur, 0);
  // 3) 다시 실행: 쪽 -> 요소 순서
  assert.equal(m.redoAny(), 'page');
  assert.equal(m.pageCount, 2);
  assert.equal(m.pageNames()[1], '둘째');
  assert.equal(m.cur, 1);
  assert.equal(m.redoAny(), 'edit');
  assert.equal(m.pages[1].elements.length, 1);
  assert.equal(m.redoAny(), false);
});

test('쪽 삭제를 되돌리면 이름, 요소, 자리가 그대로 돌아온다', () => {
  const m = blank();
  m.add(makeShape('rect', 0, 0, 10, 10));
  m.addPage('가'); m.add(makeText(0, 0, '가쪽 글'));
  m.addPage('나'); m.add(makeText(0, 0, '나쪽 글'));
  m.setPage(1);
  const target = m.pages[1];
  const ids = target.elements.map((e) => e.id);
  assert.equal(m.removePage(1), true);
  assert.equal(m.pageCount, 2);
  assert.deepEqual(m.pageNames(), ['쪽 1', '나']);
  const kind = m.undoAny();
  assert.equal(kind, 'page');
  assert.equal(m.pageCount, 3);
  assert.deepEqual(m.pageNames(), ['쪽 1', '가', '나']);
  assert.equal(m.cur, 1);
  assert.deepEqual(m.pages[1].elements.map((e) => e.id), ids);
  assert.equal(m.pages[1], target, '같은 쪽 객체');
  // 다시 실행하면 또 지워진다
  assert.equal(m.redoAny(), 'page');
  assert.deepEqual(m.pageNames(), ['쪽 1', '나']);
  // 저장은 되돌린 상태를 반영
  m.undoAny();
  const out = JSON.parse(new TextDecoder().decode(m.save()));
  assert.equal(out.alldocPages.length, 2);
  assert.equal(out.alldocPages[0].name, '가');
});

test('쪽 이름 바꾸기 되돌리기, 첫 쪽 삭제 되돌리기, 새 편집은 다시 실행을 비운다', () => {
  const m = blank();
  m.addPage('둘');
  m.renamePage(1, '새 이름');
  assert.equal(m.pageNames()[1], '새 이름');
  assert.equal(m.undoAny(), 'page');
  assert.equal(m.pageNames()[1], '둘');
  assert.equal(m.redoAny(), 'page');
  assert.equal(m.pageNames()[1], '새 이름');
  m.undoAny();
  // 새 쪽 편집이 생기면 이전 쪽 다시 실행은 사라진다
  m.add(makeShape('rect', 0, 0, 10, 10));
  assert.equal(m.redoAny(), false);
  // 첫 쪽 삭제와 복구
  m.add(makeShape('rect', 0, 0, 10, 10));
  m.setPage(0);
  m.add(makeText(0, 0, '첫 쪽'));
  const first = m.pages[0];
  m.removePage(0);
  assert.notEqual(m.pages[0], first);
  m.undoAny();
  assert.equal(m.pages[0], first);
  const out = JSON.parse(new TextDecoder().decode(m.save()));
  assert.equal(out.elements.length, 1, '표준 elements 는 첫 쪽');
  assert.equal(out.elements[0].text, '첫 쪽');
});

test('쪽 되돌리기: 쪽이 가득 차면 삭제 복구를 거절하고 기록을 보존한다', () => {
  const m = blank();
  m.addPage('x');
  m.removePage(1);
  for (let i = 1; i < MAX_PAGES; i++) m.pages.push({ name: 'p' + i, elements: [], undoStack: [], redoStack: [], cleanLen: 0 });
  assert.equal(m.pageCount, MAX_PAGES);
  assert.equal(m.undoAny(), false);
  assert.ok(m.pageOps.length >= 1, '기록은 남는다');
});

// ---------------------------------------------------------------- 닫힌 선 안 글
test('닫힌 선(별, 삼각형, 육각형, 평행사변형)에 글을 넣으면 containerId 로 연결된다', () => {
  for (const kind of ['triangle', 'hexagon', 'star', 'parallelogram']) {
    const m = blank();
    const s = makeShape(kind, 100, 100, 160, 120);
    m.add(s);
    assert.equal(canBindText(s), true, kind);
    const tx = m.addBoundText(s, kind + ' 글');
    assert.ok(tx, kind);
    assert.equal(tx.containerId, s.id);
    assert.deepEqual(s.boundElements, [{ id: tx.id, type: 'text' }]);
    assert.equal(m.getText(s), kind + ' 글');
    assert.equal(m.canEditText(s), true);
    assert.equal(m.addBoundText(s, '또'), null, '이미 글이 있으면 만들지 않음');
    // 글은 도형 상자 가운데에 그려진다
    const lay = textLayout(m, tx);
    const b = boxOf(s);
    near(lay.x + lay.w / 2, b.x + b.w / 2, 0.5);
    near(lay.y + lay.h / 2, b.y + b.h / 2, 0.5);
    // 도형을 옮기면 글도 같이, 고르면 도형이 선택 단위
    assert.ok(m.moveSet(tx).includes(s));
    const tx0 = [tx.x, tx.y];
    m.move(s, 30, 10);
    assert.deepEqual([tx.x, tx.y], [tx0[0] + 30, tx0[1] + 10]);
    // 글 고치기
    assert.equal(m.setText(s, '바뀐 글'), true);
    assert.equal(m.getText(s), '바뀐 글');
    // 저장 왕복
    const r = reopen(m);
    const rs = r.elements.find((e) => e.id === s.id);
    assert.equal(r.getText(rs), '바뀐 글');
    assert.equal(r.boundText(rs).containerId, rs.id);
    // 지우면 글도
    m.remove(s);
    assert.equal(m.count(), 0);
    m.undo();
    assert.equal(m.count(), 2);
  }
});

test('닫힌 선 안 글: 복제와 붙여넣기에서 새 도형에 연결되고, 열린 선과 점이 모자란 선은 거절', () => {
  const m = blank();
  const s = makeShape('star', 0, 0, 100, 100);
  m.add(s);
  const tx = m.addBoundText(s, '별 글');
  const d = m.duplicate([s]);
  const ds = d.find((e) => e.type === 'line');
  const dt = d.find((e) => e.type === 'text');
  assert.equal(dt.containerId, ds.id);
  assert.notEqual(dt.containerId, s.id);
  assert.equal(m.getText(ds), '별 글');
  const open = makeLine(0, 0, 50, 50);
  m.add(open);
  assert.equal(canBindText(open), false);
  assert.equal(m.addBoundText(open, 'x'), null);
  const poly = { ...makeShape('triangle', 0, 0, 10, 10), points: [[0, 0], [5, 5]] };
  assert.equal(canBindText(poly), false, '점이 모자라면 닫힌 선이 아니다');
  assert.equal(tx.type, 'text');
});

test('크기 조절과 회전은 닫힌 선과 그 안 글을 함께 다룬다', () => {
  const m = blank();
  const s = makeShape('hexagon', 0, 0, 120, 80);
  m.add(s);
  const tx = m.addBoundText(s, '육각');
  const fr = m.selectionFrame([s]);
  assert.deepEqual(fr.box, { x: 0, y: 0, w: 120, h: 80 });
  m.resizeSelection([s], fr.box, { x: 0, y: 0, w: 240, h: 160 });
  const nb = boxOf(s);
  near(nb.w, 240); near(nb.h, 160);
  const lay = textLayout(m, tx);
  near(lay.x + lay.w / 2, 120, 1);
  m.rotateSelection([s], 90 * D, { x: 120, y: 80 });
  near(tx.angle, s.angle, 1e-9);
});
