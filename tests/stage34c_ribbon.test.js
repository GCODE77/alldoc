// 34C 리본 보강 시험: 새로 넣은 명령의 모델 단계 동작(대/소문자, 날짜, 마크다운 편집 서술자, PPT 글 조각, 한글 글자 모양)과 리본 정의 유효성.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import init, { HwpDocument } from '@rhwp/core';
import { changeCase, dateStrings, SYMBOLS, CASE_MODES, caseMenuItems, dateMenuItems, symbolMenuItems } from '../src/ribbon/textops.js';
import { applyEdit, insertAt, indentLines, changeCaseEdit, replaceAllEdit } from '../src/md/mdedit.js';
import { parseXml } from '../src/mindmap/xmlmini.js';
import { parseTxBody, commit, changeRunCase, modelText, readRPr, allRange } from '../src/pptx/text.js';
import { buildRibbon as buildDocx } from '../src/docx/ribbonspec.js';
import { buildRibbon as buildPptx } from '../src/pptx/ribbonspec.js';
import { buildHwpRibbon } from '../src/hwp/hwpribbon.js';
import { resolveRibbon, validItem } from '../src/ribbon/ribboncore.js';

test('대/소문자 바꾸기: 다섯 방식과 글자 수 보존', () => {
  const s = 'hello WORLD. new day';
  assert.equal(changeCase(s, 'upper'), 'HELLO WORLD. NEW DAY');
  assert.equal(changeCase(s, 'lower'), 'hello world. new day');
  assert.equal(changeCase(s, 'title'), 'Hello World. New Day');
  assert.equal(changeCase(s, 'toggle'), 'HELLO world. NEW DAY');
  assert.equal(changeCase(s, 'sentence'), 'Hello world. New day');
  // 앞 글자가 단어 중간이면 첫 글자를 대문자로 만들지 않는다
  assert.equal(changeCase('abc', 'title', 'x'), 'abc');
  // 한글과 길이가 바뀌는 글자는 그대로
  assert.equal(changeCase('한글 ß abc', 'upper'), '한글 ß ABC');
  for (const [m] of CASE_MODES) assert.equal(changeCase(s, m).length, s.length);
});

test('날짜 글과 기호 메뉴 항목', () => {
  const d = new Date(2026, 0, 5, 9, 7);
  const list = dateStrings(d);
  assert.equal(list[0], '2026-01-05');
  assert.equal(list[1], '2026. 1. 5.');
  assert.ok(list[2].includes('2026'));
  assert.equal(list[4], '09:07');
  assert.equal(list[5], '2026-01-05 09:07');
  const got = [];
  assert.equal(caseMenuItems((m) => got.push(m)).length, 5);
  dateMenuItems((x) => got.push(x))()[0].run();
  symbolMenuItems((x) => got.push(x))[0].run();
  assert.equal(got[0], dateStrings()[0]);
  assert.equal(got[1], SYMBOLS[0]);
  assert.equal(new Set(SYMBOLS).size, SYMBOLS.length);
});

test('마크다운: 글 넣기, 들여쓰기, 대/소문자, 모두 바꾸기는 바깥 글을 그대로 둔다', () => {
  const x = '# Title\n- item one\n- item two\n\nend text';
  const ins = insertAt(x, 2, 2, '★');
  assert.equal(applyEdit(x, ins), '# ★Title\n- item one\n- item two\n\nend text');
  const ind = indentLines(x, 10, 25, 1);
  const y = applyEdit(x, ind);
  assert.equal(y, '# Title\n  - item one\n  - item two\n\nend text');
  assert.equal(applyEdit(y, indentLines(y, 10, 30, -1)), x);
  const cc = changeCaseEdit(x, 2, 7, 'upper');
  assert.equal(applyEdit(x, cc), '# TITLE\n- item one\n- item two\n\nend text');
  assert.equal(changeCaseEdit(x, 3, 3, 'upper'), null);
  const r = replaceAllEdit(x, 'item', 'thing');
  assert.equal(r.count, 2);
  assert.equal(applyEdit(x, r), '# Title\n- thing one\n- thing two\n\nend text');
  // 첫 일치 앞과 마지막 일치 뒤는 편집 범위 밖
  assert.ok(r.from > 0 && r.to < x.length);
  assert.equal(replaceAllEdit(x, 'zzz', 'a'), null);
  assert.equal(replaceAllEdit(x, '', 'a'), null);
});

test('PPT 글 모델: 대/소문자 바꾸기는 조각 서식을 지키고 안 건드린 문단은 같은 요소', () => {
  const xml = '<p:txBody xmlns:a="a" xmlns:p="p"><a:bodyPr/><a:p><a:r><a:rPr lang="en-US" b="1"/><a:t>hello </a:t></a:r><a:r><a:rPr lang="en-US" i="1"/><a:t>world</a:t></a:r></a:p><a:p><a:r><a:t>keep me</a:t></a:r></a:p></p:txBody>';
  const tb = parseXml(xml).root;
  const m = parseTxBody(tb);
  const keep = m.paras[1].el;
  assert.equal(changeRunCase(m, { p: 0, o: 0 }, { p: 0, o: 11 }, 'upper'), 2);
  assert.ok(commit(m));
  const m2 = parseTxBody(tb);
  assert.equal(modelText(m2), 'HELLO WORLD\nkeep me');
  assert.equal(readRPr(m2.paras[0].items[0].rPr).b, true);
  assert.equal(readRPr(m2.paras[0].items[1].rPr).i, true);
  assert.equal(m2.paras[1].el, keep);
  // 범위 일부만(조각 가운데)
  const m3 = parseTxBody(tb);
  changeRunCase(m3, { p: 0, o: 1 }, { p: 0, o: 3 }, 'lower');
  assert.equal(modelText(m3).split('\n')[0], 'HelLO WORLD');
  // 전체 범위 제목식
  const m4 = parseTxBody(tb);
  changeRunCase(m4, allRange(m4).from, allRange(m4).to, 'title');
  assert.equal(modelText(m4), 'Hello World\nKeep Me');
});

const proxy = (base) => new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => {}) });
const checkSpec = (spec) => {
  for (const g of spec) for (const it of g.items) assert.ok(validItem(it), g.tab + '/' + g.group + '/' + it.label);
  for (const g of spec) for (const it of g.items) if (it.kind === 'menu') { const list = typeof it.items === 'function' ? it.items() : it.items; assert.ok(list.every((x) => x.label && (x.sep || typeof x.run === 'function'))); }
  assert.ok(resolveRibbon({ ribbon: () => spec }));
};
const labels = (spec) => spec.flatMap((g) => g.items.map((it) => it.label));

test('워드 리본: 34C 명령이 있고 모두 유효', () => {
  const ed = proxy({ state: () => ({ has: true }), canUndo: () => false, canRedo: () => false, mode: 'page' });
  const C = proxy({ styleOptions: () => [], styleKeyOf: () => 'normal', paperOptions: () => [], marginPresets: () => [], pageInfo: () => ({}) });
  const spec = buildDocx(ed, C, proxy({ findOpen: () => false }));
  checkSpec(spec);
  for (const l of ['대/소문자 바꾸기', '제목 1', '제목 2', '제목 3', '본문', '모두 선택', '날짜/시간', '자주 쓰는 기호']) assert.ok(labels(spec).includes(l), l);
});

test('PPT 리본: 34C 명령이 있고 모두 유효', async () => {
  const E = proxy({ deck: { layouts: () => [], size: { cx: 1, cy: 1 }, count: 1, isHidden: () => false }, cur: 0, selCount: 0, zoom: 1, state: () => ({ has: false }), shapeStyleState: () => ({}), editing: () => false });
  const spec = buildPptx(E, proxy({}));
  checkSpec(spec);
  for (const l of ['대/소문자 바꾸기', '모두 선택', '날짜/시간', '자주 쓰는 기호']) assert.ok(labels(spec).includes(l), l);
  const rot = spec.flatMap((g) => g.items).find((it) => it.label === '회전');
  assert.ok(rot.items.some((x) => x.label === '왼쪽으로 90도'));
});

globalThis.measureTextWidth = (f, s) => s.length * 7;
await init({ module_or_path: fs.readFileSync('node_modules/@rhwp/core/rhwp_bg.wasm') });

test('한글: 취소선, 위/아래 첨자, 형광펜(음영)이 적용되고 HWPX 저장 뒤에도 남는다', () => {
  const d = new HwpDocument(new Uint8Array(fs.readFileSync('samples/hwpx/synth_table.hwpx')));
  const len = d.getParagraphLength(0, 0);
  assert.equal(JSON.parse(d.applyCharFormat(0, 0, 0, len, JSON.stringify({ strikethrough: true, superscript: true, subscript: false, shadeColor: '#ffff00' }))).ok, true);
  const d2 = new HwpDocument(d.exportHwpx());
  const p = JSON.parse(d2.getCharPropertiesAt(0, 0, 0));
  assert.equal(p.strikethrough, true);
  assert.equal(p.superscript, true);
  assert.equal(p.shadeColor, '#ffff00');
  d2.applyCharFormat(0, 0, 0, len, JSON.stringify({ subscript: true, superscript: false, shadeColor: '#ffffff' }));
  const q = JSON.parse(d2.getCharPropertiesAt(0, 0, 0));
  assert.equal(q.subscript, true);
  assert.equal(q.superscript, false);
  assert.equal(q.shadeColor, '#ffffff');
});

test('한글 리본: 34C 명령이 있고 모두 유효', () => {
  const H = proxy({ state: () => ({ sel: true, body: true }), memoList: () => [], hasHf: () => false, view: () => 'page', page: () => 0, pages: () => 1 });
  const spec = buildHwpRibbon(H);
  checkSpec(spec);
  for (const l of ['크게', '작게', '취소선', '위 첨자', '아래 첨자', '형광펜', '대/소문자 바꾸기', '날짜/시간', '자주 쓰는 기호']) assert.ok(labels(spec).includes(l), l);
});
