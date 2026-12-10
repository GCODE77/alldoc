// 22단계 drawio 편집(모델): 도형·선 추가, 삭제, 서식, 위치, 순서, 페이지 추가, 사진(되돌리기), 저장 후 다시 열기.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDrawio } from '../src/diagram/drawiomodel.js';
import { layoutPage, buildDrawioSvg } from '../src/diagram/drawiosvg.js';
import { serializeXml } from '../src/mindmap/xmlmini.js';
import { sample } from './helpers.js';

const load = (n) => sample('diagram/' + n).bytes;
const cellXml = (c) => serializeXml({ prolog: '', root: c.wrapper || c.holder, epilog: '' });
const allXml = (page) => new Map(page.cells.map((c) => [c.id, cellXml(c)]));

for (const name of ['org_uncompressed.drawio', 'flow_compressed.drawio']) {
  test('편집 ' + name + ': 도형 추가, 서식, 위치 -> 저장 -> 다시 열기 일치, 다른 셀의 XML 은 그대로', () => {
    const m = openDrawio(load(name), name);
    const page = m.pages[0];
    const before = allXml(page);
    const n0 = page.count;
    const v = m.addVertex(page, { x: 400, y: 300, w: 100, h: 50, text: '새 도형', style: 'ellipse;whiteSpace=wrap;fillColor=#dbeafe;' });
    assert.equal(page.count, n0 + 1);
    assert.equal(v.text, '새 도형');
    assert.equal(m.setStyleKey(page, v, 'strokeColor', '#ff0000'), true);
    assert.equal(m.setStyleKey(page, v, 'strokeColor', '#ff0000'), false); // 같은 값은 바뀐 게 없음
    assert.equal(m.setStyleKey(page, v, 'fontSize', '20'), true);
    assert.equal(m.setGeometry(page, v, { x: 410, y: 310, w: 140 }), true);
    assert.equal(v.geom.x, 410);
    assert.equal(v.geom.w, 140);
    assert.equal(v.geom.h, 50);
    const out = m.save();
    const m2 = openDrawio(out, name);
    const p2 = m2.pages[0];
    assert.equal(p2.count, n0 + 1);
    const v2 = p2.cells.find((c) => c.id === v.id);
    assert.equal(v2.text, '새 도형');
    assert.equal(v2.style.map.get('strokeColor'), '#ff0000');
    assert.equal(v2.style.map.get('fontSize'), '20');
    assert.equal(v2.style.bare[0], 'ellipse');
    assert.equal(v2.geom.x, 410);
    assert.equal(v2.geom.w, 140);
    // 원래 있던 셀은 한 글자도 바뀌지 않았다
    const after = allXml(p2);
    for (const [id, xml] of before) assert.equal(after.get(id), xml, '셀 ' + id);
    // 그림에도 나온다
    const lay = layoutPage(p2);
    assert.ok(lay.items.some((it) => it.cell.id === v.id));
    assert.ok(Number.isFinite(lay.ox) && Number.isFinite(lay.oy));
  });
}

test('편집: 선 추가와 직각/직선 전환, 삭제(연결된 선과 함께), 잘못된 선 거부', () => {
  const m = openDrawio(load('org_uncompressed.drawio'), 'x');
  const page = m.pages[0];
  const verts = page.cells.filter((c) => c.vertex);
  assert.ok(verts.length >= 2);
  const e = m.addEdge(page, verts[0], verts[1]);
  assert.equal(e.edge, true);
  assert.equal(e.source, verts[0].id);
  assert.throws(() => m.addEdge(page, verts[0], verts[0]), (x) => !!x.userMessage);
  assert.throws(() => m.addEdge(page, verts[0], e), (x) => !!x.userMessage);
  m.setStyleKey(page, e, 'edgeStyle', 'orthogonalEdgeStyle');
  assert.match(cellXml(e), /orthogonalEdgeStyle/);
  m.setStyleKey(page, e, 'edgeStyle', null);
  assert.doesNotMatch(cellXml(e), /orthogonalEdgeStyle/);
  const n = page.count;
  const gone = m.deleteCell(page, verts[0]);
  assert.ok(gone >= 2); // 도형 + 방금 이은 선(+ 원래 이어진 선)
  assert.ok(page.count <= n - 2);
  assert.equal(page.byId.has(verts[0].id), false);
  assert.equal(page.byId.has(e.id), false);
  const m2 = openDrawio(m.save(), 'x');
  assert.equal(m2.pages[0].count, page.count);
});

test('편집: 서식 값 검사(세미콜론, 등호, 따옴표 거부), 키 검사', () => {
  const m = openDrawio(load('org_uncompressed.drawio'), 'x');
  const page = m.pages[0];
  const v = page.cells.find((c) => c.vertex);
  for (const bad of ['a;b', 'a=b', 'a b', '"x"', '<x>']) assert.throws(() => m.setStyleKey(page, v, 'fillColor', bad), (x) => !!x.userMessage, bad);
  assert.throws(() => m.setStyleKey(page, v, 'fill;Color', '#fff'), (x) => !!x.userMessage);
  assert.throws(() => m.setStyleKey(page, v, '1abc', '#fff'), (x) => !!x.userMessage);
});

test('편집: 앞/뒤 순서와 그리는 순서', () => {
  const m = openDrawio(load('org_uncompressed.drawio'), 'x');
  const page = m.pages[0];
  const vs = page.cells.filter((c) => c.vertex);
  const first = vs[0];
  assert.equal(m.reorder(page, first, 'front'), true);
  assert.equal(page.cells[page.cells.length - 1], first);
  assert.equal(m.reorder(page, first, 'front'), false);
  assert.equal(m.reorder(page, first, 'back'), true);
  const layer = page.cells.find((c) => !c.vertex && !c.edge && c.parent === '0');
  assert.equal(page.cells[page.cells.indexOf(layer) + 1], first);
  const m2 = openDrawio(m.save(), 'x');
  const ids = m2.pages[0].cells.map((c) => c.id);
  assert.equal(ids.indexOf(first.id), ids.indexOf(layer.id) + 1);
});

test('편집: 페이지 추가(mxfile 만), 압축 페이지와 섞여도 저장 후 다시 열린다', () => {
  const m = openDrawio(load('multipage_mixed.drawio'), 'x');
  const np = m.pages.length;
  assert.equal(m.canAddPage(), true);
  const p = m.addPage('새 쪽');
  assert.equal(m.pages.length, np + 1);
  m.addVertex(p, { x: 10, y: 10, w: 80, h: 40, text: '안녕' });
  // 압축이던 페이지 하나도 고친다
  const comp = m.pages.find((x) => x.compressed);
  if (comp) m.addVertex(comp, { x: 0, y: 0, w: 50, h: 50, text: 'c' });
  const m2 = openDrawio(m.save(), 'x');
  assert.equal(m2.pages.length, np + 1);
  const last = m2.pages[np];
  assert.equal(last.name, '새 쪽');
  assert.equal(last.cells.find((c) => c.vertex).text, '안녕');
  if (comp) assert.ok(m2.pages.find((x) => x.name === comp.name).cells.some((c) => c.text === 'c'));
  // 파일 루트가 mxfile 이 아니면 페이지 추가 불가
  const bare = openDrawio(new TextEncoder().encode('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>'), 'x');
  assert.equal(bare.canAddPage(), false);
  assert.throws(() => bare.addPage('x'), (x) => !!x.userMessage);
});

test('사진(스냅샷)과 되돌리기: 편집 뒤 restore 하면 처음과 같은 파일', () => {
  for (const name of ['org_uncompressed.drawio', 'flow_compressed.drawio', 'multipage_mixed.drawio']) {
    const m = openDrawio(load(name), name);
    const snap0 = m.snapshot();
    const base = Buffer.from(m.save()).toString('base64');
    const page = m.pages[0];
    const v = m.addVertex(page, { x: 1, y: 2, w: 3, h: 4, text: 'x' });
    m.setStyleKey(page, v, 'fillColor', '#abcdef');
    const mid = m.snapshot();
    m.addPage('p');
    m.deleteCell(page, page.cells.find((c) => c.vertex && c !== v));
    m.restore(mid); // 중간 상태로
    assert.equal(m.pages[0].cells.find((c) => c.id === v.id).style.map.get('fillColor'), '#abcdef');
    m.restore(snap0); // 처음으로
    assert.equal(Buffer.from(m.save()).toString('base64'), base, name);
  }
});

test('편집 그림: 새 모양(삼각형, 육각형, 평행사변형), 채우기 없음, 투명도, 굵게가 SVG 에 반영된다', () => {
  const m = openDrawio(load('org_uncompressed.drawio'), 'x');
  const page = m.pages[0];
  const mk = (style) => m.addVertex(page, { x: 0, y: 0, w: 80, h: 60, text: 'T', style });
  const tri = mk('triangle;whiteSpace=wrap;');
  const hex = mk('shape=hexagon;whiteSpace=wrap;');
  const par = mk('shape=parallelogram;whiteSpace=wrap;');
  const nof = mk('rounded=1;fillColor=none;opacity=40;fontStyle=1;');
  const svg = buildDrawioSvg(layoutPage(page), { doc: fakeDoc() });
  const html = svg.toString();
  assert.ok((html.match(/<polygon/g) || []).length >= 3, 'polygon');
  const lay = layoutPage(page);
  assert.equal(lay.items.find((i) => i.cell === tri).rect.shape, 'triangle');
  assert.equal(lay.items.find((i) => i.cell === hex).rect.shape, 'hexagon');
  assert.equal(lay.items.find((i) => i.cell === par).rect.shape, 'parallelogram');
  assert.match(html, /opacity="0\.4"/);
  assert.match(html, /font-weight="bold"/);
  void nof;
});

// 최소 가짜 DOM(createElementNS, setAttribute, appendChild, textContent, toString)
function fakeDoc() {
  const mk = (tag) => {
    const e = { tag, attrs: new Map(), children: [], textContent: '' };
    e.setAttribute = (k, v) => e.attrs.set(k, v);
    e.getAttribute = (k) => e.attrs.get(k);
    e.appendChild = (c) => { e.children.push(c); return c; };
    e.toString = () => '<' + tag + [...e.attrs].map(([k, v]) => ' ' + k + '="' + v + '"').join('') + '>' + e.textContent + e.children.map(String).join('') + '</' + tag + '>';
    return e;
  };
  return { createElementNS: (_ns, tag) => mk(tag) };
}
