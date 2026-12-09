import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { openMindmap, countNodes, depthOf, cleanInput } from '../src/mindmap/mmmodel.js';
import { parseXml, serializeXml, XmlError } from '../src/mindmap/xmlmini.js';
import { layoutTree, wrapText } from '../src/mindmap/mmlayout.js';
import { buildSvg } from '../src/mindmap/mmsvg.js';
import { assertZipSafe, readZipParts } from '../src/common/zipgate.js';
import { validateFile, detectContentKind } from '../src/common/detect.js';
import { sample } from './helpers.js';

const EXPECT = JSON.parse(readFileSync(new URL('../samples/mindmap/expected.json', import.meta.url), 'utf8'));
const NAMES = Object.keys(EXPECT);
const EDITABLE = NAMES.filter((n) => !EXPECT[n].readOnly && !/^hostile/.test(n));
const load = (n) => sample('mindmap/' + n).bytes;
const open = (n) => openMindmap(load(n), n);

// 가지 트리를 비교하기 쉬운 중첩 배열로
const shape = (n) => [n.text, n.children.map(shape)];
const find = (root, text) => {
  const st = [root];
  while (st.length) {
    const x = st.pop();
    if (x.text === text) return x;
    st.push(...x.children);
  }
  return null;
};
const rawEntries = (bytes) => new Map(readZipParts(bytes).map((p) => [p.name, { method: p.method, data: Buffer.from(bytes.subarray(p.start, p.start + p.csize)).toString('base64') }]));

// ---------- 샘플: 가지 수, 시트, 루트, 깊이 ----------
for (const name of NAMES) {
  test('샘플 ' + name + ': 가지 수가 원본(expected.json)과 일치', async () => {
    const e = EXPECT[name];
    const f = sample('mindmap/' + name);
    const v = validateFile(f);
    assert.equal(v.ok, true, v.message);
    assert.equal(v.format, e.format);
    if (e.format === 'xmind') await assertZipSafe(f.bytes);
    const m = await openMindmap(f.bytes, name);
    assert.equal(m.format, e.format);
    assert.equal(m.count(), e.nodes);
    assert.deepEqual(m.sheets.map((s) => countNodes(s.root)), e.sheets);
    assert.deepEqual(m.sheets.map((s) => s.root.text), e.rootTitles);
    assert.equal(Math.max(...m.sheets.map((s) => depthOf(s.root))), e.maxDepth);
    assert.equal(m.readOnly, e.readOnly);
  });
}

test('xmind 가지 수 정의: attached 와 detached 둘 다 센다, summary 는 세지 않는다', async () => {
  const m = await open('basic_ko.xmind');
  assert.ok(find(m.sheets[0].root, '떠 있는 메모'));
  assert.ok(find(m.sheets[0].root, '나중에 정리'));
});

test('FreeMind: richcontent 노드는 글을 읽되(굵은 글 포함) 글자 수정은 잠금, 가지 수에는 포함', async () => {
  const m = await open('freemind_ko.mm');
  const rc = find(m.sheets[0].root, '서식 있는 굵은 글');
  assert.ok(rc, 'richcontent 글 읽기');
  assert.equal(rc.ro, true);
  assert.equal(m.canEditText(rc), false);
  assert.throws(() => m.setText(rc, 'x'), (e) => !!e.userMessage);
  assert.equal(m.canAdd(rc), true);
  assert.equal(find(m.sheets[0].root, '한 줄\n두 줄 설명') != null, true, '문자 참조 줄바꿈');
  assert.equal(find(m.sheets[0].root, '개발').folded, true);
});

// ---------- 수정 -> 저장 -> 다시 열기 ----------
for (const name of EDITABLE) {
  test('왕복 ' + name + ': 글 수정, 자식·형제 추가, 삭제 -> 저장 -> 다시 열기 일치', async () => {
    const m = await open(name);
    const root = m.sheets[m.sheets.length - 1].root;
    const target = root.children[0];
    const before = m.count();
    assert.ok(m.canEditText(target));
    m.setText(target, '고친 글 & <b> "따옴표" \'작은\' 한글 😀');
    const kid = m.addChild(target, '새 자식');
    const kid2 = m.addChild(target, '새 자식 둘');
    const sib = m.addSibling(target, '새 형제');
    const gone = root.children[root.children.length - 1];
    const goneCount = countNodes(gone);
    const lastIsNew = gone === sib;
    // 다른 가지를 하나 지운다(방금 넣은 형제가 아닌 것)
    const victim = root.children.find((c) => c !== target && c !== sib && c.children.length >= 0 && c.parent === root && c !== kid && c !== kid2);
    const victimCount = victim ? countNodes(victim) : 0;
    if (victim) m.remove(victim);
    assert.equal(m.dirty, true);
    assert.equal(m.count(), before + 3 - victimCount);
    void gone; void goneCount; void lastIsNew;
    const expectShapes = m.sheets.map((s) => shape(s.root));
    const saved = await m.save();
    const m2 = await openMindmap(saved, name);
    assert.deepEqual(m2.sheets.map((s) => shape(s.root)), expectShapes);
    assert.equal(m2.count(), m.count());
    // 한 번 더 저장해도 같다(안정)
    const again = await (await openMindmap(saved, name)).save();
    const m3 = await openMindmap(again, name);
    assert.deepEqual(m3.sheets.map((s) => shape(s.root)), expectShapes);
  });
}

test('왕복: 새 가지의 글을 나중에 고치고, 자식이 있는 가지를 통째로 삭제', async () => {
  for (const name of ['basic_ko.xmind', 'freemind_ko.mm', 'outline_ko.opml']) {
    const m = await open(name);
    const root = m.sheets[0].root;
    const parent = root.children[0];
    const c = m.addChild(parent, '임시');
    m.setText(c, '임시를 고침');
    const big = root.children.find((x) => x.children.length >= 2 && x !== parent) || parent;
    const removed = countNodes(big);
    const before = m.count();
    m.remove(big);
    assert.equal(m.count(), before - removed);
    const m2 = await openMindmap(await m.save(), name);
    assert.deepEqual(shape(m2.sheets[0].root), shape(m.sheets[0].root));
    if (big !== parent) assert.ok(find(m2.sheets[0].root, '임시를 고침'));
  }
});

test('루트는 삭제·형제 추가 불가, 가상 루트(opml)는 글 수정 불가지만 가지 추가는 가능', async () => {
  const x = await open('basic_ko.xmind');
  assert.equal(x.canRemove(x.sheets[0].root), false);
  assert.equal(x.canAddSibling(x.sheets[0].root), false);
  assert.throws(() => x.remove(x.sheets[0].root));
  const o = await open('outline_ko.opml');
  const r = o.sheets[0].root;
  assert.equal(r.virtual, true);
  assert.equal(o.canEditText(r), false);
  assert.equal(o.canRemove(r), false);
  const c = o.addChild(r, '최상위 새 항목');
  const o2 = await openMindmap(await o.save(), 'outline_ko.opml');
  assert.equal(o2.sheets[0].root.children.at(-1).text, '최상위 새 항목');
  assert.equal(c.parent, r);
});

// ---------- xmind 보존 ----------
test('xmind 저장: content.json 외 모든 zip 항목의 압축된 바이트와 압축 방식이 동일', async () => {
  for (const name of ['basic_ko.xmind', 'multi_sheet.xmind']) {
    const orig = load(name);
    const m = await openMindmap(orig, name);
    m.setText(m.sheets[0].root.children[0], '바꿈');
    m.addChild(m.sheets[0].root, '새 가지');
    const saved = await m.save();
    const a = rawEntries(orig);
    const b = rawEntries(saved);
    assert.deepEqual([...b.keys()], [...a.keys()], '항목 순서와 목록');
    for (const [n, v] of a) {
      if (n === 'content.json') continue;
      assert.deepEqual(b.get(n), v, n + ' 항목이 달라짐');
    }
    assert.notDeepEqual(b.get('content.json'), a.get('content.json'));
    // 압축 해제 내용으로도 동일
    const z1 = await JSZip.loadAsync(orig);
    const z2 = await JSZip.loadAsync(saved);
    for (const n of Object.keys(z1.files)) {
      if (z1.files[n].dir || n === 'content.json') continue;
      assert.deepEqual(Buffer.from(await z2.file(n).async('uint8array')), Buffer.from(await z1.file(n).async('uint8array')), n);
    }
    await assertZipSafe(saved);
  }
});

test('xmind 저장: id 유지, 모르는 필드(관계선, 마커, 노트, 확장, 시트 필드) 보존, 새 가지 id 는 겹치지 않는 무작위', async () => {
  const orig = load('basic_ko.xmind');
  const before = JSON.parse(await (await JSZip.loadAsync(orig)).file('content.json').async('string'));
  const m = await openMindmap(orig, 'basic_ko.xmind');
  const a = m.addChild(m.sheets[0].root, '추가 하나');
  const b = m.addChild(m.sheets[0].root, '추가 둘');
  m.setText(find(m.sheets[0].root, '버스'), '시외버스');
  const after = JSON.parse(await (await JSZip.loadAsync(await m.save())).file('content.json').async('string'));
  // 되돌려 놓고 나면 원본과 깊은 비교가 같아야 한다
  const rt = after[0].rootTopic;
  const added = rt.children.attached.splice(-2, 2);
  assert.equal(added[0].title, '추가 하나');
  assert.equal(added[1].title, '추가 둘');
  assert.ok(added[0].id && added[1].id && added[0].id !== added[1].id);
  assert.ok(!JSON.stringify(before).includes(added[0].id));
  assert.equal(a.src.id, added[0].id);
  void b;
  assert.equal(rt.children.attached[0].children.attached[1].title, '시외버스');
  rt.children.attached[0].children.attached[1].title = '버스';
  assert.deepEqual(after, before);
});

test('xmind 새 가지 id 는 매번 다르다', async () => {
  const m = await open('multi_sheet.xmind');
  const ids = new Set();
  for (let i = 0; i < 50; i++) ids.add(m.addChild(m.sheets[1].root, 'x').src.id);
  assert.equal(ids.size, 50);
  for (const id of ids) assert.match(id, /^[0-9a-z]{20,26}$/);
});

test('xmind 형제 추가: detached 가지의 형제는 detached 쪽에 들어간다', async () => {
  const m = await open('basic_ko.xmind');
  const d = find(m.sheets[0].root, '떠 있는 메모');
  const s = m.addSibling(d, '떠 있는 새 메모');
  const m2 = await openMindmap(await m.save(), 'basic_ko.xmind');
  const names = m2.sheets[0].root.children.map((c) => c.text);
  assert.deepEqual(names.slice(-2), ['떠 있는 메모', '떠 있는 새 메모']);
  assert.equal(s.loc.key, 'detached');
});

test('xmind 구형 content.xml: 보기만, 안내 문구, 수정 불가', async () => {
  const m = await open('legacy_xml.xmind');
  assert.equal(m.readOnly, true);
  assert.match(m.notice, /구형/);
  assert.equal(m.count(), 5);
  const r = m.sheets[0].root;
  assert.equal(m.canEditText(r.children[0]), false);
  assert.equal(m.canAdd(r), false);
  assert.throws(() => m.addChild(r), (e) => !!e.userMessage);
  await assert.rejects(m.save(), (e) => !!e.userMessage);
});

test('xmind: content.json 과 content.xml 이 같이 있으면 content.json 우선', async () => {
  const z = await JSZip.loadAsync(load('basic_ko.xmind'));
  z.file('content.xml', '<?xml version="1.0"?><xmap-content><sheet><topic><title>구형</title></topic></sheet></xmap-content>');
  const m = await openMindmap(await z.generateAsync({ type: 'uint8array' }), 'x.xmind');
  assert.equal(m.readOnly, false);
  assert.equal(m.sheets[0].root.text, '여행 계획');
});

// ---------- mm / opml 보존 ----------
test('mm/opml: 수정 없이 저장하면 바이트 동일(BOM, CRLF, 작은따옴표, 주석 포함)', async () => {
  for (const name of ['freemind_ko.mm', 'freeplane_en.mm', 'outline_ko.opml', 'feeds_en.opml', 'hostile.mm']) {
    const m = await open(name);
    assert.deepEqual(Buffer.from(await m.save()), Buffer.from(load(name)), name);
  }
});

test('mm/opml: 글을 고쳤다가 되돌리면 원문과 동일, 고친 곳 밖의 속성은 그대로', async () => {
  for (const [name, text] of [['freemind_ko.mm', '기획'], ['outline_ko.opml', '청소']]) {
    const orig = Buffer.from(load(name)).toString('utf8');
    const m = await open(name);
    const n = find(m.sheets[0].root, text);
    m.setText(n, '완전히 다른 글');
    const mid = Buffer.from(await m.save()).toString('utf8');
    assert.notEqual(mid, orig);
    assert.ok(mid.includes('완전히 다른 글'));
    // 다른 줄은 모두 그대로
    const ol = orig.split('\n');
    const ml = mid.split('\n');
    assert.equal(ml.length, ol.length);
    assert.equal(ml.filter((l, i) => l !== ol[i]).length, 1);
    const m2 = await openMindmap(Buffer.from(mid), name);
    m2.setText(find(m2.sheets[0].root, '완전히 다른 글'), text);
    assert.equal(Buffer.from(await m2.save()).toString('utf8'), orig);
  }
});

test('mm: 모르는 속성과 요소(ID, CREATED, icon, edge, hook, attribute, LINK, richcontent)는 가지 추가·삭제 뒤에도 보존', async () => {
  for (const name of ['freemind_ko.mm', 'freeplane_en.mm']) {
    const orig = Buffer.from(load(name)).toString('utf8');
    const m = await open(name);
    const root = m.sheets[0].root;
    m.addChild(root.children[0], '새 노드');
    m.setText(root.children[0], '고침');
    const out = Buffer.from(await m.save()).toString('utf8');
    for (const tok of ['CREATED=', 'ID=', '<font', '<icon', '<edge', '<hook', '<attribute', 'LINK=', '<richcontent', 'POSITION=']) {
      assert.equal(out.split(tok).length, orig.split(tok).length + (tok === 'ID=' ? 1 : 0), name + ' ' + tok);
    }
    if (name === 'freeplane_en.mm') assert.ok(out.includes('\r\n') && !/[^\r]\n/.test(out), 'CRLF 유지');
  }
  const o = Buffer.from(await (await open('feeds_en.opml')).save());
  assert.deepEqual([...o.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM 유지');
});

test('opml: 새 outline 은 text 속성만, 모르는 속성(type, xmlUrl, _note) 보존', async () => {
  const m = await open('feeds_en.opml');
  const feed = find(m.sheets[0].root, 'Example feed one');
  m.setText(feed, 'Renamed feed');
  const added = m.addSibling(feed, 'Added');
  assert.equal(added.parent, feed.parent);
  const out = Buffer.from(await m.save()).toString('utf8');
  assert.match(out, /xmlUrl='https:\/\/example\.invalid\/one\.xml'/);
  assert.match(out, /text="Renamed feed"/);
  assert.match(out, /<outline text="Added"\/>/);
  const m2 = await open('outline_ko.opml');
  m2.setText(find(m2.sheets[0].root, '집안일'), '집안일 수정');
  assert.match(Buffer.from(await m2.save()).toString('utf8'), /_note="주말에 몰아서 한다"/);
});

test('xml 특수문자 왕복: & < > " 줄바꿈이 속성 안에서 그대로 돌아온다', async () => {
  const txt = '가 & 나 < 다 > "라" \'마\'\n바 줄바꿈';
  for (const name of ['freemind_ko.mm', 'outline_ko.opml']) {
    const m = await open(name);
    const n = m.sheets[0].root.children[0];
    m.setText(n, txt);
    const m2 = await openMindmap(await m.save(), name);
    assert.equal(m2.sheets[0].root.children[0].text, txt);
  }
});

test('입력 정리: 제어 문자 제거, 탭은 공백, 길이 제한', () => {
  assert.equal(cleanInput('a\u0000b\u0007c\td\r\ne'), 'abc d\ne');
  assert.equal(cleanInput('x'.repeat(9000)).length, 5000);
});

// ---------- XML 안전 ----------
test('xml: DOCTYPE/ENTITY, 알 수 없는 엔티티, 닫히지 않은 태그, 루트 2개는 거절', async () => {
  const bomb = '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]><map><node TEXT="&b;"/></map>';
  await assert.rejects(openMindmap(new TextEncoder().encode(bomb), 'x.mm'), (e) => e instanceof XmlError && !!e.userMessage && /DOCTYPE/.test(e.message));
  for (const bad of ['<map><node TEXT="&foo;"/></map>', '<map><node TEXT="a"></map>', '<map/><map/>', '<map><node TEXT=a/></map>', '<map><node TEXT="a" TEXT="b"/></map>', '']) {
    await assert.rejects(openMindmap(new TextEncoder().encode(bad), 'x.mm'), (e) => !!e.userMessage, bad);
  }
  const deep = '<map>' + '<node TEXT="a">'.repeat(400) + '</node>'.repeat(400) + '</map>';
  await assert.rejects(openMindmap(new TextEncoder().encode(deep), 'x.mm'), (e) => !!e.userMessage);
  assert.throws(() => parseXml('<a><!DOCTYPE x></a>'));
});

test('xml: 다른 형식 파일, UTF-8 아닌 바이트, 8MB 초과는 사용자 문구로 거절', async () => {
  await assert.rejects(openMindmap(new TextEncoder().encode('<html/>'), 'x.mm'), (e) => !!e.userMessage);
  await assert.rejects(openMindmap(new TextEncoder().encode('<map/>'), 'x.opml'), (e) => !!e.userMessage);
  await assert.rejects(openMindmap(new Uint8Array([0x3c, 0x6d, 0x61, 0x70, 0x3e, 0xff, 0xfe, 0x3c, 0x2f, 0x6d, 0x61, 0x70, 0x3e]), 'x.mm'), (e) => !!e.userMessage);
  await assert.rejects(openMindmap(new Uint8Array(9 * 1024 * 1024).fill(32), 'x.mm'), (e) => !!e.userMessage);
});

test('xml: 선언 인코딩이 UTF-8 이 아니면 보기만', async () => {
  const m = await openMindmap(new TextEncoder().encode('<?xml version="1.0" encoding="EUC-KR"?><map><node TEXT="abc"/></map>'), 'x.mm');
  assert.equal(m.readOnly, true);
  assert.match(m.notice, /UTF-8/);
});

test('xml 파서: 원문 왕복(주석, CDATA, 처리 명령, 속성 공백)', () => {
  const src = '<?xml version="1.0"?>\n<!-- c -->\n<a  x = "1"\n y=\'2\' ><b/><![CDATA[ <x> ]]><?pi z?> t &amp; u</a>\n';
  assert.equal(serializeXml(parseXml(src)), src);
});

// ---------- 배치 ----------
test('배치: 겹침 없음, 접으면 줄어든다, 접힌 가지 아래는 그리지 않음', async () => {
  const m = await open('basic_ko.xmind');
  const root = m.sheets[0].root;
  const all = layoutTree(root, () => false);
  assert.equal(all.nodes.length, countNodes(root));
  for (let i = 0; i < all.nodes.length; i++) {
    for (let j = i + 1; j < all.nodes.length; j++) {
      const a = all.nodes[i];
      const b = all.nodes[j];
      const hit = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert.equal(hit, false, a.node.text + ' 와 ' + b.node.text + ' 겹침');
    }
  }
  const folded = layoutTree(root, (n) => n.text === '교통');
  assert.ok(folded.nodes.length < all.nodes.length);
  assert.equal(folded.nodes.find((r) => r.node.text === '교통').folded, true);
  assert.ok(all.width > 0 && all.height > 0);
});

test('글 줄 나누기: 길면 최대 5줄과 말줄임, 빈 글은 안내', () => {
  const lines = wrapText('가나다라마바사 '.repeat(100));
  assert.equal(lines.length, 5);
  assert.ok(lines[4].endsWith('…'));
  assert.deepEqual(wrapText(''), ['(빈 가지)']);
  assert.deepEqual(wrapText('a\nb'), ['a', 'b']);
});

// ---------- SVG 안전 ----------
function fakeDoc() {
  const mk = (tag) => {
    const e = {
      tag, attrs: {}, children: [], textContent: '',
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild(c) { this.children.push(c); return c; },
      append(...cs) { for (const c of cs) this.children.push(c); },
    };
    return e;
  };
  return { createElementNS: (ns, tag) => mk(tag), createElement: mk };
}
function walkFake(e, fn) {
  fn(e);
  for (const c of e.children) walkFake(c, fn);
}
const ALLOWED_TAGS = new Set(['svg', 'g', 'path', 'rect', 'circle', 'text', 'tspan']);

test('악성 샘플(xmind, mm): SVG 에 script, on* 속성, url(, 허용 밖 요소가 없다', async () => {
  for (const name of ['hostile.xmind', 'hostile.mm']) {
    const m = await open(name);
    const root = m.sheets[0].root;
    const layout = layoutTree(root, () => false);
    const svg = buildSvg(layout, { doc: fakeDoc(), zoom: 1, selectedIdx: 1 });
    let nodes = 0;
    let texts = '';
    walkFake(svg, (e) => {
      nodes++;
      assert.ok(ALLOWED_TAGS.has(e.tag), '허용 밖 요소 ' + e.tag);
      for (const [k, v] of Object.entries(e.attrs)) {
        assert.ok(!/^on/i.test(k), '이벤트 속성 ' + k);
        assert.ok(!/^(href|xlink:href|style|src)$/i.test(k), '금지 속성 ' + k);
        assert.ok(!/url\s*\(|javascript:|data:/i.test(v), name + ' 속성 ' + k + '=' + v);
        // aria-label 은 글자로만 쓰이는 속성(DOM 이 따옴표를 이스케이프)이라 글 내용은 허용, 그 밖의 속성에는 태그 글이 없어야 한다
        assert.ok(k === 'aria-label' || !/<script/i.test(v), name + ' 속성 ' + k);
      }
      texts += e.textContent;
    });
    assert.ok(nodes > 5);
    assert.ok(texts.includes('<script>'), '악성 글은 글자로만 들어간다(textContent)');
    // 악성 색은 기본색으로 바뀌었고 정상 색(#ff0000)은 살아 있다
    const fills = [];
    walkFake(svg, (e) => { if (e.tag === 'rect') fills.push(e.attrs.fill); });
    assert.ok(fills.every((f) => /^#[0-9a-f]{3,8}$|^[a-z]+$/i.test(f)), fills.join());
    assert.ok(fills.includes('#ff0000'));
  }
});

test('소스 검사: 마인드맵 코드에 innerHTML, insertAdjacentHTML, outerHTML, document.write, eval 이 없다', () => {
  for (const f of ['mmview.js', 'mmsvg.js', 'mmlayout.js', 'mmmodel.js', 'xmlmini.js']) {
    const s = readFileSync(new URL('../src/mindmap/' + f, import.meta.url), 'utf8');
    assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write|\beval\s*\(|new Function/.test(s), f);
  }
});

// ---------- 형식 판별 ----------
test('detect: xmind 내용 판별과 확장자 불일치', async () => {
  assert.equal(detectContentKind(load('basic_ko.xmind')).kind, 'xmind');
  assert.equal(detectContentKind(load('legacy_xml.xmind')).kind, 'xmind');
  assert.equal(validateFile({ name: 'a.docx', size: 10, bytes: load('basic_ko.xmind') }).ok, false);
  assert.equal(validateFile({ name: 'a.xmind', size: 10, bytes: load('freemind_ko.mm') }).ok, false);
  assert.equal(validateFile({ name: 'a.mm', size: 10, bytes: load('basic_ko.xmind') }).ok, false);
  assert.equal(validateFile({ name: 'a.MM', size: 3, bytes: load('freemind_ko.mm') }).ok, true);
  assert.equal(validateFile({ name: 'a.opml', size: 3, bytes: load('outline_ko.opml') }).format, 'opml');
  // epub, docx 판별은 그대로
  assert.equal(detectContentKind(sample('epub/nav3_ko.epub').bytes).kind, 'epub');
});
