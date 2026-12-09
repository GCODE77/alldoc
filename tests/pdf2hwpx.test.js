import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { convertPdfToHwpx, buildHwpx, cleanText, escapeXml, sectionText, convertedName, charsOf, NO_TEXT_MESSAGE } from '../src/pdf/pdf2hwpx.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (n) => new Uint8Array(readFileSync(path.join(root, 'samples/pdf', n)));
const open = (n) => pdfjs.getDocument({ data: load(n), verbosity: 0, useSystemFonts: false }).promise;
const pdfChars = async (pdf) => {
  let s = '';
  for (let i = 1; i <= pdf.numPages; i++) s += (await (await pdf.getPage(i)).getTextContent()).items.map((x) => x.str).join('');
  return cleanText(s).replace(/\s/g, '');
};

for (const n of ['ko_text.pdf', 'en_text.pdf', 'pages25.pdf']) {
  test('변환 ' + n + ': 글자 누락 0, zip 구조, 다시 읽기', async () => {
    const pdf = await open(n);
    const r = await convertPdfToHwpx(pdf, n);
    assert.equal(r.name, n.replace('.pdf', '') + '_converted.hwpx');
    const want = await pdfChars(pdf);
    assert.ok(want.length > 0);
    const zip = await JSZip.loadAsync(r.bytes);
    const names = Object.keys(zip.files);
    assert.equal(names[0], 'mimetype');
    assert.equal(await zip.file('mimetype').async('string'), 'application/hwp+zip');
    // mimetype 은 압축하지 않음(zip 로컬 헤더의 압축 방식 0)
    const dv = new DataView(r.bytes.buffer, r.bytes.byteOffset);
    assert.equal(dv.getUint32(0, true), 0x04034b50);
    assert.equal(dv.getUint16(8, true), 0);
    for (const f of ['version.xml', 'META-INF/container.xml', 'META-INF/manifest.xml', 'Contents/content.hpf', 'Contents/header.xml', 'Contents/section0.xml', 'settings.xml', 'Preview/PrvText.txt']) assert.ok(zip.file(f), f);
    const header = await zip.file('Contents/header.xml').async('string');
    assert.match(header, /함초롬바탕/);
    assert.match(header, /맑은 고딕/);
    const sec = await zip.file('Contents/section0.xml').async('string');
    const got = sectionText(sec).join('').replace(/\s/g, '');
    assert.equal(got, want, '글자 누락/추가 없음');
    assert.equal(got, charsOf(r.paragraphs));
    // 쪽 나눔: 쪽 수 - 1 개
    assert.equal((sec.match(/pageBreak="1"/g) || []).length, pdf.numPages - 1);
    // 문단 id 중복 없음, 태그 짝(여닫음 수)
    const ids = [...sec.matchAll(/<hp:p id="(\d+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal((sec.match(/<hp:p /g) || []).length, (sec.match(/<\/hp:p>/g) || []).length);
    for (const f of ['Contents/header.xml', 'Contents/section0.xml', 'Contents/content.hpf']) {
      const x = await zip.file(f).async('string');
      assert.ok(x.startsWith('<?xml'));
      assert.doesNotMatch(x, /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
    }
  });
}

test('ko_text 변환 결과에 한글이 그대로 있다', async () => {
  const r = await convertPdfToHwpx(await open('ko_text.pdf'), 'ko_text.pdf');
  assert.match(r.paragraphs.map((p) => p.text).join(''), /[가-힣]/);
});

test('글자 없는 그림 PDF 는 안내 문구와 함께 거절', async () => {
  await assert.rejects(convertPdfToHwpx(await open('image_only.pdf'), 'image_only.pdf'), (e) => e.userMessage === NO_TEXT_MESSAGE && e.noText === true);
  assert.match(NO_TEXT_MESSAGE, /OCR/);
});

test('XML 이스케이프와 제어문자 제거', async () => {
  assert.equal(cleanText('a\u0000b\u0007c\td\ud800e'), 'abc de');
  assert.equal(escapeXml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  const bytes = await buildHwpx([{ text: '가나 <b> & "q" \u0001끝', pageBreak: false }, { text: '둘째', pageBreak: true }], { title: 'T&T' });
  const zip = await JSZip.loadAsync(bytes);
  const sec = await zip.file('Contents/section0.xml').async('string');
  assert.deepEqual(sectionText(sec), ['가나 <b> & "q" 끝', '둘째']);
  assert.doesNotMatch(sec, /<b>/);
  assert.match(await zip.file('Contents/content.hpf').async('string'), /T&amp;T/);
});

test('빈 문단 목록도 올바른 HWPX, 이름 규칙', async () => {
  const zip = await JSZip.loadAsync(await buildHwpx([]));
  assert.equal((await zip.file('Contents/section0.xml').async('string')).match(/<hp:p /g).length, 1);
  assert.equal(convertedName('보고서.PDF'), '보고서_converted.hwpx');
});
