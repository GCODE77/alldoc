// 4단계: 샘플 5종 열기, 글자 수정 저장 재열기 대조, 슬라이드 수와 이미지 수 보존, 불량 입력.
// 기대값은 samples/make_pptx_samples.mjs 가 생성 입력에서 기록한 expected.json. 저장 결과 해석은 tests/lib/verify_pptx.js(앱 모델과 다른 방법).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { openPptx, setParagraph, savePptx, replaceParagraph, extractParagraphs } from '../src/pptx/pptxmodel.js';
import { readPptx, compareTexts } from './lib/verify_pptx.js';

const DIR = path.resolve('samples/pptx');
const EXP = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const FILES = Object.keys(EXP);
const bytesOf = (f) => new Uint8Array(fs.readFileSync(path.join(DIR, f)));

test('샘플은 5개', () => assert.equal(FILES.length, 5));

for (const f of FILES) {
  test('열기: ' + f + ' 슬라이드 수, 이미지 수, 문단 텍스트가 기대와 일치', async () => {
    const m = await openPptx(bytesOf(f));
    assert.equal(m.slides.length, EXP[f].slides);
    assert.equal(m.media, EXP[f].media);
    assert.deepEqual(compareTexts(m.slides.map((s) => s.paras), EXP[f].texts), []);
    // 독립 해석기와도 일치
    const r = await readPptx(bytesOf(f));
    assert.deepEqual(compareTexts(r.texts, EXP[f].texts), []);
    assert.equal(r.slides, EXP[f].slides);
    assert.equal(r.media, EXP[f].media);
  });
  test('수정 저장 재열기: ' + f + ' 수정 텍스트 일치, 슬라이드 수와 이미지 수 보존', async () => {
    const m = await openPptx(bytesOf(f));
    for (const e of EXP[f].edits) setParagraph(m, e.slide, e.para, e.text);
    const saved = await savePptx(m);
    const r = await readPptx(saved);
    assert.deepEqual(compareTexts(r.texts, EXP[f].after), []);
    assert.equal(r.slides, EXP[f].slides);
    assert.equal(r.media, EXP[f].media);
    // 다시 앱 모델로 열어도 같다
    const m2 = await openPptx(saved);
    assert.deepEqual(compareTexts(m2.slides.map((s) => s.paras), EXP[f].after), []);
    // 수정하지 않은 파일 항목은 내용이 그대로여야 한다(이미지 바이트 포함)
    const zo = await JSZip.loadAsync(bytesOf(f));
    const zn = await JSZip.loadAsync(saved);
    const edited = new Set(EXP[f].edits.map((e) => m.slides[e.slide].path));
    for (const n of Object.keys(zo.files)) {
      if (zo.files[n].dir || edited.has(n)) continue;
      const a = await zo.file(n).async('uint8array');
      const b = await zn.file(n).async('uint8array');
      assert.ok(Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0, n + ' 내용이 바뀜');
    }
  });
}

test('수정 안 한 슬라이드의 XML 은 글자 그대로 같다', async () => {
  const f = 'slides12.pptx';
  const m = await openPptx(bytesOf(f));
  const before = m.slides[5].xml;
  setParagraph(m, 0, 0, 'x');
  assert.equal(m.slides[5].xml, before);
});

test('특수문자 &, <, > 와 한글, 여러 줄 입력은 안전하게 저장', async () => {
  const m = await openPptx(bytesOf('text_only.pptx'));
  setParagraph(m, 0, 0, 'A & B <c> "d" 한글\n둘째줄');
  const saved = await savePptx(m);
  const r = await readPptx(saved);
  assert.equal(r.texts[0][0], 'A & B <c> "d" 한글 둘째줄');
  const z = await JSZip.loadAsync(saved);
  const xml = await z.file('ppt/slides/slide1.xml').async('string');
  assert.ok(xml.includes('A &amp; B &lt;c&gt;'));
});

test('여러 조각(run)으로 나뉜 문단은 첫 조각 서식을 유지하고 나머지를 지운다', () => {
  const xml = '<p:txBody><a:p><a:r><a:rPr b="1"/><a:t>Hello </a:t></a:r><a:r><a:rPr i="1"/><a:t>World</a:t></a:r></a:p><a:p><a:endParaRPr/></a:p><a:p><a:r><a:t>Next</a:t></a:r></a:p></p:txBody>';
  assert.deepEqual(extractParagraphs(xml), ['Hello World', 'Next']);
  const out = replaceParagraph(xml, 0, 'Hi');
  assert.deepEqual(extractParagraphs(out), ['Hi', 'Next']);
  assert.ok(out.includes('<a:rPr b="1"/><a:t>Hi</a:t>'));
  assert.ok(!out.includes('World'));
  assert.deepEqual(extractParagraphs(replaceParagraph(xml, 1, 'Zed')), ['Hello World', 'Zed']);
});

test('빈 문자열로 바꾸면 문단 글자가 비고 목록에서 빠진다', () => {
  const xml = '<a:p><a:r><a:t>One</a:t></a:r></a:p><a:p><a:r><a:t>Two</a:t></a:r></a:p>';
  assert.deepEqual(extractParagraphs(replaceParagraph(xml, 0, '')), ['Two']);
});

test('문단 번호가 범위 밖이면 예외', () => {
  assert.throws(() => replaceParagraph('<a:p><a:r><a:t>x</a:t></a:r></a:p>', 3, 'y'));
});

// 불량 입력 (규칙 5.4)
test('불량 입력: 틀린 기대값을 넣으면 대조가 불일치를 잡는다', async () => {
  const m = await openPptx(bytesOf('text_only.pptx'));
  setParagraph(m, 0, 1, 'Q4 report & outlook <final>');
  const r = await readPptx(await savePptx(m));
  const wrong = JSON.parse(JSON.stringify(EXP['text_only.pptx'].texts));
  wrong[0][1] = 'Q4 report and outlook';
  assert.equal(compareTexts(r.texts, wrong).length, 1);
});
test('불량 입력: 잘린 zip, 난수, 구조 없는 zip 은 사용자용 오류로 거절', async () => {
  const good = bytesOf('text_only.pptx');
  const z = new JSZip();
  z.file('hello.txt', 'x');
  const noStruct = await z.generateAsync({ type: 'uint8array' });
  const z2 = new JSZip();
  z2.file('ppt/presentation.xml', '<p:presentation xmlns:p="x"><p:sldIdLst/></p:presentation>');
  z2.file('ppt/_rels/presentation.xml.rels', '<Relationships/>');
  const noSlides = await z2.generateAsync({ type: 'uint8array' });
  for (const bad of [good.slice(0, 300), new Uint8Array(500).fill(9), noStruct, noSlides]) {
    await assert.rejects(openPptx(bad), (e) => typeof e.userMessage === 'string' && e.userMessage.length > 0);
  }
});

test('슬라이드 가로세로 비율을 presentation.xml 에서 읽는다(16:9 와 4:3)', async () => {
  const PptxGenJS = (await import('pptxgenjs')).default;
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_4x3';
  p.addSlide().addText('x', { x: 1, y: 1, w: 2, h: 1 });
  const m43 = await openPptx(new Uint8Array(await p.write({ outputType: 'nodebuffer' })));
  assert.ok(Math.abs(m43.aspect - 4 / 3) < 0.01);
  const m169 = await openPptx(bytesOf('text_only.pptx'));
  assert.ok(Math.abs(m169.aspect - 16 / 9) < 0.01);
});
