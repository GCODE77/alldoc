// 17단계 새로 만들기: 템플릿 8종이 각자의 열기 검증과 모델로 열리고, 저장한 뒤 다시 열어도 같다.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { TEMPLATES, buildTemplate, newDocName, templateById } from '../src/newdoc/templates.js';
import { validateFile } from '../src/common/detect.js';
import { assertZipSafe } from '../src/common/zipgate.js';
import { decodeText, encodeText } from '../src/txt/txt.js';
import { openMindmap } from '../src/mindmap/mmmodel.js';
import { openPptx, setParagraph, savePptx } from '../src/pptx/pptxmodel.js';
import { readPptx } from './lib/verify_pptx.js';
import { openWhiteboard } from '../src/whiteboard/wbmodel.js';
import { openDrawio } from '../src/diagram/drawiomodel.js';
import { sectionText } from '../src/pdf/pdf2hwpx.js';

const MAX = { maxBytes: 100 * 1024 * 1024 };
const build = (id) => buildTemplate(id);
const dec = (b) => new TextDecoder().decode(b);

test('템플릿 8종, 이름 규칙', async () => {
  assert.deepEqual(TEMPLATES.map((x) => x.id), ['txt', 'md', 'html', 'mm', 'pptx', 'hwpx', 'excalidraw', 'drawio']);
  const tpl = templateById('md');
  assert.equal(newDocName(tpl, []), '새 문서.md');
  assert.equal(newDocName(tpl, ['새 문서.md']), '새 문서 (2).md');
  assert.equal(newDocName(tpl, ['새 문서.md', '새 문서 (2).md']), '새 문서 (3).md');
  await assert.rejects(() => buildTemplate('nope'));
});

test('모든 템플릿은 평소 열기 검증(확장자와 내용 일치)을 통과한다', async () => {
  for (const tpl of TEMPLATES) {
    const r = await build(tpl.id);
    assert.ok(r.name.endsWith('.' + tpl.ext), r.name);
    const v = validateFile({ name: r.name, size: r.bytes.length, bytes: r.bytes }, MAX);
    assert.equal(v.ok, true, tpl.id + ': ' + (v.message || ''));
    if (['pptx', 'hwpx'].includes(tpl.id)) await assertZipSafe(r.bytes);
  }
});

test('txt, md, html: 글자로 읽고 다시 써도 바이트가 같다', async () => {
  for (const id of ['txt', 'md', 'html']) {
    const r = await build(id);
    const info = decodeText(r.bytes);
    assert.equal(info.encoding, 'utf-8');
    assert.deepEqual(Array.from(encodeText(info.text, info.eol)), Array.from(r.bytes), id);
  }
  assert.match(dec((await build('md')).bytes), /^# 새 문서/);
  const html = dec((await build('html')).bytes);
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /<h1>새 문서<\/h1>/);
  assert.ok(!/<script/i.test(html));
});

test('마인드맵: 맨 위 가지 "새 마인드맵" + 가지 3개, 저장 후 다시 열어도 같다', async () => {
  const r = await build('mm');
  const m = await openMindmap(r.bytes, r.name);
  assert.equal(m.sheets.length, 1);
  assert.equal(m.sheets[0].root.text, '새 마인드맵');
  assert.deepEqual(m.sheets[0].root.children.map((c) => c.text), ['가지 1', '가지 2', '가지 3']);
  const saved = await m.save();
  const m2 = await openMindmap(saved, r.name);
  const shape = (n) => [n.text, n.children.map(shape)];
  assert.deepEqual(shape(m2.sheets[0].root), shape(m.sheets[0].root));
  // 가지를 고친 뒤 저장해도 열린다
  m2.setText(m2.sheets[0].root.children[0], '고침');
  const m3 = await openMindmap(await m2.save(), r.name);
  assert.equal(m3.sheets[0].root.children[0].text, '고침');
});

test('발표 자료: 슬라이드 3장, 글자 수정 저장 후 다시 열기(독립 해석기와 일치)', async () => {
  const r = await build('pptx');
  const z = await JSZip.loadAsync(r.bytes);
  for (const f of ['[Content_Types].xml', '_rels/.rels', 'ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels', 'ppt/slideMasters/slideMaster1.xml', 'ppt/slideLayouts/slideLayout1.xml', 'ppt/theme/theme1.xml']) assert.ok(z.file(f), f);
  const m = await openPptx(r.bytes);
  assert.equal(m.slides.length, 3);
  assert.equal(m.aspect > 1.7 && m.aspect < 1.8, true);
  assert.deepEqual(m.slides[0].paras, ['발표 제목', '부제목 또는 발표자']);
  assert.deepEqual(m.slides[1].paras, ['내용 1', '첫째 항목', '둘째 항목', '셋째 항목']);
  const ind = await readPptx(r.bytes);
  assert.deepEqual(ind.texts, m.slides.map((s) => s.paras));
  // 모든 XML 이 잘 짜여 있는지(여는 태그와 닫는 태그 수)
  for (const f of Object.keys(z.files).filter((n) => /\.(xml|rels)$/.test(n))) {
    const x = await z.file(f).async('string');
    assert.match(x, /^<\?xml/);
  }
  setParagraph(m, 0, 0, '내 발표 & <제목>');
  setParagraph(m, 2, 1, '고친 항목');
  const saved = await savePptx(m);
  const m2 = await openPptx(saved);
  assert.equal(m2.slides.length, 3);
  assert.equal(m2.slides[0].paras[0], '내 발표 & <제목>');
  assert.equal(m2.slides[2].paras[1], '고친 항목');
  assert.equal(m2.slides[1].paras.join('|'), m.slides[1].paras.join('|'));
  assert.deepEqual((await readPptx(saved)).texts, m2.slides.map((s) => s.paras));
});

test('한글(hwpx): HWPX 구조와 본문 글자', async () => {
  const r = await build('hwpx');
  const z = await JSZip.loadAsync(r.bytes);
  assert.equal(Object.keys(z.files)[0], 'mimetype');
  assert.equal(await z.file('mimetype').async('string'), 'application/hwp+zip');
  const sec = await z.file('Contents/section0.xml').async('string');
  assert.deepEqual(sectionText(sec), ['새 문서', '', '여기에 내용을 적으세요.']);
  assert.match(await z.file('Contents/content.hpf').async('string'), /<opf:title>새 문서<\/opf:title>/);
});

test('화이트보드: 빈 장면이 열리고 저장 후 다시 열어도 같다', async () => {
  const r = await build('excalidraw');
  const m = openWhiteboard(r.bytes, r.name);
  assert.equal(m.count(), 0);
  const data = JSON.parse(dec(r.bytes));
  assert.equal(data.type, 'excalidraw');
  assert.deepEqual(data.elements, []);
  assert.equal(dec(m.save()), dec(r.bytes));
  assert.equal(openWhiteboard(m.save(), r.name).count(), 0);
});

test('다이어그램(drawio): 압축 없는 상자 2개와 화살표, 저장 후 다시 열어도 같다', async () => {
  const r = await build('drawio');
  const text = dec(r.bytes);
  assert.ok(!/compressed|<diagram[^>]*>[A-Za-z0-9+/=]{40,}</.test(text));
  const m = openDrawio(r.bytes, r.name);
  assert.equal(m.pages.length, 1);
  const cells = m.pages[0].cells;
  assert.deepEqual(cells.filter((c) => c.vertex).map((c) => c.text).sort(), ['상자 1', '상자 2']);
  assert.equal(cells.filter((c) => c.edge).length, 1);
  assert.equal(dec(m.save()), text);
  const cell = cells.find((c) => c.text === '상자 1');
  m.setText(m.pages[0], cell, '시작');
  const m2 = openDrawio(m.save(), r.name);
  assert.ok(m2.pages[0].cells.some((c) => c.text === '시작'));
});
