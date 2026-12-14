// 36A 워드: 구역 나누기와 구역별 단, 첫 쪽·짝수 쪽 머리글 워터마크, 그림 워터마크, 도형 회전·새 모양·그룹.
// 저장한 뒤 다시 열어 유지되는지와 손대지 않은 부분이 그대로인지 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { openPackage } from '../src/docx/pkg.js';
import { sample } from './helpers.js';
import { h } from '../src/docx/vnode.js';
import { parseXml } from '../src/mindmap/xmlmini.js';
import { sectInfo, setSectType, setSectCols, cloneSect, pprWithSect, pprWithoutSect } from '../src/docx/sections.js';
import { newShapeAttrs, shapeAttrs, shapeCss, parseShapeRun, parseGroupRun, makeGroup, splitGroup, shapeRunXml } from '../src/docx/shapes.js';
import { findWatermark, fitPicture } from '../src/docx/watermark.js';
import { cleanStyle } from '../src/docx/dom.js';

const openB = (b) => openPackage(b, { makeUrl: () => 'blob:test' });
const open = (n) => openB(sample('docx/' + n + '.docx').bytes);
const partOf = async (bytes, name) => { const f = (await JSZip.loadAsync(bytes)).file(name); return f ? f.async('string') : null; };
const wellFormed = (x) => { parseXml(x); return true; };
const firstP = (blocks) => blocks.find((b) => b && b.t === 'p');
const shapesIn = (blocks) => {
  const out = [];
  const walk = (n) => { if (!n || typeof n !== 'object') return; if (n.a['data-shp'] !== undefined) out.push(n); n.c.forEach(walk); };
  blocks.forEach(walk);
  return out;
};
const withAttr = (v, k, val) => ({ ...v, a: { ...v.a, [k]: val } });

test('구역 도우미: 종류·단 바꾸기, pPr 안 sectPr 는 끝(pPrChange 앞)에 들어가고 뺄 수 있다', () => {
  const s0 = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440"/></w:sectPr>';
  assert.deepEqual(sectInfo(s0), { type: 'nextPage', cols: 1, space: 720 });
  const s1 = setSectType(s0, 'continuous');
  assert.match(s1, /^<w:sectPr><w:type w:val="continuous"\/><w:pgSz/);
  assert.equal(sectInfo(s1).type, 'continuous');
  assert.doesNotMatch(setSectType(s1, 'nextPage'), /w:type/);
  const s2 = setSectCols(s1, 2);
  assert.equal(sectInfo(s2).cols, 2);
  assert.ok(s2.indexOf('<w:cols') > s2.indexOf('<w:pgMar'));
  assert.equal(sectInfo(setSectCols(s2, 1)).cols, 1);
  const p = pprWithSect('<w:pPr><w:jc w:val="center"/><w:pPrChange w:id="1"><w:pPr/></w:pPrChange></w:pPr>', s0);
  assert.ok(p.indexOf('<w:sectPr>') > p.indexOf('<w:jc') && p.indexOf('<w:sectPr>') < p.indexOf('<w:pPrChange'));
  assert.equal(pprWithSect('', s0), '<w:pPr>' + s0 + '</w:pPr>');
  assert.equal(pprWithoutSect('<w:pPr>' + s0 + '</w:pPr>'), '');
  assert.doesNotMatch(cloneSect('<w:sectPr w:rsidR="00AB"><w:pgSz/></w:sectPr>'), /rsid/);
});

test('구역 나누기(이어서): 문단 pPr 에 sectPr 가 생기고 뒤 구역은 continuous, 다시 열면 그대로 읽힌다', async () => {
  const pkg = await open('ko_text');
  const i = pkg.blocks.findIndex((b) => b && b.t === 'p');
  const sx = pkg.ctx.keep(cloneSect(pkg.sectXml()));
  pkg.blocks[i] = withAttr(pkg.blocks[i], 'data-sx', sx);
  pkg.setSectXml(setSectType(pkg.sectXml(), 'continuous'));
  const out = await pkg.save(pkg.blocks);
  const d = await partOf(out, 'word/document.xml');
  assert.ok(wellFormed(d));
  assert.equal(pkg.lastStats.regen, 1, '구역 끝 문단만 새로 씀');
  assert.equal((d.match(/<w:sectPr\b/g) || []).length, 2);
  assert.match(d, /<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*<w:pPr>(?:(?!<\/w:pPr>)[\s\S])*<w:sectPr\b/);
  const bodySect = /<w:sectPr\b(?:(?!<w:sectPr)[\s\S])*<\/w:sectPr>\s*<\/w:body>/.exec(d)[0];
  assert.match(bodySect, /<w:type w:val="continuous"\/>/);
  const p2 = await openB(out);
  assert.ok(firstP(p2.blocks).a['data-sx'] !== undefined);
  assert.equal(sectInfo(p2.ctx.raw[Number(firstP(p2.blocks).a['data-sx'])]).type, 'nextPage');
  assert.equal(p2.sectCount(), 2);
  // 그대로 다시 저장하면 같은 글자
  const out2 = await p2.save(p2.blocks);
  assert.equal(await partOf(out2, 'word/document.xml'), d);
  assert.equal(p2.lastStats.regen, 0);
  // 구역 끝 표시를 지우면(구역 나누기 삭제) sectPr 가 하나로 돌아간다
  const bi = p2.blocks.findIndex((b) => b && b.t === 'p');
  const a = { ...p2.blocks[bi].a };
  delete a['data-sx'];
  p2.blocks[bi] = { ...p2.blocks[bi], a };
  const d3 = await partOf(await p2.save(p2.blocks), 'word/document.xml');
  assert.equal((d3.match(/<w:sectPr\b/g) || []).length, 1);
});

test('구역별 단: 첫 구역만 2단, 마지막 구역은 1단으로 저장된다. 복제된 구역 표시는 하나만 남는다', async () => {
  const pkg = await open('long');
  const ps = pkg.blocks.map((b, i) => (b && b.t === 'p' ? i : -1)).filter((i) => i >= 0);
  assert.ok(ps.length >= 3);
  const sx = pkg.ctx.keep(setSectCols(cloneSect(pkg.sectXml()), 2));
  pkg.blocks[ps[0]] = withAttr(pkg.blocks[ps[0]], 'data-sx', sx);
  pkg.blocks[ps[1]] = withAttr(pkg.blocks[ps[1]], 'data-sx', sx); // 문단 나누기로 복제된 경우
  const out = await pkg.save(pkg.blocks);
  const d = await partOf(out, 'word/document.xml');
  assert.ok(wellFormed(d));
  assert.equal((d.match(/<w:sectPr\b/g) || []).length, 2, '복제는 하나만');
  const p2 = await openB(out);
  const ends = p2.blocks.filter((b) => b && b.t === 'p' && b.a['data-sx'] !== undefined);
  assert.equal(ends.length, 1);
  assert.equal(ends[0], p2.blocks[ps[1]], '뒤쪽 문단이 구역 끝');
  assert.equal(sectInfo(p2.ctx.raw[Number(ends[0].a['data-sx'])]).cols, 2);
  assert.equal(p2.getCols().num, 1);
});

test('워터마크: 첫 쪽 다른 머리글(titlePg)과 짝수 쪽 머리글(evenAndOddHeaders)에도 들어가고 지우면 모두 빠진다', async () => {
  const pkg = await open('ko_text');
  pkg.setSectXml(pkg.sectXml().replace(/<\/w:sectPr>$/, '<w:titlePg/></w:sectPr>').replace(/<w:sectPr([^>]*)\/>$/, '<w:sectPr$1><w:titlePg/></w:sectPr>'));
  pkg.evenOdd = true;
  assert.deepEqual(pkg.watermarkTypes(), ['default', 'first', 'even']);
  await pkg.setWatermark('대외비');
  const out = await pkg.save(pkg.blocks);
  const zip = await JSZip.loadAsync(out);
  const d = await zip.file('word/document.xml').async('string');
  const types = [...d.matchAll(/<w:headerReference w:type="(\w+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(types, ['default', 'even', 'first']);
  const hdrs = Object.keys(zip.files).filter((n) => /^word\/header\d+\.xml$/.test(n));
  assert.equal(hdrs.length, 3);
  for (const n of hdrs) {
    const x = await zip.file(n).async('string');
    assert.ok(wellFormed(x), n);
    assert.equal(findWatermark(x).text, '대외비', n);
  }
  const ct = await zip.file('[Content_Types].xml').async('string');
  for (const n of hdrs) assert.match(ct, new RegExp(n.replace('word/', '')));
  const p2 = await openB(out);
  p2.evenOdd = true;
  assert.equal(await p2.getWatermark(), '대외비');
  await p2.setWatermark(null);
  const z3 = await JSZip.loadAsync(await p2.save(p2.blocks));
  for (const n of hdrs) assert.equal(findWatermark(await z3.file(n).async('string')), null, n);
});

test('그림 워터마크: 머리글 관계·그림 파일·콘텐츠 형식이 생기고, 다시 열면 같은 그림(흐리게)이 읽힌다', async () => {
  const pkg = await open('ko_text');
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  await pkg.setPictureWatermark(png, 'png', 800, 400, true);
  const out = await pkg.save(pkg.blocks);
  const zip = await JSZip.loadAsync(out);
  const hdr = Object.keys(zip.files).find((n) => /^word\/header\d+\.xml$/.test(n));
  const hx = await zip.file(hdr).async('string');
  assert.ok(wellFormed(hx));
  assert.match(hx, /WordPictureWatermark/);
  assert.match(hx, /gain="19661f" blacklevel="22938f"/);
  assert.match(hx, /xmlns:r="/);
  const rid = /<v:imagedata r:id="([^"]+)"/.exec(hx)[1];
  const rels = await zip.file(hdr.replace('word/', 'word/_rels/') + '.rels').async('string');
  assert.ok(wellFormed(rels));
  assert.match(rels, new RegExp('Id="' + rid + '"[^>]*Target="media/watermark1.png"'));
  assert.deepEqual([...(await zip.file('word/media/watermark1.png').async('uint8array'))], [...png]);
  assert.match(await zip.file('[Content_Types].xml').async('string'), /Extension="png"/i);
  const p2 = await openB(out);
  const info = await p2.getWatermarkInfo();
  assert.equal(info.kind, 'image');
  assert.equal(info.washout, true);
  assert.deepEqual([...info.bytes], [...png]);
  assert.equal(await p2.getWatermark(), null, '글자 워터마크는 아님');
  // 글자 워터마크로 바꾸면 그림 워터마크는 빠진다
  await p2.setWatermark('초안');
  const z3 = await JSZip.loadAsync(await p2.save(p2.blocks));
  const hx3 = await z3.file(hdr).async('string');
  assert.doesNotMatch(hx3, /WordPictureWatermark/);
  assert.equal(findWatermark(hx3).text, '초안');
  assert.deepEqual(fitPicture(800, 400), { w: 400, h: 200 });
});

test('도형: 별·선·둥근 사각형·삼각형과 회전이 저장 후 그대로 읽히고, 안 고치면 글자 그대로다', async () => {
  const pkg = await open('ko_text');
  const kinds = ['star', 'line', 'roundrect', 'triangle'];
  kinds.forEach((k, i) => {
    const a = newShapeAttrs(k, 10 + i * 40, 5);
    if (k === 'star') a['data-rot'] = '45';
    if (k === 'triangle') { a['data-rot'] = '300'; a['data-fill'] = '00AA00'; }
    if (k === 'line') a['data-line'] = 'FF0000';
    pkg.blocks.push(h('p', {}, [h('span', shapeAttrs(a), [])]));
  });
  const out = await pkg.save(pkg.blocks);
  const d = await partOf(out, 'word/document.xml');
  assert.ok(wellFormed(d));
  for (const p of ['star5', 'line', 'roundRect', 'triangle']) assert.match(d, new RegExp('prst="' + p + '"'));
  assert.match(d, /<a:xfrm rot="2700000">/);
  assert.match(d, /<a:xfrm rot="18000000">/);
  const p2 = await openB(out);
  const sh = shapesIn(p2.blocks);
  assert.deepEqual(sh.map((s) => s.a['data-shp']), kinds);
  assert.equal(sh[0].a['data-rot'], '45');
  assert.equal(sh[3].a['data-rot'], '300');
  assert.equal(sh[3].a['data-fill'], '00AA00');
  assert.equal(sh[1].a['data-h'], '0');
  assert.equal(sh[1].a['data-line'], 'FF0000');
  const out2 = await p2.save(p2.blocks);
  assert.equal(await partOf(out2, 'word/document.xml'), d);
  assert.equal(p2.lastStats.regen, 0);
  // 회전만 바꿔도 다시 쓴다
  const a = { ...sh[0].a, 'data-rot': '90' };
  assert.match(shapeRunXml(a, 'RAW', 5), /rot="5400000"/);
  // 38A: 뒤집힌 도형도 이제 편집한다(뒤집기 값을 읽는다)
  assert.equal(parseShapeRun(parseXml(d.replace(/^[\s\S]*?(<w:r><mc:AlternateContent[\s\S]*?<\/w:r>)[\s\S]*$/, '$1').replace('<a:xfrm rot="2700000">', '<a:xfrm rot="2700000" flipH="1">')).root)['data-flip'], 'h');
});

test('그룹: 도형 둘을 묶으면 wpg 그룹으로 저장되고, 다시 열면 그룹 안 위치가 같다. 풀기는 원래 좌표로 돌린다', async () => {
  const pkg = await open('ko_text');
  const r = newShapeAttrs('rect', 30, 20);
  const e = { ...newShapeAttrs('ellipse', 100, 60), 'data-rot': '30', 'data-txt': '안' };
  const g = makeGroup([r, e]);
  assert.deepEqual([g.a['data-x'], g.a['data-y'], g.a['data-w'], g.a['data-h']], ['30', '20', '190', '130']);
  assert.deepEqual([g.kids[1]['data-x'], g.kids[1]['data-y']], ['70', '40']);
  pkg.blocks.push(h('p', {}, [h('span', shapeAttrs(g.a), g.kids.map((k) => h('span', shapeAttrs(k), k['data-txt'] ? [k['data-txt']] : [])))]));
  const out = await pkg.save(pkg.blocks);
  const d = await partOf(out, 'word/document.xml');
  assert.ok(wellFormed(d));
  assert.match(d, /<mc:Choice Requires="wpg">/);
  assert.match(d, /xmlns:wpg="http:\/\/schemas.microsoft.com\/office\/word\/2010\/wordprocessingGroup"/);
  assert.equal((d.match(/<wps:wsp>/g) || []).length, 2);
  const ids = [...d.matchAll(/(?:<wp:docPr|<wps:cNvPr) id="(\d+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, '번호가 겹치지 않는다');
  const p2 = await openB(out);
  const grp = shapesIn(p2.blocks).find((s) => s.a['data-shp'] === 'group');
  assert.ok(grp);
  const kids = grp.c.filter((c) => typeof c === 'object' && c.a['data-shp']);
  assert.deepEqual(kids.map((k) => [k.a['data-shp'], k.a['data-x'], k.a['data-y'], k.a['data-w'], k.a['data-h']]), [['rect', '0', '0', '120', '90'], ['ellipse', '70', '40', '120', '90']]);
  assert.equal(kids[1].a['data-rot'], '30');
  assert.equal(kids[1].a['data-txt'], '안');
  const out2 = await p2.save(p2.blocks);
  assert.equal(await partOf(out2, 'word/document.xml'), d);
  const back = splitGroup(grp.a, kids.map((k) => k.a));
  assert.deepEqual(back.map((a) => [a['data-x'], a['data-y'], a['data-mode']]), [['30', '20', 'a'], ['100', '60', 'a']]);
  // 그룹 XML 직접 읽기
  const run = d.replace(/^[\s\S]*?(<w:r><mc:AlternateContent[^>]*wordprocessingGroup[\s\S]*?<\/mc:AlternateContent><\/w:r>)[\s\S]*$/, '$1');
  assert.ok(parseGroupRun(parseXml(run).root));
});

test('도형 화면 CSS(새 모양, 회전, 그룹)는 문서 안전 검사(cleanStyle)를 통과한다', () => {
  for (const k of ['star', 'line', 'roundrect', 'triangle', 'rect']) {
    const css = shapeCss({ ...newShapeAttrs(k), 'data-rot': '45' });
    assert.equal(cleanStyle(css), css, k);
    assert.match(css, /rotate\(45deg\)/);
  }
  const g = makeGroup([newShapeAttrs('rect'), newShapeAttrs('star', 50, 50)]);
  const gc = shapeAttrs(g.a).style;
  assert.equal(cleanStyle(gc), gc);
  assert.equal(shapeAttrs(g.kids[0]).class, 'dx-gchild');
});
