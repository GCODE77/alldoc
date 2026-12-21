// 39B 시험: 펄스 크기를 파일에서 읽기(쇼 미리보기와 저장 일치), 글자 범위(charRg) 효과 읽기·시간표·고치지 않으면 그대로 저장.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { sample } from './helpers.js';
import { openDeck } from '../src/pptx/deck.js';
import { topShapes, shapeId } from '../src/pptx/shapes.js';
import { setEmph, setAnim, listEffects, setEffectProps, setByParagraph, animTimeline } from '../src/pptx/themeanim.js';
import { parseXml } from '../src/mindmap/xmlmini.js';

async function deckOf(edit) {
  let src = sample('pptx/text_only.pptx').bytes;
  if (edit) {
    const z = await JSZip.loadAsync(src);
    const n = 'ppt/slides/slide1.xml';
    z.file(n, edit(await z.file(n).async('string')));
    src = await z.generateAsync({ type: 'uint8array' });
  }
  const d = await openDeck(src);
  const p = d.slide(0).part;
  return { src, d, p, ids: topShapes(p).map(shapeId).filter(Boolean) };
}
async function sameExcept(a0, b0, changed) {
  const a = await JSZip.loadAsync(a0);
  const b = await JSZip.loadAsync(b0);
  for (const n of Object.keys(a.files).filter((x) => !a.files[x].dir)) {
    if (changed.includes(n)) continue;
    assert.ok(Buffer.from(await a.file(n).async('uint8array')).equals(Buffer.from(await b.file(n).async('uint8array'))), '바이트 다름: ' + n);
  }
}
// 펄스(150%)와 글자 범위 나타내기(2~5번째 글자)가 든 슬라이드 XML
async function charDeckXml() {
  const { p, ids } = await deckOf();
  setEmph(p, ids[0], 'pulse');
  setAnim(p, ids[1], 'fade');
  return p.xml()
    .replace('<p:by x="110000" y="110000"/>', '<p:by x="150000" y="150000"/>')
    .replace(new RegExp('<p:spTgt spid="' + ids[1] + '"/>', 'g'), '<p:spTgt spid="' + ids[1] + '"><p:txEl><p:charRg st="1" end="4"/></p:txEl></p:spTgt>');
}

test('새 펄스는 110% 로 저장하고, 시간표도 1.1 배를 준다', async () => {
  const { p, ids } = await deckOf();
  setEmph(p, ids[0], 'pulse');
  assert.match(p.xml(), /<p:by x="110000" y="110000"\/>/);
  assert.deepEqual(listEffects(p)[0].scale, { x: 1.1, y: 1.1 });
  assert.deepEqual(animTimeline(p).clicks[0][0].scale, { x: 1.1, y: 1.1 });
});

test('파일의 펄스 크기(150%)를 읽어 쇼 시간표에 넘기고, 길이를 고쳐도 크기를 지킨다', async () => {
  const xml = await charDeckXml();
  const { d, p } = await deckOf(() => xml);
  assert.deepEqual(listEffects(p)[0].scale, { x: 1.5, y: 1.5 });
  assert.deepEqual(animTimeline(p).clicks[0][0].scale, { x: 1.5, y: 1.5 });
  setEffectProps(p, 0, { dur: 1000 });
  assert.match(p.xml(), /dur="1000" autoRev="1"[\s\S]*<p:by x="150000" y="150000"\/>/);
  const r = await openDeck(await d.save());
  assert.deepEqual(listEffects(r.slide(0).part)[0].scale, { x: 1.5, y: 1.5 });
});

test('글자 범위 효과를 알아보고 창 목록·시간표에 범위를 준다', async () => {
  const xml = await charDeckXml();
  const { p, ids } = await deckOf(() => xml);
  const fx = listEffects(p);
  assert.deepEqual(fx.map((x) => [x.cls, x.kind, x.chars]), [['emph', 'pulse', null], ['entr', 'fade', { st: 1, end: 4 }]]);
  const tl = animTimeline(p);
  assert.ok(tl.firstEntr.has(ids[1] + '@1-4'));
  assert.ok(!tl.firstEntr.has(String(ids[1])));
  assert.deepEqual(tl.clicks[1][0].chars, { st: 1, end: 4 });
  // 글자 범위 효과는 문단별로 나눌 수 없다
  assert.equal(setByParagraph(p, 1, true), false);
});

test('글자 범위 효과: 고치지 않으면 그대로, 다른 효과를 고쳐도 그 par 는 글자 그대로, 고치면 charRg 를 지킨다', async () => {
  const xml = await charDeckXml();
  const { src, d, p, ids } = await deckOf(() => xml);
  // 아무것도 안 고치고 저장: 모든 부분이 바이트 그대로
  await sameExcept(src, await d.save(), []);
  const parOf = (x) => { const i = x.indexOf('<p:charRg'); const s = x.lastIndexOf('<p:par>', x.lastIndexOf('presetClass="entr"', i)); return x.slice(s, x.indexOf('</p:par>', i) + 8); };
  const before = parOf(p.xml());
  setEffectProps(p, 0, { delay: 500 });
  assert.equal(parOf(p.xml()), before);
  // 글자 범위 효과의 길이를 고친다
  setEffectProps(p, 1, { dur: 2000 });
  const x2 = p.xml();
  parseXml(x2);
  assert.match(x2, new RegExp('<p:spTgt spid="' + ids[1] + '"><p:txEl><p:charRg st="1" end="4"/></p:txEl></p:spTgt>'));
  const r = await openDeck(await d.save());
  const fx = listEffects(r.slide(0).part);
  assert.deepEqual(fx[1].chars, { st: 1, end: 4 });
  assert.equal(fx[1].dur, 2000);
  assert.equal(fx[0].delay, 500);
});
