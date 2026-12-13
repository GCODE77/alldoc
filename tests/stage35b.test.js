// 35B 시험: 마크다운 형광·첨자·각주와 안전성, 블록 편집 대체, 원본 찾기 함수, PPT 테마 색과 나타내기 애니메이션 왕복.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { sample } from './helpers.js';
import { renderMarkdown, allowlistHtml } from '../src/md/mdsafe.js';
import { parseBlocks } from '../src/md/mdblock.js';
import { insertFootnote, applyEdit, wrapInline } from '../src/md/mdedit.js';
import { findMatches, pickMatch, replaceAllRange } from '../src/common/srcview.js';
import { openDeck } from '../src/pptx/deck.js';
import { topShapes, shapeId } from '../src/pptx/shapes.js';
import { THEME_PALETTES, setThemeColors, readThemeColors, setAnim, animOf, listAnims, animSteps, canEditAnim, themeParts } from '../src/pptx/themeanim.js';
import { parseTheme } from '../src/pptx/dml.js';
import { buildRibbon } from '../src/pptx/ribbonspec.js';
import { resolveRibbon } from '../src/ribbon/ribboncore.js';
import { parseXml } from '../src/mindmap/xmlmini.js';

test('마크다운: 형광, 위/아래 첨자, 취소선과 겹치지 않음', () => {
  const h = renderMarkdown('a ==hi **b**== x^2^ H~2~O ~~del~~ 1~2 ~ 3').html;
  assert.match(h, /<mark>hi <strong>b<\/strong><\/mark>/);
  assert.match(h, /x<sup>2<\/sup>/);
  assert.match(h, /H<sub>2<\/sub>O/);
  assert.match(h, /<s>del<\/s>/);
  assert.ok(!/<sub>2 <\/sub>/.test(h));
  // 공백이 든 첨자는 첨자가 아니다
  assert.ok(!/<sup>/.test(renderMarkdown('a^b c^').html));
  assert.ok(!/<mark>/.test(renderMarkdown('=== x ===').html));
});

test('마크다운: 각주 번호, 목록, 정의 없는 참조는 글자 그대로', () => {
  const h = renderMarkdown('글[^b] 둘[^a] 다시[^b] 없음[^zz]\n\n[^a]: 에이 **굵게**\n  이어짐\n[^b]: 비\n[^c]: 안 씀').html;
  assert.equal((h.match(/<sup class="fn-ref">\[1\]<\/sup>/g) || []).length, 2);
  assert.match(h, /<sup class="fn-ref">\[2\]<\/sup>/);
  assert.match(h, /\[\^zz\]/);
  assert.match(h, /<ol class="footnotes">\n<li>비<\/li>\n<li>에이 <strong>굵게<\/strong>\n이어짐<\/li>/);
  assert.ok(!h.includes('안 씀'));
});

test('마크다운 안전: 새 문법 안에서도 스크립트와 on* 속성은 글자로만', () => {
  const src = '==<script>alert(1)</script>== ^<img/onerror=x>^ [^1] <mark onclick="x">m</mark> <sup class="fn-ref" onclick=1>s</sup>\n\n[^1]: <iframe src=javascript:alert(1)> [x](javascript:alert(1))';
  const h = renderMarkdown(src).html;
  assert.ok(!/<script/i.test(h));
  assert.ok(!/<iframe/i.test(h));
  assert.ok(!/<img/i.test(h));
  assert.ok(!/\son\w+=/i.test(h.replace(/&lt;[^]*?&gt;/g, '')));
  assert.ok(!/href="javascript/i.test(h));
  // 허용 목록 통과기 자체도 다른 class 값과 on* 속성을 버린다
  assert.equal(allowlistHtml('<mark onclick="a()">x</mark><sup class="evil" onmouseover="b">y</sup><sub style="color:red">z</sub><ol class="x"><li>q</li></ol>'), '<mark>x</mark><sup>y</sup><sub>z</sub><ol><li>q</li></ol>');
  assert.equal(allowlistHtml('<sup class="fn-ref">[1]</sup><ol class="footnotes"></ol>'), '<sup class="fn-ref">[1]</sup><ol class="footnotes"></ol>');
});

test('블록 편집: 새 문법이 든 블록은 원본 편집으로, 다른 블록은 그대로 편집 가능, 각주 항목 수도 맞음', () => {
  const pb = parseBlocks('보통 문단\n\n==형광== 문단\n\n각주[^1]\n\n[^1]: 내용\n');
  assert.ok(pb.ok);
  assert.equal(pb.blocks.length, 4); // 문단 3 + 각주 항목 1(미리보기 li 와 같은 수)
  assert.equal(pb.blocks[0].editable, true);
  assert.equal(pb.blocks[1].editable, false);
  assert.equal(pb.blocks[2].editable, false);
  assert.equal(pb.blocks[3].editable, false);
});

test('각주 넣기 편집 서술자와 형광/첨자 감싸기', () => {
  const x = '첫 줄[^1]\n\n[^1]: 하나\n';
  const ed = insertFootnote(x, 3, 3, '둘');
  const out = applyEdit(x, ed);
  assert.equal(out, '첫 줄[^2][^1]\n\n[^1]: 하나\n\n[^2]: 둘\n');
  assert.equal(out.slice(ed.selStart, ed.selEnd), '둘');
  assert.equal(applyEdit('a', insertFootnote('a', 1, 1, 'n')), 'a[^1]\n\n[^1]: n\n');
  assert.match(renderMarkdown(out).html, /<li>둘<\/li>/);
  assert.equal(applyEdit('ab', wrapInline('ab', 0, 2, '==')), '==ab==');
  assert.equal(applyEdit('H2O', wrapInline('H2O', 1, 2, '~')), 'H~2~O');
  // 이미 감싼 것은 푼다
  assert.equal(applyEdit('==ab==', wrapInline('==ab==', 2, 4, '==')), 'ab');
});

test('원본 찾기: 일치 목록, 대소문자, 다음/이전 순환, 모두 바꾸기 범위', () => {
  const s = 'Apple apple APPLE pie';
  assert.deepEqual(findMatches(s, 'apple'), [0, 6, 12]);
  assert.deepEqual(findMatches(s, 'apple', true), [6]);
  assert.deepEqual(findMatches(s, ''), []);
  assert.deepEqual(findMatches('aaaa', 'aa'), [0, 2]);
  assert.equal(pickMatch([0, 6, 12], 7, 1), 2);
  assert.equal(pickMatch([0, 6, 12], 13, 1), 0);
  assert.equal(pickMatch([0, 6, 12], 6, -1), 0);
  assert.equal(pickMatch([0, 6, 12], 0, -1), 2);
  assert.equal(pickMatch([], 0, 1), -1);
  const r = replaceAllRange('x Apple apple y', 'apple', 'pear');
  assert.equal(r.count, 2);
  const out = 'x Apple apple y'.slice(0, r.from) + r.insert + 'x Apple apple y'.slice(r.to);
  assert.equal(out, 'x pear pear y');
  assert.equal(replaceAllRange('abc', 'z', 'q'), null);
  // 대소문자 구분 모두 바꾸기
  const r2 = replaceAllRange('A a A', 'A', 'b', true);
  assert.equal(r2.count, 2);
});

async function zipOf(bytes) { return JSZip.loadAsync(bytes); }
async function sameExcept(origBytes, outBytes, changed) {
  const a = await zipOf(origBytes);
  const b = await zipOf(outBytes);
  const names = Object.keys(a.files).filter((n) => !a.files[n].dir);
  for (const n of names) {
    if (changed.includes(n)) continue;
    assert.ok(b.file(n), '빠짐: ' + n);
    const x = await a.file(n).async('uint8array');
    const y = await b.file(n).async('uint8array');
    assert.ok(Buffer.from(x).equals(Buffer.from(y)), '바이트 다름: ' + n);
  }
}

test('PPT 테마 색: 12색 바꾸고 다시 열어 유지, 테마 밖 부품은 바이트 그대로', async () => {
  const src = sample('pptx/slides12.pptx').bytes;
  const d = await openDeck(src);
  const ths = themeParts(d);
  assert.ok(ths.length >= 1);
  const pal = THEME_PALETTES.find((p) => p.key === 'green');
  assert.equal(setThemeColors(d, pal.colors, 'AllDoc green'), ths.length);
  assert.equal(readThemeColors(d).accent1, '2E8B57');
  assert.equal(parseTheme(ths[0]).colors.accent1.toUpperCase(), '#2E8B57');
  const out = await d.save();
  const r = await openDeck(out);
  const c = readThemeColors(r);
  assert.equal(c.dk1, '1B2A1B');
  assert.equal(c.folHlink, '6D4C41');
  // 테마 XML 이 여전히 잘 짜여 있고 다른 부분(글꼴 체계)은 남아 있다
  const xml = await (await zipOf(out)).file(ths[0].path).async('string');
  parseXml(xml);
  assert.match(xml, /fontScheme/);
  await sameExcept(src, out, ths.map((p) => p.path));
  assert.throws(() => setThemeColors(d, ['zz'], ''));
});

test('PPT 애니메이션: 3종 넣기, 바꾸기, 빼기와 저장 후 유지, 다른 슬라이드는 바이트 그대로', async () => {
  const src = sample('pptx/text_only.pptx').bytes;
  const d = await openDeck(src);
  const s0 = d.slide(0);
  const shapes = topShapes(s0.part);
  assert.ok(shapes.length >= 1);
  const id = shapeId(shapes[0]);
  assert.ok(canEditAnim(s0.part));
  assert.equal(animOf(s0.part, id), null);
  assert.equal(setAnim(s0.part, id, 'fade'), true);
  assert.equal(animOf(s0.part, id), 'fade');
  setAnim(s0.part, id, 'fly'); // 바꾸면 하나만 남는다
  assert.deepEqual(listAnims(s0.part), [{ spid: String(id), kind: 'fly' }]);
  if (shapes[1]) { setAnim(s0.part, shapeId(shapes[1]), 'appear'); assert.equal(animSteps(s0.part).length, 2); }
  const xml = s0.part.xml();
  parseXml(xml);
  assert.match(xml, /<p:timing>[\s\S]*nodeType="mainSeq"[\s\S]*presetClass="entr"/);
  // cTn id 가 겹치지 않는다
  const ids = [...xml.matchAll(/<p:cTn id="(\d+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  const out = await d.save();
  const r = await openDeck(out);
  assert.equal(animOf(r.slide(0).part, id), 'fly');
  await sameExcept(src, out, [s0.path]);
  // 빼면 timing 이 사라지고 원래 슬라이드와 같은 구조로 돌아간다
  setAnim(s0.part, id, null);
  if (shapes[1]) setAnim(s0.part, shapeId(shapes[1]), null);
  assert.equal(listAnims(s0.part).length, 0);
  assert.ok(!/<p:timing/.test(s0.part.xml()));
  assert.equal(setAnim(s0.part, id, null), false);
  assert.throws(() => setAnim(s0.part, id, 'spin'));
  assert.throws(() => setAnim(s0.part, '1 or 1', 'fade'));
});

test('PPT 애니메이션: 기존 timing(다른 효과)이 있으면 남기고 우리 효과만 더하고 뺀다', async () => {
  const src = sample('pptx/text_only.pptx').bytes;
  const d = await openDeck(src);
  const p = d.slide(0).part;
  const id = shapeId(topShapes(p)[0]);
  setAnim(p, id, 'appear');
  // 강조 효과를 손으로 하나 더 넣어 "다른 효과"를 흉내 낸다
  let x = p.xml().replace('presetClass="entr"', 'presetClass="emph"');
  const { Part } = await import('../src/pptx/deck.js');
  const q = new Part(p.path, x, false);
  setAnim(q, id, 'fade');
  x = q.xml();
  assert.match(x, /presetClass="emph"/);
  assert.equal(animOf(q, id), 'fade');
  setAnim(q, id, null);
  assert.match(q.xml(), /presetClass="emph"/); // 다른 효과와 timing 은 남는다
  assert.equal(animOf(q, id), null);
});

test('PPT 리본: 테마 색 메뉴와 애니메이션 탭이 유효', async () => {
  const d = await openDeck(sample('pptx/text_only.pptx').bytes);
  const calls = [];
  const E = new Proxy({ deck: d, cur: 0, selCount: 0, zoom: 1, state: () => ({}), shapeStyleState: () => ({}), currentLayout: () => '', animKind: () => null, canAnim: () => false, canUndo: () => false, canRedo: () => false, notesOpen: () => false, editing: () => false }, {
    get(o, k) { return k in o ? o[k] : (...a) => calls.push([k, ...a]); },
  });
  const groups = buildRibbon(E, { startShow: (i) => calls.push(['show', i]) });
  const res = resolveRibbon({ ribbon: () => groups });
  const anim = res.tabs.find((tb) => tb.label === '애니메이션' || tb.id === '애니메이션');
  assert.ok(anim, '애니메이션 탭');
  const theme = groups.find((g) => g.group === '테마 색');
  const items = theme.items[0].items();
  assert.equal(items.length, THEME_PALETTES.length);
  items[1].run();
  assert.deepEqual(calls.pop(), ['setThemePalette', THEME_PALETTES[1].key]);
  const fx = groups.find((g) => g.group === '나타내기 효과');
  assert.equal(fx.items.length, 4);
  assert.equal(fx.items[0].disabled(), true);
  fx.items[1].run();
  assert.deepEqual(calls.pop(), ['setAnim', 'fade']);
});
