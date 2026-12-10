// 27단계 한글(.hwpx) 편집 리본 시험: 리본이 쓰는 rhwp 명령이 실제로 동작하는지 합성 HWPX 로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import init, { HwpDocument } from '@rhwp/core';
import { buildHwpRibbon, pageDefWith, matchPaper, PAPERS, MARGINS } from '../src/hwp/hwpribbon.js';
import { stripRhwpExtras } from '../src/hwp/hwpzip.js';
import { resolveRibbon, validItem } from '../src/ribbon/ribboncore.js';

globalThis.measureTextWidth = (f, t) => t.length * 7;
await init({ module_or_path: fs.readFileSync('node_modules/@rhwp/core/rhwp_bg.wasm') });
const orig = new Uint8Array(fs.readFileSync('samples/hwpx/synth_table.hwpx'));
const open = () => new HwpDocument(orig.slice());
const J = (s) => JSON.parse(s);
const tbls = (d) => J(d.getControls()).filter((c) => String(c.ctrlId).trim() === 'tbl');
const dims = (d, c) => J(d.getTableDimensions(0, c.para, c.controlIndex));
const proxy = (base) => new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => {}) });

test('글자 서식: 글꼴, 크기, 색, 밑줄, 굵게가 문단에 적용되고 저장 뒤에도 남는다', () => {
  const d = open();
  const len = d.getParagraphLength(0, 0);
  assert.ok(len > 0);
  assert.equal(J(d.applyCharFormat(0, 0, 0, len, JSON.stringify({ fontName: '맑은 고딕', fontSize: 1600, textColor: '#ff0000', underline: true, bold: true }))).ok, true);
  const p = J(d.getCharPropertiesAt(0, 0, 0));
  assert.equal(p.fontFamily, '맑은 고딕');
  assert.equal(p.fontSize, 1600);
  assert.equal(p.textColor, '#ff0000');
  assert.equal(p.underline, true);
  assert.equal(p.bold, true);
  const d2 = new HwpDocument(d.exportHwpx());
  const q = J(d2.getCharPropertiesAt(0, 0, 0));
  assert.equal(q.fontSize, 1600);
  assert.equal(q.textColor, '#ff0000');
});

test('문단 서식: 정렬, 줄 간격, 왼쪽 여백, 첫 줄 들여쓰기(본문과 표 칸)', () => {
  const d = open();
  assert.equal(J(d.applyParaFormat(0, 0, JSON.stringify({ alignment: 'center', lineSpacing: 200, marginLeft: 2000, indent: 1000 }))).ok, true);
  const p = J(d.getParaPropertiesAt(0, 0));
  assert.equal(p.alignment, 'center');
  assert.equal(p.lineSpacing, 200);
  assert.equal(p.marginLeftRaw, 2000);
  assert.equal(p.indentRaw, 1000);
  const [c] = tbls(d);
  assert.equal(J(d.applyParaFormatInCell(0, c.para, c.controlIndex, 0, 0, JSON.stringify({ alignment: 'right' }))).ok, true);
  assert.equal(J(d.getCellParaPropertiesAt(0, c.para, c.controlIndex, 0, 0)).alignment, 'right');
});

test('되돌리기: 스냅숏으로 서식, 표 편집을 되돌리고 다시 실행한다', () => {
  const d = open();
  const a = d.saveSnapshot();
  d.applyCharFormat(0, 0, 0, 2, JSON.stringify({ bold: true }));
  const [c] = tbls(d);
  d.insertTableRow(0, c.para, c.controlIndex, 0, true);
  assert.equal(dims(d, c).rowCount, 3);
  const redoId = d.saveSnapshot();
  d.restoreSnapshot(a);
  d.discardSnapshot(a);
  assert.equal(J(d.getCharPropertiesAt(0, 0, 0)).bold, false);
  assert.equal(dims(d, tbls(d)[0]).rowCount, 2);
  d.restoreSnapshot(redoId);
  assert.equal(J(d.getCharPropertiesAt(0, 0, 0)).bold, true);
  assert.equal(dims(d, tbls(d)[0]).rowCount, 3);
});

test('찾기와 바꾸기: 본문과 표 칸을 모두 찾고 모두 바꾼다', () => {
  const d = open();
  const all = J(d.searchAllText('a', false, true));
  assert.ok(all.some((m) => m.cellContext) && all.some((m) => !m.cellContext));
  const n = all.length;
  const r = J(d.replaceAll('a', 'Z', false));
  assert.equal(r.count, n);
  assert.equal(J(d.searchAllText('a', false, true)).length, 0);
  assert.equal(J(d.searchAllText('Z', true, true)).length, n);
});

test('표: 행, 열 넣기와 지우기, 칸 합치기와 나누기, 새 표', () => {
  const d = open();
  const [c] = tbls(d);
  const a = [0, c.para, c.controlIndex];
  assert.equal(J(d.insertTableRow(...a, 0, false)).rowCount, 3);
  assert.equal(J(d.insertTableColumn(...a, 2, true)).colCount, 4);
  assert.equal(J(d.mergeTableCells(...a, 0, 0, 0, 1)).ok, true);
  assert.equal(J(d.getCellInfo(0, c.para, c.controlIndex, 0)).colSpan, 2);
  assert.equal(J(d.splitTableCell(...a, 0, 0)).ok, true);
  assert.equal(J(d.deleteTableRow(...a, 0)).rowCount, 2);
  assert.equal(J(d.deleteTableColumn(...a, 3)).colCount, 3);
  const before = tbls(d).length;
  assert.equal(J(d.createTable(0, 0, d.getParagraphLength(0, 0), 3, 2)).ok, true);
  assert.equal(tbls(d).length, before + 1);
});

test('쪽: 쪽 나누기, 쪽 번호, 용지와 방향, 여백', () => {
  const d = open();
  const pages = d.pageCount();
  assert.equal(J(d.insertPageBreak(0, 0, d.getParagraphLength(0, 0))).ok, true);
  assert.equal(d.pageCount(), pages + 1);
  assert.equal(J(d.setPageNumberPosition(0, 5, 0, true)).ok, true);
  const base = J(d.getPageDef(0));
  assert.equal(matchPaper(base), 'A4');
  const size = () => /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(d.renderPageSvg(0)).slice(1).map(Number);
  assert.ok(size()[0] < size()[1]);
  assert.equal(J(d.setPageDef(0, JSON.stringify(pageDefWith(base, { landscape: true })))).ok, true);
  assert.ok(size()[0] > size()[1]);
  assert.equal(J(d.setPageDef(0, JSON.stringify(pageDefWith(J(d.getPageDef(0)), { paper: 'B5', margin: 'narrow', landscape: false })))).ok, true);
  const q = J(d.getPageDef(0));
  assert.equal(matchPaper(q), 'B5');
  assert.equal(q.marginLeft, MARGINS.narrow.l);
  assert.equal(PAPERS.A4.w, 59528);
});

test('그림 넣기와 문단 나누기, 합치기', () => {
  const d = open();
  const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  assert.equal(J(d.insertPicture(0, 0, 0, '[]', png, 3000, 3000, 1, 1, 'png', 'x')).ok, true);
  const n = d.getParagraphCount(0);
  assert.equal(J(d.splitParagraph(0, 0, 3)).ok, true);
  assert.equal(d.getParagraphCount(0), n + 1);
  assert.equal(J(d.mergeParagraph(0, 1)).ok, true);
  assert.equal(d.getParagraphCount(0), n);
});

test('저장: 고친 문서를 내보내 다시 읽으면 구역과 쪽 수가 같다', async () => {
  const d = open();
  d.applyCharFormat(0, 0, 0, 2, JSON.stringify({ italic: true }));
  const out = await stripRhwpExtras(d.exportHwpx(), orig);
  const chk = new HwpDocument(out);
  assert.equal(chk.getSectionCount(), d.getSectionCount());
  assert.equal(chk.pageCount(), d.pageCount());
  assert.equal(J(chk.getCharPropertiesAt(0, 0, 0)).italic, true);
  assert.equal(J(d.exportHwpVerify()).recovered, true);
});

test('리본 계약: 모든 항목이 유효하고 탭 순서가 맞다', () => {
  const state = { sel: true, body: true, cell: true, canDelRow: true, canDelCol: true, merged: true };
  const H = proxy({ state: () => state, canUndo: () => true, canRedo: () => false, findOpen: () => false, view: () => 'page', page: () => 0, pages: () => 2 });
  const spec = buildHwpRibbon(H);
  for (const g of spec) for (const it of g.items) assert.ok(validItem(it), g.tab + '/' + g.group + '/' + it.label);
  const r = resolveRibbon({ ribbon: () => spec });
  assert.deepEqual(r.tabs.map((x) => x.label), ['편집', '서식', '입력', '표', '쪽', '보기']);
  for (const g of spec) for (const it of g.items) if (it.kind === 'menu') for (const m of typeof it.items === 'function' ? it.items() : it.items) if (!m.sep) assert.equal(typeof m.run, 'function', it.label + '/' + m.label);
  // 표 칸이 아니면 표 탭은 숨는다
  const noCell = resolveRibbon({ ribbon: () => buildHwpRibbon(proxy({ state: () => ({ sel: true, body: true }), view: () => 'page', page: () => 0, pages: () => 1 })) });
  assert.ok(!noCell.tabs.some((x) => x.label === '표'));
});
