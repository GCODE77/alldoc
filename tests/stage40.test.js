// 40단계: 한글 HWP, HWPX 골라 저장, PDF 똑바른 글 여러 줄, 워드 쪽 나누기(다음 문단과 함께, 쪽 나눔, 거듭 밀기 없음)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import JSZip from 'jszip';
import * as rhwp from '@rhwp/core';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { writeHwp, fingerprint, HWP_MIME } from '../src/hwp/hwpsave.js';
import { exportKinds, exportGroups } from '../src/export/group.js';
import { applyEdits } from '../src/pdf/save.js';
import { editableRuns, replaceItem, REPLACE_LINE_HEIGHT, dirs } from '../src/pdf/edit34.js';
import { planPages } from '../src/docx/paginate.js';
import { parseStyles } from '../src/docx/styles.js';
import { parseXml } from '../src/mindmap/xmlmini.js';

globalThis.measureTextWidth = (f, s) => s.length * 7;
await rhwp.default({ module_or_path: fs.readFileSync('node_modules/@rhwp/core/rhwp_bg.wasm') });
const J = JSON.parse;
const src = { hwpx: new Uint8Array(fs.readFileSync('samples/hwpx/synth_table.hwpx')), hwp: new Uint8Array(fs.readFileSync('samples/hwp/synth_table.hwp')) };
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

for (const from of ['hwpx', 'hwp']) for (const to of ['hwpx', 'hwp']) {
  test(`한글 ${from} 를 고쳐 ${to} 로 저장: 글, 서식, 머리말, 각주, 메모, 표, 그림이 남는다`, async () => {
    const d = new rhwp.HwpDocument(src[from].slice());
    d.insertText(0, 0, 0, '가나😀');
    d.applyCharFormat(0, 0, 0, 2, JSON.stringify({ bold: true }));
    d.createHeaderFooter(0, true, 0);
    d.insertTextInHeaderFooter(0, true, 0, 0, 0, '머리글자');
    d.insertMemo(0, 0, 0, 2, JSON.stringify({ author: '시험', text: '메모글' }));
    const fn = J(d.insertFootnote(0, 0, 1));
    d.insertTextInFootnote(0, fn.paraIdx, fn.controlIdx, 0, 0, '각주글');
    const tb = J(d.getControls()).find((c) => String(c.ctrlId).trim() === 'tbl');
    assert.equal(J(d.insertPictureInCell(0, tb.para, 0, JSON.stringify([{ controlIndex: tb.controlIndex, cellIndex: 0, cellParaIndex: 0 }]), PNG, 3000, 3000, 1, 1, 'png', 'x')).ok, true);
    const before = fingerprint(d);
    const cells = (x) => { const c = J(x.getControls()).find((k) => String(k.ctrlId).trim() === 'tbl'); const n = J(x.getTableDimensions(0, c.para, c.controlIndex)).cellCount; return Array.from({ length: n }, (_, i) => { const l = x.getCellParagraphLength(0, c.para, c.controlIndex, i, 0); return l > 0 ? x.getTextInCell(0, c.para, c.controlIndex, i, 0, 0, l) : ''; }); };
    const r = await writeHwp(rhwp, d, to, src[from]);
    assert.equal(r.losses, 0);
    assert.equal(r.mime, HWP_MIME[to]);
    assert.equal(d.getSourceFormat(), from, '열린 문서는 원래 형식 그대로');
    assert.equal(fingerprint(d), before, '열린 문서는 바뀌지 않는다');
    const e = new rhwp.HwpDocument(r.bytes.slice());
    assert.equal(e.getSourceFormat(), to);
    assert.equal(fingerprint(e), before);
    assert.deepEqual(cells(e), cells(d));
    assert.equal(J(e.getCharPropertiesAt(0, 0, 0)).bold, true);
    assert.equal(J(e.getMemoList())[0].text, '메모글');
    assert.match([...e.renderPageSvg(0).matchAll(/>([^<]+)</g)].map((m) => m[1].trim()).join(''), /머리글자/);
    if (to === 'hwpx') {
      const names = Object.keys((await JSZip.loadAsync(r.bytes)).files);
      assert.equal(names[0], 'mimetype');
      const had = from === 'hwpx' ? Object.keys((await JSZip.loadAsync(src.hwpx)).files) : [];
      assert.deepEqual(names.filter((n) => /rhwp/.test(n) && !had.includes(n)), [], '엔진 표식은 원본에 있던 것만 남는다');
    } else assert.deepEqual([...r.bytes.slice(0, 4)], [0xd0, 0xcf, 0x11, 0xe0]);
  });
}

test('한글 저장: 다시 읽은 내용이 다르거나 형식이 틀리면 저장하지 않는다', async () => {
  const d = new rhwp.HwpDocument(src.hwpx.slice());
  const other = src.hwp;
  const fake = { HwpDocument: function () { const x = new rhwp.HwpDocument(other.slice()); x.insertText(0, 0, 0, '다름'); return x; } };
  await assert.rejects(writeHwp(fake, d, 'hwp', src.hwpx), /저장하지 않았습니다/);
  await assert.rejects(writeHwp(rhwp, d, 'docx', src.hwpx));
});

test('내보내기: 한글 문서에는 HWPX, HWP 저장이 둘 다 있고 보기 전용이면 꺼진다', () => {
  for (const type of ['hwp', 'hwpx']) {
    assert.deepEqual(exportKinds(type), ['hwpx', 'hwp', 'print']);
    const items = (viewer) => exportGroups({ type, viewer }, {})[0].items;
    assert.deepEqual(items({ exportAs() {} }).map((x) => x.disabled()), [false, false, false]);
    assert.deepEqual(items({}).map((x) => x.disabled()), [true, true, false]);
  }
});

const fontBytes = new Uint8Array(fs.readFileSync('src/assets/fonts/NanumGothic-Regular.ttf'));
const textItems = async (b) => (await (await (await pdfjs.getDocument({ data: b.slice(), verbosity: 0 }).promise).getPage(1)).getTextContent()).items;
for (const rot of [0, 90, 180, 270]) {
  test(`PDF ${rot}도 글: 여러 줄로 고치면 글자 아래 방향으로 줄 간격만큼 내려 쓴다`, async () => {
    const doc = await PDFDocument.create();
    doc.addPage([600, 800]).drawText('Old words', { x: 300, y: 400, size: 14, font: await doc.embedFont(StandardFonts.Helvetica), rotate: degrees(rot) });
    const bytes = await doc.save();
    const run = editableRuns(await textItems(bytes), { sideways: true, any: true, mirror: true }).find((r) => r.str === 'Old words');
    assert.ok(run);
    const its = await textItems(await applyEdits(bytes, [replaceItem(0, run, 'Line A\nLine B')], { fontBytes }));
    const a = its.find((x) => x.str === 'Line A'), b = its.find((x) => x.str === 'Line B');
    assert.ok(a && b && !its.some((x) => x.str === 'Old words'));
    const { dn } = dirs(rot);
    const k = 14 * REPLACE_LINE_HEIGHT;
    assert.ok(Math.abs(b.transform[4] - a.transform[4] - k * dn[0]) < 0.05 && Math.abs(b.transform[5] - a.transform[5] - k * dn[1]) < 0.05, JSON.stringify([a.transform, b.transform]));
  });
}

const opt = { H: 1000, T: 100, B: 100, gap: 20 }; // 글 영역 [100, 900], 쪽 간격 1020
test('워드 쪽 나누기: 다음 문단과 함께인 제목은 본문과 같이 다음 쪽으로 간다', () => {
  const head = { top: 850, bottom: 880, keep: true }, text = { top: 880, bottom: 960 };
  assert.deepEqual(planPages([{ top: 100, bottom: 850 }, head, text], opt).push, [0, 270, 0]);
  assert.deepEqual(planPages([{ top: 100, bottom: 850 }, { ...head, keep: false }, text], opt).push, [0, 0, 240]);
  // 묶음이 한 쪽보다 길면 묶지 않는다
  assert.deepEqual(planPages([{ top: 100, bottom: 200, keep: true }, { top: 200, bottom: 1500 }], opt).push, [0, 0]);
});
test('워드 쪽 나누기: 쪽 나눔 뒤 블록은 새 쪽 맨 위, 이미 새 쪽이면 다시 밀지 않는다', () => {
  assert.deepEqual(planPages([{ top: 100, bottom: 130 }, { top: 130, bottom: 160, brk: true }], opt).push, [0, 990]);
  assert.deepEqual(planPages([{ top: 100, bottom: 130 }, { top: 1120, bottom: 1150, brk: true }], opt).push, [0, 0]);
  assert.deepEqual(planPages([{ top: 100, bottom: 130, brk: true }], opt).push, [0]);
});
test('워드 스타일: keepNext 는 문단 값이 먼저, 없으면 스타일 사슬', () => {
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const m = parseStyles(`<w:styles ${ns}><w:style w:type="paragraph" w:default="1" w:styleId="N"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="A"><w:name w:val="a"/><w:pPr><w:keepNext/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="B"><w:name w:val="b"/><w:basedOn w:val="A"/></w:style></w:styles>`);
  const ppr = (x) => parseXml(`<w:pPr ${ns}>${x}</w:pPr>`).root;
  assert.equal(m.pageFlag('keepNext', null, 'B'), true);
  assert.equal(m.pageFlag('keepNext', ppr('<w:keepNext w:val="0"/>'), 'B'), false);
  assert.equal(m.pageFlag('keepNext', ppr('<w:keepNext/>'), ''), true);
  assert.equal(m.pageFlag('pageBreakBefore', null, 'B'), false);
});
