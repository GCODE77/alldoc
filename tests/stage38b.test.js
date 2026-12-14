// 38B 시험: PowerPoint 기본 펄스(26)·선 경로(42/64/35/63) 번호, 글꼴 색 바꾸기, 문단별 효과, 호 경로, 다음 클릭까지/슬라이드 끝까지 반복.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { sample } from './helpers.js';
import { openDeck } from '../src/pptx/deck.js';
import { topShapes, shapeId } from '../src/pptx/shapes.js';
import { setEmph, emphOf, setPath, pathOf, setAnim, listEffects, setEffectProps, setByParagraph, paraCount, animTimeline } from '../src/pptx/themeanim.js';
import { parseXml } from '../src/mindmap/xmlmini.js';

async function sameExcept(origBytes, outBytes, changed) {
  const a = await JSZip.loadAsync(origBytes);
  const b = await JSZip.loadAsync(outBytes);
  for (const n of Object.keys(a.files).filter((x) => !a.files[x].dir)) {
    if (changed.includes(n)) continue;
    const x = await a.file(n).async('uint8array');
    const y = await b.file(n).async('uint8array');
    assert.ok(Buffer.from(x).equals(Buffer.from(y)), '바이트 다름: ' + n);
  }
}
async function deck(edit) {
  let src = sample('pptx/text_only.pptx').bytes;
  if (edit) {
    const z = await JSZip.loadAsync(src);
    const n = 'ppt/slides/slide1.xml';
    z.file(n, edit(await z.file(n).async('string')));
    src = await z.generateAsync({ type: 'uint8array' });
  }
  const d = await openDeck(src);
  const p = d.slide(0).part;
  const ids = topShapes(p).map(shapeId).filter(Boolean);
  return { src, d, p, ids };
}
// 둘째 글 상자에 문단 2개를 더 넣는다(문단 3개)
const threeParas = (x) => x.replace('<a:t>Quarterly report</a:t></a:r>', '<a:t>Quarterly report</a:t></a:r></a:p><a:p><a:r><a:t>Two</a:t></a:r></a:p><a:p><a:r><a:t>Three</a:t></a:r>');

test('펄스와 선 경로를 PowerPoint 기본 번호로 저장하고 37B 형태(6, 0)도 읽는다', async () => {
  const { src, d, p, ids } = await deck();
  const [a, b] = ids;
  setEmph(p, a, 'pulse');
  setPath(p, b, 'down');
  let xml = p.xml();
  assert.match(xml, /presetID="26" presetClass="emph" presetSubtype="0"/);
  assert.match(xml, /presetID="42" presetClass="path"[\s\S]*path="M 0 0 L 0 0.25 E"/);
  for (const [dir, id] of [['up', 64], ['left', 35], ['right', 63], ['arcUp', 44], ['arcDown', 37]]) {
    setPath(p, b, dir);
    assert.match(p.xml(), new RegExp('presetID="' + id + '" presetClass="path"'));
    assert.equal(pathOf(p, b), dir);
  }
  assert.match(p.xml(), /path="M 0 0 C [^"]+ 0.25 0 E"[^>]*ptsTypes="AAAA"/);
  const out = await d.save();
  await sameExcept(src, out, [d.slide(0).path]);
  const r = await openDeck(out);
  assert.deepEqual(listEffects(r.slide(0).part).map((x) => [x.kind, x.dir]), [['pulse', null], ['path', 'arcDown']]);
  // 37B 형태(presetID 6 펄스, presetID 0 직선)를 그대로 읽는다
  xml = p.xml().replace('presetID="26"', 'presetID="6"').replace('presetID="37"', 'presetID="0"');
  const { p: p2 } = await deck(() => xml);
  assert.equal(emphOf(p2, a), 'pulse');
  assert.equal(pathOf(p2, b), 'arcDown');
});

test('글꼴 색 바꾸기: presetID 3, style.color, 저장 후 다시 읽기, 색 고치기', async () => {
  const { src, d, p, ids } = await deck();
  setEmph(p, ids[0], 'fontClr', '0000ff');
  assert.equal(emphOf(p, ids[0]), 'fontClr');
  const xml = p.xml();
  parseXml(xml);
  assert.match(xml, /presetID="3" presetClass="emph" presetSubtype="2"[\s\S]*<p:animClr clrSpc="hsl" dir="cw"><p:cBhvr override="childStyle">[\s\S]*<p:attrName>style.color<\/p:attrName>[\s\S]*<a:srgbClr val="0000FF"\/>/);
  setEffectProps(p, 0, { color: '00AA00' });
  const out = await d.save();
  await sameExcept(src, out, [d.slide(0).path]);
  const r = await openDeck(out);
  assert.deepEqual(listEffects(r.slide(0).part).map((x) => [x.cls, x.kind, x.color]), [['emph', 'fontClr', '00AA00']]);
  const tl = animTimeline(r.slide(0).part);
  assert.equal(tl.clicks[0][0].kind, 'fontClr');
  assert.equal(tl.clicks[0][0].color, '00AA00');
});

test('문단별 효과: 나누기, bldP build="p", 같은 grpId, 시간표, 저장 후 다시 읽기, 합치기', async () => {
  const { d, p, ids } = await deck(threeParas);
  const b = ids[1];
  assert.equal(paraCount(p, b), 3);
  assert.equal(paraCount(p, ids[0]), 1);
  setAnim(p, b, 'fade');
  assert.equal(setByParagraph(p, 0, true), true);
  let fx = listEffects(p);
  assert.deepEqual(fx.map((x) => [x.kind, x.para, x.start]), [['fade', 0, 'click'], ['fade', 1, 'click'], ['fade', 2, 'click']]);
  const xml = p.xml();
  assert.equal((xml.match(/<p:pRg st="(\d)" end="\1"\/>/g) || []).length, 6); // 문단마다 set 과 animEffect 두 곳
  assert.match(xml, /<p:bldP spid="3" grpId="0" build="p"\/>/);
  assert.equal((xml.match(/<p:bldP /g) || []).length, 1);
  assert.deepEqual([...xml.matchAll(/presetClass="entr"[^>]*grpId="(\d+)"/g)].map((m) => m[1]), ['0', '0', '0']);
  const tl = animTimeline(p);
  assert.deepEqual([...tl.firstEntr].sort(), ['3#0', '3#1', '3#2']);
  assert.deepEqual(tl.clicks.map((s) => s[0].para), [0, 1, 2]);
  // 문단 하나의 길이·반복을 고쳐도 문단 대상은 유지
  setEffectProps(p, 1, { dur: 1000, repeat: 'untilClick' });
  const out = await d.save();
  const r = await openDeck(out);
  const rp = r.slide(0).part;
  fx = listEffects(rp);
  assert.deepEqual(fx.map((x) => [x.kind, x.para, x.dur, x.repeat]), [['fade', 0, 500, 1], ['fade', 1, 1000, 'untilClick'], ['fade', 2, 500, 1]]);
  // 다시 연 파일에서 합치기
  assert.equal(setByParagraph(rp, 2, false), true);
  fx = listEffects(rp);
  assert.deepEqual(fx.map((x) => [x.kind, x.para]), [['fade', null]]);
  assert.match(rp.xml(), /<p:bldP spid="3" grpId="0" animBg="1"\/>/);
  assert.ok(!/pRg/.test(rp.xml()));
  // 문단이 하나뿐이면 나누지 않는다
  setEmph(rp, ids[0], 'spin');
  assert.equal(setByParagraph(rp, 1, true), false);
});

test('다음 클릭까지와 슬라이드 끝까지 반복: endCondLst onNext, 모르는 효과에도 제자리로', async () => {
  const { d, p, ids } = await deck();
  setEmph(p, ids[0], 'spin');
  setEffectProps(p, 0, { repeat: 'untilClick' });
  let xml = p.xml();
  assert.match(xml, /presetID="8"[^>]*repeatCount="indefinite"[^>]*><p:stCondLst><p:cond delay="0"\/><\/p:stCondLst><p:endCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt\/><\/p:tgtEl><\/p:cond><\/p:endCondLst><p:childTnLst>/);
  assert.equal(listEffects(p)[0].repeat, 'untilClick');
  setEffectProps(p, 0, { repeat: 'indefinite' });
  xml = p.xml();
  assert.match(xml, /presetID="8"[^>]*repeatCount="indefinite"/);
  assert.ok(!/endCondLst/.test(xml));
  assert.equal(listEffects(p)[0].repeat, 'indefinite');
  // 모르는 효과(presetID 27)에도 제자리로 넣고 뺀다
  const out = await d.save();
  const z = await JSZip.loadAsync(out);
  z.file(d.slide(0).path, (await z.file(d.slide(0).path).async('string')).replace('presetID="8" presetClass="emph"', 'presetID="27" presetClass="emph"'));
  const r = await openDeck(await z.generateAsync({ type: 'uint8array' }));
  const rp = r.slide(0).part;
  assert.equal(listEffects(rp)[0].kind, null);
  setEffectProps(rp, 0, { repeat: 'untilClick' });
  assert.match(rp.xml(), /presetID="27"[^>]*repeatCount="indefinite"[\s\S]*<p:endCondLst><p:cond evt="onNext"/);
  setEffectProps(rp, 0, { repeat: 2 });
  assert.match(rp.xml(), /presetID="27"[^>]*repeatCount="2000"/);
  assert.ok(!/endCondLst/.test(rp.xml()));
  assert.throws(() => setEffectProps(rp, 0, { repeat: 'forever' }));
});
