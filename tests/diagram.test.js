import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pako from 'pako';
import { openDrawio, decompressDiagram, compressDiagram, htmlToPlain, DRAWIO_MIME } from '../src/diagram/drawiomodel.js';
import { layoutPage, buildDrawioSvg, wrapLabel } from '../src/diagram/drawiosvg.js';
import { stripDirectives, sanitizeSvg, sanitizeCss, sanitizeDeclarations, treeToString, MERMAID_MAX_TEXT, MERMAID_MAX_EDGES } from '../src/diagram/mermaidsafe.js';
import { MERMAID_CONFIG } from '../src/diagram/mermaidrender.js';
import { serializeXml } from '../src/mindmap/xmlmini.js';
import { validateFile, drawioRoot } from '../src/common/detect.js';
import { collect } from '../scripts/check_licenses.mjs';
import { sample } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXPECT = JSON.parse(fs.readFileSync(path.join(ROOT, 'samples/diagram/expected.json'), 'utf8'));
const DRAWIO = Object.keys(EXPECT).filter((n) => EXPECT[n].format === 'drawio');
const MMD = Object.keys(EXPECT).filter((n) => EXPECT[n].format === 'mermaid');
const load = (n) => sample('diagram/' + n).bytes;
const text = (b) => new TextDecoder().decode(b);
const enc = (s) => new TextEncoder().encode(s);
const cellXml = (c) => serializeXml({ prolog: '', root: c.wrapper || c.holder, epilog: '' });
const allCellXml = (page) => new Map(page.cells.map((c) => [c.id, cellXml(c)]));
const findCell = (page, id) => page.cells.find((c) => c.id === id);

// ---------- drawio: 샘플 ----------
for (const name of DRAWIO) {
  test('drawio 샘플 ' + name + ': 형식 판별, 셀 수, 페이지별 수, 압축 여부가 expected.json 과 일치', () => {
    const f = sample('diagram/' + name);
    const v = validateFile(f);
    assert.equal(v.ok, true, v.message);
    assert.equal(v.format, 'drawio');
    const m = openDrawio(f.bytes, name);
    const e = EXPECT[name];
    assert.equal(m.count(), e.cells);
    assert.deepEqual(m.pages.map((p) => p.count), e.pages);
    assert.deepEqual(m.pages.map((p) => p.compressed), e.compressed);
  });
}

test('drawio: 압축 샘플은 base64 -> raw inflate -> decodeURIComponent 로 풀리고 다시 압축하면 같은 XML', () => {
  const m = openDrawio(load('flow_compressed.drawio'), 'x');
  const b64 = text(load('flow_compressed.drawio')).match(/>([A-Za-z0-9+/=]{40,})</)[1];
  const xml = decompressDiagram(b64);
  assert.ok(xml.startsWith('<mxGraphModel'));
  assert.ok(xml.includes('재고가 있나요?'));
  assert.equal(decompressDiagram(compressDiagram(xml)), xml);
  assert.equal(m.pages[0].cells.length > 10, true);
});

test('drawio: 셀 글(plain, html 라벨의 br, object 래퍼 label)을 읽는다', () => {
  const flow = openDrawio(load('flow_compressed.drawio'), 'x').pages[0];
  assert.equal(findCell(flow, EXPECT['flow_compressed.drawio'].sample.id).text, '재고가 있나요?');
  assert.equal(findCell(flow, 'ship').text, '발송 준비\n(포장)');
  assert.equal(findCell(flow, 'order').text, '주문 넣기'); // <b> 태그는 평문으로
  const org = openDrawio(load('org_uncompressed.drawio'), 'x').pages[0];
  assert.equal(findCell(org, 'dev').text, '개발팀'); // object label
  assert.equal(findCell(org, 'dev').valueAttr, 'label');
  const multi = openDrawio(load('multipage_mixed.drawio'), 'x');
  assert.equal(findCell(multi.pages[1], 'q').text, 'Question');
  assert.deepEqual(multi.pages.map((p) => p.name), ['1. 일정', '2. 질문 답변', '3. 배포']);
});

test('drawio: 자식 셀은 부모 좌표를 누적하고, 모르는 도형(cylinder, swimlane)은 회색 상자', () => {
  const page = openDrawio(load('flow_compressed.drawio'), 'x').pages[0];
  const lay = layoutPage(page);
  const rect = (id) => lay.items.find((it) => it.cell.id === id).rect;
  assert.equal(rect('inner').x - rect('grp').x, 20);
  assert.equal(rect('inner').y - rect('grp').y, 40);
  assert.equal(rect('db').shape, 'unknown');
  assert.equal(rect('grp').shape, 'unknown');
  assert.equal(rect('start').shape, 'ellipse');
  assert.equal(rect('check').shape, 'rhombus');
  assert.equal(rect('ship').shape, 'rounded');
  const edges = lay.items.filter((it) => it.kind === 'edge');
  assert.equal(edges.length, 5);
  const e4 = edges.find((x) => x.cell.id === 'e4');
  assert.ok(e4.pts.length >= 3, 'waypoint 를 지난다');
  const svg = buildDrawioSvg(lay, { doc: fakeDoc(), zoom: 1 });
  const greys = [];
  walk(svg, (e) => { if (e.tag === 'rect' && e.attrs.fill === '#e5e7eb') greys.push(e); });
  assert.equal(greys.length, 2);
});

// ---------- drawio: 수정 -> 저장 -> 다시 열기 ----------
function editAndReopen(name, pageIdx, id, newText) {
  const bytes = load(name);
  const m = openDrawio(bytes, name);
  const page = m.pages[pageIdx];
  const cell = findCell(page, id);
  const before = m.pages.map(allCellXml);
  assert.equal(m.setText(page, cell, newText), true);
  const out = m.save();
  const m2 = openDrawio(out, name);
  return { bytes, out, m, m2, before, after: m2.pages.map(allCellXml), cell2: findCell(m2.pages[pageIdx], id) };
}

test('drawio 수정 저장(압축 샘플): 글이 바뀌어 다시 열리고, 다른 모든 셀의 XML 은 같고, 압축 형태를 유지한다', () => {
  const r = editAndReopen('flow_compressed.drawio', 0, 'check', '재고가 충분한가요?');
  assert.equal(r.cell2.text, '재고가 충분한가요?');
  assert.equal(r.m2.pages[0].compressed, true, '압축 유지');
  assert.equal(r.m2.count(), EXPECT['flow_compressed.drawio'].cells);
  assert.deepEqual(r.m2.pages.map((p) => p.name), ['흐름도']);
  for (const [id, xml] of r.before[0]) {
    if (id === 'check') {
      assert.notEqual(r.after[0].get(id), xml);
      assert.equal(r.after[0].get(id), xml.replace('재고가 있나요?', '재고가 충분한가요?'), '바뀐 것은 value 속성의 글뿐');
    } else assert.equal(r.after[0].get(id), xml, id + ' 셀 변경 없음');
  }
  // 파일에는 압축 글만 있고 평문 mxGraphModel 요소는 없다
  const t = text(r.out);
  assert.ok(!t.includes('<mxGraphModel'));
  assert.ok(!t.includes('충분한가요')); // 압축 안이라 평문으로 보이지 않음
});

test('drawio 수정 저장(비압축 샘플): object 래퍼 label 만 바뀌고 나머지 파일 바이트(CRLF, 들여쓰기, 모르는 속성)는 그대로', () => {
  const r = editAndReopen('org_uncompressed.drawio', 0, 'dev', '개발1팀 & "서버"');
  assert.equal(r.cell2.text, '개발1팀 & "서버"');
  assert.equal(r.m2.pages[0].compressed, false);
  const t = text(r.out);
  assert.ok(t.includes('label="개발1팀 &amp;amp; &quot;서버&quot;"'));
  assert.ok(t.includes('customProp="keep-me"') && t.includes('tooltip="내부 메모"'));
  assert.equal(t.replace('label="개발1팀 &amp;amp; &quot;서버&quot;"', 'label="개발팀"'), text(r.bytes), '글을 되돌리면 원문과 한 글자도 다르지 않음');
  assert.ok(t.includes('\r\n'));
  for (const [id, xml] of r.before[0]) if (id !== 'dev') assert.equal(r.after[0].get(id), xml);
});

test('drawio 수정 저장(다중 페이지): 고친 페이지만 바뀌고, 고치지 않은 압축 페이지는 압축 바이트까지 동일, 압축 여부 유지', () => {
  const name = 'multipage_mixed.drawio';
  const orig = text(load(name));
  // 2페이지(비압축) 수정
  const r = editAndReopen(name, 1, 'r', 'Reply');
  const t = text(r.out);
  assert.deepEqual(r.m2.pages.map((p) => p.compressed), [true, false, true]);
  assert.deepEqual(r.m2.pages.map((p) => p.count), EXPECT[name].pages);
  assert.equal(findCell(r.m2.pages[1], 'r').text, 'Reply');
  assert.equal(t.replace('value="Reply"', 'value="Answer"'), orig);
  // 1페이지(압축) 수정: 3페이지 압축 글은 그대로, 2페이지 평문은 그대로
  const r1 = editAndReopen(name, 0, 'a', '계획');
  const t1 = text(r1.out);
  const b64s = (s) => [...s.matchAll(/<diagram [^>]*>([A-Za-z0-9+/=]{20,})<\/diagram>/g)].map((x) => x[1]);
  const o = b64s(orig);
  const n = b64s(t1);
  assert.equal(o.length, 2);
  assert.equal(n.length, 2);
  assert.notEqual(n[0], o[0], '고친 페이지의 압축 글은 바뀜');
  assert.equal(n[1], o[1], '고치지 않은 압축 페이지는 바이트 동일');
  assert.equal(findCell(r1.m2.pages[0], 'a').text, '계획');
  assert.deepEqual(r1.m2.pages.map((p) => p.compressed), [true, false, true]);
  assert.equal(t1.slice(t1.indexOf('<diagram name="2.')), orig.slice(orig.indexOf('<diagram name="2.')), '2, 3페이지 영역은 원문 그대로');
});

test('drawio: 수정하지 않고 저장하면 비압축 파일은 바이트 동일', () => {
  for (const n of ['org_uncompressed.drawio', 'hostile.drawio']) {
    const b = load(n);
    assert.deepEqual(Array.from(openDrawio(b, n).save()), Array.from(b));
  }
});

test('drawio: 줄바꿈이 있는 글, html 라벨 수정(글과 br 만 있는 라벨)과 서식 있는 라벨 잠금', () => {
  const m = openDrawio(load('flow_compressed.drawio'), 'x');
  const p = m.pages[0];
  const ship = findCell(p, 'ship');
  assert.equal(ship.ro, false);
  m.setText(p, ship, '준비 <1>\n포장 & 발송');
  assert.equal(ship.raw, '준비 &lt;1&gt;<br>포장 &amp; 발송');
  const re = openDrawio(m.save(), 'x').pages[0];
  assert.equal(findCell(re, 'ship').text, '준비 <1>\n포장 & 발송');
  const order = findCell(p, 'order'); // <b> 가 든 서식 라벨
  assert.equal(order.ro, true);
  assert.throws(() => m.setText(p, order, '바꿈'), (e) => !!e.userMessage);
  assert.equal(m.setText(p, findCell(p, 'start'), '시작'), false, '같은 글이면 변경 없음');
});

// ---------- drawio: 형식 판별 ----------
test('detect: .xml 은 루트가 mxfile 일 때만 drawio, 그 밖의 XML 은 거절, .drawio 는 mxGraphModel 루트도 허용', () => {
  const mx = enc('<?xml version="1.0"?>\n<!-- c -->\n<mxfile><diagram id="a" name="p"><mxGraphModel><root/></mxGraphModel></diagram></mxfile>');
  assert.equal(validateFile({ name: 'a.xml', size: mx.length, bytes: mx }).format, 'drawio');
  assert.equal(validateFile({ name: 'a.drawio.xml', size: mx.length, bytes: mx }).format, 'drawio');
  const rss = enc('<?xml version="1.0"?><rss version="2.0"><channel/></rss>');
  const r = validateFile({ name: 'feed.xml', size: rss.length, bytes: rss });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'mismatch');
  const gm = enc('<mxGraphModel><root><mxCell id="0"/></root></mxGraphModel>');
  assert.equal(validateFile({ name: 'a.drawio', size: gm.length, bytes: gm }).ok, true);
  assert.equal(validateFile({ name: 'a.xml', size: gm.length, bytes: gm }).ok, false);
  assert.equal(validateFile({ name: 'a.drawio', size: rss.length, bytes: rss }).ok, false);
  assert.equal(drawioRoot(enc('﻿  <mxfile/>')), 'mxfile');
  for (const n of ['a.mmd', 'b.mermaid']) assert.equal(validateFile({ name: n, size: 10, bytes: enc('graph TD\nA-->B') }).format, 'mermaid');
  assert.equal(DRAWIO_MIME, 'application/vnd.jgraph.mxfile');
});

test('drawio: mxGraphModel 루트 파일 열기·수정·저장', () => {
  const src = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>';
  const m = openDrawio(enc(src), 'x.drawio');
  assert.equal(m.count(), 1);
  m.setText(m.pages[0], m.pages[0].cells[2], 'B');
  assert.equal(text(m.save()), src.replace('value="A"', 'value="B"'));
});

// ---------- drawio: 안전 ----------
test('drawio 거절: DOCTYPE/엔티티, 다른 루트, UTF-8 아님, 너무 큼, 압축 폭탄, 손상된 압축', () => {
  assert.throws(() => openDrawio(enc('<!DOCTYPE x [<!ENTITY a "b">]><mxfile/>'), 'x'), (e) => !!e.userMessage);
  assert.throws(() => openDrawio(enc('<html/>'), 'x'), (e) => !!e.userMessage);
  assert.throws(() => openDrawio(new Uint8Array([0x3c, 0xff, 0xfe, 0x3e]), 'x'), (e) => !!e.userMessage);
  assert.throws(() => openDrawio(new Uint8Array(9 * 1024 * 1024), 'x'), (e) => !!e.userMessage);
  const bomb = Buffer.from(pako.deflateRaw(new Uint8Array(40 * 1024 * 1024))).toString('base64');
  assert.ok(bomb.length < 100000);
  assert.throws(() => openDrawio(enc('<mxfile><diagram name="b">' + bomb + '</diagram></mxfile>'), 'x'), (e) => /너무 커/.test(e.userMessage));
  assert.throws(() => openDrawio(enc('<mxfile><diagram name="b">AAAAAAAAAAAAAAAA</diagram></mxfile>'), 'x'), (e) => !!e.userMessage);
  assert.throws(() => openDrawio(enc('<mxfile></mxfile>'), 'x'), (e) => !!e.userMessage);
});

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
const ALLOWED_TAGS = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'text', 'tspan']);

test('악성 drawio: SVG 에 허용 밖 요소, on* 속성, href, url(, javascript: 가 없고 악성 글은 글자로만 들어가며 html 라벨의 script 는 사라진다', () => {
  const m = openDrawio(load('hostile.drawio'), 'hostile.drawio');
  const page = m.pages[0];
  assert.equal(findCell(page, 'h1').text.includes('<script'), false);
  assert.equal(findCell(page, 'h1').text.includes('window.__pwn=1'), false, 'script 안의 글까지 버림');
  assert.equal(findCell(page, 'h1').text, '안녕 굵게');
  assert.equal(findCell(page, 'h2').text, '그림 라벨');
  assert.ok(findCell(page, 'h3').text.includes('<script>'), 'html=0 글은 있는 그대로 글자로(textContent)');
  const lay = layoutPage(page);
  const svg = buildDrawioSvg(lay, { doc: fakeDoc(), zoom: 1, selectedIdx: 1 });
  let nodes = 0;
  const fills = [];
  walk(svg, (e) => {
    nodes++;
    assert.ok(ALLOWED_TAGS.has(e.tag), '허용 밖 요소 ' + e.tag);
    for (const [k, v] of Object.entries(e.attrs)) {
      assert.ok(!/^on/i.test(k), '이벤트 속성 ' + k);
      assert.ok(!/^(href|xlink:href|style|src)$/i.test(k), '금지 속성 ' + k);
      assert.ok(!/url\s*\(|javascript:|data:/i.test(v), '속성 ' + k + '=' + v);
      assert.ok(k === 'aria-label' || !/<script/i.test(v), '속성 ' + k);
    }
    if (e.tag === 'rect' || e.tag === 'ellipse' || e.tag === 'polygon') fills.push(e.attrs.fill);
  });
  assert.ok(nodes > 10);
  assert.ok(fills.every((f) => /^#[0-9a-f]{3,8}$|^[a-z]+$/i.test(f)), fills.join());
  assert.ok(fills.includes('#00ff00') || fills.includes('#ffffff'));
  // 링크(object link=javascript:)는 읽지도 그리지도 않는다
  let all = '';
  walk(svg, (e) => { all += e.textContent + Object.values(e.attrs).join(' '); });
  assert.ok(!/javascript:/.test(all));
});

test('htmlToPlain: script/style 통째 제거, 태그 제거, 엔티티, 줄바꿈', () => {
  assert.equal(htmlToPlain('<script>x()</script>가<br>나<div>다</div>&amp;&lt;b&gt;&nbsp;끝'), '가\n나\n다\n&<b> 끝');
  assert.equal(htmlToPlain('<style>a{}</style>글<img src=x onerror=1>'), '글');
  assert.equal(htmlToPlain('<scr'), '');
  assert.equal(htmlToPlain(null), '');
  assert.deepEqual(wrapLabel('가'.repeat(30), 60, 12, 3).length, 3);
});

// ---------- Mermaid ----------
test('Mermaid 샘플 파일: .mmd 로 열 수 있고, 악성 샘플의 지시문은 제거된다', () => {
  for (const n of MMD) {
    const f = sample('diagram/' + n);
    assert.equal(validateFile(f).ok, true);
    assert.equal(validateFile(f).format, 'mermaid');
  }
  const h = text(load('hostile.mmd'));
  assert.ok(h.includes('%%{init'));
  const s = stripDirectives(h);
  assert.ok(!s.includes('%%{') && !s.includes('themeCSS') && !s.includes('securityLevel'));
  assert.ok(s.includes('flowchart LR'));
  assert.ok(s.includes('click A callback'), 'click 줄은 남긴다(strict 모드가 막는다, 브라우저 시험으로 확인)');
});

test('stripDirectives: 여러 줄 지시문, 여러 개, frontmatter config 블록(제목은 유지)', () => {
  assert.equal(stripDirectives('%%{init:\n{"theme":"dark"}\n}%%\ngraph TD\nA-->B'), '\ngraph TD\nA-->B');
  assert.equal(stripDirectives('%%{init: {"a":1}}%%%%{ wrap }%%x'), 'x');
  const fm = stripDirectives('---\ntitle: 제목\nconfig:\n  themeCSS: "body{x}"\n  theme: dark\n---\ngraph TD\nA-->B');
  assert.ok(fm.includes('title: 제목') && !fm.includes('config') && !fm.includes('themeCSS') && fm.includes('graph TD'));
  assert.equal(stripDirectives('---\nconfig:\n  theme: dark\n---\ngraph TD'), 'graph TD');
  assert.equal(stripDirectives('graph TD\r\nA-->B'), 'graph TD\nA-->B');
});

const HOSTILE_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" id="mmd-1" viewBox="0 0 100 100" onload="alert(1)">',
  '<style>@import url(http://evil.example/a.css);#mmd-1 .node{fill:red;background:url(http://evil.example/x)}body{background:red}#mmd-1 .ok{stroke:#333;fill:url(#grad)}#mmd-1 a{position:fixed;top:0}</style>',
  '<script>window.__pwn=1</script>',
  '<g onclick="alert(2)" class="node" style="fill:url(javascript:1);stroke:#123;position:fixed"><rect x="1" y="1" width="10" height="10" fill="url(http://evil.example/p)" stroke="url(#grad)"/>',
  '<foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="alert(3)"/>가짜</div></foreignObject>',
  '<a href="javascript:alert(4)" xlink:href="javascript:alert(5)"><text x="1" y="2" href="javascript:alert(6)">링크 글 &lt;script&gt;</text></a>',
  '<use href="#x"/><image href="http://evil.example/i.png"/><iframe src="x"/><animate attributeName="href" values="javascript:alert(7)"/><set attributeName="onclick" to="alert(8)"/>',
  '<path d="M0 0L10 10" marker-end="url(#arrow)" data-x="data:text/html,abc"/></g>',
  '<defs><linearGradient id="grad"><stop offset="0" stop-color="red"/></linearGradient></defs>',
  '</svg>',
].join('');

test('sanitizeSvg: 악성 SVG 에서 script, foreignObject, image, use, on*, href, 외부 url(, javascript: 를 모두 제거하고 정상 부분은 남긴다', () => {
  const t = sanitizeSvg(HOSTILE_SVG);
  const out = treeToString(t);
  for (const bad of ['<script', 'foreignObject', '<image', '<use', '<iframe', '<animate', '<set', 'onload', 'onclick', 'onerror', 'href', 'javascript:', 'evil.example', 'data:text', '@import', 'position', 'body{']) {
    assert.ok(!out.includes(bad), '남아 있음: ' + bad + '\n' + out);
  }
  assert.ok(out.includes('<g class="node"'), 'g 와 class 유지');
  assert.ok(out.includes('stroke:#123'), '안전한 style 선언은 유지');
  assert.ok(out.includes('#mmd-1 .ok{stroke:#333;fill:url(#grad)}'), '자기 SVG 범위의 CSS 와 #조각 url 은 유지');
  assert.ok(out.includes('marker-end="url(#arrow)"'));
  assert.ok(out.includes('stroke="url(#grad)"'));
  assert.ok(out.includes('링크 글 &lt;script&gt;'), '글은 글자로(이스케이프) 남는다');
  assert.ok(out.includes('<linearGradient id="grad"><stop'), '허용 요소 유지');
  assert.ok(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" id="mmd-1" viewBox/.test(out));
});

test('sanitizeSvg: svg 가 아니거나 XML 이 깨진 입력은 던진다, 너무 깊은 중첩도 안전', () => {
  assert.throws(() => sanitizeSvg('<html><body/></html>'));
  assert.throws(() => sanitizeSvg('<svg><g></svg>'));
  assert.throws(() => sanitizeSvg('<!DOCTYPE svg [<!ENTITY a "b">]><svg/>'));
  assert.throws(() => sanitizeSvg('<svg>' + '<g>'.repeat(400) + '</g>'.repeat(400) + '</svg>'));
});

test('sanitizeCss / sanitizeDeclarations', () => {
  assert.equal(sanitizeDeclarations('fill:red;position:fixed;stroke:url(http://x/y);background:url(javascript:1);color:#fff'), 'fill:red;color:#fff');
  assert.equal(sanitizeDeclarations('x:expression(alert(1));fill:blue'), 'fill:blue');
  const css = sanitizeCss('#m{font:16px sans-serif}#m .a,#m .b{fill:red}.x{fill:blue}html #m{x:y}@media print{#m{a:b}}@keyframes dash{from{stroke-dashoffset:9}to{stroke-dashoffset:0}}@import "x";#m .c{fill:url(http://e/x)}', 'm');
  assert.ok(css.includes('#m{font:16px sans-serif}'));
  assert.ok(css.includes('#m .a,#m .b{fill:red}'));
  assert.ok(css.includes('@keyframes dash{from{stroke-dashoffset:9}to{stroke-dashoffset:0}}'));
  assert.ok(!css.includes('.x{') && !css.includes('html #m') && !css.includes('@media') && !css.includes('@import') && !css.includes('evil') && !css.includes('url(http'));
  assert.ok(!css.includes('#m .c'), '외부 url 이 든 선언만 있는 규칙은 사라짐');
});

test('Mermaid 설정: strict, 글 50000, 선 500, htmlLabels 끔, 자동 시작 없음, unsafe-eval 없음', () => {
  assert.equal(MERMAID_CONFIG.securityLevel, 'strict');
  assert.equal(MERMAID_CONFIG.startOnLoad, false);
  assert.equal(MERMAID_CONFIG.maxTextSize, 50000);
  assert.equal(MERMAID_CONFIG.maxEdges, 500);
  assert.equal(MERMAID_CONFIG.htmlLabels, false);
  assert.equal(MERMAID_CONFIG.flowchart.htmlLabels, false);
  assert.equal(MERMAID_MAX_TEXT, 50000);
  assert.equal(MERMAID_MAX_EDGES, 500);
  assert.ok(!/unsafe-eval/.test(fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8').replace(/wasm-unsafe-eval/g, '')), "CSP 에 'unsafe-eval' 을 넣지 않는다");
});

test('다이어그램 소스에 innerHTML, outerHTML, insertAdjacentHTML, document.write, eval, new Function 이 없다', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'src/diagram'))) {
    const s = fs.readFileSync(path.join(ROOT, 'src/diagram', f), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function/.test(s), f);
  }
});

// ---------- mermaid 버전 고정, elkjs 없음, 사전 캐시 ----------
test('mermaid 는 11.13.x 로 정확히 고정되어 있고 elkjs(EPL/GPL)는 의존 트리, 잠금 파일, 설치 폴더, 빌드 산출물 어디에도 없다', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.dependencies.mermaid, /^11\.13\.\d+$/, '^ 나 ~ 없이 11.13.x 고정');
  const inst = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/mermaid/package.json'), 'utf8'));
  assert.match(inst.version, /^11\.13\./);
  assert.equal(inst.dependencies.elkjs, undefined);
  assert.ok(!fs.existsSync(path.join(ROOT, 'node_modules/elkjs')));
  assert.ok(!fs.existsSync(path.join(ROOT, 'node_modules/@mermaid-js/layout-elk')));
  const lock = fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8');
  assert.ok(!/elkjs|layout-elk/.test(lock));
  const { results } = collect();
  assert.ok(results.some((r) => r.name === 'mermaid'), '의존 트리 검사에 mermaid 가 들어 있다');
  assert.ok(!results.some((r) => /elk/i.test(r.name)), 'elk 계열 패키지 없음');
  const dist = path.join(ROOT, 'dist/assets');
  if (fs.existsSync(dist)) {
    for (const f of fs.readdirSync(dist).filter((x) => /\.(js|mjs)$/.test(x))) {
      const s = fs.readFileSync(path.join(dist, f), 'utf8');
      assert.ok(!/elkjs|elk\.bundled|new ELK\b|layout-elk/.test(s), 'dist 에 elk: ' + f);
    }
  }
});

test('빌드본이 있으면: mermaid 조각은 서비스 워커 사전 캐시에서 빠지고(지연 목록에 있음), 사전 캐시 증가는 1.5MB 이하, 첫 화면 번들 증가는 300KB(gzip) 이하', async () => {
  const sw = path.join(ROOT, 'dist/sw.js');
  if (!fs.existsSync(sw)) return;
  const zlib = await import('node:zlib');
  const s = fs.readFileSync(sw, 'utf8');
  const lazy = JSON.parse(/const LAZY = new Set\((.*)\);/.exec(s)[1]);
  const pre = JSON.parse(/const PRECACHE = (.*);/.exec(s)[1]);
  assert.ok(lazy.some((u) => /mermaid\.core/.test(u)), 'mermaid 본체가 지연 목록에');
  assert.ok(lazy.some((u) => /cytoscape/.test(u)));
  assert.ok(lazy.length > 20);
  for (const u of pre) assert.ok(!/mermaid\.core|cytoscape|katex|Diagram-|cynefin|dagre/i.test(u), '사전 캐시에 mermaid 조각: ' + u);
  for (const u of lazy) assert.ok(!pre.includes(u));
  const size = (u) => fs.statSync(path.join(ROOT, 'dist', decodeURIComponent(u.slice(2)))).size;
  const preTotal = pre.filter((u) => u !== './').reduce((a, u) => a + size(u), 0);
  const BASE_PRECACHE = 9944462; // 12단계 시작 때(마인드맵까지) 측정
  assert.ok(preTotal - BASE_PRECACHE <= 1.5 * 1024 * 1024, '사전 캐시 증가 ' + (preTotal - BASE_PRECACHE));
  const html = fs.readFileSync(path.join(ROOT, 'dist/index.html'), 'utf8');
  const entry = /assets\/(index-[\w-]+\.js)/.exec(html)[1];
  const gz = zlib.gzipSync(fs.readFileSync(path.join(ROOT, 'dist/assets', entry))).length;
  const BASE_GZ = 75771;
  assert.ok(gz - BASE_GZ <= 300 * 1024, '첫 화면 번들 gzip 증가 ' + (gz - BASE_GZ));
  assert.ok(!fs.readFileSync(path.join(ROOT, 'dist/assets', entry), 'utf8').includes('mermaid.core'), '첫 화면 번들에 mermaid 없음');
});
