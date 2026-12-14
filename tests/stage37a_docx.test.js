// 37A 워드: 구역별 쪽 설정·머리글/바닥글, 모든 구역 머리글에 워터마크, 그룹 비례 크기·회전, 선 뒤집기,
// 별·삼각형·화살표 윤곽선 화면 CSS, 짝수/홀수 쪽부터 구역 나누기. 저장 후 다시 열어 유지되는지, 손대지 않은 부분이 그대로인지 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { openPackage } from '../src/docx/pkg.js';
import { sample } from './helpers.js';
import { h } from '../src/docx/vnode.js';
import { parseXml, serializeXml } from '../src/mindmap/xmlmini.js';
import { sectInfo, setSectType, cloneSect } from '../src/docx/sections.js';
import { newShapeAttrs, shapeAttrs, shapeCss, parseShapeRun, parseGroupRun, makeGroup, splitGroup, scaleKids, shapeRunXml, groupRunXml } from '../src/docx/shapes.js';
import { findWatermark } from '../src/docx/watermark.js';
import { cleanStyle } from '../src/docx/dom.js';

const openB = (b) => openPackage(b, { makeUrl: () => 'blob:test' });
const open = (n) => openB(sample('docx/' + n + '.docx').bytes);
const wellFormed = (x) => { parseXml(x); return true; };
const ser = (el) => serializeXml({ prolog: '', root: el, epilog: '' });
const withAttr = (v, k, val) => ({ ...v, a: { ...v.a, [k]: val } });
const shapesIn = (blocks) => {
  const out = [];
  const walk = (n) => { if (!n || typeof n !== 'object') return; if (n.a['data-shp'] !== undefined) out.push(n); n.c.forEach(walk); };
  blocks.forEach(walk);
  return out;
};
const rawRun = (d, re) => { const m = new RegExp('<w:r><mc:AlternateContent(?:(?!</w:r>)[\\s\\S])*' + re + '[\\s\\S]*?</mc:AlternateContent></w:r>').exec(d); return m ? m[0] : null; };

// 첫 문단을 구역 끝으로 만든 두 구역 문서. sectList 는 화면(stage37ui) 대신 시험에서 만든다
async function twoSections(name = 'ko_text') {
  const pkg = await open(name);
  const i = pkg.blocks.findIndex((b) => b && b.t === 'p');
  pkg.blocks[i] = withAttr(pkg.blocks[i], 'data-sx', pkg.ctx.keep(cloneSect(pkg.sectXml())));
  const first = () => parseXml(pkg.ctx.raw[Number(pkg.blocks[i].a['data-sx'])]).root;
  const commit = (el) => { pkg.blocks[i] = withAttr(pkg.blocks[i], 'data-sx', pkg.ctx.keep(ser(el))); };
  pkg.sectList = () => [{ el: first(), commit }, { el: pkg.sect }];
  return { pkg, i, first, commit };
}

test('쪽 설정: 구역 요소를 주면 그 구역만 바뀌고 마지막 구역은 그대로다', async () => {
  const { pkg, i, first, commit } = await twoSections();
  const last0 = pkg.sectXml();
  const el = first();
  assert.equal(pkg.getPage(el).landscape, false);
  pkg.setPage({ w: 16838, h: 11906, landscape: true, left: 720 }, el);
  commit(el);
  assert.equal(pkg.sectXml(), last0, '마지막 구역은 그대로');
  assert.equal(pkg.getPage(first()).landscape, true);
  assert.equal(pkg.getPage().landscape, false);
  const out = await pkg.save(pkg.blocks);
  const p2 = await openB(out);
  const ends = p2.blocks.filter((b) => b && b.t === 'p' && b.a['data-sx'] !== undefined);
  assert.equal(ends.length, 1);
  const e2 = parseXml(p2.ctx.raw[Number(ends[0].a['data-sx'])]).root;
  assert.equal(p2.getPage(e2).landscape, true);
  assert.equal(p2.getPage(e2).left, 720);
  assert.equal(p2.getPage().landscape, false);
  void i;
});

test('머리글/바닥글: 두 구역이 같이 쓰는 머리글을 앞 구역에서 고치면 앞 구역만 새 파트로 떼어진다', async () => {
  const { pkg, first, commit } = await twoSections('long');
  await pkg.setHeaderFooter('header', ['공통']); // 마지막 구역에 머리글
  // 앞 구역도 같은 머리글을 쓰도록 참조 복사
  const el0 = parseXml(cloneSect(pkg.sectXml())).root;
  commit(el0);
  const el = first();
  const shared = pkg.hfPartOf('header', el) === pkg.hfPartOf('header');
  assert.ok(shared);
  assert.deepEqual((await pkg.getHeaderFooter('header', el)).lines, ['공통']);
  await pkg.setHeaderFooter('header', ['앞 구역'], { detach: true }, el);
  commit(el);
  assert.notEqual(pkg.hfPartOf('header', el), pkg.hfPartOf('header'));
  assert.deepEqual((await pkg.getHeaderFooter('header', el)).lines, ['앞 구역']);
  assert.deepEqual((await pkg.getHeaderFooter('header')).lines, ['공통']);
  // 앞 구역에 바닥글(쪽 번호)만 새로
  await pkg.setHeaderFooter('footer', ['쪽'], { pageNumber: true }, el);
  commit(el);
  const out = await pkg.save(pkg.blocks);
  const zip = await JSZip.loadAsync(out);
  for (const n of Object.keys(zip.files).filter((x) => /^word\/(header|footer)\d+\.xml$/.test(x))) assert.ok(wellFormed(await zip.file(n).async('string')), n);
  const p2 = await openB(out);
  const end = p2.blocks.find((b) => b && b.t === 'p' && b.a['data-sx'] !== undefined);
  const e2 = parseXml(p2.ctx.raw[Number(end.a['data-sx'])]).root;
  assert.deepEqual((await p2.getHeaderFooter('header', e2)).lines, ['앞 구역']);
  assert.equal((await p2.getHeaderFooter('footer', e2)).hasPage, true);
  assert.deepEqual((await p2.getHeaderFooter('header')).lines, ['공통']);
  assert.equal((await p2.getHeaderFooter('footer')).exists, false, '마지막 구역 바닥글은 안 생김');
});

test('워터마크: 모든 구역 머리글에 들어가고, 자기 머리글이 없는 첫 구역에는 새 머리글이 생긴다. 지우면 모두 빠진다', async () => {
  const { pkg, first, commit } = await twoSections('long');
  // 마지막 구역에만 머리글, 앞 구역은 머리글 참조 없음
  await pkg.setHeaderFooter('header', ['끝']);
  const styles0 = await (await JSZip.loadAsync(sample('docx/long.docx').bytes)).file('word/styles.xml').async('uint8array');
  await pkg.setWatermark('대외비');
  const el = first();
  const p0 = pkg.hfPartOf('header', el);
  const p1 = pkg.hfPartOf('header');
  assert.ok(p0 && p1 && p0 !== p1, '앞 구역에 새 머리글');
  commit(el);
  const out = await pkg.save(pkg.blocks);
  const zip = await JSZip.loadAsync(out);
  for (const p of [p0, p1]) assert.equal(findWatermark(await zip.file(p).async('string')).text, '대외비', p);
  assert.deepEqual([...(await zip.file('word/styles.xml').async('uint8array'))], [...styles0], '손대지 않은 파트는 바이트 그대로');
  const d = await zip.file('word/document.xml').async('string');
  assert.equal((d.match(/<w:headerReference\b/g) || []).length, 2);
  // 다시 열어 지우기
  const p2 = await openB(out);
  const i2 = p2.blocks.findIndex((b) => b && b.t === 'p' && b.a['data-sx'] !== undefined);
  p2.sectList = () => [{ el: parseXml(p2.ctx.raw[Number(p2.blocks[i2].a['data-sx'])]).root }, { el: p2.sect }];
  await p2.setWatermark(null);
  const z3 = await JSZip.loadAsync(await p2.save(p2.blocks));
  for (const p of [p0, p1]) assert.equal(findWatermark(await z3.file(p).async('string')), null, p);
});

test('워터마크: 앞 구역 머리글을 이어 쓰는 구역에는 새 머리글을 만들지 않는다(그림 워터마크도 모든 파트에)', async () => {
  const { pkg, first, commit } = await twoSections('long');
  // 앞 구역에만 머리글, 마지막 구역은 참조 없음 -> 마지막 구역은 앞 것을 이어 씀
  const el = first();
  await pkg.setHeaderFooter('header', ['앞'], {}, el);
  commit(el);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);
  await pkg.setPictureWatermark(png, 'png', 100, 100, true);
  assert.equal(pkg.hfPartOf('header'), null, '마지막 구역은 그대로 이어 씀');
  const out = await pkg.save(pkg.blocks);
  const zip = await JSZip.loadAsync(out);
  const hx = await zip.file(pkg.hfPartOf('header', first())).async('string');
  assert.match(hx, /WordPictureWatermark/);
});

test('짝수 쪽부터·홀수 쪽부터 구역 종류가 저장되고 다시 읽힌다', async () => {
  for (const ty of ['evenPage', 'oddPage']) {
    const pkg = await open('ko_text');
    const i = pkg.blocks.findIndex((b) => b && b.t === 'p');
    pkg.blocks[i] = withAttr(pkg.blocks[i], 'data-sx', pkg.ctx.keep(cloneSect(pkg.sectXml())));
    pkg.setSectXml(setSectType(pkg.sectXml(), ty));
    const out = await pkg.save(pkg.blocks);
    const d = await (await JSZip.loadAsync(out)).file('word/document.xml').async('string');
    assert.match(d, new RegExp('<w:type w:val="' + ty + '"/>'));
    const p2 = await openB(out);
    assert.equal(sectInfo(p2.sectXml()).type, ty);
  }
});

test('선 뒤집기: flipH 로 저장되고 다시 읽히며, 화면 선은 반대 대각선이다', async () => {
  const pkg = await open('ko_text');
  const a = { ...newShapeAttrs('line', 10, 10), 'data-h': '80', 'data-flip': 'h' };
  pkg.blocks.push(h('p', {}, [h('span', shapeAttrs(a), [])]));
  const out = await pkg.save(pkg.blocks);
  const d = await (await JSZip.loadAsync(out)).file('word/document.xml').async('string');
  assert.match(d, /<a:xfrm flipH="1">/);
  const p2 = await openB(out);
  const sh = shapesIn(p2.blocks).find((s) => s.a['data-shp'] === 'line');
  assert.equal(sh.a['data-flip'], 'h');
  assert.match(shapeCss(sh.a), /to bottom right/);
  assert.match(shapeCss({ ...sh.a, 'data-flip': '' }), /to top right/);
  // 안 고치면 원래 글자 그대로
  const out2 = await p2.save(p2.blocks);
  assert.equal(await (await JSZip.loadAsync(out2)).file('word/document.xml').async('string'), d);
  assert.equal(p2.lastStats.regen, 0);
  // 뒤집기를 풀면 다시 쓴다
  assert.doesNotMatch(shapeRunXml({ ...sh.a, 'data-flip': '' }, 'RAW', 3), /flip/);
  // flipV 만 있는 선도 읽는다
  const run = rawRun(d, 'flipH="1"').replace('flipH="1"', 'flipV="1"');
  assert.equal(parseShapeRun(parseXml(run).root)['data-flip'], 'v');
});

test('그룹: 회전이 grpSpPr xfrm rot 로 저장되고 다시 읽힌다. 풀면 도형 가운데가 돌아간 자리로 간다', async () => {
  const pkg = await open('ko_text');
  const g = makeGroup([newShapeAttrs('rect', 0, 0), { ...newShapeAttrs('line', 200, 100), 'data-h': '50', 'data-flip': 'h' }]);
  g.a['data-rot'] = '90';
  pkg.blocks.push(h('p', {}, [h('span', shapeAttrs(g.a), g.kids.map((k) => h('span', shapeAttrs(k), [])))]));
  assert.match(shapeCss(g.a), /transform:rotate\(90deg\)/);
  const out = await pkg.save(pkg.blocks);
  const d = await (await JSZip.loadAsync(out)).file('word/document.xml').async('string');
  assert.ok(wellFormed(d));
  assert.match(d, /<wpg:grpSpPr><a:xfrm rot="5400000">/);
  const p2 = await openB(out);
  const gs = shapesIn(p2.blocks).find((s) => s.a['data-shp'] === 'group');
  assert.ok(gs, '보관 칩이 아니라 편집 그룹');
  assert.equal(gs.a['data-rot'], '90');
  const kids = gs.c.filter((c) => c && c.a && c.a['data-shp']).map((c) => c.a);
  assert.equal(kids[1]['data-flip'], 'h');
  // 안 고치면 그대로
  const out2 = await p2.save(p2.blocks);
  assert.equal(await (await JSZip.loadAsync(out2)).file('word/document.xml').async('string'), d);
  // 풀기: 그룹 350x150, 가운데 (175,75). 사각형(0,0,120,90) 가운데 (60,45) -> 90도 돌면 (205,-40)
  const parts = splitGroup({ 'data-x': '0', 'data-y': '0', 'data-w': '350', 'data-h': '150', 'data-rot': '90' }, [newShapeAttrs('rect', 0, 0)].map((k) => ({ ...k, 'data-mode': 'g' })));
  assert.deepEqual([parts[0]['data-x'], parts[0]['data-y'], parts[0]['data-rot']], ['145', '-85', '90']);
  // 돌린 그룹 XML 을 바로 읽어도 회전값
  assert.equal(parseGroupRun(parseXml(groupRunXml({ ...g.a, 'data-rot': '45' }, g.kids, null, (() => { let n = 50; return () => n++; })())).root).a['data-rot'], '45');
});

test('그룹 크기 조절: 안 도형이 같은 비율로 늘고, 저장하면 그 크기로 읽힌다', async () => {
  const g = makeGroup([newShapeAttrs('rect', 0, 0), newShapeAttrs('ellipse', 100, 50)]);
  assert.deepEqual([g.a['data-w'], g.a['data-h']], ['220', '140']);
  const k2 = scaleKids(g.kids, 2, 0.5);
  assert.deepEqual([k2[1]['data-x'], k2[1]['data-y'], k2[1]['data-w'], k2[1]['data-h']], ['200', '25', '240', '45']);
  const pkg = await open('ko_text');
  const a = { ...g.a, 'data-w': '440', 'data-h': '70' };
  pkg.blocks.push(h('p', {}, [h('span', shapeAttrs(a), k2.map((k) => h('span', shapeAttrs(k), [])))]));
  const p2 = await openB(await pkg.save(pkg.blocks));
  const gs = shapesIn(p2.blocks).find((s) => s.a['data-shp'] === 'group');
  const kids = gs.c.filter((c) => c && c.a && c.a['data-shp']).map((c) => c.a);
  assert.deepEqual([kids[1]['data-x'], kids[1]['data-y'], kids[1]['data-w'], kids[1]['data-h']], ['200', '25', '240', '45']);
});

test('별·삼각형·화살표: 윤곽선이 있으면 바깥은 윤곽선 색, 안은 --dxf 채우기 색이고 안전 검사를 통과한다', () => {
  for (const k of ['star', 'triangle', 'arrow']) {
    const css = shapeCss({ ...newShapeAttrs(k), 'data-line': 'FF0000', 'data-fill': '00FF00' });
    assert.match(css, /background:#FF0000/);
    assert.match(css, /--dxf:#00FF00/);
    assert.equal(cleanStyle(css), css);
    const none = shapeCss({ ...newShapeAttrs(k), 'data-line': 'none', 'data-fill': '00FF00' });
    assert.match(none, /background:#00FF00/);
    assert.doesNotMatch(none, /--dxf/);
    // 38A: 채우기 없음은 흰색으로 덮지 않고 고리(--dxr)로 그린다
    assert.match(shapeCss({ ...newShapeAttrs(k), 'data-line': '000000', 'data-fill': 'none' }), /--dxr:polygon\(evenodd,/);
  }
  // 다른 모양은 그대로(테두리)
  assert.doesNotMatch(shapeCss(newShapeAttrs('rect')), /--dxf/);
});
