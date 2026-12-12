// 28단계 화이트보드: 도형 8종, 연결선, 스티커, 템플릿 7종, 여러 쪽, 여러 요소 편집(맞춤/분포/순서/그룹/잠금/복제), 저장 왕복과 되돌리기/다시 실행
import test from 'node:test';
import assert from 'node:assert/strict';
import { openWhiteboard } from '../src/whiteboard/wbmodel.js';
import { layoutScene, buildWhiteboardSvg } from '../src/whiteboard/wbsvg.js';
import { SHAPE_KINDS, STICKY_COLORS, TEMPLATES, makeShape, makeLine, makeText, makeSticky, makeConnector, alignDeltas, distributeDeltas, buildTemplate } from '../src/whiteboard/wbtools.js';
import { sample } from './helpers.js';

const enc = (s) => new TextEncoder().encode(s);
const parse = (b) => JSON.parse(new TextDecoder().decode(b));
const blank = () => openWhiteboard(enc('{"type":"excalidraw","version":2,"source":"x","elements":[],"appState":{"viewBackgroundColor":"#ffffff"},"files":{}}'), 'x');
const reopen = (m) => openWhiteboard(m.save(), 'x');
function fakeDoc() {
  const mk = (tag) => ({ tag, attrs: {}, children: [], textContent: '', setAttribute(k, v) { this.attrs[k] = String(v); }, appendChild(c) { this.children.push(c); return c; }, append(...cs) { for (const c of cs) this.children.push(c); } });
  return { createElementNS: (ns, tag) => mk(tag), createElement: mk };
}
const render = (m, opts = {}) => buildWhiteboardSvg(m, layoutScene(m), { doc: fakeDoc(), zoom: 1, ...opts });
const count = (svg, kind) => { let n = 0; const w = (e) => { if (e.attrs && e.attrs['data-kind'] === kind) n++; e.children.forEach(w); }; w(svg); return n; };

test('도형 8종: 모두 만들어 저장하고 다시 열어도 같고, 그려진다', () => {
  assert.equal(SHAPE_KINDS.length, 8);
  const m = blank();
  const made = SHAPE_KINDS.map((k, i) => makeShape(k.id, i * 200, 0, 160, 100, { fill: '#d0ebff' }));
  m.addMany(made);
  assert.equal(m.count(), 8);
  const types = made.map((e) => e.type);
  assert.deepEqual(types.slice(0, 4), ['rectangle', 'rectangle', 'ellipse', 'diamond']);
  assert.ok(made.slice(4).every((e) => e.type === 'line' && e.polygon === true && e.points.length >= 4), '나머지는 닫힌 선');
  assert.equal(made[1].roundness.type, 3);
  const r = reopen(m);
  assert.equal(r.count(), 8);
  assert.deepEqual(r.elements.map((e) => e.id), made.map((e) => e.id));
  const svg = render(r);
  assert.equal(count(svg, 'el'), 8);
  assert.throws(() => makeShape('nope', 0, 0, 10, 10));
});

test('스티커 메모 8색, 글 넣기, 연결선(양쪽 binding), 글상자', () => {
  assert.equal(STICKY_COLORS.length, 8);
  assert.equal(new Set(STICKY_COLORS.map((c) => c.fill)).size, 8);
  const m = blank();
  const [rect, txt] = makeSticky(10, 10, 'purple', '안녕');
  m.addMany([rect, txt]);
  assert.equal(rect.backgroundColor, STICKY_COLORS.find((c) => c.id === 'purple').fill);
  assert.equal(m.boundText(rect), txt);
  assert.equal(m.getText(rect), '안녕');
  const a = makeShape('rect', 0, 200, 100, 60);
  const b = makeShape('ellipse', 300, 200, 100, 60);
  m.addMany([a, b]);
  m.batch(() => { m._touch(a); m._touch(b); m.add(makeConnector(a, b)); });
  const arrow = m.elements.find((e) => e.type === 'arrow');
  assert.equal(arrow.startBinding.elementId, a.id);
  assert.equal(arrow.endBinding.elementId, b.id);
  assert.equal(arrow.endArrowhead, 'arrow');
  // 도형을 옮기면 연결선 끝이 따라온다
  const endBefore = arrow.x + arrow.points[1][0];
  m.move(b, 50, 20);
  assert.equal(arrow.x + arrow.points[1][0], endBefore + 50);
  m.addMany([makeText(5, 5, '글상자')]);
  const r = reopen(m);
  assert.equal(r.elements.filter((e) => e.type === 'text').length, 2);
  assert.ok(r.elements.find((e) => e.type === 'arrow').startBinding);
});

test('템플릿 7종: 모두 만들어지고 id 가 겹치지 않으며 저장 왕복, 도형 안 글 연결이 맞다', () => {
  assert.equal(TEMPLATES.length, 7);
  assert.deepEqual(TEMPLATES.map((k) => k.id), ['kanban', 'swot', 'kpt', 'flow', 'matrix', 'roadmap', 'minutes']);
  for (const k of TEMPLATES) {
    const m = blank();
    const els = buildTemplate(k.id, 10, 20);
    assert.ok(els.length >= 4, k.id);
    assert.equal(new Set(els.map((e) => e.id)).size, els.length, k.id + ' id 중복');
    m.addMany(els);
    const ids = new Set(els.map((e) => e.id));
    for (const e of els) {
      if (e.containerId) assert.ok(ids.has(e.containerId), k.id + ' 글의 도형이 있다');
      for (const bd of e.boundElements || []) assert.ok(ids.has(bd.id), k.id + ' 묶음 대상이 있다');
      for (const sb of [e.startBinding, e.endBinding]) if (sb) assert.ok(ids.has(sb.elementId));
    }
    const r = reopen(m);
    assert.equal(r.count(), els.length);
    assert.ok(count(render(r), 'el') >= els.length - els.filter((e) => e.containerId).length * 0, k.id);
    // 글은 모두 한국어 템플릿 문구를 가진다(비어 있지 않음)
    assert.ok(els.filter((e) => e.type === 'text').every((e) => e.text.trim().length > 0));
  }
  assert.throws(() => buildTemplate('nope'));
});

test('맞춤/분포 계산', () => {
  const boxes = [{ x: 0, y: 0, w: 10, h: 10 }, { x: 50, y: 30, w: 20, h: 10 }, { x: 200, y: 5, w: 10, h: 40 }];
  assert.deepEqual(alignDeltas(boxes, 'left').map((d) => d[0]), [0, -50, -200]);
  assert.deepEqual(alignDeltas(boxes, 'right').map((d) => d[0]), [200, 140, 0]);
  assert.deepEqual(alignDeltas(boxes, 'top').map((d) => d[1]), [0, -30, -5]);
  assert.deepEqual(alignDeltas(boxes, 'centerH').map((d) => d[0]), [100, 45, -100]);
  const d = distributeDeltas(boxes, 'h');
  assert.deepEqual(d[0], [0, 0]);
  assert.deepEqual(d[2], [0, 0]);
  // 총 폭 210, 사용 40, 간격 85 -> 가운데는 x=10+85=95
  assert.equal(d[1][0], 95 - 50);
  assert.deepEqual(distributeDeltas(boxes.slice(0, 2), 'h'), [[0, 0], [0, 0]]);
});

test('여러 쪽: 첫 쪽은 표준 elements, 둘째 쪽부터는 확장 키, 한 쪽만이면 확장 키가 없다, 원본 보존', () => {
  const src = sample('whiteboard/basic_shapes.excalidraw').bytes;
  const orig = parse(src);
  const m = openWhiteboard(src, 'x');
  assert.equal(m.pageCount, 1);
  assert.equal(m.dirty, false);
  const same = parse(m.save());
  assert.deepEqual(same, orig, '건드리지 않으면 JSON 이 그대로');
  assert.equal('alldocPages' in same, false);
  m.addPage('둘째');
  assert.equal(m.cur, 1);
  assert.equal(m.dirty, true);
  m.addMany([makeShape('star', 0, 0, 80, 80)]);
  m.setPage(0);
  assert.equal(m.count(), orig.elements.filter((e) => !e.isDeleted).length, '쪽마다 요소가 따로');
  const out = parse(m.save());
  assert.deepEqual(out.elements, orig.elements, '첫 쪽 요소는 그대로');
  assert.equal(out.alldocPages.length, 1);
  assert.equal(out.alldocPages[0].name, '둘째');
  assert.equal(out.alldocPages[0].elements.length, 1);
  assert.equal(out.type, 'excalidraw');
  const r = openWhiteboard(m.save(), 'x');
  assert.equal(r.pageCount, 2);
  assert.deepEqual(r.pageNames(), ['쪽 1', '둘째']);
  r.setPage(1);
  assert.equal(r.count(), 1);
  assert.equal(r.dirty, false);
  // 쪽마다 되돌리기가 따로
  r.addMany([makeLine(0, 0, 10, 10)]);
  assert.equal(r.canUndo, true);
  r.setPage(0);
  assert.equal(r.canUndo, false);
  r.setPage(1);
  assert.equal(r.undo(), true);
  assert.equal(r.count(), 1);
  // 쪽 지우기: 하나뿐이면 거절, 지우면 확장 키가 없어진다
  assert.equal(r.removePage(1), true);
  assert.equal(r.pageCount, 1);
  assert.equal(r.removePage(0), false);
  const back = parse(r.save());
  assert.equal('alldocPages' in back, false);
  assert.deepEqual(back.elements, orig.elements);
});

test('쪽 이름은 안전하게 다듬고, 쪽 수 한도가 있다', () => {
  const m = blank();
  m.addPage('<b>x</b>\u0001y');
  assert.equal(m.pageNames()[1], 'bx/by');
  for (let i = 0; i < 40; i++) { try { m.addPage(); } catch (e) { assert.ok(e.userMessage); break; } }
  assert.ok(m.pageCount <= 30);
});

test('여러 요소 이동/삭제/스타일을 한 번에 되돌리고 다시 실행한다', () => {
  const m = blank();
  const a = makeShape('rect', 0, 0, 50, 50);
  const b = makeShape('ellipse', 100, 0, 50, 50);
  const c = makeShape('diamond', 200, 0, 50, 50);
  m.addMany([a, b, c]);
  const depth = m.undoStack.length;
  assert.equal(m.moveMany([a, b], 10, 20), true);
  assert.equal(m.undoStack.length, depth + 1, '한 번의 이동은 한 단계');
  assert.deepEqual([a.x, a.y, b.x, b.y, c.x], [10, 20, 110, 20, 200]);
  assert.equal(m.setStyle([a, b, c], { strokeColor: '#e03131', backgroundColor: '#ffc9c9', strokeWidth: 4, strokeStyle: 'dashed', opacity: 50 }), true);
  assert.equal(m.setStyle([a], { strokeColor: '#e03131' }), false, '같은 값은 변경 없음');
  assert.equal(a.strokeStyle, 'dashed');
  assert.throws(() => m.setStyle([a], { strokeColor: 'red' }));
  assert.throws(() => m.setStyle([a], { strokeColor: 'url(javascript:1)' }));
  assert.throws(() => m.setStyle([a], { strokeStyle: 'wavy' }));
  assert.equal(m.removeMany([b, c]), true);
  assert.equal(m.count(), 1);
  assert.equal(m.undo(), true);
  assert.equal(m.count(), 3);
  // 되돌리면 요소 객체가 새로 들어오므로 id 로 다시 찾는다
  assert.equal(m.undo(), true);
  assert.equal(m.byId(a.id).strokeStyle, 'solid');
  assert.equal(m.undo(), true);
  assert.deepEqual([m.byId(a.id).x, m.byId(a.id).y], [0, 0]);
  assert.equal(m.redo(), true);
  assert.deepEqual([m.byId(a.id).x, m.byId(a.id).y], [10, 20]);
  assert.equal(m.redo(), true);
  assert.equal(m.byId(a.id).strokeStyle, 'dashed');
  assert.equal(m.redo(), true);
  assert.equal(m.count(), 1);
  assert.equal(m.redo(), false);
  // 새 변경은 다시 실행 기록을 비운다
  m.undo();
  m.moveMany([m.byId(a.id)], 1, 1);
  assert.equal(m.canRedo, false);
});

test('다시 실행: 요소 추가와 순서 바꾸기도 되돌렸다 다시 한다', () => {
  const m = blank();
  const a = makeShape('rect', 0, 0, 10, 10);
  const b = makeShape('rect', 20, 0, 10, 10);
  m.addMany([a, b]);
  m.add(makeLine(0, 0, 5, 5));
  assert.equal(m.elements.length, 3);
  m.undo();
  assert.equal(m.elements.length, 2);
  m.redo();
  assert.equal(m.elements.length, 3);
  assert.equal(m.reorder([a], 'front'), true);
  assert.equal(m.elements.indexOf(a), 2);
  m.undo();
  assert.equal(m.elements.indexOf(a), 0);
  m.redo();
  assert.equal(m.elements.indexOf(a), 2);
});

test('순서: 맨 앞/맨 뒤/한 단계', () => {
  const m = blank();
  const [a, b, c, d] = [0, 1, 2, 3].map((i) => makeShape('rect', i * 20, 0, 10, 10));
  m.addMany([a, b, c, d]);
  assert.equal(m.reorder([b], 'front'), true);
  assert.deepEqual(m.elements.map((e) => e.id), [a, c, d, b].map((e) => e.id));
  assert.equal(m.reorder([b], 'front'), false, '이미 맨 앞');
  assert.equal(m.reorder([b], 'back'), true);
  assert.equal(m.elements[0], b);
  assert.equal(m.reorder([b], 'forward'), true);
  assert.equal(m.elements[1], b);
  assert.equal(m.reorder([b], 'backward'), true);
  assert.equal(m.elements[0], b);
  assert.equal(m.reorder([b], 'backward'), false);
  const r = reopen(m);
  assert.equal(r.elements[0].id, b.id, '순서는 저장된다');
});

test('그룹/그룹 풀기/잠금/복제', () => {
  const m = blank();
  const a = makeShape('rect', 0, 0, 40, 40);
  const b = makeShape('ellipse', 100, 0, 40, 40);
  const c = makeShape('diamond', 300, 0, 40, 40);
  m.addMany([a, b, c]);
  assert.equal(m.group([a]), false, '하나만으로는 그룹이 안 된다');
  const gid = m.group([a, b]);
  assert.ok(gid);
  assert.equal(a.groupIds.at(-1), gid);
  assert.equal(m.hasGroup([a]), true);
  m.moveMany([a], 5, 5); // 그룹 전체가 함께
  assert.deepEqual([a.x, b.x, c.x], [5, 105, 300]);
  const dup = m.duplicate([a]);
  assert.equal(dup.length, 2, '그룹째 복제');
  assert.notEqual(dup[0].groupIds.at(-1), gid, '복제본은 새 그룹');
  assert.equal(dup[0].groupIds.at(-1), dup[1].groupIds.at(-1));
  assert.ok(dup.every((e) => e.locked === false && e.version === 1));
  assert.equal(m.ungroup([a]), true);
  assert.deepEqual(a.groupIds, []);
  assert.equal(m.ungroup([a]), false);
  // 잠금
  assert.equal(m.setLocked([c], true), true);
  assert.equal(m.setLocked([c], true), false);
  assert.equal(m.moveMany([c], 10, 10), false);
  assert.equal(c.x, 300);
  assert.equal(m.removeMany([c]), false);
  assert.equal(m.setStyle([c], { strokeColor: '#e03131' }), false);
  assert.equal(m.setText(c, 'x'), false);
  assert.equal(m.reorder([c], 'back'), false);
  assert.equal(m.setLocked([c], false), true);
  assert.equal(m.moveMany([c], 10, 10), true);
  const r = reopen(m);
  assert.equal(r.count(), 5);
});

test('도형에 글 넣기(addBoundText), 복제 때 글과 묶음 연결이 새 요소끼리 이어진다', () => {
  const m = blank();
  const a = makeShape('rect', 0, 0, 100, 60);
  m.add(a);
  const tx = m.addBoundText(a, '안에 글');
  assert.ok(tx);
  assert.equal(m.getText(a), '안에 글');
  assert.equal(m.addBoundText(a, 'again'), null, '이미 글이 있으면 만들지 않는다');
  assert.equal(m.addBoundText(makeLine(0, 0, 10, 10), 'x'), null, '열린 선에는 못 넣는다(29단계부터 닫힌 선은 넣을 수 있다)');
  const d = m.duplicate([a]);
  assert.equal(d.length, 2);
  const [ca, ct] = d[0].type === 'text' ? [d[1], d[0]] : d;
  assert.equal(ct.containerId, ca.id);
  assert.equal(ca.boundElements[0].id, ct.id);
  assert.notEqual(ct.containerId, a.id);
  m.undo();
  assert.equal(m.count(), 2);
  m.removeMany([a]);
  assert.equal(m.count(), 0, '도형을 지우면 안의 글도 지워진다');
  const r = reopen(m);
  assert.equal(r.elements.length, 2, '지운 요소도 저장에 남는다(isDeleted)');
});

test('펜/형광펜 선: 점 수 한도, 색 검증, 형광펜은 반투명', () => {
  const m = blank();
  const pts = Array.from({ length: 5000 }, (_, i) => [i, Math.sin(i / 10) * 20]);
  const s = m.addStroke(pts, { color: '#ffd43b', width: 14, opacity: 40 });
  assert.ok(s.points.length <= 3000);
  assert.equal(s.opacity, 40);
  assert.equal(s.strokeWidth, 14);
  assert.equal(m.addStroke([[0, 0]], { color: 'javascript:1' }).strokeColor, '#1e1e1e');
  assert.equal(m.addStroke([], {}), null);
});

test('손상/악의 입력: alldocPages 가 이상해도 열리고, 쪽 이름의 태그는 글자로만 남는다', () => {
  const evil = { type: 'excalidraw', version: 2, elements: [], alldocFirstPage: '<img src=x onerror=alert(1)>', alldocPages: [null, 5, { name: '<script>', elements: 'x' }, { name: 'ok', elements: [] }] };
  const m = openWhiteboard(enc(JSON.stringify(evil)), 'x');
  assert.equal(m.pageCount, 2);
  assert.ok(!/[<>]/.test(m.pageNames().join('')));
  const out = parse(m.save());
  assert.equal(out.alldocPages.length, 1);
});

test('선택 표시: 여러 개를 고르면 각각 점선 상자, 선택 상자 끌기 표시(marquee)', () => {
  const m = blank();
  const a = makeShape('rect', 0, 0, 40, 40);
  const b = makeShape('rect', 100, 0, 40, 40);
  m.addMany([a, b]);
  assert.equal(count(render(m, { selectedSet: new Set([0, 1]) }), 'selection'), 2);
  assert.equal(count(render(m, { selectedIdx: 1 }), 'selection'), 1);
  assert.equal(count(render(m, { selectedSet: new Set() }), 'selection'), 0);
  assert.equal(count(render(m, { marquee: { x: 0, y: 0, w: 5, h: 5 } }), 'marquee'), 1);
});

test('닫힌 선(별, 육각형 등)은 채워서 그리고 눌러서 고를 수 있다', () => {
  const m = blank();
  m.addMany([makeShape('star', 0, 0, 100, 100, { fill: '#ffec99' })]);
  const svg = render(m);
  let closed = 0;
  const w = (e) => { if (e.tag === 'path' && /Z$/.test(e.attrs.d || '') && e.attrs.fill === '#ffec99') closed++; e.children.forEach(w); };
  w(svg);
  assert.equal(closed, 1);
});
