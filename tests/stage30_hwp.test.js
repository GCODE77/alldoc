// 30단계 한글 시험: 구형 HWP 편집과 HWP 저장, 고른 글자 서식(코드 포인트 위치), 머리말/꼬리말, 각주, 메모, 표 칸 그림, 문서 안 복사/붙이기.
// 합성 HWPX(samples/hwpx/synth_table.hwpx)를 rhwp 로 HWP 로 바꿔 구형 HWP 시험 파일로 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import init, { HwpDocument } from '@rhwp/core';
import { cpIndex, fmtRange } from '../src/hwp/hwptext.js';
import { buildHwpRibbon } from '../src/hwp/hwpribbon.js';

globalThis.measureTextWidth = (f, t) => t.length * 7;
await init({ module_or_path: fs.readFileSync('node_modules/@rhwp/core/rhwp_bg.wasm') });
const J = (s) => JSON.parse(s);
const hwpx = new Uint8Array(fs.readFileSync('samples/hwpx/synth_table.hwpx'));
const hwpBytes = (() => { const d = new HwpDocument(hwpx.slice()); const b = d.exportHwp(); d.free(); return b; })();
const openHwp = () => new HwpDocument(hwpBytes.slice());
const tbl = (d) => J(d.getControls()).find((c) => String(c.ctrlId).trim() === 'tbl');
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

test('cpIndex: 이모지는 한 글자, 한글은 한 글자', () => {
  const s = '가😀나';
  assert.equal(cpIndex(s, 0), 0);
  assert.equal(cpIndex(s, 1), 1);
  assert.equal(cpIndex(s, 3), 2);
  assert.equal(cpIndex(s, 4), 3);
  assert.equal(cpIndex(s, 99), 3);
});

test('fmtRange: 고른 범위가 없거나 전체면 문단 전체, 일부면 그 범위', () => {
  assert.deepEqual(fmtRange('가나다', 1, 1, 3), { from: 0, to: 3, part: false });
  assert.deepEqual(fmtRange('가나다', 0, 3, 3), { from: 0, to: 3, part: false });
  assert.deepEqual(fmtRange('가나다', 1, 2, 3), { from: 1, to: 2, part: true });
  assert.deepEqual(fmtRange('가😀나다', 3, 5, 4), { from: 2, to: 4, part: true });
  assert.deepEqual(fmtRange('가나다', 2, 1, 3), { from: 1, to: 2, part: true });
  assert.deepEqual(fmtRange('가나다', null, null, 3), { from: 0, to: 3, part: false });
});

test('구형 HWP: 원본 형식이 hwp 이고 글을 고쳐 HWP 로 저장한 뒤 다시 열면 그대로다', () => {
  const d = openHwp();
  assert.equal(d.getSourceFormat(), 'hwp');
  const before = d.getParagraphCount(0);
  assert.equal(J(d.insertText(0, 0, 0, '가나😀')).ok, true);
  const out = d.exportHwp();
  const e = new HwpDocument(out);
  assert.equal(e.getSourceFormat(), 'hwp');
  assert.equal(e.getSectionCount(), d.getSectionCount());
  assert.equal(e.getParagraphCount(0), before);
  assert.equal(e.pageCount(), d.pageCount());
  assert.ok(e.getTextRange(0, 0, 0, 3).startsWith('가나😀'));
});

test('고른 글자 서식: 이모지 뒤 범위에만 굵게가 걸리고 HWP 저장 뒤에도 남는다', () => {
  const d = openHwp();
  d.insertText(0, 0, 0, '가😀나다');
  const r = fmtRange('가😀나다', 3, 5, 4); // "나다"
  assert.equal(J(d.applyCharFormat(0, 0, r.from, r.to, JSON.stringify({ bold: true }))).ok, true);
  const e = new HwpDocument(d.exportHwp());
  assert.equal(J(e.getCharPropertiesAt(0, 0, 0)).bold, false);
  assert.equal(J(e.getCharPropertiesAt(0, 0, 1)).bold, false);
  assert.equal(J(e.getCharPropertiesAt(0, 0, 2)).bold, true);
  assert.equal(J(e.getCharPropertiesAt(0, 0, 3)).bold, true);
});

test('머리말과 꼬리말을 넣고, 바꾸고(지우고 다시 넣기), 지운다', () => {
  const d = openHwp();
  assert.equal(J(d.createHeaderFooter(0, true, 0)).ok, true);
  assert.equal(J(d.insertTextInHeaderFooter(0, true, 0, 0, 0, '머리')).ok, true);
  assert.equal(J(d.createHeaderFooter(0, false, 0)).ok, true);
  assert.equal(J(d.insertTextInHeaderFooter(0, false, 0, 0, 0, '꼬리')).ok, true);
  const list = (x) => J(x.getHeaderFooterList(0, true, 0)).items;
  const e = new HwpDocument(d.exportHwp());
  assert.equal(list(e).length, 2);
  assert.equal(J(e.deleteHeaderFooter(0, true, 0)).ok, true);
  assert.equal(list(e).filter((x) => x.isHeader).length, 0);
  assert.equal(J(e.createHeaderFooter(0, true, 0)).ok, true);
  assert.equal(list(e).filter((x) => x.isHeader).length, 1);
  const x = new HwpDocument(e.exportHwpx());
  assert.equal(list(x).length, 2);
});

test('각주: 넣고 내용을 적으면 저장 뒤에도 각주가 있다', () => {
  const d = openHwp();
  const r = J(d.insertFootnote(0, 0, 1));
  assert.equal(r.ok, true);
  assert.equal(J(d.insertTextInFootnote(0, r.paraIdx, r.controlIdx, 0, 0, '각주 글')).ok, true);
  const e = new HwpDocument(d.exportHwp());
  const fns = J(e.getControls()).filter((c) => /fn/.test(String(c.ctrlId)));
  assert.ok(fns.length >= 1);
});

test('메모: 넣기, 고치기, 지우기, 저장 뒤 유지', () => {
  const d = openHwp();
  const len = d.getParagraphLength(0, 0);
  const m = J(d.insertMemo(0, 0, 0, Math.min(2, len), JSON.stringify({ author: '시험', text: '첫 메모' })));
  assert.equal(m.ok, true);
  let list = J(d.getMemoList());
  assert.equal(list.length, 1);
  assert.equal(J(d.setMemoText(list[0].id, '고친 메모')).ok, true);
  const e = new HwpDocument(d.exportHwp());
  list = J(e.getMemoList());
  assert.equal(list.length, 1);
  assert.equal(list[0].text, '고친 메모');
  assert.equal(J(e.removeMemo(list[0].id)).ok, true);
  assert.equal(J(e.getMemoList()).length, 0);
});

test('표 칸에 그림을 넣고 HWP, HWPX 로 저장해 다시 열 수 있다', () => {
  for (const src of [openHwp(), new HwpDocument(hwpx.slice())]) {
    const c = tbl(src);
    const path = JSON.stringify([{ controlIndex: c.controlIndex, cellIndex: 0, cellParaIndex: 0 }]);
    assert.equal(J(src.insertPictureInCell(0, c.para, 0, path, PNG, 3000, 3000, 1, 1, 'png', 'x')).ok, true);
    const back = src.getSourceFormat() === 'hwp' ? src.exportHwp() : src.exportHwpx();
    const e = new HwpDocument(back);
    assert.equal(e.getSourceFormat(), src.getSourceFormat());
    assert.ok(e.pageCount() >= 1);
  }
});

test('문서 안 복사/붙이기: 서식이 함께 붙는다', () => {
  const d = openHwp();
  d.insertText(0, 0, 0, '가나');
  d.applyCharFormat(0, 0, 0, 2, JSON.stringify({ bold: true }));
  assert.equal(J(d.copySelection(0, 0, 0, 0, 2)).ok, true);
  assert.equal(d.hasInternalClipboard(), true);
  const len = d.getParagraphLength(0, 0);
  assert.equal(J(d.pasteInternal(0, 0, len)).ok, true);
  assert.equal(d.getParagraphLength(0, 0), len + 2);
  assert.equal(J(d.getCharPropertiesAt(0, 0, len)).bold, true);
});

test('용지 가로: 쪽 그림의 폭과 높이가 바뀐다', () => {
  const d = new HwpDocument(hwpx.slice());
  const size = () => /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(d.renderPageSvg(0)).slice(1).map(Number);
  const [w1, h1] = size();
  d.setPageDef(0, JSON.stringify({ ...J(d.getPageDef(0)), landscape: true }));
  const [w2, h2] = size();
  assert.ok(h1 > w1);
  assert.ok(w2 > h2);
});

test('리본: 입력 탭에 각주, 메모, 머리말/꼬리말이 있고 고른 문단이 없으면 꺼진다', () => {
  const proxy = (base) => new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => {}) });
  const H = proxy({ state: () => ({ sel: false }), memoList: () => [], hasHf: () => false, canUndo: () => false, canRedo: () => false, findOpen: () => false, view: () => 'page', page: () => 0, pages: () => 1 });
  const spec = buildHwpRibbon(H);
  const items = spec.flatMap((g) => g.items);
  const find = (l) => items.find((i) => i.label === l);
  assert.ok(find('각주') && find('메모') && find('머리말') && find('꼬리말') && find('메모 목록'));
  assert.equal(find('각주').disabled(), true);
  assert.equal(find('메모 목록').disabled(), true);
  const hf = find('머리말').items();
  assert.deepEqual(hf.map((x) => x.label), ['넣기: 모든 쪽', '넣기: 홀수 쪽', '넣기: 짝수 쪽', '모두 지우기']);
  assert.equal(hf[3].disabled(), true);
});

test('홀수 쪽과 짝수 쪽 머리말을 따로 넣으면 해당 쪽에만 나오고 HWP 저장 뒤에도 남는다', () => {
  const d = new HwpDocument(hwpx);
  d.insertPageBreak(0, 0, 5);
  assert.ok(d.pageCount() >= 2);
  assert.equal(J(d.createHeaderFooter(0, true, 2)).ok, true);
  d.insertTextInHeaderFooter(0, true, 2, 0, 0, 'ODDHDR');
  assert.equal(J(d.createHeaderFooter(0, true, 1)).ok, true);
  d.insertTextInHeaderFooter(0, true, 1, 0, 0, 'EVENHDR');
  const txt = (p) => [...d.renderPageSvg(p).matchAll(/>([^<]+)</g)].map((m) => m[1].trim()).join('');
  assert.ok(txt(0).includes('ODDHDR') && !txt(0).includes('EVENHDR'));
  assert.ok(txt(1).includes('EVENHDR') && !txt(1).includes('ODDHDR'));
  const e = new HwpDocument(d.exportHwp());
  assert.deepEqual(J(e.getHeaderFooterList(0, true, 0)).items.map((x) => x.applyTo).sort(), [1, 2]);
});

test('일반 문서에 배포용 변환을 불러도 바뀌지 않는다(converted:false)', () => {
  const d = new HwpDocument(hwpx);
  assert.equal(J(d.convertToEditable()).converted, false);
});
