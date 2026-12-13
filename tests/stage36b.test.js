// 36B 시험: PPT 애니메이션(순서, 시작 방식, 길이, 방향, 끝내기, 효과 목록), 테마 색 하나씩, 저장 전 안내, 마크다운 각주·첨자, 찾기 정규식·낱말 단위.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { sample } from './helpers.js';
import { openDeck } from '../src/pptx/deck.js';
import { topShapes, shapeId } from '../src/pptx/shapes.js';
import { setAnim, setExit, exitOf, listEffects, moveEffect, setEffectProps, removeEffect, animTimeline, animSteps, canEditAnim, readThemeColors, setThemeColorSlots, themeParts } from '../src/pptx/themeanim.js';
import { renderMarkdown, allowlistHtml } from '../src/md/mdsafe.js';
import { findAll, expandReplace, replaceAllFound, findMatches } from '../src/common/srcview.js';
import { buildRibbon } from '../src/pptx/ribbonspec.js';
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
async function deckWith2() {
  const src = sample('pptx/text_only.pptx').bytes;
  const d = await openDeck(src);
  const p = d.slide(0).part;
  const ids = topShapes(p).map(shapeId).filter(Boolean);
  return { src, d, p, ids };
}

test('PPT 애니메이션: 효과 목록, 끝내기, 순서, 시작 방식, 길이, 방향과 저장 후 유지', async () => {
  const { src, d, p, ids } = await deckWith2();
  assert.ok(ids.length >= 2, '개체 2개 이상 필요');
  const [a, b] = ids;
  setAnim(p, a, 'fade');
  setAnim(p, b, 'fly');
  setExit(p, a, 'fadeOut');
  assert.equal(exitOf(p, a), 'fadeOut');
  let fx = listEffects(p);
  assert.deepEqual(fx.map((x) => [x.spid, x.cls, x.kind, x.start]), [[a, 'entr', 'fade', 'click'], [b, 'entr', 'fly', 'click'], [a, 'exit', 'fadeOut', 'click']]);
  assert.equal(moveEffect(p, 1, -1), true);
  assert.equal(moveEffect(p, 0, -1), false);
  fx = listEffects(p);
  assert.equal(fx[0].spid, b);
  setEffectProps(p, 1, { start: 'with' });
  setEffectProps(p, 2, { start: 'after', dur: 2000 });
  setEffectProps(p, 0, { dir: 'left', dur: 1000 });
  assert.throws(() => setEffectProps(p, 0, { dir: 'up' }));
  assert.throws(() => setEffectProps(p, 0, { start: 'x' }));
  assert.equal(setEffectProps(p, 1, { dir: 'top' }), false); // 페이드에는 방향 없음
  fx = listEffects(p);
  assert.deepEqual(fx.map((x) => [x.kind, x.start, x.dur, x.dir]), [['fly', 'click', 1000, 'left'], ['fade', 'with', 500, null], ['fadeOut', 'after', 2000, null]]);
  const xml = p.xml();
  parseXml(xml);
  // 한 클릭 단위 안에 묶음 2개, 두 번째 묶음은 첫 묶음 길이(1000)만큼 늦게 시작
  assert.match(xml, /presetSubtype="8"[^>]*nodeType="clickEffect"/);
  assert.match(xml, /nodeType="withEffect"/);
  assert.match(xml, /<p:cond delay="1000"\/>[\s\S]*presetClass="exit"[^>]*nodeType="afterEffect"/);
  assert.match(xml, /<p:bldLst>[\s\S]*<p:bldP spid="[0-9]+" grpId="1" animBg="1"\/>/);
  const cids = [...xml.matchAll(/<p:cTn id="(\d+)"/g)].map((m) => m[1]);
  assert.equal(new Set(cids).size, cids.length);
  const tl = animTimeline(p);
  assert.equal(tl.clicks.length, 1);
  assert.deepEqual(tl.clicks[0].map((x) => [x.kind, x.at]), [['fly', 0], ['fade', 0], ['fadeOut', 1000]]);
  const out = await d.save();
  await sameExcept(src, out, [d.slide(0).path]);
  const r = await openDeck(out);
  assert.deepEqual(listEffects(r.slide(0).part).map((x) => [x.kind, x.start, x.dur, x.dir]), fx.map((x) => [x.kind, x.start, x.dur, x.dir]));
  // 첫 효과를 "이전 다음"으로 바꾸면 슬라이드가 열리자마자 재생(자동 단계)
  setEffectProps(p, 0, { start: 'after' });
  assert.match(p.xml(), /evt="onBegin"/);
  const tl2 = animTimeline(p);
  assert.ok(tl2.auto && tl2.auto.length === 3);
  assert.equal(listEffects(p)[0].start, 'after');
  // 모두 빼면 timing 이 사라진다
  while (listEffects(p).length) removeEffect(p, 0);
  assert.ok(!/<p:timing/.test(p.xml()));
  assert.deepEqual(animSteps(p), []);
});

test('PPT 애니메이션: 모르는 효과(강조)는 순서를 바꿔도 XML 그대로 남는다', async () => {
  const { d, p, ids } = await deckWith2();
  setAnim(p, ids[0], 'appear');
  const { Part } = await import('../src/pptx/deck.js');
  const q = new Part(p.path, p.xml().replace('presetClass="entr"', 'presetClass="emph"').replace('presetID="1"', 'presetID="8"'), false);
  setAnim(q, ids[1], 'fade');
  assert.ok(canEditAnim(q));
  assert.deepEqual(listEffects(q).map((x) => x.kind), [null, 'fade']);
  moveEffect(q, 0, 1);
  setEffectProps(q, 1, { start: 'with' });
  assert.equal(setEffectProps(q, 1, { dur: 1000 }), false); // 모르는 효과는 길이를 바꾸지 않음
  const x = q.xml();
  assert.match(x, /presetID="8" presetClass="emph"/);
  assert.deepEqual(listEffects(q).map((y) => [y.kind, y.start]), [['fade', 'click'], [null, 'with']]);
  void d;
});

test('저장 전 안내: 효과를 사용자가 모두 빼면 알리지 않고, 대상 개체를 지운 경우만 알린다', async () => {
  const { lossList } = await import('../src/pptx/pptxedit.js');
  const { src, p, ids } = await deckWith2();
  setAnim(p, ids[0], 'fade');
  // 원래 애니메이션이 있는 파일을 만든다
  const d0 = await openDeck(src);
  setAnim(d0.slide(0).part, ids[0], 'fade');
  const withAnim = await d0.save();
  const d1 = await openDeck(withAnim);
  setAnim(d1.slide(0).part, ids[0], null);
  assert.ok(!/<p:timing/.test(d1.slide(0).part.xml()));
  assert.deepEqual(lossList(d1), []);
  // 대상 개체를 지워 timing 이 빠진 경우는 알린다
  const d2 = await openDeck(withAnim);
  const sp = d2.slide(0).part;
  const tree = sp.xml().replace(/<p:timing>[\s\S]*<\/p:timing>/, '').replace(new RegExp('<p:cNvPr id="' + ids[0] + '"'), '<p:cNvPr id="999"');
  const { Part } = await import('../src/pptx/deck.js');
  const np = new Part(sp.path, tree, false);
  np.origXml = sp.origXml;
  np.touch();
  d2.parts.set(sp.path, np);
  const fakeDeck = { slides: () => [{ part: np }] };
  assert.deepEqual(lossList(fakeDeck), [{ code: 'anim', n: 1 }]);
});

test('PPT 테마 색 하나씩: 고른 자리만 바뀌고 나머지 자리와 다른 부품은 그대로', async () => {
  const src = sample('pptx/slides12.pptx').bytes;
  const d = await openDeck(src);
  const before = readThemeColors(d);
  const th = themeParts(d)[0];
  const origXml = th.xml();
  assert.equal(setThemeColorSlots(d, { accent2: 'ab12cd' }), themeParts(d).length);
  const after = readThemeColors(d);
  assert.equal(after.accent2, 'AB12CD');
  for (const k of Object.keys(before)) if (k !== 'accent2') assert.equal(after[k], before[k]);
  // 다른 자리의 XML 조각(sysClr 등)도 글자 그대로
  const dk1 = /<a:dk1>[\s\S]*?<\/a:dk1>/.exec(origXml)[0];
  assert.ok(th.xml().includes(dk1));
  assert.throws(() => setThemeColorSlots(d, { accent9: '000000' }));
  assert.throws(() => setThemeColorSlots(d, { accent1: 'red' }));
  const out = await d.save();
  await sameExcept(src, out, themeParts(d).map((p) => p.path));
  assert.equal(readThemeColors(await openDeck(out)).accent2, 'AB12CD');
});

test('PPT 리본: 끝내기 효과, 애니메이션 창, 색 하나씩 단추', async () => {
  const d = await openDeck(sample('pptx/text_only.pptx').bytes);
  const calls = [];
  const E = new Proxy({ deck: d, cur: 0, selCount: 0, zoom: 1, state: () => ({}), shapeStyleState: () => ({}), currentLayout: () => '', animKind: () => null, exitKind: () => null, canAnim: () => true, animPaneOpen: () => false }, {
    get(o, k) { return k in o ? o[k] : (...a) => calls.push([k, ...a]); },
  });
  const groups = buildRibbon(E, { startShow: () => {} });
  const ex = groups.find((g) => g.group === '끝내기 효과');
  assert.deepEqual(ex.items.map((x) => x.label), ['사라지기', '페이드 아웃', '끝내기 없음']);
  ex.items[1].run();
  assert.deepEqual(calls.pop(), ['setExit', 'fadeOut']);
  groups.find((g) => g.group === '고급 애니메이션').items[0].run();
  assert.deepEqual(calls.pop(), ['toggleAnimPane']);
  groups.find((g) => g.group === '테마 색').items[1].run();
  assert.deepEqual(calls.pop(), ['pickThemeColors']);
});

test('마크다운: 역슬래시 공백 첨자와 <sup>/<sub> 원시 태그(그 두 태그만)', () => {
  const h = renderMarkdown('a^b\\ c^ H~x\\ y~ q<sup>2 **b**</sup> w<SUB>i j</SUB>').html;
  assert.match(h, /a<sup>b c<\/sup>/);
  assert.match(h, /H<sub>x y<\/sub>/);
  assert.match(h, /q<sup>2 <strong>b<\/strong><\/sup>/);
  assert.match(h, /w<sub>i j<\/sub>/);
  // 속성 붙은 태그, 다른 태그, 닫히지 않은 태그는 글자 그대로
  const bad = renderMarkdown('<sup onclick="x()">a</sup> <sup class="fn-ref">b</sup> <span>c</span> <sup>open <sup><script>alert(1)</script></sup> <sup><img src=x onerror=y></sup>').html;
  assert.ok(!/<script/i.test(bad));
  assert.ok(!/<img/i.test(bad));
  assert.ok(!/<span/i.test(bad));
  assert.ok(!/\son\w+=/i.test(bad.replace(/&lt;[^]*?&gt;/g, '')));
  assert.match(bad, /&lt;sup onclick=&quot;x\(\)&quot;&gt;a&lt;\/sup&gt;/);
  assert.match(bad, /<sup>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/sup>/);
  // 통과기는 여전히 script 와 on* 를 버린다
  assert.equal(allowlistHtml('<sup onclick="a">x</sup><script>b</script><sub onmouseover="c">y</sub>'), '<sup>x</sup>b<sub>y</sub>');
});

test('마크다운 각주: 참조와 목록 수가 맞아 화면에서 서로 이동할 수 있다', () => {
  const h = renderMarkdown('가[^a] 나[^b] 다[^a]\n\n[^a]: 에이\n[^b]: 비').html;
  assert.equal((h.match(/<sup class="fn-ref">\[\d\]<\/sup>/g) || []).length, 3);
  assert.equal((h.match(/<li>/g) || []).length, 2);
});

test('찾기: 정규식, 낱말 단위, 잘못된 정규식, $1 바꾸기', () => {
  const s = 'cat category Cat 고양이 고양이들 a1 b22';
  assert.deepEqual(findAll(s, 'cat', { word: true }).list.map((x) => x.at), [0, 13]);
  assert.deepEqual(findAll(s, 'cat', { word: true, caseSensitive: true }).list.map((x) => x.at), [0]);
  assert.deepEqual(findAll(s, '고양이', { word: true }).list.map((x) => x.at), [17]);
  assert.deepEqual(findAll(s, '고양이', {}).list.map((x) => x.at), findMatches(s, '고양이'));
  const r = findAll(s, '([a-z])(\\d+)', { regex: true });
  assert.deepEqual(r.list.map((x) => [x.at, x.len]), [[s.indexOf('a1'), 2], [s.indexOf('b22'), 3]]);
  assert.equal(expandReplace('$2-$1 $& $$', r.list[1].groups), '22-b b22 $');
  const all = replaceAllFound(s, r.list, '<$2>');
  assert.equal(s.slice(0, all.from) + all.insert + s.slice(all.to), 'cat category Cat 고양이 고양이들 <1> <22>');
  assert.equal(all.count, 2);
  const bad = findAll(s, '([a-', { regex: true });
  assert.ok(bad.error);
  assert.deepEqual(bad.list, []);
  // 빈 일치는 건너뛴다, 특수 문자는 정규식 아닐 때 글자 그대로
  assert.deepEqual(findAll('aaa', 'x*', { regex: true }).list, []);
  assert.deepEqual(findAll('a.b a+b', 'a.b', { word: true }).list.map((x) => x.at), [0]);
});
