// 44단계: AI 로 행·시트·슬라이드·메모·맨 앞 문단 넣고 지우기. 전송 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseParaAnswer, slideLines } from '../src/ai/paraedit.js';
import { newRow, parseCellAnswer, readCells, shiftFormula } from '../src/ai/celledit.js';
import JSZip from 'jszip';
import { buildTemplate } from '../src/newdoc/templates.js';
import { openDeck } from '../src/pptx/deck.js';
import { applyItems, applySlides, collectItems, slideInfo } from '../src/pptx/aitext.js';

test('맨 앞 넣기는 허락한 문서에서만, 슬라이드 명령은 PPT 에서만 받는다', () => {
  assert.deepEqual([...parseParaAnswer('[0+] 머리', ['가'], { front: true }).adds], [[-1, ['머리']]]);
  assert.deepEqual([parseParaAnswer('[0+] 머리', ['가']).bad, parseParaAnswer('[S1-]', ['가']).bad, parseParaAnswer('[0] 머리\n[0-]', ['가'], { front: true }).bad], [1, 1, 2]);
  const slides = [{ note: '옛 메모\n둘째', canNote: true }, { note: '', canNote: false }];
  assert.equal(slideLines(slides), '\n(슬라이드 수: 2)\n[S1 메모] 옛 메모⏎둘째');
  const r = parseParaAnswer('[S1 메모] 새⏎메모\n[S1+] 제목 ⏎ 하나 ⏎ 둘\n[S2-]\n[S2 메모] 못 씀\n[S3+] 없음\n[S1+]\n[S1-] 글', ['가'], { slides });
  assert.deepEqual([[...r.notes], [...r.newSlides], [...r.delSlides], r.bad], [[[0, '새\n메모']], [[0, [{ title: '제목', lines: ['하나', '둘'] }]]], [1], 4]);
  assert.equal(parseParaAnswer('[S1 메모] 옛 메모⏎둘째', ['가'], { slides }).notes.size, 0);
});

const sheet = { rowCount: 20, columnCount: 10, mergeData: [{ startRow: 7, endRow: 9, startColumn: 0, endColumn: 0 }], cellData: { 0: { 0: { v: '품목', t: 1 }, 1: { v: '값', t: 1 } }, 1: { 0: { v: '가', t: 1 }, 1: { v: 3, t: 2 } }, 2: { 0: { v: '나', t: 1 }, 1: { v: 4, t: 2 } } } };
test('엑셀 답: 행 넣기와 지우기, 새 시트', () => {
  const snap = { ...readCells(sheet), names: ['자료'] };
  const r = parseCellAnswer('(시트 이름: 자료)\n[3행+] 다 | 5\n[3행+] 합계 | =SUM(B2:B{행})\n[2행-]\n[A2] 지울 행\n[새 시트 요약!A1] 합\n[새 시트 요약!B1] =\'자료\'!B3', snap);
  assert.deepEqual([[...r.rowAdds], [...r.rowDels], r.edits.size, [...r.sheets.get('요약').keys()], r.bad], [[[2, [['다', '5'], ['합계', '=SUM(B2:B{행})']]]], [1], 0, ['A1', 'B1'], 0]);
  const b = parseCellAnswer(['[9행+] 합친 칸 사이', '[8행-]', '[99행-]', '[2행-] 글', '[2행+] | ', '[2행+] =WEBSERVICE("x")', '[새 시트 자료!A1] 이미 있음', '[새 시트 a/b!A1] 이름', '[새 시트 요약!A1] =IMAGE("x")'].join('\n'), snap);
  assert.deepEqual([b.rowAdds.size, b.rowDels.size, b.sheets.size, b.bad], [0, 0, 0, 9]);
  assert.equal(parseCellAnswer('[새 시트 요약!A1] 합', readCells(sheet)).bad, 1);
});
test('엑셀 새 행의 수식: 넣고 지운 만큼 주소를 옮긴다', () => {
  const adds = new Map([[2, [['x'], ['y']]]]);
  const dels = new Set([0]);
  assert.deepEqual([0, 1, 2, 3, 9].map((r) => newRow(r, adds, dels)), [0, 0, 1, 4, 10]);
  assert.equal(shiftFormula('=SUM(B2:$B$4)+LOG10(A3)+B{행}&"B9"&기타!B9+\'자료\'!B9', 2, adds, dels, '자료'), '=SUM(B1:$B$5)+LOG10(A2)+B3&"B9"&기타!B9+\'자료\'!B10');
  assert.equal(shiftFormula('=A1+1', 2, adds, dels), null);
  assert.equal(shiftFormula('=SUM(2:3)', 2, adds, dels), null);
});

test('PPT: 슬라이드 넣기와 지우기, 메모를 저장해 다시 열어도 그대로다', async () => {
  for (const f of fs.readdirSync('samples/pptx').filter((x) => /^(text_only|with_table|korean_many)\.pptx$/.test(x))) {
    const deck = await openDeck(fs.readFileSync('samples/pptx/' + f));
    const info = slideInfo(deck);
    const n = deck.count;
    const texts = (d) => { const o = Array.from({ length: d.count }, () => []); for (const x of collectItems(d)) o[x.slide].push(x.text); return o; };
    const old = texts(deck);
    const res = { edits: new Map(), adds: new Map(), dels: new Set(), notes: new Map(info[0].canNote ? [[0, '말할 것 <1>\n둘']] : []), newSlides: new Map([[0, [{ title: '새 <제목> & 하나', lines: ['가', '나'] }, { title: '제목만', lines: [] }]]]), delSlides: new Set(n > 1 ? [n - 1] : []) };
    applyItems(collectItems(deck), res, old.flat());
    const r = applySlides(deck, res, info);
    assert.deepEqual(r, { done: 2 + res.notes.size + res.delSlides.size, skipped: 0 }, f);
    const re = await openDeck(await deck.save());
    assert.deepEqual(texts(re), [old[0], ['새 <제목> & 하나', '가', '나'], ['제목만'], ...old.slice(1, n > 1 ? n - 1 : 1)], f);
    if (res.notes.size) assert.equal(re.getNotes(0), '말할 것 <1>\n둘');
    // 보낸 뒤 슬라이드가 바뀌었으면 건드리지 않는다
    assert.deepEqual(applySlides(re, { ...res, notes: new Map() }, info).done, 0);
    // 모두 지우라고 해도 한 장은 남는다
    const all = slideInfo(re);
    applySlides(re, { notes: new Map(), newSlides: new Map(), delSlides: new Set(all.keys()) }, all);
    assert.equal(re.count, 1);
  }
});
test('PPT: 제목·본문 자리가 있는 틀은 그 자리에 넣고, 메모 마스터가 없는 새 발표 자료에도 메모를 쓴다', async () => {
  const bytes = (await buildTemplate('pptx')).bytes;
  const z = await JSZip.loadAsync(bytes);
  const lay = 'ppt/slideLayouts/slideLayout1.xml';
  const ph = (id, a) => '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="P' + id + '"/><p:cNvSpPr/><p:nvPr><p:ph ' + a + '/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr/></a:p></p:txBody></p:sp>';
  z.file(lay, (await z.file(lay).async('string')).replace('type="blank"', 'type="twoObj"').replace('</p:spTree>', ph(2, 'type="title"') + ph(3, 'sz="half" idx="1"') + ph(4, 'sz="half" idx="2"') + '</p:spTree>'));
  for (const [b, want] of [[bytes, 0], [await z.generateAsync({ type: 'uint8array' }), 2]]) {
    const deck = await openDeck(b);
    const res = { notes: new Map([[0, '메모 하나'], [1, '메모 둘']]), newSlides: new Map([[0, [{ title: '제', lines: ['가', '나'] }]]]), delSlides: new Set() };
    assert.deepEqual(applySlides(deck, res, slideInfo(deck)), { done: 3, skipped: 0 });
    const out = await deck.save();
    const re = await openDeck(out);
    assert.deepEqual(collectItems(re).filter((x) => x.slide === 1).map((x) => x.text), ['제', '가', '나']);
    assert.equal((re.slide(1).part.xml().match(/<p:ph\b/g) || []).length, want);
    assert.deepEqual([0, 1, 2].map((i) => re.getNotes(i)), ['메모 하나', '', '메모 둘']);
    // 관계가 가리키는 부품이 모두 있고, 새 부품이 목록에 올라 있다
    const o = await JSZip.loadAsync(out);
    const ct = await o.file('[Content_Types].xml').async('string');
    for (const p of Object.keys(o.files).filter((x) => /\.rels$/.test(x))) {
      const dir = p.replace(/_rels\/[^/]*$/, '');
      for (const m of (await o.file(p).async('string')).matchAll(/Target="([^"]+)"/g)) { const q = m[1][0] === '/' ? m[1].slice(1) : new URL(m[1], 'http://x/' + dir).pathname.slice(1); assert.ok(o.file(q), p + ' ' + q); }
    }
    for (const p of Object.keys(o.files).filter((x) => /^ppt\/(notes|theme)[^_]*\.xml$/.test(x))) assert.ok(ct.includes('/' + p), p);
    assert.match(await o.file('ppt/presentation.xml').async('string'), /<\/p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="[^"]+"\/><\/p:notesMasterIdLst>/);
  }
});
