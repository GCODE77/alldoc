import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { openEpub, loadChapter, setParagraph, saveEpub, readImage, scanChapter, replaceParagraph, resolveHref, cleanInput, decodeEntities, parseNav, parseNcx } from '../src/epub/epubmodel.js';
import { assertZipSafe, readZipParts } from '../src/common/zipgate.js';
import { validateFile, detectContentKind } from '../src/common/detect.js';
import { sample } from './helpers.js';

const EXPECT = JSON.parse(readFileSync(new URL('../samples/epub/expected.json', import.meta.url), 'utf8'));
const NAMES = ['nav3_ko.epub', 'ncx2_en.epub', 'image3.epub', 'hostile.epub'];
const load = (n) => sample('epub/' + n).bytes;

// 태그 균형과 엔티티 검사(고친 장이 XML 로 온전한지)
function wellFormed(x) {
  const st = [];
  const re = /<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/g;
  let m;
  while ((m = re.exec(x))) {
    if (!m[2] || m[4]) continue;
    if (m[1]) {
      if (st.pop() !== m[2]) return false;
    } else st.push(m[2]);
  }
  if (st.length) return false;
  const text = x.replace(/<[^>]*>/g, '');
  if (/&(?!(amp|lt|gt|quot|apos|nbsp|mdash|#\d+|#x[0-9a-fA-F]+);)/.test(text)) return false; // DTD 로 선언된 nbsp, mdash 외의 엔티티
  return !/[<>]/.test(text);
}
const tagsOf = (x) => (x.match(/<[^>]*>/g) || []).join('');
async function entries(bytes) {
  const z = await JSZip.loadAsync(bytes);
  const out = {};
  for (const n of Object.keys(z.files)) if (!z.files[n].dir) out[n] = Buffer.from(await z.file(n).async('uint8array')).toString('base64');
  return out;
}
const rawEntries = (bytes) => new Map(readZipParts(bytes).map((p) => [p.name, { method: p.method, data: Buffer.from(bytes.subarray(p.start, p.start + p.csize)).toString('base64') }]));
async function allParas(m) {
  const out = [];
  for (let i = 0; i < m.chapters.length; i++) out.push((await loadChapter(m, i)).paras.map((p) => p.text));
  return out;
}

for (const n of NAMES) {
  test('열기: 장 수, 목차 수, 목차 방식이 기대값과 같다: ' + n, async () => {
    const s = sample('epub/' + n);
    const v = validateFile({ name: s.name, size: s.size, bytes: s.bytes });
    assert.equal(v.ok, true, v.message);
    assert.equal(v.format, 'epub');
    await assertZipSafe(s.bytes);
    const m = await openEpub(s.bytes);
    const ex = EXPECT[n];
    assert.equal(m.version, ex.version);
    assert.equal(m.tocKind, ex.tocKind);
    assert.equal(m.chapters.length, ex.chapters);
    assert.equal(m.toc.length, ex.toc);
    assert.equal(m.chapters[0].title, ex.firstChapterTitle);
    // 목차 항목은 모두 실제 장을 가리킨다
    for (const e of m.toc) assert.ok(m.chapters[e.chapter], e.title);
    if (ex.firstParagraphs) assert.deepEqual((await loadChapter(m, 0)).paras.map((p) => p.text), ex.firstParagraphs);
  });
}

test('EPUB2 toc.ncx 만 있는 책: 공백이 든 파일 이름(%20)과 중첩 목차', async () => {
  const m = await openEpub(load('ncx2_en.epub'));
  assert.deepEqual(m.chapters.map((c) => c.path), ['Text/chapter 1.xhtml', 'Text/chapter 2.xhtml', 'Text/chapter 3.xhtml']);
  assert.deepEqual(m.toc.map((e) => [e.depth, e.chapter, e.frag]), [[0, 0, ''], [1, 0, 'stairs'], [0, 1, ''], [0, 2, '']]);
});
test('EPUB3 nav 책: 중첩 목차와 조각(#)', async () => {
  const m = await openEpub(load('nav3_ko.epub'));
  assert.deepEqual(m.toc.map((e) => [e.depth, e.chapter, e.frag]), [[0, 0, ''], [0, 1, ''], [1, 1, 'sec'], [0, 2, ''], [0, 3, '']]);
  assert.equal(m.chapters[0].path, 'OEBPS/text/ch1.xhtml');
});
test('경로 풀기와 입력 정리, 엔티티', () => {
  assert.deepEqual(resolveHref('OEBPS/text/ch1.xhtml', '../img/a%20b.png'), { path: 'OEBPS/img/a b.png', frag: '' });
  assert.deepEqual(resolveHref('a/b.xhtml', 'c.xhtml#x%20y'), { path: 'a/c.xhtml', frag: 'x y' });
  assert.equal(resolveHref('a/b.xhtml', 'http://x.invalid/a.png'), null);
  assert.equal(resolveHref('a/b.xhtml', '//x.invalid/a.png'), null);
  assert.equal(resolveHref('a/b.xhtml', '../../../etc/passwd').path, 'etc/passwd'); // 위로 벗어나도 zip 밖으로 나가지 않는다
  assert.equal(cleanInput('a\nb\tc\u0001d'), 'a b cd');
  assert.equal(decodeEntities('a&nbsp;b&amp;c&#x41;&#66;'), 'a\u00a0b&cAB');
  assert.equal(decodeEntities('&unknownentity;'), null);
});
test('nav 와 ncx 해석(구조가 없는 입력도 오류 없이)', () => {
  assert.deepEqual(parseNav('<html><body><p>x</p></body></html>'), []);
  assert.deepEqual(parseNcx('<ncx></ncx>'), []);
  const nav = parseNav('<nav epub:type="landmarks"><ol><li><a href="x.xhtml">L</a></li></ol></nav><nav epub:type="toc"><ol><li><a href="a.xhtml">A</a><ol><li><a href="b.xhtml#q">B</a></li></ol></li></ol></nav>');
  assert.deepEqual(nav, [{ title: 'A', href: 'a.xhtml', depth: 0 }, { title: 'B', href: 'b.xhtml#q', depth: 1 }]);
});

// ---- 열기 수정 저장 재열기 ----
for (const n of ['nav3_ko.epub', 'ncx2_en.epub', 'image3.epub']) {
  test('수정 후 저장 -> 다시 열기: 그 글만 바뀌고 나머지는 같다: ' + n, async () => {
    const orig = load(n);
    const m = await openEpub(orig);
    const before = await allParas(m);
    const ci = n === 'image3.epub' ? 1 : 0;
    const pi = 1;
    const marker = ' <수정&확인> "따옴표" ]]>';
    const newText = before[ci][pi] + marker;
    const origXml = (await loadChapter(m, ci)).xml;
    assert.equal(await setParagraph(m, ci, pi, newText), true);
    const saved = await saveEpub(m);

    const m2 = await openEpub(saved);
    const after = await allParas(m2);
    // 문단 목록: 고친 한 문단만 다르다
    for (let c = 0; c < before.length; c++) {
      for (let p = 0; p < before[c].length; p++) {
        if (c === ci && p === pi) assert.equal(after[c][p], newText);
        else assert.equal(after[c][p], before[c][p], 'c' + c + ' p' + p);
      }
      assert.equal(after[c].length, before[c].length);
    }
    assert.equal(m2.chapters.length, m.chapters.length);
    assert.equal(m2.toc.length, m.toc.length);

    // zip: 바뀐 장 외의 모든 항목은 압축 푼 내용이 같고, 압축된 바이트와 압축 방식도 같다
    const e1 = await entries(orig);
    const e2 = await entries(saved);
    assert.deepEqual(Object.keys(e2), Object.keys(e1));
    const changedPath = m.chapters[ci].path;
    const r1 = rawEntries(orig);
    const r2 = rawEntries(saved);
    for (const k of Object.keys(e1)) {
      if (k === changedPath) assert.notEqual(e2[k], e1[k]);
      else {
        assert.equal(e2[k], e1[k], k);
        assert.deepEqual(r2.get(k), r1.get(k), '압축 바이트 ' + k);
      }
    }
    // 고친 장: 태그는 그대로이고 XML 로 온전하다
    const newXml = Buffer.from(e2[changedPath], 'base64').toString('utf8');
    assert.equal(tagsOf(newXml), tagsOf(origXml));
    assert.ok(wellFormed(newXml), newXml);
    // mimetype: 맨 앞, 무압축, 내용 그대로, 확장 필드 없음
    const parts = readZipParts(saved);
    assert.equal(parts[0].name, 'mimetype');
    assert.equal(parts[0].method, 0);
    assert.equal(Buffer.from(saved.subarray(parts[0].start, parts[0].start + parts[0].csize)).toString(), 'application/epub+zip');
    assert.equal(new DataView(saved.buffer, saved.byteOffset).getUint16(28, true), 0);
    assert.equal(Buffer.from(saved.subarray(30, 38)).toString(), 'mimetype');
    // 저장한 파일이 다시 형식 검사와 zip 검사를 통과한다
    assert.equal(validateFile({ name: n, size: saved.length, bytes: saved }).ok, true);
    await assertZipSafe(saved);
  });
}

test('수정 없이 저장하면 모든 항목이 그대로이고 mimetype 이 맨 앞 무압축', async () => {
  for (const n of NAMES) {
    const orig = load(n);
    const saved = await saveEpub(await openEpub(orig));
    assert.deepEqual(await entries(saved), await entries(orig));
    const r1 = rawEntries(orig);
    const r2 = rawEntries(saved);
    for (const [k, v] of r1) assert.deepEqual(r2.get(k), v, k);
    const parts = readZipParts(saved);
    assert.equal(parts[0].name, 'mimetype');
    assert.equal(parts[0].method, 0);
  }
});

test('엔티티(&nbsp; &mdash;)와 태그(em, br)가 든 문단 수정: 태그 보존, XML 온전', async () => {
  const m = await openEpub(load('nav3_ko.epub'));
  const st = await loadChapter(m, 1);
  const i = st.paras.findIndex((p) => p.text.includes('덤으로'));
  assert.ok(i >= 0);
  const x0 = st.xml;
  await setParagraph(m, 1, i, st.paras[i].text.replace('또 오세요', '다시 오세요 & 감사 <3'));
  assert.equal(tagsOf(st.xml), tagsOf(x0));
  assert.ok(st.xml.includes('<em>덤으로</em>') && st.xml.includes('<br/>'));
  assert.ok(st.xml.includes('다시 오세요 &amp; 감사 &lt;3'));
  assert.ok(wellFormed(st.xml));
  // 서식(em) 안 글자 수정
  await setParagraph(m, 1, i, st.paras[i].text.replace('덤으로', '서비스로'));
  assert.ok(st.xml.includes('<em>서비스로</em>'));
  // nbsp, mdash 가 든 문단의 앞부분 수정(엔티티는 글자로 바뀌어도 XML 은 온전)
  const j = st.paras.findIndex((p) => p.text.includes('붐볐다'));
  await setParagraph(m, 1, j, '장터는 ' + st.paras[j].text.slice(3));
  assert.ok(wellFormed(st.xml));
  assert.ok(st.paras[j].text.startsWith('장터는 '));
  assert.ok(st.paras[j].text.includes('\u00a0\u2014'));
});
test('br 을 걸치는 삭제는 거절, 앞뒤를 나눠 고치는 것은 가능', async () => {
  const m = await openEpub(load('nav3_ko.epub'));
  const st = await loadChapter(m, 1);
  const i = st.paras.findIndex((p) => p.text.includes('덤으로'));
  await assert.rejects(setParagraph(m, 1, i, '완전히 다른 문장'), (e) => /줄바꿈/.test(e.userMessage));
  assert.equal(st.dirty, false);
  assert.equal(await setParagraph(m, 1, i, st.paras[i].text.replace('얹어 주었다', '얹어 줬다')), true);
});
test('삽입, 삭제, 앞뒤 공백, 한글/이모지(서로게이트)', () => {
  const x = '<html><body><h1>제목</h1><p>가나 <b>다라</b> 마바</p></body></html>';
  assert.deepEqual(scanChapter(x).map((p) => p.text), ['제목', '가나 다라 마바']);
  assert.equal(replaceParagraph(x, 1, '가나 다라 마바사'), x.replace('마바', '마바사'));
  assert.equal(replaceParagraph(x, 1, '가나 다 마바'), x.replace('다라', '다'));
  assert.equal(replaceParagraph(x, 1, '가나 다라 마바'), x);
  assert.equal(replaceParagraph(x, 1, '가나 다라😀 마바'), x.replace('다라', '다라😀'));
  assert.equal(replaceParagraph(x, 0, '새 제목'), x.replace('제목', '새 제목'));
  assert.ok(wellFormed(replaceParagraph(x, 1, 'a&b<c>d')));
  assert.equal(replaceParagraph(x, 0, '줄\n바꿈'), x.replace('제목', '줄 바꿈'));
});
test('모르는 엔티티, CDATA 문단은 잠금(수정 거절, 원문 보존)', async () => {
  const x = '<html><body><p>a &foo; b</p><p><![CDATA[c < d]]></p><p>정상</p></body></html>';
  const ps = scanChapter(x);
  assert.equal(ps.length, 3);
  assert.equal(ps[0].locked, true);
  assert.equal(ps[1].locked, true);
  assert.equal(ps[2].locked, false);
  assert.throws(() => replaceParagraph(x, 0, 'z'), (e) => !!e.userMessage);
  assert.equal(replaceParagraph(x, 2, '정상!'), x.replace('정상', '정상!'));
});
test('script, style, svg, head 안 글자는 문단이 아니다', () => {
  const x = '<html><head><title>T</title><style>p{}</style></head><body><script>var a="x";</script><p>본문</p><svg><text>s</text></svg></body></html>';
  assert.deepEqual(scanChapter(x).map((p) => p.text), ['본문']);
});

// ---- 구조 오류, 암호화, 인코딩 ----
async function makeEpub(files, { skipMimetype = false } = {}) {
  const z = new JSZip();
  if (!skipMimetype) z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  for (const [k, v] of Object.entries(files)) z.file(k, v);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
const CONT = '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
const OPF = '<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>T</dc:title></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>';

test('container.xml 이 없으면 한국어 안내와 함께 거절', async () => {
  const b = await makeEpub({ 'c.opf': OPF });
  await assert.rejects(openEpub(b), (e) => /epub 구조/.test(e.userMessage));
});
test('spine 이 비어 있으면 거절', async () => {
  const b = await makeEpub({ 'META-INF/container.xml': CONT, 'c.opf': OPF.replace('<itemref idref="a"/>', '') });
  await assert.rejects(openEpub(b), (e) => /장/.test(e.userMessage));
});
test('암호(DRM) 책은 거절, 글꼴 난독화만 있으면 허용', async () => {
  const files = { 'META-INF/container.xml': CONT, 'c.opf': OPF, 'a.xhtml': '<html><body><p>x</p></body></html>' };
  const drm = await makeEpub({ ...files, 'META-INF/encryption.xml': '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></EncryptedData></encryption>' });
  await assert.rejects(openEpub(drm), (e) => /DRM/.test(e.userMessage));
  const font = await makeEpub({ ...files, 'META-INF/encryption.xml': '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/></EncryptedData></encryption>' });
  assert.equal((await openEpub(font)).chapters.length, 1);
});
test('UTF-8 이 아닌 장은 보기만(수정 거절)', async () => {
  const sjis = Buffer.concat([Buffer.from('<html><body><p>caf'), Buffer.from([0xe9]), Buffer.from('</p></body></html>')]);
  const b = await makeEpub({ 'META-INF/container.xml': CONT, 'c.opf': OPF, 'a.xhtml': sjis });
  const m = await openEpub(b);
  const st = await loadChapter(m, 0);
  assert.equal(st.readOnly, true);
  await assert.rejects(setParagraph(m, 0, 0, 'x'), (e) => !!e.userMessage);
  const b2 = await makeEpub({ 'META-INF/container.xml': CONT, 'c.opf': OPF, 'a.xhtml': '<?xml version="1.0" encoding="ISO-8859-1"?><html><body><p>abc</p></body></html>' });
  assert.equal((await loadChapter(await openEpub(b2), 0)).readOnly, true);
});
test('목차가 없는 책은 장 번호 제목', async () => {
  const b = await makeEpub({ 'META-INF/container.xml': CONT, 'c.opf': OPF, 'a.xhtml': '<html><body><p>x</p></body></html>' });
  const m = await openEpub(b);
  assert.equal(m.toc.length, 0);
  assert.equal(m.chapters[0].title, '장 1');
});
test('그림 읽기: 형식과 크기 제한', async () => {
  const m = await openEpub(load('image3.epub'));
  const a = await readImage(m, 'OPS/images/cover.png');
  assert.equal(a.mime, 'image/png');
  assert.equal(a.bytes[0], 0x89);
  assert.equal(await readImage(m, 'OPS/ch1.xhtml'), null); // 그림 확장자가 아님
  assert.equal(await readImage(m, 'OPS/없음.png'), null);
  assert.equal(await readImage(m, 'http://example.invalid/a.png'), null);
});

// ---- 형식 판별 ----
test('detect: epub 은 확장자와 내용이 맞아야 열린다, hwpx 와 헷갈리지 않는다', () => {
  assert.equal(detectContentKind(load('nav3_ko.epub')).kind, 'epub');
  const bad = validateFile({ ...sample('epub/nav3_ko.epub'), name: 'a.docx' });
  assert.equal(bad.code, 'mismatch');
  const bad2 = validateFile({ ...sample('docx/ko_text.docx'), name: 'a.epub' });
  assert.equal(bad2.code, 'mismatch');
  const hwpx = sample('hwpx/synth_table.hwpx');
  assert.equal(detectContentKind(hwpx.bytes).kind, 'hwpx');
});

// ---- 압축폭탄 ----
test('압축폭탄 epub 거절: 압축비, 항목 수, 거짓 선언', async () => {
  const base = { 'META-INF/container.xml': CONT, 'c.opf': OPF };
  const ratio = await makeEpub({ ...base, 'a.xhtml': Buffer.alloc(64 * 1024 * 1024) });
  await assert.rejects(assertZipSafe(ratio), /zip rejected/);
  const many = {};
  for (let i = 0; i < 3500; i++) many['f' + i + '.txt'] = 'a';
  await assert.rejects(assertZipSafe(await makeEpub({ ...base, ...many })), /zip rejected/);
  // 선언 크기를 1KB 로 고쳐 쓴 거짓 선언(실제 8MB)
  const lie = await makeEpub({ ...base, 'a.xhtml': Buffer.alloc(8 * 1024 * 1024) });
  const dv = new DataView(lie.buffer, lie.byteOffset, lie.byteLength);
  for (const p of readZipParts(lie)) {
    if (p.name !== 'a.xhtml') continue;
    // 중앙 디렉터리 항목의 풀린 크기를 찾아 고친다
    for (let i = 0; i < lie.length - 46; i++) {
      if (dv.getUint32(i, true) === 0x02014b50 && dv.getUint32(i + 24, true) === p.usize) dv.setUint32(i + 24, 1024, true);
    }
  }
  await assert.rejects(assertZipSafe(lie), /zip rejected/);
});
test('정상 epub 샘플은 zip 검사를 통과한다', async () => {
  for (const n of NAMES) assert.ok((await assertZipSafe(load(n))).parts > 3);
});
