// 39A 워드: 쪽 나누기 계산, 그룹 뒤집기 읽고 쓰기·화면 위치, 되돌린 그림 워터마크의 남은 그림 파일 정리.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { openPackage } from '../src/docx/pkg.js';
import { sample } from './helpers.js';
import { h } from '../src/docx/vnode.js';
import { parseXml } from '../src/mindmap/xmlmini.js';
import { newShapeAttrs, shapeAttrs, shapeCss, makeGroup, parseGroupRun, splitGroup, bakeGroupFlip } from '../src/docx/shapes.js';
import { cleanStyle } from '../src/docx/dom.js';
import { planPages } from '../src/docx/paginate.js';
import { resolveTarget, pruneWatermarkMedia } from '../src/docx/pkg39.js';

const openB = (b) => openPackage(b, { makeUrl: () => 'blob:test' });
const files = async (bytes) => { const z = await JSZip.loadAsync(bytes); const o = {}; for (const n of Object.keys(z.files).sort()) if (!z.files[n].dir) o[n] = await z.file(n).async('string'); return o; };
const shapesIn = (blocks) => { const out = []; const walk = (n) => { if (!n || typeof n !== 'object') return; if (n.a['data-shp'] !== undefined) out.push(n); n.c.forEach(walk); }; blocks.forEach(walk); return out; };
// 1x1 PNG
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

test('쪽 나누기: 쪽 경계에 걸친 블록은 다음 쪽 글 영역 맨 위로 밀린다', () => {
  const opt = { H: 1000, T: 100, B: 100, gap: 20 }; // 글 영역 [100, 900], 쪽 간격 1020
  const r = planPages([{ top: 100, bottom: 500 }, { top: 500, bottom: 850 }, { top: 850, bottom: 950 }, { top: 950, bottom: 1000 }], opt);
  assert.deepEqual(r.push, [0, 0, 1020 + 100 - 850, 0]);
  assert.equal(r.pages, 2);
  assert.equal(r.height, 2 * 1020 - 20);
  // 한 쪽 안이면 그대로 1쪽
  assert.deepEqual(planPages([{ top: 100, bottom: 899 }], opt), { push: [0], pages: 1, height: 1000 });
  // 한 쪽보다 긴 블록은 밀지 않는다(나누지 못함), 쪽 수는 높이만큼
  const long = planPages([{ top: 100, bottom: 2500 }], opt);
  assert.deepEqual(long.push, [0]);
  assert.equal(long.pages, 3);
  // 긴 블록 뒤 블록이 쪽 사이 틈에서 시작하면 그 쪽 글 영역 맨 위로
  const after = planPages([{ top: 100, bottom: 1005 }, { top: 1005, bottom: 1050 }], opt);
  assert.deepEqual(after.push, [0, 1020 + 100 - 1005]);
  // 짝수/홀수 빈 쪽 계산에 쓰는 쪽 수: 많은 문단
  const many = [];
  for (let i = 0; i < 50; i++) many.push({ top: 100 + i * 40, bottom: 130 + i * 40 + 10 });
  assert.equal(planPages(many, opt).pages, 3); // 쪽마다 20개(800/40), 50개 -> 3쪽
});

test('그룹 뒤집기: 새 그룹 flipH 저장, 다시 읽기, 무수정 저장은 글자 그대로', async () => {
  const pkg = await openB(sample('docx/ko_text.docx').bytes);
  const g = makeGroup([{ ...newShapeAttrs('triangle', 10, 10) }, { ...newShapeAttrs('rect', 150, 40), 'data-flip': 'v' }]);
  g.a['data-flip'] = 'h';
  pkg.blocks.push(h('p', {}, [h('span', shapeAttrs(g.a), g.kids.map((k) => h('span', shapeAttrs({ ...k, 'data-gf': 'h' }), [])))]));
  const out = await pkg.save(pkg.blocks);
  const d = await (await JSZip.loadAsync(out)).file('word/document.xml').async('string');
  assert.match(d, /<wpg:grpSpPr><a:xfrm flipH="1">/);
  assert.match(d, /<a:xfrm flipV="1"><a:off x="\d+" y="\d+"\/>/, '안 도형 자기 뒤집기는 그대로');
  assert.doesNotMatch(d, /data-gf/);
  const p2 = await openB(out);
  const grp = shapesIn(p2.blocks).find((s) => s.a['data-shp'] === 'group');
  assert.ok(grp, '편집 그룹으로 읽힘');
  assert.equal(grp.a['data-flip'], 'h');
  const kids = grp.c.filter((k) => k && k.a && k.a['data-shp']);
  assert.equal(kids.length, 2);
  assert.ok(kids.every((k) => k.a['data-gf'] === 'h'));
  const out2 = await p2.save(p2.blocks);
  assert.equal(await (await JSZip.loadAsync(out2)).file('word/document.xml').async('string'), d);
  // 뒤집기를 끄면 flipH 가 빠진다
  grp.a['data-flip'] = '';
  delete grp.a['data-flip'];
  const d3 = await (await JSZip.loadAsync(await p2.save(p2.blocks))).file('word/document.xml').async('string');
  assert.match(d3, /<wpg:grpSpPr><a:xfrm>/);
});

test('그룹 뒤집기 XML 직접 읽기(flipV)', () => {
  const run = '<w:r><mc:AlternateContent><mc:Choice Requires="wpg"><w:drawing><wp:anchor><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="1905000" cy="952500"/><a:graphic><a:graphicData><wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm flipV="1"><a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/><a:chOff x="0" y="0"/><a:chExt cx="1905000" cy="952500"/></a:xfrm></wpg:grpSpPr><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="476250"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr></wps:wsp></wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice></mc:AlternateContent></w:r>';
  const g = parseGroupRun(parseXml(run).root);
  assert.ok(g);
  assert.equal(g.a['data-flip'], 'v');
  assert.equal(g.kids[0]['data-gf'], 'v');
});

test('뒤집힌 그룹 안 도형 화면: 거울 위치(right/bottom)와 합친 뒤집기, 안전 검사 통과', () => {
  const k = { ...newShapeAttrs('triangle', 10, 20), 'data-mode': 'g', 'data-gf': 'h' };
  const css = shapeCss(k);
  assert.match(css, /(^|;)right:10px/);
  assert.match(css, /(^|;)top:20px/);
  assert.doesNotMatch(css, /(^|;)left:/);
  assert.match(css, /clip-path:polygon\(50% 0%,0% 100%,100% 100%\)/, '좌우 뒤집힌 꼭짓점');
  assert.equal(cleanStyle(css), css);
  const css2 = shapeCss({ ...k, 'data-gf': 'hv', 'data-flip': 'v', 'data-rot': '30' });
  assert.match(css2, /(^|;)bottom:20px/);
  assert.match(css2, /clip-path:polygon\(50% 0%,0% 100%,100% 100%\)/, 'v 와 v 는 지워지고 h 만 남음');
  assert.match(css2, /rotate\(30deg\)/, '두 방향 뒤집기는 회전 방향 그대로');
  assert.match(shapeCss({ ...k, 'data-rot': '30' }), /rotate\(330deg\)/, '한 방향 뒤집기는 회전 방향 반대');
  // 그룹 밖 도형에는 영향 없음
  assert.equal(shapeCss({ ...newShapeAttrs('rect', 5, 5), 'data-gf': 'h' }), shapeCss(newShapeAttrs('rect', 5, 5)));
});

test('뒤집힌 그룹 풀기: 위치·뒤집기가 녹아 든다', () => {
  const g = { 'data-shp': 'group', 'data-x': '100', 'data-y': '50', 'data-w': '200', 'data-h': '100', 'data-mode': 'a', 'data-flip': 'h' };
  const kids = [{ ...newShapeAttrs('arrow', 10, 0), 'data-w': '60', 'data-h': '40', 'data-mode': 'g', 'data-gf': 'h' }];
  const b = bakeGroupFlip(g, kids);
  assert.equal(b[0]['data-x'], '130');
  assert.equal(b[0]['data-flip'], 'h');
  assert.equal(b[0]['data-gf'], undefined);
  const parts = splitGroup(g, kids);
  assert.equal(parts[0]['data-x'], '230');
  assert.equal(parts[0]['data-y'], '50');
  assert.equal(parts[0]['data-flip'], 'h');
  assert.equal(parts[0]['data-mode'], 'a');
});

test('관계 대상 경로 풀기', () => {
  assert.equal(resolveTarget('word/_rels/header1.xml.rels', 'media/watermark1.png'), 'word/media/watermark1.png');
  assert.equal(resolveTarget('word/_rels/document.xml.rels', '../customXml/item1.xml'), 'customXml/item1.xml');
  assert.equal(resolveTarget('_rels/.rels', 'word/document.xml'), 'word/document.xml');
  assert.equal(resolveTarget('word/_rels/document.xml.rels', '/word/media/a.png'), 'word/media/a.png');
});

test('그림 워터마크 되돌리기: 저장하면 남은 그림 파일이 빠지고, 다른 파일은 바이트 그대로', async () => {
  const orig = sample('docx/ko_text.docx').bytes;
  const o0 = await files(orig);
  const raw0 = await JSZip.loadAsync(orig);
  const pkg = await openB(orig);
  const s0 = pkg.snapState();
  await pkg.setPictureWatermark(PNG, 'png', 1, 1);
  const s1 = pkg.snapState();
  // 되돌리기 전 저장: 그림이 들어 있다
  const withWm = await files(await pkg.save(pkg.blocks));
  assert.ok(Object.keys(withWm).some((n) => /^word\/media\/watermark\d+\.png$/.test(n)));
  // 되돌린 뒤 저장: 그림이 빠진다
  assert.equal(pkg.restoreState(s0), true);
  const back = await pkg.save(pkg.blocks);
  const b = await files(back);
  assert.ok(!Object.keys(b).some((n) => /watermark/.test(n)), '남은 그림 없음');
  assert.deepEqual(pkg.prunedMedia.length, 1);
  const zb = await JSZip.loadAsync(back);
  for (const n of Object.keys(o0)) {
    if (n === '[Content_Types].xml') continue; // png 기본 형식 줄은 남을 수 있다
    assert.equal(b[n], o0[n], n);
    const x = await zb.file(n).async('uint8array');
    const y = await raw0.file(n).async('uint8array');
    assert.deepEqual(x, y, n + ' 바이트');
  }
  // 다시 하기: 관계가 다시 그림을 가리키면 지우지 않는다(그림 파일 내용도 zip 에 다시 있어야 한다)
  assert.equal(pkg.restoreState(s1), true);
  const redo = await files(await pkg.save(pkg.blocks));
  assert.ok(Object.keys(redo).some((n) => /^word\/media\/watermark\d+\.png$/.test(n)), '다시 하기 뒤 그림 유지');
});

test('관계가 가리키는 워터마크 그림과 원래 있던 파일은 지우지 않는다', async () => {
  const zip = new JSZip();
  zip.file('word/_rels/header1.xml.rels', '<Relationships><Relationship Id="rIdWm1" Type="x" Target="media/watermark1.png"/></Relationships>');
  zip.file('word/media/watermark1.png', PNG);
  zip.file('word/media/watermark2.png', PNG);
  zip.file('word/media/watermark3.png', PNG);
  const gone = await pruneWatermarkMedia(zip, new Set(['word/media/watermark3.png']));
  assert.deepEqual(gone, ['word/media/watermark2.png']);
  assert.ok(zip.file('word/media/watermark1.png'));
  assert.ok(zip.file('word/media/watermark3.png'));
});
