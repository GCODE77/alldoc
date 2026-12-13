// 35A 워드: 다단, 워터마크, 기본 도형. 저장한 뒤 다시 열어 유지되는지와 손대지 않은 부분이 그대로인지 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { openPackage } from '../src/docx/pkg.js';
import { sample } from './helpers.js';
import { h } from '../src/docx/vnode.js';
import { parseXml } from '../src/mindmap/xmlmini.js';
import { findWatermark, addWatermark, removeWatermark } from '../src/docx/watermark.js';
import { newShapeAttrs, shapeAttrs, shapeRunXml, parseShapeRun, shapeCss, shapeSig } from '../src/docx/shapes.js';
import { cleanStyle } from '../src/docx/dom.js';

const openB = (b) => openPackage(b, { makeUrl: () => 'blob:test' });
const open = (n) => openB(sample('docx/' + n + '.docx').bytes);
const partOf = async (bytes, name) => { const f = (await JSZip.loadAsync(bytes)).file(name); return f ? f.async('string') : null; };
const wellFormed = (x) => { parseXml(x); return true; };
const shapesIn = (blocks) => {
  const out = [];
  const walk = (n) => { if (!n || typeof n !== 'object') return; if (n.a['data-shp'] !== undefined) out.push(n); n.c.forEach(walk); };
  blocks.forEach(walk);
  return out;
};

test('다단: 2단으로 저장하면 w:cols num=2, 다시 열면 2, 1단으로 돌리면 num 이 빠진다', async () => {
  const pkg = await open('ko_text');
  assert.equal(pkg.getCols().num, 1);
  pkg.setCols(2);
  const out = await pkg.save(pkg.blocks);
  const d = await partOf(out, 'word/document.xml');
  assert.ok(wellFormed(d));
  assert.match(d, /<w:cols\b[^>]*w:num="2"/);
  assert.equal(pkg.lastStats.regen, 0, '본문 문단은 그대로');
  const p2 = await openB(out);
  assert.equal(p2.getCols().num, 2);
  p2.setCols(3);
  const p3 = await openB(await p2.save(p2.blocks));
  assert.equal(p3.getCols().num, 3);
  p3.setCols(1);
  const d4 = await partOf(await p3.save(p3.blocks), 'word/document.xml');
  assert.doesNotMatch(d4, /w:num=/);
  // sectPr 자식 순서: cols 는 pgMar 뒤
  const sect = /<w:sectPr\b[\s\S]*<\/w:sectPr>/.exec(d)[0];
  assert.ok(sect.indexOf('<w:cols') > sect.indexOf('<w:pgMar'));
});

test('워터마크: 머리글이 없는 문서에 넣으면 머리글 파트가 생기고, 다시 열면 같은 글이 읽힌다', async () => {
  const pkg = await open('ko_text');
  assert.equal(await pkg.getWatermark(), null);
  await pkg.setWatermark('초안');
  const out = await pkg.save(pkg.blocks);
  const zip = await JSZip.loadAsync(out);
  const hdrName = Object.keys(zip.files).find((n) => /^word\/header\d+\.xml$/.test(n));
  assert.ok(hdrName);
  const hx = await zip.file(hdrName).async('string');
  assert.ok(wellFormed(hx));
  assert.match(hx, /PowerPlusWaterMarkObject/);
  assert.match(hx, /xmlns:v="urn:schemas-microsoft-com:vml"/);
  assert.match(hx, /xmlns:o="urn:schemas-microsoft-com:office:office"/);
  assert.match(await zip.file('[Content_Types].xml').async('string'), new RegExp(hdrName.replace('word/', '')));
  const p2 = await openB(out);
  assert.equal(await p2.getWatermark(), '초안');
  // 바꾸기, 빼기
  await p2.setWatermark('대외비 <A&B>');
  const p3 = await openB(await p2.save(p2.blocks));
  assert.equal(await p3.getWatermark(), '대외비 <A&B>');
  await p3.setWatermark(null);
  const p4 = await openB(await p3.save(p3.blocks));
  assert.equal(await p4.getWatermark(), null);
});

test('워터마크가 있는 머리글도 머리글 글을 고칠 수 있고 워터마크는 남는다', async () => {
  const pkg = await open('ko_text');
  await pkg.setWatermark('초안');
  const p2 = await openB(await pkg.save(pkg.blocks));
  const hf = await p2.getHeaderFooter('header');
  assert.equal(hf.simple, true);
  await p2.setHeaderFooter('header', ['머리글 글']);
  const p3 = await openB(await p2.save(p2.blocks));
  assert.equal(await p3.getWatermark(), '초안');
  assert.deepEqual((await p3.getHeaderFooter('header')).lines, ['머리글 글']);
});

test('watermark.js: 문단 모양별 넣기와 빼기가 정확하다', () => {
  const base = '<?xml version="1.0"?>\n<w:hdr xmlns:w="x"><w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr><w:r><w:t>머리</w:t></w:r></w:p></w:hdr>';
  const a = addWatermark(base, '초안');
  assert.ok(wellFormed(a));
  assert.equal(findWatermark(a).text, '초안');
  assert.ok(a.indexOf('PowerPlus') > a.indexOf('</w:pPr>'));
  const b = removeWatermark(a);
  assert.ok(b.includes('<w:r><w:t>머리</w:t></w:r>'));
  assert.ok(!b.includes('PowerPlus'));
  const empty = addWatermark('<w:hdr xmlns:w="x"><w:p/></w:hdr>', 'X');
  assert.ok(wellFormed(empty));
  assert.equal(findWatermark(empty).text, 'X');
  const none = addWatermark('<w:hdr xmlns:w="x"></w:hdr>', 'Y');
  assert.ok(wellFormed(none));
  assert.equal(findWatermark(none).text, 'Y');
});

test('도형 4종을 넣어 저장하면 wps 도형이 생기고, 다시 열면 같은 종류·위치·크기·색·글로 읽힌다', async () => {
  const pkg = await open('ko_text');
  const blocks = pkg.blocks;
  const kinds = ['rect', 'ellipse', 'arrow', 'textbox'];
  kinds.forEach((k, i) => {
    const a = newShapeAttrs(k, 10 + i * 30, 5 + i);
    if (k === 'rect') a['data-fill'] = 'FF0000';
    if (k === 'ellipse') { a['data-fill'] = 'none'; a['data-line'] = '00FF00'; }
    if (k === 'textbox') a['data-txt'] = '첫 줄 <&>\n둘째 줄';
    blocks.push(h('p', {}, [h('span', shapeAttrs(a), a['data-txt'] ? [a['data-txt']] : [])]));
  });
  const out = await pkg.save(blocks);
  const d = await partOf(out, 'word/document.xml');
  assert.ok(wellFormed(d));
  assert.equal((d.match(/<wps:wsp>/g) || []).length, 4);
  assert.match(d, /prst="rightArrow"/);
  assert.match(d, /txBox="1"/);
  const ids = [...d.matchAll(/<wp:docPr id="(\d+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'docPr id 가 겹치지 않는다');
  const p2 = await openB(out);
  const sh = shapesIn(p2.blocks);
  assert.deepEqual(sh.map((s) => s.a['data-shp']), kinds);
  assert.equal(sh[0].a['data-fill'], 'FF0000');
  assert.equal(sh[1].a['data-fill'], 'none');
  assert.equal(sh[1].a['data-line'], '00FF00');
  assert.equal(sh[2].a['data-x'], '70');
  assert.equal(sh[3].a['data-txt'], '첫 줄 <&>\n둘째 줄');
  assert.equal(sh[3].a['data-w'], '200');
  // 그대로 다시 저장하면 문서가 글자 그대로 같다
  const out2 = await p2.save(p2.blocks);
  assert.equal(await partOf(out2, 'word/document.xml'), d);
  assert.equal(p2.lastStats.regen, 0);
});

test('도형 옮기기·크기·색 바꾸기·지우기가 저장 후에도 유지되고, 다른 문단은 그대로다', async () => {
  const pkg = await open('ko_text');
  const a = newShapeAttrs('rect', 0, 0);
  pkg.blocks.push(h('p', {}, [h('span', shapeAttrs(a), [])]));
  const p2 = await openB(await pkg.save(pkg.blocks));
  const s = shapesIn(p2.blocks)[0];
  Object.assign(s.a, { 'data-x': '55', 'data-y': '40', 'data-w': '300', 'data-h': '20', 'data-fill': '123456', 'data-line': 'none' });
  const p3 = await openB(await p2.save(p2.blocks));
  assert.equal(p2.lastStats.regen, 1);
  const s3 = shapesIn(p3.blocks)[0];
  assert.deepEqual(['data-x', 'data-y', 'data-w', 'data-h', 'data-fill', 'data-line'].map((k) => s3.a[k]), ['55', '40', '300', '20', '123456', 'none']);
  // 지우기
  const last = p3.blocks[p3.blocks.length - 1];
  last.c = last.c.filter((n) => typeof n === 'string' || n.a['data-shp'] === undefined);
  const d4 = await partOf(await p3.save(p3.blocks), 'word/document.xml');
  assert.ok(!d4.includes('<wps:wsp>'));
  assert.equal(p3.lastStats.regen, 1);
});

test('워드식 도형 XML(mc:AlternateContent, 스타일 색)을 읽고, 안 고치면 원문 그대로 둔다', () => {
  const run = '<w:r xmlns:w="w" xmlns:mc="mc" xmlns:wp="wp" xmlns:wps="wps" xmlns:a="a"><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wp:positionH relativeFrom="margin"><wp:posOffset>952500</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>95250</wp:posOffset></wp:positionV><wp:extent cx="1905000" cy="952500"/><wp:docPr id="7" name="Oval 7"/><a:graphic><a:graphicData><wps:wsp><wps:cNvSpPr/><wps:spPr><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom></wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent></w:r>';
  const a = parseShapeRun(parseXml(run).root);
  assert.equal(a['data-shp'], 'ellipse');
  assert.equal(a['data-x'], '100');
  assert.equal(a['data-y'], '10');
  assert.equal(a['data-w'], '200');
  assert.equal(a['data-rh'], 'margin');
  assert.equal(a['data-dpid'], '7');
  assert.equal(shapeRunXml(a, run, 99), run);
  a['data-x'] = '20';
  const nx = shapeRunXml(a, run, 99);
  assert.notEqual(nx, run);
  assert.match(nx, /relativeFrom="margin"><wp:posOffset>190500</);
  assert.match(nx, /<wp:docPr id="7"/);
  assert.ok(shapeSig(a));
  // 지원하지 않는 모양(하트 등)은 편집하지 않는다(원문 칩으로 남음). 별·회전·그룹은 36A 부터 편집 대상
  assert.equal(parseShapeRun(parseXml(run.replace('prst="ellipse"', 'prst="heart"')).root), null);
});

test('도형 화면 CSS 는 문서 안전 검사(cleanStyle)를 통과한다', () => {
  for (const k of ['rect', 'ellipse', 'arrow', 'textbox']) {
    const css = shapeCss(newShapeAttrs(k));
    assert.equal(cleanStyle(css), css, k);
  }
});
