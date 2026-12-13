import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openWhiteboard, MAX_UNDO } from '../src/whiteboard/wbmodel.js';
import { layoutScene, buildWhiteboardSvg } from '../src/whiteboard/wbsvg.js';
import { safeImageData } from '../src/common/svgsafe.js';
import { validateFile, extOf } from '../src/common/detect.js';
import { makeEditedName } from '../src/common/fileio.js';
import { sample } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXPECT = JSON.parse(fs.readFileSync(path.join(ROOT, 'samples/whiteboard/expected.json'), 'utf8'));
const NAMES = Object.keys(EXPECT);
const load = (n) => sample('whiteboard/' + n).bytes;
const enc = (s) => new TextEncoder().encode(s);
const parse = (b) => JSON.parse(new TextDecoder().decode(b));
const byId = (m, id) => m.byId(id);
const eq = (a, b) => assert.deepEqual(a, b);

function fakeDoc() {
  const mk = (tag) => ({
    tag, attrs: {}, children: [], textContent: '',
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.children.push(c); return c; },
    append(...cs) { for (const c of cs) this.children.push(c); },
  });
  return { createElementNS: (ns, tag) => mk(tag), createElement: mk };
}
function walk(e, fn) {
  fn(e);
  for (const c of e.children) walk(c, fn);
}
const render = (m, opts = {}) => {
  const lay = layoutScene(m);
  return { lay, svg: buildWhiteboardSvg(m, lay, { doc: fakeDoc(), zoom: 1, ...opts }) };
};

// ---------- 샘플 ----------
for (const name of NAMES) {
  test('화이트보드 샘플 ' + name + ': 형식 판별, 요소 수(지운 요소 제외), 종류별 수가 expected.json 과 일치', () => {
    const f = sample('whiteboard/' + name);
    const v = validateFile(f);
    assert.equal(v.ok, true, v.message);
    assert.equal(v.format, 'excalidraw');
    const m = openWhiteboard(f.bytes, name);
    const e = EXPECT[name];
    assert.equal(m.count(), e.elements);
    assert.equal(m.elements.length - m.count(), e.deleted);
    eq(m.countByType(), e.types);
  });

  test('화이트보드 샘플 ' + name + ': 수정 없이 저장하면 JSON 내용이 원본과 같고(최상위 필드 포함), 요소마다 같다', () => {
    const b = load(name);
    const m = openWhiteboard(b, name);
    const out = m.save();
    eq(parse(out), parse(b));
    assert.equal(new TextDecoder().decode(out), new TextDecoder().decode(b), '들여쓰기까지 같음');
    assert.equal(m.dirty, false);
  });

  test('화이트보드 샘플 ' + name + ': SVG 가 허용 요소만 쓰고 살아 있는 요소마다 하나씩 그려진다', () => {
    const m = openWhiteboard(load(name), name);
    const { svg } = render(m);
    let els = 0;
    walk(svg, (e) => {
      assert.ok(['svg', 'g', 'rect', 'ellipse', 'polygon', 'path', 'circle', 'text', 'tspan', 'image'].includes(e.tag), '허용 밖 요소 ' + e.tag);
      if (e.tag === 'g' && e.attrs['data-kind'] === 'el') els++;
    });
    assert.equal(els, EXPECT[name].elements);
  });
}

test('.excalidraw.json 이름: 확장자 판별과 저장 이름', () => {
  assert.equal(extOf('a.excalidraw.json'), 'excalidraw');
  assert.equal(extOf('a.json'), 'json');
  assert.equal(validateFile({ name: 'a.json', size: 2, bytes: enc('{}') }).format, 'json'); // 34A단계부터 일반 .json 은 텍스트 편집기로 연다
  const when = new Date(2026, 0, 2, 3, 4);
  assert.equal(makeEditedName('보드.excalidraw.json', when), '보드_edited_20260102_0304.excalidraw.json');
  assert.equal(makeEditedName('보드.excalidraw', when), '보드_edited_20260102_0304.excalidraw');
  const f = sample('whiteboard/freedraw.excalidraw.json');
  assert.equal(validateFile(f).format, 'excalidraw');
  assert.equal(validateFile({ name: 'x.excalidraw', size: 4, bytes: enc('abcd') }).ok, false, 'JSON 이 아닌 글');
  assert.equal(validateFile({ name: 'x.excalidraw', size: 4, bytes: new Uint8Array([0, 1, 2, 3]) }).ok, false, '바이너리');
});

// ---------- 거절 ----------
test('열기 거절: JSON 아님, 배열·숫자, type 다름, elements 없음, 비 UTF-8, 너무 큼, 요소 너무 많음', () => {
  const bad = (b) => assert.throws(() => openWhiteboard(b, 'x'), (e) => !!e.userMessage);
  bad(enc('{not json'));
  bad(enc('[]'));
  bad(enc('42'));
  bad(enc('null'));
  bad(enc('{"type":"other","elements":[]}'));
  bad(enc('{"type":"excalidraw"}'));
  bad(enc('{"type":"excalidraw","elements":{}}'));
  bad(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]));
  bad(new Uint8Array(17 * 1024 * 1024));
  bad(enc('{"type":"excalidraw","elements":[' + Array(20001).fill('{}').join(',') + ']}'));
  assert.equal(openWhiteboard(enc('{"type":"excalidraw","elements":[]}'), 'x').count(), 0);
});

test('BOM 과 CRLF 들여쓰기는 저장 때 유지', () => {
  const src = '﻿{\r\n  "type": "excalidraw",\r\n  "elements": []\r\n}';
  const m = openWhiteboard(enc(src), 'x');
  assert.equal(new TextDecoder('utf-8', { ignoreBOM: true }).decode(m.save()), src);
});

// ---------- 글 고치기 ----------
test('글 고치기: 떠 있는 글, 도형 안 글, 화살표 글 -> 저장 -> 다시 열기 일치, 고치지 않은 요소는 원본과 깊은 비교 동일', () => {
  const b = load('bound_arrows.excalidraw');
  const orig = parse(b);
  const m = openWhiteboard(b, 'x');
  assert.equal(m.canEditText(byId(m, 'boxA')), true);
  assert.equal(m.canEditText(byId(m, 'gr1')), false, '글 없는 도형');
  assert.equal(m.getText(byId(m, 'boxA')), '시작 단계');
  assert.equal(m.setText(byId(m, 'boxA'), '새 시작\n(두 줄)'), true);
  assert.equal(m.setText(byId(m, 'free'), 'free text'), true);
  assert.equal(m.setText(byId(m, 'arr1'), '화살표 글'), true);
  assert.equal(m.setText(byId(m, 'free'), 'free text'), false, '같은 글은 변경 없음');
  assert.equal(m.dirty, true);
  const out = openWhiteboard(m.save(), 'x');
  assert.equal(m.dirty, false);
  assert.equal(out.getText(byId(out, 'boxA')), '새 시작\n(두 줄)');
  const t = byId(out, 'txtA');
  assert.equal(t.originalText, '새 시작\n(두 줄)');
  assert.ok(t.height > 25 && t.width > 0);
  assert.equal(out.getText(byId(out, 'arr1')), '화살표 글');
  assert.equal(out.getText(byId(out, 'free')), 'free text');
  const changed = new Set(['txtA', 'free', 'txtArr']);
  const o = out.data;
  eq(Object.keys(o).sort(), Object.keys(orig).sort());
  eq(o.custom, orig.custom);
  eq(o.appState, orig.appState);
  orig.elements.forEach((e, i) => {
    if (changed.has(e.id)) {
      assert.ok(o.elements[i].version === e.version + 1, e.id + ' version 증가');
      assert.notEqual(o.elements[i].versionNonce, e.versionNonce);
      assert.ok(o.elements[i].updated > e.updated);
      const { version, versionNonce, updated, text, originalText, width, height, ...rest } = o.elements[i];
      const { version: v2, versionNonce: n2, updated: u2, text: t2, originalText: ot2, width: w2, height: h2, ...rest2 } = e;
      eq(rest, rest2);
    } else eq(o.elements[i], e);
  });
});

// ---------- 이동 ----------
test('이동: 도형을 움직이면 안 글이 같이 움직이고, 묶인 화살표는 끝점만 따라가며 binding 은 그대로, 나머지는 원본과 동일', () => {
  const b = load('bound_arrows.excalidraw');
  const orig = parse(b);
  const m = openWhiteboard(b, 'x');
  assert.equal(m.move(byId(m, 'boxB'), 30, 50), true);
  const out = openWhiteboard(m.save(), 'x');
  const B = byId(out, 'boxB');
  assert.equal(B.x, 430);
  assert.equal(B.y, 120);
  assert.equal(byId(out, 'txtB').x, 460);
  assert.equal(byId(out, 'txtB').y, 150);
  const a = byId(out, 'arr1');
  eq(a.points, [[0, 0], [190, 50]]);
  assert.equal(a.x, 240);
  assert.equal(a.y, 120);
  eq(a.startBinding, { elementId: 'boxA', focus: 0, gap: 1 });
  eq(a.endBinding, { elementId: 'boxB', focus: 0, gap: 1 });
  assert.equal(a.width, 190);
  assert.equal(a.height, 50);
  for (const e of orig.elements) if (!['boxB', 'txtB', 'arr1'].includes(e.id)) eq(byId(out, e.id) && out.data.elements[orig.elements.indexOf(e)], e);
  // 글을 직접 끌면 도형이 움직인다
  const m2 = openWhiteboard(b, 'x');
  m2.move(byId(m2, 'txtA'), 10, 0);
  assert.equal(byId(m2, 'boxA').x, 70);
  // 시작점이 묶인 화살표: 시작 쪽만 따라간다(끝점 장면 좌표는 그대로)
  m2.move(byId(m2, 'boxA'), 0, 20);
  const a2 = byId(m2, 'arr1');
  assert.equal(a2.y, 140);
  eq(a2.points, [[0, 0], [150, -20]]);
});

test('이동: 같은 그룹은 함께 움직이고 되돌리기로 원본과 같아진다', () => {
  const b = load('bound_arrows.excalidraw');
  const m = openWhiteboard(b, 'x');
  m.move(byId(m, 'gr1'), 5, 7);
  assert.equal(byId(m, 'gr2').x, 545);
  assert.equal(byId(m, 'gr2').y, 287);
  assert.equal(m.undo(), true);
  eq(m.data, parse(b));
  assert.equal(m.dirty, false);
});

// ---------- 펜 ----------
test('펜: 손그림 추가 -> 저장 -> 다시 열기 일치, 기존 요소 변화 없음', () => {
  const b = load('basic_shapes.excalidraw');
  const orig = parse(b);
  const m = openWhiteboard(b, 'x');
  const pts = Array.from({ length: 30 }, (_, i) => [100 + i * 4, 400 + Math.sin(i) * 10]);
  const el = m.addStroke([...pts, pts[pts.length - 1], [NaN, 1]]);
  assert.equal(el.type, 'freedraw');
  eq(el.points[0], [0, 0]);
  assert.equal(el.x, 100);
  assert.equal(m.count(), 7 + 1);
  assert.equal(m.addStroke([]), null);
  const out = openWhiteboard(m.save(), 'x');
  assert.equal(out.count(), 8);
  assert.equal(out.countByType().freedraw, 1);
  const f = out.elements[out.elements.length - 1];
  eq(f, el);
  assert.equal(f.isDeleted, false);
  assert.ok(typeof f.id === 'string' && f.id.length >= 20);
  eq(out.data.elements.slice(0, orig.elements.length), orig.elements);
  // 점 하나(탭)도 보이는 선이 된다
  const one = m.addStroke([[5, 5]]);
  assert.equal(one.points.length, 2);
  // 너무 많은 점은 줄인다
  const many = m.addStroke(Array.from({ length: 10000 }, (_, i) => [i * 2, 0]));
  assert.ok(many.points.length <= 3000);
  assert.equal(many.points[many.points.length - 1][0], 9999 * 2 - many.x);
});

// ---------- 삭제 ----------
test('삭제: isDeleted 로 표시만 하고(배열 유지), 안 글도 함께 지우며, 묶인 화살표의 binding 을 비운다. 저장 후 다시 열면 요소 수가 줄어 있다', () => {
  const b = load('bound_arrows.excalidraw');
  const m = openWhiteboard(b, 'x');
  const n = m.elements.length;
  const before = m.count();
  assert.equal(m.remove(byId(m, 'boxB')), true);
  assert.equal(m.elements.length, n);
  assert.equal(m.count(), before - 2);
  assert.equal(byId(m, 'boxB').isDeleted, true);
  assert.equal(byId(m, 'txtB').isDeleted, true);
  assert.equal(byId(m, 'arr1').endBinding, null);
  assert.equal(byId(m, 'arr1').startBinding.elementId, 'boxA');
  assert.equal(m.remove(byId(m, 'boxB')), false, '이미 지운 요소');
  const out = openWhiteboard(m.save(), 'x');
  assert.equal(out.count(), before - 2);
  assert.equal(out.elements.length, n);
  assert.equal(out.countByType().ellipse, 1, '지운 타원 하나는 빼고 gr2 만 남음');
  // 되돌리기
  m.undo();
  assert.equal(m.count(), before);
  eq(m.data, parse(b));
});

test('지운 요소와 모르는 요소는 편집해도 저장 때 그대로 나간다', () => {
  for (const n of ['basic_shapes.excalidraw', 'unknown_elements.excalidraw']) {
    const b = load(n);
    const orig = parse(b);
    const m = openWhiteboard(b, n);
    m.addStroke([[1, 1], [20, 30]]);
    const first = m.live().find((e) => e.type === 'text' || e.type === 'rectangle');
    m.move(first, 11, 12);
    const out = parse(m.save());
    for (const e of orig.elements) {
      if (e.id === first.id) continue;
      eq(out.elements.find((x) => x.id === e.id), e);
    }
    eq(out.files, orig.files);
  }
});

// ---------- 되돌리기 ----------
test('되돌리기: 25단계 편집을 모두 되돌리면 원본과 같고, 100단계를 넘으면 오래된 것부터 잊는다', () => {
  const b = load('basic_shapes.excalidraw');
  const m = openWhiteboard(b, 'x');
  for (let i = 0; i < 25; i++) {
    if (i % 3 === 0) m.move(byId(m, 'r1'), 1, 2);
    else if (i % 3 === 1) m.setText(byId(m, 't1'), 'v' + i);
    else m.addStroke([[i, i], [i + 10, i + 10]]);
  }
  assert.equal(m.undoStack.length, 25);
  for (let i = 0; i < 25; i++) assert.equal(m.undo(), true);
  assert.equal(m.undo(), false);
  eq(m.data, parse(b));
  assert.equal(m.dirty, false);
  for (let i = 0; i < MAX_UNDO + 20; i++) m.move(byId(m, 'r1'), 1, 0);
  assert.equal(m.undoStack.length, MAX_UNDO);
  assert.equal(m.dirty, true);
  for (let i = 0; i < MAX_UNDO; i++) m.undo();
  assert.equal(byId(m, 'r1').x, 40 + 20);
  assert.equal(m.dirty, true, '오래된 단계는 잊어 원본으로는 못 돌아옴');
});

test('저장 뒤에 되돌리면 다시 변경 있음, 저장 상태로 돌아오면 변경 없음', () => {
  const m = openWhiteboard(load('basic_shapes.excalidraw'), 'x');
  m.move(byId(m, 'r1'), 3, 3);
  m.save();
  assert.equal(m.dirty, false);
  m.move(byId(m, 'r1'), 3, 3);
  assert.equal(m.dirty, true);
  m.undo();
  assert.equal(m.dirty, false);
  m.undo();
  assert.equal(m.dirty, true);
});

// ---------- 그리기 세부 ----------
test('그리기: 도형 안 글은 도형 가운데, 화살표 글은 선 가운데, 지운 요소는 안 그림, 모르는 요소는 회색 상자, 그림은 data png 만', () => {
  const m = openWhiteboard(load('bound_arrows.excalidraw'), 'x');
  const lay = layoutScene(m);
  const it = lay.items.find((i) => i.el.id === 'txtA');
  assert.equal(it.target, m.elements.indexOf(byId(m, 'boxA')), '글을 눌러도 도형이 선택됨');
  assert.ok(Math.abs(it.box.x + it.box.w / 2 - (60 + 90)) < 0.01);
  assert.ok(Math.abs(it.box.y + it.box.h / 2 - (80 + 40)) < 0.01);
  const ta = lay.items.find((i) => i.el.id === 'txtArr');
  assert.ok(Math.abs(ta.box.x + ta.box.w / 2 - 320) < 0.01);
  const b = openWhiteboard(load('basic_shapes.excalidraw'), 'x');
  assert.equal(layoutScene(b).items.some((i) => i.el.id === 'gone1'), false);

  const u = openWhiteboard(load('unknown_elements.excalidraw'), 'x');
  const { svg } = render(u);
  const imgs = [];
  const labels = [];
  walk(svg, (e) => {
    if (e.tag === 'image') imgs.push(e);
    if (e.tag === 'text') labels.push(e.textContent);
  });
  assert.equal(imgs.length, 1);
  assert.ok(/^data:image\/png;base64,/.test(imgs[0].attrs.href));
  assert.ok(labels.includes('그림(표시 안 함)'));
  assert.ok(labels.includes('틀') && labels.includes('삽입 내용') && labels.includes('futuristic-shape'));
  const greys = [];
  walk(svg, (e) => { if (e.tag === 'rect' && e.attrs.fill === '#e5e7eb') greys.push(e); });
  assert.equal(greys.length, 5, 'img2, fr1, emb1, ifr1, unk1');
});

test('그림 주소 검사: data:image/(png|jpeg|webp|gif);base64 만, 그 밖은 null', () => {
  assert.ok(safeImageData('data:image/png;base64,AAAA'));
  assert.ok(safeImageData('data:image/jpeg;base64,AAAA=='));
  for (const bad of ['https://evil.example/x.png', 'data:image/svg+xml;base64,AAAA', 'data:image/png;base64,AA" onload="x', 'javascript:1', 'data:text/html;base64,AAAA', 'data:image/png,AAAA', '', null, 5]) assert.equal(safeImageData(bad), null, String(bad));
});

test('악성 화이트보드: SVG 에 script, on*, href(허용된 data png 그림 제외), url(, javascript:, foreignObject 가 없고 악성 글은 글자로만, 큰 숫자도 안전', () => {
  const m = openWhiteboard(load('hostile.excalidraw'), 'hostile');
  const { svg, lay } = render(m, { selectedIdx: 0 });
  assert.ok(lay.width <= 90000 && lay.height <= 90000, '엄청 큰 좌표도 한계 안: ' + lay.width);
  let all = '';
  let nodes = 0;
  const fills = [];
  walk(svg, (e) => {
    nodes++;
    assert.ok(['svg', 'g', 'rect', 'ellipse', 'polygon', 'path', 'circle', 'text', 'tspan'].includes(e.tag), '허용 밖 요소 ' + e.tag);
    for (const [k, v] of Object.entries(e.attrs)) {
      assert.ok(!/^on/i.test(k), '이벤트 속성 ' + k);
      assert.ok(!/^(href|xlink:href|style|src)$/i.test(k), '금지 속성 ' + k);
      assert.ok(!/url\s*\(|javascript:|data:|expression\(/i.test(v), '속성 ' + k + '=' + v);
      assert.ok(!/NaN|Infinity/.test(v), '숫자 이상 ' + k + '=' + v);
      if (k === 'fill' || k === 'stroke') fills.push(v);
    }
    all += e.textContent + ' ';
  });
  assert.ok(nodes > 20);
  assert.ok(fills.every((f) => /^#[0-9a-f]{3,8}$|^[a-z]+$/i.test(f)), fills.join());
  assert.ok(all.includes('</text><script>window.__pwn=1</script>'), '악성 글은 글자 그대로(textContent)');
  assert.equal(m.getText(byId(m, 'h1')).includes('<script>'), true);
  // 편집·저장도 안전: 링크 등은 그대로 보존하되 그리지 않는다
  assert.equal(byId(m, 'h3').link, 'javascript:window.__pwn=5');
  m.setText(byId(m, 'h1'), 'ok');
  eq(parse(m.save()).elements.find((e) => e.id === 'h8'), parse(load('hostile.excalidraw')).elements.find((e) => e.id === 'h8'));
});

test('소스 검사: 화이트보드 코드에 innerHTML, insertAdjacentHTML, document.write, eval 이 없다', () => {
  for (const f of ['wbmodel.js', 'wbsvg.js', 'wbview.js']) {
    const s = fs.readFileSync(path.join(ROOT, 'src/whiteboard', f), 'utf8');
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(s), f);
  }
});
