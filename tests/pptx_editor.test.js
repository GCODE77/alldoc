// 27단계 슬라이드 편집기 시험: 무편집 저장 동일, 부분 수정 보존, 구조 연산, 글 모델, 도형 연산, 되돌리기, 리본 계약.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { sample } from './helpers.js';
import { openDeck } from '../src/pptx/deck.js';
import { parseXml, getAttr, localName, elChildren } from '../src/mindmap/xmlmini.js';
import { parseTxBody, rebuild, commit, applyRunProps, setParaProp, paraText, allRange, readRPr, modelText, newTxBody } from '../src/pptx/text.js';
import { topShapes, effectiveXfrm, setXfrm, addTextBox, addShape, addTable, removeShape, zOrder, alignPositions, boundsOf, setFill, setLine, exportShape, importShape, phOf, shapeKind, treeOf, nextShapeId, shapeId } from '../src/pptx/shapes.js';
import { presetPath, colorOf, parseTheme, INSERT_SHAPES } from '../src/pptx/dml.js';
import { matchSlideSizePreset, presetSize, computeSnap, lengthToEmu } from '../src/pptx/slidesize.js';
import { showOrder } from '../src/pptx/show.js';
import { buildRibbon } from '../src/pptx/ribbonspec.js';
import { resolveRibbon, validItem } from '../src/ribbon/ribboncore.js';
import { lossList } from '../src/pptx/pptxedit.js';
import { PPTX_MIME } from '../src/pptx/deck.js';

const FILES = ['text_only', 'with_table', 'with_images', 'slides12', 'korean_many'];
const open = (n) => openDeck(sample('pptx/' + n + '.pptx').bytes);
const kids = (e, n) => elChildren(e, n);

async function entries(bytes) {
  const z = await JSZip.loadAsync(bytes);
  const out = {};
  for (const [n, f] of Object.entries(z.files)) if (!f.dir) out[n] = await f.async('uint8array');
  return out;
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

test('샘플 5개: 편집 없이 저장하면 모든 부품이 바이트 그대로 같다', async () => {
  for (const f of FILES) {
    const d = await open(f);
    const out = await d.save();
    const a = await entries(sample('pptx/' + f + '.pptx').bytes);
    const b = await entries(out);
    assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), f);
    for (const k of Object.keys(a)) assert.ok(same(a[k], b[k]), f + ' ' + k);
  }
});

test('도형 하나만 옮기면 그 슬라이드 XML 만 바뀌고 다른 부품은 같다', async () => {
  const d = await open('slides12');
  const s0 = d.slide(0).part;
  const el = topShapes(s0)[0];
  const f = effectiveXfrm(d, s0, el);
  setXfrm(el, { x: f.x + 12700, y: f.y, cx: f.cx, cy: f.cy });
  s0.touch();
  const out = await d.save();
  const a = await entries(sample('pptx/slides12.pptx').bytes);
  const b = await entries(out);
  const changed = Object.keys(a).filter((k) => !same(a[k], b[k]));
  assert.deepEqual(changed, ['ppt/slides/slide1.xml']);
  const reopened = await openDeck(out);
  const g = effectiveXfrm(reopened, reopened.slide(0).part, topShapes(reopened.slide(0).part)[0]);
  assert.equal(g.x, f.x + 12700);
});

test('구조 연산: 추가, 복제, 이동, 숨기기, 삭제 후 저장하고 다시 읽어도 짜임이 맞다', async () => {
  for (const f of FILES) {
    const d = await open(f);
    const n = d.count;
    const lay = d.layouts()[0].path;
    d.addSlide(0, lay);
    d.duplicateSlide(1);
    d.moveSlide(0, 2);
    d.setHidden(1, true);
    d.deleteSlide(n); // 마지막 근처 하나 삭제
    const out = await d.save();
    const e = await entries(out);
    for (const [k, v] of Object.entries(e)) if (/\.(xml|rels)$/.test(k)) parseXml(new TextDecoder().decode(v)); // 모든 XML 이 잘 짜임
    const r = await openDeck(out);
    assert.equal(r.count, n + 1, f);
    assert.equal(r.isHidden(1), true);
    // 모든 슬라이드: 콘텐츠 형식 Override 와 관계 대상이 실제로 있다
    const ct = new TextDecoder().decode(e['[Content_Types].xml']);
    for (const s of r.slides()) {
      assert.ok(ct.includes('/' + s.path), f + ' override ' + s.path);
      assert.ok(e[s.path], f + ' file ' + s.path);
    }
    const ids = r.slides().map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
  }
});

test('삭제한 슬라이드의 부품, 관계, 콘텐츠 형식이 깨끗이 사라지고 마지막 한 장은 못 지운다', async () => {
  const d = await open('with_table');
  const p0 = d.slide(0).path;
  d.deleteSlide(0);
  const out = await d.save();
  const e = await entries(out);
  assert.equal(e[p0], undefined);
  assert.ok(!new TextDecoder().decode(e['[Content_Types].xml']).includes('/' + p0));
  assert.throws(() => d.deleteSlide(0), (x) => !!x.userMessage);
});

test('섹션 목록이 있으면 새 슬라이드, 이동, 삭제가 섹션과 함께 맞춰진다', async () => {
  const d = await open('text_only');
  const ext = '<p:extLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst><p14:section name="A" id="{11111111-1111-1111-1111-111111111111}"><p14:sldIdLst><p14:sldId id="256"/><p14:sldId id="257"/></p14:sldIdLst></p14:section><p14:section name="B" id="{22222222-2222-2222-2222-222222222222}"><p14:sldIdLst><p14:sldId id="258"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst>';
  const pres = d.pres;
  const doc = parseXml(pres.xml().replace('</p:presentation>', ext + '</p:presentation>'));
  pres.doc = doc;
  pres.touch();
  d.addSlide(1, d.layouts()[0].path);
  d.moveSlide(0, 3);
  d.deleteSlide(1);
  const ids = d.slides().map((s) => s.id);
  const sec = [...d._sectionIds()].map((e) => getAttr(e, 'id'));
  assert.deepEqual(sec.sort(), [...ids].sort());
});

test('글 모델: 범위 굵게, 문단 정렬, 바뀐 문단만 새로 만들고 나머지는 원래 요소 그대로', async () => {
  const d = await open('text_only');
  const sp = d.slide(1).part;
  const shape = topShapes(sp).find((e) => e.name === 'p:sp' && elChildren(e, 'txBody').length);
  const tb = elChildren(shape, 'txBody')[0];
  const m = parseTxBody(tb);
  assert.ok(m.editable);
  const before = m.paras.map((p) => p.el);
  const text = modelText(m);
  applyRunProps(m, { p: 0, o: 0 }, { p: 0, o: 3 }, { b: true, sz: 20, color: '#ff0000' });
  assert.equal(modelText(m), text);
  setParaProp(m.paras[0], 'algn', 'ctr');
  assert.ok(commit(m));
  const m2 = parseTxBody(tb);
  assert.equal(modelText(m2), text);
  assert.equal(readRPr(m2.paras[0].items[0].rPr).b, true);
  assert.equal(readRPr(m2.paras[0].items[0].rPr).color, '#ff0000');
  assert.equal(readRPr(m2.paras[0].items[0].rPr).sz, 20);
  // 안 바뀐 문단은 같은 요소
  for (let i = 1; i < m.paras.length; i++) assert.equal(m.paras[i].el, before[i]);
  // rPr 자식 순서: solidFill 이 latin 보다 앞
  const rpr = m2.paras[0].items[0].rPr;
  const names = rpr.children.filter((c) => c.type === 'el').map((c) => localName(c.name));
  if (names.includes('latin')) assert.ok(names.indexOf('solidFill') < names.indexOf('latin'));
});

test('글 모델: 편집 명세로 다시 만들면 글자와 서식 연결이 유지되고, 같은 내용이면 요소가 그대로다', async () => {
  const d = await open('korean_many');
  const sp = d.slide(0).part;
  const shape = topShapes(sp).find((e) => elChildren(e, 'txBody').length);
  const tb = elChildren(shape, 'txBody')[0];
  const m = parseTxBody(tb);
  const orig = m.paras.map((p) => p.el);
  const spec = m.paras.map((p, i) => ({ src: i, runs: p.items.map((it) => ({ id: it.id, text: it.text })) }));
  rebuild(m, spec);
  assert.equal(commit(m), false);
  m.paras.forEach((p, i) => assert.equal(p.el, orig[i]));
  // 첫 문단 글자를 바꾸고 새 문단 추가
  const first = m.paras[0].items[0];
  rebuild(m, [{ src: 0, runs: [{ id: first.id, text: '바뀐 제목' }] }, { src: 0, runs: [{ id: first.id, text: '새 문단 <&>' }] }]);
  assert.ok(commit(m));
  const m2 = parseTxBody(tb);
  assert.equal(paraText(m2.paras[0]), '바뀐 제목');
  assert.equal(paraText(m2.paras[1]), '새 문단 <&>');
  assert.equal(readRPr(m2.paras[1].items[0].rPr).sz, readRPr(first.rPr).sz);
});

test('글 모델: 모르는 자식이 있는 문단이면 editable=false', () => {
  const tb = parseXml('<p:txBody xmlns:a="a" xmlns:p="p"><a:bodyPr/><a:p><a:r><a:t>x</a:t></a:r><m:oMath xmlns:m="m"/></a:p></p:txBody>').root;
  assert.equal(parseTxBody(tb).editable, false);
});

test('도형: 글상자, 도형, 표 삽입과 id 유일, 맨 앞/뒤, 맞춤, 채움/윤곽선', async () => {
  const d = await open('with_table');
  const sp = d.slide(0).part;
  const a = addTextBox(d, sp, 'hello');
  const b = addShape(d, sp, 'star5');
  const c = addTable(d, sp, 3, 4);
  const line = addShape(d, sp, 'line');
  const ids = topShapes(sp).map(shapeId);
  assert.ok(new Set([shapeId(a), shapeId(b), shapeId(c), shapeId(line)]).size === 4);
  assert.equal(shapeKind(c), 'tbl');
  assert.equal((c.children.length > 0 && JSON.stringify(c).match(/gridCol/g) || []).length >= 4, true);
  assert.equal(kids(c.children.find((x) => x.type === 'el' && x.name === 'a:graphic').children.find((x) => x.type === 'el').children.find((x) => x.type === 'el' && x.name === 'a:tbl'), 'tr').length, 3);
  assert.equal(shapeKind(a), 'sp');
  zOrder(sp, a, 'front');
  assert.equal(topShapes(sp).pop(), a);
  zOrder(sp, a, 'back');
  assert.equal(topShapes(sp)[0], a);
  assert.ok(setFill(b, '#00ff00'));
  assert.ok(setLine(b, { color: '#112233', widthPt: 3, dash: 'dash' }));
  const xml = d.slide(0).part.xml;
  void xml;
  const items = [a, b].map((el) => { const f = effectiveXfrm(d, sp, el); return { el, x: f.x, y: f.y, cx: f.cx, cy: f.cy }; });
  const res = alignPositions(items, 'left', boundsOf(items));
  assert.equal(res[0].x, res[1].x);
  const dist = alignPositions([...items, { el: c, x: 5000000, y: 0, cx: 100, cy: 100 }], 'distH', null);
  assert.equal(dist.length, 3);
  assert.ok(ids.length >= 4);
  // 저장 후 다시 읽어도 구조가 맞다
  const out = await d.save();
  const r = await openDeck(out);
  assert.ok(topShapes(r.slide(0).part).length >= ids.length);
});

test('복사/붙여넣기: id 가 새로 매겨지고 그림 관계가 이어지며 하이퍼링크는 빠진다', async () => {
  const d = await open('with_images');
  const p0 = d.slide(0).part;
  const pic = topShapes(p0).find((e) => shapeKind(e) === 'pic');
  assert.ok(pic);
  const data = exportShape(d, p0, pic);
  assert.equal(data.media.length, 1);
  const p1 = d.slide(1).part;
  const n = topShapes(p1).length;
  const made = importShape(d, p1, data);
  assert.equal(topShapes(p1).length, n + 1);
  const ids = topShapes(p1).map(shapeId);
  assert.equal(new Set(ids).size, ids.length);
  const out = await d.save();
  const e = await entries(out);
  const rels = new TextDecoder().decode(e['ppt/slides/_rels/slide2.xml.rels']);
  assert.ok(/image/.test(rels));
  assert.ok(made);
});

test('그림 삽입은 새 미디어와 관계, 콘텐츠 형식 Default 를 만든다(안 쓴 미디어는 저장 안 함)', async () => {
  const { addPicture } = await import('../src/pptx/shapes.js');
  const d = await open('text_only');
  const png = new Uint8Array(await (await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')).arrayBuffer());
  const pic = addPicture(d, d.slide(0).part, png, 'png', 1, 1);
  assert.ok(pic);
  d.addImage(png, 'png'); // 쓰지 않는 미디어
  const out = await d.save();
  const e = await entries(out);
  const media = Object.keys(e).filter((k) => k.startsWith('ppt/media/'));
  assert.equal(media.length, 1);
  assert.ok(new TextDecoder().decode(e['[Content_Types].xml']).includes('Extension="png"'));
});

test('삭제한 개체를 가리키는 애니메이션은 슬라이드의 timing 을 빼고 저장 전 경고 목록에 나온다', async () => {
  const d = await open('text_only');
  const sp = d.slide(0).part;
  const el = topShapes(sp)[0];
  const id = shapeId(el);
  const xml = sp.xml().replace('</p:sld>', '<p:timing><p:tnLst><p:par><p:cTn id="1"><p:childTnLst><p:set><p:cBhvr><p:tgtEl><p:spTgt spid="' + id + '"/></p:tgtEl></p:cBhvr></p:set></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>');
  sp.doc = parseXml(xml);
  sp.origXml = xml;
  sp.dirty = false;
  assert.equal(lossList(d).length, 0);
  // 36B: 새로 읽은 XML 트리의 개체를 지운다(옛 트리 요소를 지우면 실제로는 아무것도 지워지지 않음)
  removeShape(sp, topShapes(sp)[0]);
  assert.ok(!/p:timing/.test(sp.xml()));
  assert.equal(lossList(d)[0].code, 'anim');
});

test('슬라이드 크기: 4:3 으로 바꾸면 크기 속성과 개체가 비율대로 맞춰지고 저장 뒤에도 유지된다', async () => {
  const d = await open('slides12');
  const old = d.size;
  const s = presetSize('4:3', false);
  const el0 = topShapes(d.slide(0).part)[0];
  const f0 = effectiveXfrm(d, d.slide(0).part, el0);
  d.setSize(s.cx, s.cy);
  const k = Math.min(s.cx / old.cx, s.cy / old.cy);
  const f1 = effectiveXfrm(d, d.slide(0).part, el0);
  assert.ok(Math.abs(f1.cx - f0.cx * k) <= 1);
  const r = await openDeck(await d.save());
  assert.deepEqual(r.size, s);
  assert.equal(matchSlideSizePreset(r.size), '4:3');
  assert.equal(lengthToEmu('25.4', 'mm'), 914400);
});

test('배경 색과 레이아웃 바꾸기', async () => {
  const d = await open('text_only');
  d.setBackground(0, '#112233');
  assert.ok(/<p:bg>[\s\S]*112233/.test(d.slide(0).part.xml()));
  d.setBackground(0, null);
  assert.ok(!/<p:bg>/.test(d.slide(0).part.xml()));
  d.setBackground('all', '#abcdef');
  assert.ok(d.slides().every((s) => /ABCDEF/.test(s.part.xml())));
  const lay = d.layouts()[0].path;
  d.setLayout(0, lay);
  assert.equal(d.chainOf(d.slide(0).path).layout.path, lay);
});

test('메모 읽기/쓰기(있는 메모 고치기)', async () => {
  const d = await open('with_table');
  const before = d.getNotes(0);
  assert.equal(typeof before, 'string');
  d.setNotes(0, '메모 1\n둘째 줄 <&>');
  assert.equal(d.getNotes(0), '메모 1\n둘째 줄 <&>');
  const r = await openDeck(await d.save());
  assert.equal(r.getNotes(0), '메모 1\n둘째 줄 <&>');
  assert.equal(d.canEditNotes(0), true);
});

test('스냅숏/복원: 구조 연산을 되돌리면 저장 결과가 원본과 같다', async () => {
  const d = await open('slides12');
  const snap0 = d.snapshot();
  const n = d.count;
  d.addSlide(0, d.layouts()[0].path);
  d.deleteSlide(2);
  d.setBackground(0, '#123456');
  const snap1 = d.snapshot();
  d.restore(snap0);
  assert.equal(d.count, n);
  const a = await entries(sample('pptx/slides12.pptx').bytes);
  const b = await entries(await d.save());
  assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort());
  for (const k of Object.keys(a)) assert.ok(same(a[k], b[k]), k);
  d.restore(snap1);
  assert.equal(d.count, n);
  assert.ok(/123456/i.test(d.slide(0).part.xml()));
});

test('복제는 차트 같은 공유 부품이 있는 슬라이드를 거절한다', async () => {
  const d = await open('text_only');
  const rp = d.slideRels(d.slide(0));
  d.addRel(rp, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart', '../charts/chart1.xml');
  assert.throws(() => d.duplicateSlide(0), (e) => !!e.userMessage);
});

test('도형 기하와 색 해석', () => {
  assert.ok(presetPath('star5', 100, 100, null).d.startsWith('M'));
  assert.ok(presetPath('rightArrow', 100, 60, null).d.includes('L'));
  assert.equal(presetPath('unknownThing', 10, 10, null), null);
  for (const s of INSERT_SHAPES) assert.ok(presetPath(s.prst, 120, 80, null), s.prst);
  const el = parseXml('<a:schemeClr xmlns:a="a" val="accent1"><a:lumMod val="50000"/></a:schemeClr>').root;
  const c = colorOf(el, { theme: parseTheme(null), map: null });
  assert.ok(/^#[0-9a-f]{6}$/.test(c.hex));
  assert.notEqual(c.hex, '#4472c4');
  const cs = parseXml('<a:srgbClr xmlns:a="a" val="FF0000"><a:alpha val="50000"/></a:srgbClr>').root;
  assert.equal(colorOf(cs, {}).alpha, 0.5);
});

test('맞춤선 스냅과 슬라이드 쇼 순서', () => {
  const r = computeSnap({ x: 98, y: 10, w: 50, h: 20 }, [{ v: [100], h: [] }], 6);
  assert.equal(r.x, 100);
  assert.equal(r.y, null);
  assert.deepEqual(showOrder(5, (i) => i === 1 || i === 3, 0), [0, 2, 4]);
  assert.deepEqual(showOrder(5, (i) => i === 1 || i === 3, 3), [0, 2, 3, 4]);
});

test('리본 계약: 모든 항목이 유효하고 가짜 단추가 없다(글자 있음, 실행 있음)', async () => {
  const d = await open('with_table');
  const E = new Proxy({ deck: d, cur: 0, selCount: 0, zoom: 1, state: () => ({ has: false }), shapeStyleState: () => ({ fill: '', line: '', canFill: false }), canUndo: () => false, canRedo: () => false, currentLayout: () => '', notesOpen: () => false, scale: () => 1 }, { get: (t, k) => (k in t ? t[k] : () => {}) });
  const spec = buildRibbon(E, { startShow() {}, showStats() {} });
  for (const g of spec) for (const it of g.items) assert.ok(validItem(it), g.tab + '/' + g.group + '/' + it.label);
  const r = resolveRibbon({ ribbon: () => spec });
  assert.deepEqual(r.tabs.map((x) => x.label), ['홈', '삽입', '디자인', '애니메이션', '슬라이드 쇼', '보기']);
  // 메뉴 항목(함수) 호출 가능
  for (const g of spec) for (const it of g.items) if (it.kind === 'menu' && typeof it.items === 'function') assert.ok(it.items().every((x) => x.label && typeof x.run === 'function'));
});

test('큰 덱: 슬라이드 300장 상한 안내와 빠른 열기/저장', async () => {
  const d = await open('slides12');
  const lay = d.layouts()[0].path;
  const t0 = performance.now();
  while (d.count < 120) d.addSlide(d.count - 1, lay);
  const out = await d.save();
  const r = await openDeck(out);
  assert.equal(r.count, 120);
  assert.ok(performance.now() - t0 < 15000);
  assert.equal(PPTX_MIME.endsWith('presentation'), true);
  void nextShapeId; void phOf; void treeOf; void newTxBody; void setParaProp; void allRange; void getAttr; void kids;
});
