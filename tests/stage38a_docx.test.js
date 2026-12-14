// 38A 워드: 모든 도형 뒤집기 저장·읽기, 채우기 없는 도형 고리 윤곽선 CSS, 머리글/바닥글 변경 되돌리기(꾸러미 파트까지).
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { openPackage } from '../src/docx/pkg.js';
import { sample } from './helpers.js';
import { h } from '../src/docx/vnode.js';
import { parseXml } from '../src/mindmap/xmlmini.js';
import { newShapeAttrs, shapeAttrs, shapeCss, parseShapeRun, insetPolygon, ringClip, flipPts } from '../src/docx/shapes.js';
import { cleanStyle } from '../src/docx/dom.js';
import { toggleFlip } from '../src/docx/stage38ui.js';

const openB = (b) => openPackage(b, { makeUrl: () => 'blob:test' });
const open = (n) => openB(sample('docx/' + n + '.docx').bytes);
const files = async (bytes) => { const z = await JSZip.loadAsync(bytes); const o = {}; for (const n of Object.keys(z.files).sort()) if (!z.files[n].dir) o[n] = await z.file(n).async('string'); return o; };
const shapesIn = (blocks) => { const out = []; const walk = (n) => { if (!n || typeof n !== 'object') return; if (n.a['data-shp'] !== undefined) out.push(n); n.c.forEach(walk); }; blocks.forEach(walk); return out; };

test('뒤집기 값 켜고 끄기', () => {
  assert.equal(toggleFlip('', 'h'), 'h');
  assert.equal(toggleFlip('h', 'v'), 'hv');
  assert.equal(toggleFlip('hv', 'h'), 'v');
  assert.equal(toggleFlip('v', 'v'), '');
});

test('모든 도형 뒤집기: flipH/flipV 로 저장되고 다시 읽히며, 안 고치면 원래 글자 그대로', async () => {
  for (const k of ['rect', 'ellipse', 'arrow', 'star', 'triangle', 'roundrect', 'textbox']) {
    const pkg = await open('ko_text');
    const a = { ...newShapeAttrs(k, 10, 10), 'data-flip': 'hv' };
    pkg.blocks.push(h('p', {}, [h('span', shapeAttrs(a), [])]));
    const out = await pkg.save(pkg.blocks);
    const d = await (await JSZip.loadAsync(out)).file('word/document.xml').async('string');
    assert.match(d, /<a:xfrm flipH="1" flipV="1">/, k);
    const p2 = await openB(out);
    const sh = shapesIn(p2.blocks).find((s) => s.a['data-shp'] === k);
    assert.ok(sh, k + ' 편집 도형');
    assert.equal(sh.a['data-flip'], 'hv');
    const out2 = await p2.save(p2.blocks);
    assert.equal(await (await JSZip.loadAsync(out2)).file('word/document.xml').async('string'), d);
  }
  // XML 을 직접 읽어도
  const run = '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="952500" cy="952500"/><a:graphic><a:graphicData><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm flipV="1"><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:prstGeom prst="triangle"><a:avLst/></a:prstGeom></wps:spPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice></mc:AlternateContent></w:r>';
  assert.equal(parseShapeRun(parseXml(run).root)['data-flip'], 'v');
});

test('뒤집은 삼각형 화면 모양은 꼭짓점이 뒤집힌다', () => {
  assert.deepEqual(flipPts([[50, 0], [100, 100], [0, 100]], 'v'), [[50, 100], [100, 0], [0, 0]]);
  assert.match(shapeCss({ ...newShapeAttrs('triangle'), 'data-flip': 'v' }), /clip-path:polygon\(50% 100%,100% 0%,0% 0%\)/);
});

test('채우기 없는 별·삼각형·화살표: 흰색으로 덮지 않고 고리 윤곽선(안쪽 투명), 안전 검사 통과', () => {
  for (const k of ['star', 'triangle', 'arrow']) {
    const css = shapeCss({ ...newShapeAttrs(k), 'data-line': '123456', 'data-fill': 'none' });
    assert.match(css, /background:transparent/);
    assert.match(css, /--dxl:#123456/);
    assert.match(css, /--dxr:polygon\(evenodd,/);
    assert.doesNotMatch(css, /--dxf:#fff/);
    assert.equal(cleanStyle(css), css);
  }
  // 안쪽 다각형은 바깥보다 d 만큼 안에 있다(정사각형)
  const q = insetPolygon([[0, 0], [100, 0], [100, 100], [0, 100]], 2);
  assert.deepEqual(q.map((p) => p.map((v) => Math.round(v * 100) / 100)), [[2, 2], [98, 2], [98, 98], [2, 98]]);
  const r = ringClip('triangle', 100, 100, '');
  assert.match(r, /^polygon\(evenodd,50px 0px,100px 100px,0px 100px,50px 0px,/);
});

test('머리글 변경 되돌리기: 꾸러미 상태를 되돌리면 저장 결과가 원본과 바이트까지 같다', async () => {
  const orig = sample('docx/ko_text.docx').bytes;
  const o0 = await files(orig);
  const pkg = await openB(orig);
  const s0 = pkg.snapState();
  assert.equal(pkg.snapState(), s0, '바뀐 것이 없으면 같은 객체');
  await pkg.setHeaderFooter('header', ['새 머리글']);
  await pkg.setHeaderFooter('footer', ['바닥'], { pageNumber: true });
  const s1 = pkg.snapState();
  assert.notEqual(s1, s0);
  assert.equal(pkg.restoreState(s0), true);
  const back = await files(await pkg.save(pkg.blocks));
  assert.deepEqual(Object.keys(back), Object.keys(o0));
  for (const n of Object.keys(o0)) assert.equal(back[n], o0[n], n);
  // 다시 하기: 새 머리글이 돌아온다
  assert.equal(pkg.restoreState(s1), true);
  assert.deepEqual((await pkg.getHeaderFooter('header')).lines, ['새 머리글']);
  const redo = await files(await pkg.save(pkg.blocks));
  assert.ok(Object.keys(redo).some((n) => /^word\/header\d+\.xml$/.test(n)));
  assert.match(redo['word/_rels/document.xml.rels'], /header\d+\.xml/);
  assert.match(redo['[Content_Types].xml'], /header\d+\.xml/);
  // 저장한 뒤 되돌려도 쓰이지 않는 새 파트가 남지 않고 참조도 빠진다
  assert.equal(pkg.restoreState(s0), true);
  const again = await files(await pkg.save(pkg.blocks));
  assert.deepEqual(Object.keys(again), Object.keys(o0));
  assert.equal(again['word/_rels/document.xml.rels'], o0['word/_rels/document.xml.rels']);
  assert.equal(again['[Content_Types].xml'], o0['[Content_Types].xml']);
  assert.equal(again['word/document.xml'].match(/<w:headerReference/g)?.length || 0, o0['word/document.xml'].match(/<w:headerReference/g)?.length || 0);
});
