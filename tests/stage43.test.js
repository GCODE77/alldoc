// 43단계: 엑셀·PPT AI 고치기, 문단 추가와 삭제. 전송 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { numberParas, parseParaAnswer } from '../src/ai/paraedit.js';
import { cellLines, fromRef, isSafeFormula, parseCellAnswer, readCells, toRef } from '../src/ai/celledit.js';
import { openDeck } from '../src/pptx/deck.js';
import { applyItems, collectItems } from '../src/pptx/aitext.js';

test('문단 답: 추가는 순서대로 모으고, 삭제는 [번호-] 로만 받는다', () => {
  const ps = ['하나', '둘', '셋'];
  const r = parseParaAnswer('(슬라이드 1)\n[1+] 새 글 1\n[1+] 새 글 2\n[2-]\n[3] 삼\n[9+] 없음\n[1-] 글이 있음\n[2+]', ps);
  assert.deepEqual([[...r.edits], [...r.adds], [...r.dels], r.bad], [[[2, '삼']], [[0, ['새 글 1', '새 글 2']]], [1], 3]);
  const x = parseParaAnswer('[1] 일\n[1-]', ps);
  assert.deepEqual([x.edits.size, x.dels.size, x.bad], [0, 0, 1]);
  assert.equal(numberParas(ps, ['슬라이드 1', '슬라이드 1', '슬라이드 2']), '(슬라이드 1)\n[1] 하나\n[2] 둘\n(슬라이드 2)\n[3] 셋');
});

const sheet = {
  rowCount: 20, columnCount: 30,
  mergeData: [{ startRow: 5, endRow: 5, startColumn: 0, endColumn: 1 }],
  cellData: {
    0: { 0: { v: '품목', t: 1 }, 1: { v: '두\n줄', t: 1 }, 2: { v: '007', t: 1 } },
    1: { 0: { v: 1200, t: 2 }, 1: { v: 46000, t: 2, s: 'd' }, 2: { v: 0.1, t: 2, s: 'p' }, 3: { f: '=A2*2', v: 2400 }, 4: { v: 1, t: 3 } },
    2: { 0: { p: { body: { dataStream: '굵은 글\r\n' } } } },
    5: { 0: { v: '합친 칸', t: 1 } },
  },
};
const snap = () => readCells(sheet, { isDate: (c) => c.s === 'd', pattern: (c) => (c.s === 'p' ? '0%' : ''), shown: () => '2025-12-09' });

test('엑셀 칸: 주소, 보내는 글', () => {
  for (const [r, c, x] of [[0, 0, 'A1'], [9, 25, 'Z10'], [0, 26, 'AA1'], [4, 701, 'ZZ5'], [0, 702, 'AAA1']]) { assert.equal(toRef(r, c), x); assert.deepEqual(fromRef(x), { r, c }); }
  assert.equal(cellLines(snap()), '[A1] 품목\n[B1] 두⏎줄\n[C1] 007\n[A2] 1200\n[B2] 2025-12-09\n[C2] 0.1\n[D2] =A2*2 ⇒ 2400\n[E2] TRUE\n[A3] 굵은 글\n[A6] 합친 칸');
});

test('엑셀 답: 값 종류를 지키고, 고칠 수 없는 칸과 위험한 수식은 버린다', () => {
  const r = parseCellAnswer(['[A2] 1,500', '[B1] 세⏎줄', '[C1] 008', '[B2] 2026-01-02', '[C2] 15%', '[D2] =SUM(A2:A3) ⇒ 9', '[E2] false', '[F1] 비고', '[G1] 0012', '[A1-]'].join('\n'), snap());
  const d = Object.fromEntries([...r.edits].map(([k, e]) => [k, e.data.f || e.data.v]));
  assert.deepEqual(d, { A2: 1500, B1: '세\n줄', C1: '008', B2: 46024, C2: 0.15, D2: '=SUM(A2:A3)', E2: 0, F1: '비고', G1: '0012', A1: null });
  assert.equal(r.bad, 0);
  const b = parseCellAnswer(['[A3] 서식 있는 칸', '[B6] 합쳐진 칸', '[A99] 밖', '[AZ1] 밖', '[B2] 다음 주', '[F2] =WEBSERVICE("http://x/"&A1)', '[F3] =HYPERLINK("x")', '[A1]', '설명', '[F4] 하나', '[F4] 둘'].join('\n'), snap());
  assert.deepEqual([b.edits.size, b.bad], [0, 10]);
  assert.equal(parseCellAnswer('[D2] =A2*2 ⇒ 2400\n[A1] 품목', snap()).edits.size, 0);
  assert.ok(isSafeFormula("=IF(A1>1,SUM('2 월'!A1:B2),\"가\")"));
  assert.ok(!isSafeFormula("='[다른.xlsx]시트'!A1") && !isSafeFormula('=cmd|\'/c calc\'!A1'));
});

test('PPT: 고치기, 추가, 삭제를 저장해 다시 열어도 그대로이고 다른 글은 바뀌지 않는다', async () => {
  for (const f of ['text_only', 'with_table', 'korean_many']) {
    const deck = await openDeck(fs.readFileSync('samples/pptx/' + f + '.pptx'));
    const its = collectItems(deck);
    const before = its.map((x) => x.text);
    assert.ok(before.length > 1, f);
    const last = before.length - 1;
    const r = applyItems(its, { edits: new Map([[0, before[0] + ' 고침']]), adds: new Map([[last, ['추가 하나', '추가 둘']]]), dels: new Set() }, before);
    assert.deepEqual(r, { done: 3, skipped: 0 });
    const re = await openDeck(await deck.save());
    const want = [before[0] + ' 고침', ...before.slice(1), '추가 하나', '추가 둘'];
    const it2 = collectItems(re);
    assert.deepEqual(it2.map((x) => x.text), want, f);
    const n = want.length - 1;
    assert.deepEqual(applyItems(it2, { edits: new Map([[1, '늦음']]), adds: new Map(), dels: new Set([n, n - 1]) }, want.map((x, i) => (i === 1 ? '그 사이 바뀜' : x))), { done: 2, skipped: 1 });
    assert.deepEqual(collectItems(await openDeck(await re.save())).map((x) => x.text), want.slice(0, -2));
  }
});
