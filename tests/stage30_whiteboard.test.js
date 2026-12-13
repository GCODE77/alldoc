// 30단계 화이트보드: 크기를 바꾼 도형에 붙은 화살표 끝이 따라온다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openWhiteboard } from '../src/whiteboard/wbmodel.js';
import { makeShape, makeConnector } from '../src/whiteboard/wbtools.js';

const enc = (s) => new TextEncoder().encode(s);
const blank = () => openWhiteboard(enc('{"type":"excalidraw","version":2,"source":"x","elements":[],"appState":{"viewBackgroundColor":"#ffffff"},"files":{}}'), 'x');
const ends = (a) => [[a.x + a.points[0][0], a.y + a.points[0][1]], [a.x + a.points.at(-1)[0], a.y + a.points.at(-1)[1]]];

test('크기 조절: 붙은 화살표의 그 끝만 같은 비율로 옮겨진다', () => {
  const m = blank();
  const a = makeShape('rect', 0, 0, 100, 100);
  const b = makeShape('rect', 300, 0, 100, 100);
  m.add(a);
  m.add(b);
  const con = makeConnector(a, b);
  m.add(con);
  const arrow = m.live().find((e) => e.id === con.id);
  const [s0, e0] = ends(arrow);
  const sa = m.live().find((e) => e.id === a.id);
  assert.ok(m.resizeSelection([sa], { x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 200, h: 200 }));
  const after = m.live().find((e) => e.id === con.id);
  const [s1, e1] = ends(after);
  assert.ok(Math.abs(s1[0] - s0[0] * 2) < 0.02 && Math.abs(s1[1] - s0[1] * 2) < 0.02, '시작 끝이 비율대로');
  assert.ok(Math.abs(e1[0] - e0[0]) < 0.02 && Math.abs(e1[1] - e0[1]) < 0.02, '다른 끝은 그대로');
  assert.ok(after.width >= 0 && after.height >= 0);
  // 되돌리기로 원래 자리
  m.undo();
  const [s2] = ends(m.live().find((e) => e.id === con.id));
  assert.ok(Math.abs(s2[0] - s0[0]) < 0.02 && Math.abs(s2[1] - s0[1]) < 0.02);
});

test('크기 조절: 화살표와 두 도형을 함께 고르면 화살표는 한 번만 바뀐다', () => {
  const m = blank();
  const a = makeShape('rect', 0, 0, 100, 100);
  const b = makeShape('rect', 300, 0, 100, 100);
  m.add(a);
  m.add(b);
  const con = makeConnector(a, b);
  m.add(con);
  const all = m.live();
  assert.ok(m.resizeSelection(all, { x: 0, y: 0, w: 400, h: 100 }, { x: 0, y: 0, w: 800, h: 200 }));
  const arr = m.live().find((e) => e.id === con.id);
  const [s, e] = ends(arr);
  assert.ok(s[0] > 150 && e[0] > 550, '화살표도 전체 비율로 커진다: ' + s[0] + ',' + e[0]);
});
