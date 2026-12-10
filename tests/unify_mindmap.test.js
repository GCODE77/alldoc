// 28단계 마인드맵: 서식/메모/링크/이동 저장 왕복, 레이아웃 방향
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import JSZip from 'jszip';
import { openMindmap } from '../src/mindmap/mmmodel.js';
import { layoutTree } from '../src/mindmap/mmlayout.js';
import { buildSvg } from '../src/mindmap/mmsvg.js';

const load = (f) => new Uint8Array(fs.readFileSync('samples/mindmap/' + f));
const find = (root, text) => {
  const st = [root];
  while (st.length) { const n = st.pop(); if (n.text === text) return n; st.push(...n.children); }
  return null;
};
const flat = (root) => { const out = []; const st = [root]; while (st.length) { const n = st.pop(); out.push(n); st.push(...[...n.children].reverse()); } return out; };
const texts = (root) => flat(root).filter((n) => !n.virtual).map((n) => n.text);

test('xmind: 서식/메모/링크를 저장하고 다시 열면 그대로, 안 건드린 가지와 다른 zip 항목은 같다', async () => {
  const bytes = load('basic_ko.xmind');
  const m = await openMindmap(bytes, 'basic_ko.xmind');
  const root = m.sheets[0].root;
  const target = root.children[0];
  const other = root.children[1];
  assert.ok(target && other);
  assert.equal(m.setFormat(target, { bold: true, color: '#c00000', fill: '#ffe699', size: 18, lineColor: '#1d4ed8', lineStyle: 'elbow' }), true);
  assert.equal(m.setFormat(target, { bold: true }), false, '같은 값은 변경 없음');
  assert.equal(m.setMemo(target, '첫 줄\n둘째 줄'), true);
  assert.equal(m.setLink(target, 'example.com/a'), true);
  assert.equal(target.link, 'https://example.com/a');
  const out = await m.save();
  const r = await openMindmap(out, 'x.xmind');
  const t2 = r.sheets[0].root.children[0];
  assert.deepEqual([t2.bold, t2.color, t2.fill, t2.size, t2.lineColor, t2.lineStyle, t2.memo, t2.link], [true, '#c00000', '#ffe699', 18, '#1d4ed8', 'elbow', '첫 줄\n둘째 줄', 'https://example.com/a']);
  assert.deepEqual(texts(r.sheets[0].root), texts(root));
  // 같은 가지 외에는 원본 JSON 과 같다
  const a = await JSZip.loadAsync(bytes);
  const b = await JSZip.loadAsync(out);
  const ja = JSON.parse(await a.file('content.json').async('string'));
  const jb = JSON.parse(await b.file('content.json').async('string'));
  const tgtId = target.src.id;
  const strip = (x) => JSON.parse(JSON.stringify(x, (k, v) => (v && v.id === tgtId && v.class === 'topic' ? undefined : v)));
  assert.deepEqual(strip(jb), strip(ja), '고친 가지 하나 외에는 content.json 이 같다');
  for (const f of Object.keys(a.files)) {
    if (f === 'content.json' || a.files[f].dir) continue;
    assert.deepEqual(await b.file(f).async('uint8array'), await a.file(f).async('uint8array'), f);
  }
  assert.equal(other.bold, false);
  // 서식 지우기
  assert.equal(r.setFormat(t2, { bold: false, color: '', fill: '', size: 0, lineColor: '', lineStyle: '' }), true);
  assert.equal(r.setMemo(t2, ''), true);
  assert.equal(r.setLink(t2, ''), true);
  const r2 = await openMindmap(await r.save(), 'x.xmind');
  const t3 = r2.sheets[0].root.children[0];
  assert.deepEqual([t3.bold, t3.color, t3.size, t3.lineStyle, t3.memo, t3.link], [false, '', 0, '', '', '']);
});

test('모든 형식: 색은 #RRGGBB 만, 링크는 http/https/mailto 만, 크기는 범위 안으로', async () => {
  for (const f of ['basic_ko.xmind', 'freemind_ko.mm']) {
    const m = await openMindmap(load(f), f);
    const n = m.sheets[0].root.children[0];
    for (const bad of ['red', 'url(x)', '#12', '#gggggg', 'javascript:1']) assert.throws(() => m.setFormat(n, { color: bad }), (e) => /#RRGGBB/.test(e.userMessage), f + bad);
    assert.throws(() => m.setFormat(n, { lineStyle: 'zigzag' }));
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///c:/a', 'ftp://a.b', 'vbscript:x']) assert.throws(() => m.setLink(n, bad), (e) => /http/.test(e.userMessage), f + bad);
    m.setFormat(n, { size: 9999 });
    assert.equal(n.size, 72);
    m.setFormat(n, { size: 1 });
    assert.equal(n.size, 6);
  }
});

test('mm(FreeMind): 서식, 메모, 링크 저장 왕복과 원문 보존', async () => {
  const bytes = load('freemind_ko.mm');
  const orig = new TextDecoder().decode(bytes);
  const m = await openMindmap(bytes, 'a.mm');
  const root = m.sheets[0].root;
  const n = root.children[0];
  m.setFormat(n, { bold: true, size: 20, color: '#336699', lineColor: '#ff0000', lineStyle: 'straight' });
  m.setMemo(n, '메모 <b>&</b>');
  m.setLink(n, 'https://a.example/x?y=1&z=2');
  const out = await m.save();
  const text = new TextDecoder().decode(out);
  assert.ok(text.includes('LINK="https://a.example/x?y=1&amp;z=2"'));
  assert.ok(text.includes('TYPE="NOTE"') && text.includes('&lt;b&gt;&amp;&lt;/b&gt;'), '메모는 글자로만 들어간다');
  const r = await openMindmap(out, 'a.mm');
  const n2 = r.sheets[0].root.children[0];
  assert.deepEqual([n2.bold, n2.size, n2.color, n2.lineColor, n2.lineStyle, n2.link, n2.memo], [true, 20, '#336699', '#ff0000', 'straight', 'https://a.example/x?y=1&z=2', '메모 <b>&</b>']);
  assert.deepEqual(texts(r.sheets[0].root), texts(root));
  // 건드리지 않은 가지는 원문 그대로(첫 가지 요소 앞뒤)
  const other = root.children[1];
  const ot = /<node[^>]*TEXT="([^"]*)"/.exec(orig.slice(orig.indexOf(other.text) - 120));
  assert.ok(ot);
  assert.ok(text.includes('TEXT="' + other.text + '"'));
});

test('opml: 메모(_note)와 링크(url) 저장 왕복, 서식은 지원 안 함', async () => {
  const m = await openMindmap(load('outline_ko.opml'), 'a.opml');
  const n = m.sheets[0].root.children[0];
  assert.equal(m.canFormat(n), false);
  assert.throws(() => m.setFormat(n, { bold: true }));
  m.setMemo(n, '메모');
  m.setLink(n, 'https://x.example');
  const r = await openMindmap(await m.save(), 'a.opml');
  const n2 = r.sheets[0].root.children[0];
  assert.deepEqual([n2.memo, n2.link], ['메모', 'https://x.example']);
  assert.deepEqual(texts(r.sheets[0].root), texts(m.sheets[0].root));
});

for (const f of ['basic_ko.xmind', 'freemind_ko.mm', 'outline_ko.opml']) {
  test('이동(부모 바꾸기): ' + f + ' 저장 왕복, 자기 아래로는 거절, 순서 바꾸기', async () => {
    const m = await openMindmap(load(f), f);
    const root = m.sheets[0].root;
    const a = root.children[0];
    const b = root.children[1];
    const before = texts(root).slice().sort();
    // 자기 자신/자기 후손 아래로는 불가
    assert.equal(m.canMove(a, a), false);
    if (a.children[0]) assert.equal(m.canMove(a, a.children[0]), false);
    assert.equal(m.canMove(root, b), false, '루트는 옮길 수 없다');
    // a 를 b 의 첫 자식으로
    assert.equal(m.move(a, b, 0), true);
    assert.equal(a.parent, b);
    assert.equal(b.children[0], a);
    assert.equal(root.children.includes(a), false);
    const out = await m.save();
    const r = await openMindmap(out, f);
    const r0 = r.sheets[0].root;
    const rb = r0.children[0];
    assert.equal(rb.text, b.text);
    assert.equal(rb.children[0].text, a.text);
    assert.deepEqual(texts(r0).slice().sort(), before, '가지는 하나도 잃거나 늘지 않는다');
    // 같은 부모 안에서 순서 바꾸기(둘째를 맨 앞으로)
    const kids = r0.children;
    if (kids.length >= 2) {
      const second = kids[1];
      assert.equal(r.move(second, r0, 0), true);
      assert.equal(r0.children[0], second);
      const r2 = await openMindmap(await r.save(), f);
      assert.equal(r2.sheets[0].root.children[0].text, second.text);
      assert.deepEqual(texts(r2.sheets[0].root).slice().sort(), before);
    }
    // 같은 자리로 옮기면 변경 없음
    const m3 = await openMindmap(load(f), f);
    const c0 = m3.sheets[0].root.children[0];
    assert.equal(m3.move(c0, m3.sheets[0].root, 0), false);
    assert.equal(m3.dirty, false);
  });
}

test('레이아웃: 오른쪽/왼쪽/양쪽, 글자 크기와 메모 표시 폭 반영, 방향별로 가지가 겹치지 않음', async () => {
  const m = await openMindmap(load('basic_ko.xmind'), 'a.xmind');
  const root = m.sheets[0].root;
  const R = layoutTree(root, () => false, { dir: 'right' });
  const L = layoutTree(root, () => false, { dir: 'left' });
  const B = layoutTree(root, () => false, { dir: 'both' });
  assert.equal(R.nodes.length, L.nodes.length);
  assert.equal(R.nodes.length, B.nodes.length);
  const rr = R.nodes[0];
  const lr = L.nodes[0];
  assert.ok(R.nodes.slice(1).every((r) => r.x > rr.x));
  assert.ok(L.nodes.slice(1).every((r) => r.x < lr.x));
  assert.ok(B.nodes.some((r) => r.side === 'l') && B.nodes.some((r) => r.side === 'r'));
  for (const lay of [R, L, B]) {
    for (const r of lay.nodes) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= lay.width && r.y + r.h <= lay.height, '모두 화면 안');
    // 같은 열(같은 깊이, 같은 쪽)의 가지끼리 세로로 겹치지 않는다
    const groups = new Map();
    for (const r of lay.nodes) { const k = r.depth + r.side; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    for (const g of groups.values()) {
      g.sort((p, q) => p.y - q.y);
      for (let i = 1; i < g.length; i++) assert.ok(g[i].y >= g[i - 1].y + g[i - 1].h - 0.01, '겹침 ' + g[i].node.text);
    }
    // 부모-자식 연결이 가리키는 쪽이 맞다
    for (const r of lay.nodes) if (r.parent >= 0) assert.ok(r.parent < lay.nodes.length);
  }
  const base = layoutTree(root, () => false).nodes[1].w;
  const kid = root.children[0];
  kid.size = 32;
  kid.memo = 'x';
  const wide = layoutTree(root, () => false).byNode.get(kid).w;
  assert.ok(wide > base, '큰 글자와 메모 표시는 상자를 넓힌다');
  // svg 를 만들 수 있고 방향/선 모양에 따라 다른 경로를 쓴다
  const fake = { createElementNS: (ns, tag) => { const e = { tag, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = String(v); }, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; } }; return e; } };
  const s1 = buildSvg(B, { doc: fake, zoom: 1, selectedIdx: -1, edgeStyle: 'elbow' });
  const paths = s1.children[0].children.map((p) => p.attrs.d);
  assert.ok(paths.every((d) => /^M[\d. -]+ H/.test(d)), '꺾은선 경로');
});
