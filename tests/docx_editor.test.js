// 26단계 워드 편집기: 순수 모듈(읽기, 쓰기, 서식, 표 연산, 안전 검사, 리본 계약) 시험. 브라우저 없이 가상 노드로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { openPackage } from '../src/docx/pkg.js';
import { sample } from './helpers.js';
import { h } from '../src/docx/vnode.js';
import { cleanAttr, cleanStyle, cleanHref, cleanImgSrc, cleanClass } from '../src/docx/dom.js';
import { applyRpr, applyPpr, safeFontName, parseColor, fmtFromRpr } from '../src/docx/fmt.js';
import { newTable, insertRow, deleteRow, insertCol, deleteCol, mergeCells, splitCell, rectOf, layout, gridWidths, setBorders } from '../src/docx/tableops.js';
import { parseNumbering } from '../src/docx/numbering.js';
import { parseStyles } from '../src/docx/styles.js';
import { validItem, resolveRibbon, ribbonSig } from '../src/ribbon/ribboncore.js';
import { paperTwips, marginsFit, matchPaper } from '../src/docx/paper.js';
import { stepFontSize, parseFontSize } from '../src/docx/fontsizes.js';
import { textStats } from '../src/docx/wordcount.js';
import { parseXml } from '../src/mindmap/xmlmini.js';

const NAMES = ['ko_text', 'table', 'image', 'mixed', 'long'];
const open = (n) => openPackage(sample('docx/' + n + '.docx').bytes, { makeUrl: () => 'blob:test' });
const docOf = async (bytes) => (await JSZip.loadAsync(bytes)).file('word/document.xml').async('string');
const wellFormed = (x) => { parseXml(x); return true; };
const cellsOf = (t) => t.c.flatMap((tr) => tr.c);
const allBlocksText = (n) => (typeof n === 'string' ? n : n.c.map(allBlocksText).join(''));

for (const n of NAMES) {
  test('편집 없이 저장하면 document.xml 이 글자 그대로 같다: ' + n, async () => {
    const pkg = await open(n);
    const out = await pkg.save(pkg.blocks);
    assert.equal(await docOf(out), await docOf(sample('docx/' + n + '.docx').bytes));
    assert.equal(pkg.lastStats.regen, 0);
    pkg.dispose();
  });
  test('편집 없이 저장하면 다른 zip 항목도 내용이 같다: ' + n, async () => {
    const orig = sample('docx/' + n + '.docx').bytes;
    const pkg = await open(n);
    const out = await pkg.save(pkg.blocks);
    const a = await JSZip.loadAsync(orig);
    const b = await JSZip.loadAsync(out);
    assert.deepEqual(Object.keys(b.files).sort(), Object.keys(a.files).sort());
    for (const name of Object.keys(a.files)) {
      if (a.files[name].dir) continue;
      assert.equal(Buffer.from(await b.file(name).async('uint8array')).toString('base64'), Buffer.from(await a.file(name).async('uint8array')).toString('base64'), name);
    }
  });
}

test('한 문단만 고치면 그 문단만 다시 만들고 나머지 블록은 원문 그대로다(long)', async () => {
  const pkg = await open('long');
  const blocks = pkg.blocks;
  const orig = await docOf(sample('docx/long.docx').bytes);
  const i = 10;
  const p = blocks[i];
  p.c = ['고친 문장입니다'];
  const out = await pkg.save(blocks);
  const d = await docOf(out);
  assert.ok(wellFormed(d));
  assert.ok(d.includes('고친 문장입니다'));
  assert.equal(pkg.lastStats.regen, 1);
  assert.equal(pkg.lastStats.kept, blocks.length - 1);
  // 고친 문단 앞뒤 원문이 바뀌지 않았다
  const cut = (x) => x.split('</w:p>');
  const a = cut(orig);
  const b = cut(d);
  assert.equal(a.length, b.length);
  for (let k = 0; k < a.length; k++) if (k !== i) assert.equal(b[k], a[k]);
});

test('굵게/가운데 맞춤/목록/스타일 쓰기: 요소 순서가 스키마 순서이고 XML 이 올바르다', async () => {
  const pkg = await open('mixed');
  const p = pkg.blocks[0];
  p.a['data-jc'] = 'center';
  p.a['data-sid'] = pkg.styles.ensure('h1');
  p.a['data-nid'] = pkg.numbering.ensureList('bullet');
  p.a['data-lvl'] = '0';
  p.c = [h('span', { style: 'font-weight:bold;font-style:italic;color:#FF0000;font-size:14pt;text-decoration:underline' }, ['글'])];
  const out = await pkg.save(pkg.blocks);
  const d = await docOf(out);
  assert.ok(wellFormed(d));
  const ppr = /<w:pPr>(.*?)<\/w:pPr>/.exec(d)[1];
  const order = ['pStyle', 'numPr', 'jc'].map((k) => ppr.indexOf('<w:' + k));
  assert.ok(order.every((x) => x >= 0) && order[0] < order[1] && order[1] < order[2], ppr);
  const rpr = /<w:rPr>(.*?)<\/w:rPr>/.exec(d)[1];
  const rord = ['<w:b', '<w:i', '<w:color', '<w:sz', '<w:u '].map((k) => rpr.indexOf(k));
  assert.ok(rord.every((x) => x >= 0), rpr);
  assert.deepEqual([...rord].sort((a, b) => a - b), rord);
  const z = await JSZip.loadAsync(out);
  assert.ok(z.file('word/numbering.xml'));
  assert.ok(wellFormed(await z.file('word/numbering.xml').async('string')));
  assert.ok((await z.file('[Content_Types].xml').async('string')).includes('numbering'));
});

test('새 링크는 외부 관계로 추가되고 위험한 주소는 읽기 단계에서 걸러진다', async () => {
  const pkg = await open('ko_text');
  pkg.blocks[0].c.push(h('a', { href: 'https://example.com/a?b=1&c=2' }, ['링크']));
  const out = await pkg.save(pkg.blocks);
  const z = await JSZip.loadAsync(out);
  const rels = await z.file('word/_rels/document.xml.rels').async('string');
  assert.ok(wellFormed(rels));
  assert.ok(/Target="https:\/\/example\.com\/a\?b=1&amp;c=2"[^>]*TargetMode="External"/.test(rels) || /TargetMode="External"[^>]*Target="https:\/\/example\.com/.test(rels));
  assert.ok(wellFormed(await z.file('word/document.xml').async('string')));
  assert.equal(cleanHref('javascript:alert(1)'), '');
  assert.equal(cleanHref('JaVaScRiPt:alert(1)'), '');
  assert.equal(cleanHref('data:text/html,<script>'), '');
  assert.equal(cleanHref('https://a.b/c'), 'https://a.b/c');
  assert.equal(cleanHref('mailto:a@b.c'), 'mailto:a@b.c');
});

test('새 그림은 media 와 관계, 내용 형식이 함께 추가된다', async () => {
  const pkg = await open('ko_text');
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const id = pkg.registerImage(png, 'png', 'x.png');
  pkg.blocks[0].c.push(h('img', { src: 'blob:x', width: '40', height: '40', 'data-new': id }));
  const out = await pkg.save(pkg.blocks);
  const z = await JSZip.loadAsync(out);
  const media = Object.keys(z.files).filter((k) => k.startsWith('word/media/') && !z.files[k].dir);
  assert.equal(media.length, 1);
  const d = await z.file('word/document.xml').async('string');
  assert.ok(wellFormed(d));
  assert.ok(d.includes('<w:drawing>') && d.includes('r:embed='));
  assert.ok((await z.file('[Content_Types].xml').async('string')).toLowerCase().includes('extension="png"'));
});

test('쪽 설정: 용지, 방향, 여백을 sectPr 에 쓰고 나머지 항목은 보존한다', async () => {
  const pkg = await open('long');
  const a4 = paperTwips('A4');
  assert.deepEqual(pkg.getPage().w, a4.w);
  pkg.setPage({ w: a4.h, h: a4.w, landscape: true, left: 720, right: 720 });
  const out = await pkg.save(pkg.blocks);
  const d = await docOf(out);
  assert.ok(wellFormed(d));
  assert.match(d, /<w:pgSz[^>]*w:orient="landscape"/);
  assert.match(d, /<w:pgMar[^>]*w:left="720"/);
  const z2 = await openPackage(out, { makeUrl: () => 'blob:t' });
  assert.equal(z2.getPage().landscape, true);
  assert.equal(z2.getPage().left, 720);
  assert.equal(matchPaper(a4.w, a4.h), 'A4');
  assert.equal(marginsFit({ top: 0, bottom: 0, left: 6000, right: 6000 }, a4.w, a4.h), false);
});

test('머리글/바닥글: 없던 것을 만들고 관계와 내용 형식을 추가한다', async () => {
  const pkg = await open('ko_text');
  await pkg.setHeaderFooter('header', ['머리글 글']);
  await pkg.setHeaderFooter('footer', ['바닥글'], { pageNumber: true });
  const out = await pkg.save(pkg.blocks);
  const z = await JSZip.loadAsync(out);
  const names = Object.keys(z.files).filter((k) => /word\/(header|footer)\d+\.xml$/.test(k));
  assert.equal(names.length, 2);
  for (const nme of names) assert.ok(wellFormed(await z.file(nme).async('string')));
  const d = await z.file('word/document.xml').async('string');
  assert.ok(d.indexOf('<w:headerReference') < d.indexOf('<w:footerReference'));
  const re = await openPackage(out, { makeUrl: () => 'blob:t' });
  assert.deepEqual((await re.getHeaderFooter('header')).lines, ['머리글 글']);
  assert.equal((await re.getHeaderFooter('footer')).hasPage, true);
});

test('서식 쓰기 함수: 바뀌지 않은 속성은 건드리지 않는다', () => {
  const rpr = '<w:rPr><w:rFonts w:ascii="Arial"/><w:b/><w:sz w:val="24"/></w:rPr>';
  const orig = fmtFromRpr(parseXml('<w:rPr xmlns:w="x"><w:rFonts w:ascii="Arial"/><w:b/><w:sz w:val="24"/></w:rPr>').root);
  const same = applyRpr(rpr, { ...orig }, orig);
  assert.ok(same.includes('w:rFonts') && same.includes('<w:b/>') && same.includes('w:sz'));
  const bold = applyRpr(rpr, { ...orig, b: false }, orig);
  assert.ok(!bold.includes('<w:b/>') || bold.includes('w:val="0"') || !bold.includes('<w:b'));
  assert.ok(wellFormed(applyPpr('', { jc: 'right', ls: 360 }, {})));
});

test('표 연산: 행/열 넣기와 지우기, 병합과 나누기 후에도 격자가 일관된다', () => {
  const grid = (t) => { const L = layout(t); const w = gridWidths(t, L.cols); return { L, w }; };
  const rowsOk = (t) => { const L = layout(t); for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) assert.ok(L.grid[r][c], 'hole ' + r + ',' + c); };
  const t = newTable(3, 3, 9000);
  rowsOk(t);
  insertRow(t, 1, true); rowsOk(t); assert.equal(t.c.length, 4);
  insertCol(t, 0, false); rowsOk(t); assert.equal(grid(t).L.cols, 4);
  const sum = grid(t).w.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 9000) <= 8, 'width ' + sum);
  const c0 = t.c[0].c[0];
  const c1 = t.c[1].c[1];
  assert.ok(mergeCells(t, rectOf(t, c0, c1)));
  rowsOk(t);
  assert.equal(c0.a.colspan, '2'); assert.equal(c0.a.rowspan, '2');
  assert.ok(splitCell(t, c0));
  rowsOk(t);
  assert.equal(c0.a.colspan, undefined);
  assert.ok(mergeCells(t, rectOf(t, c0, t.c[1].c[1])));
  insertRow(t, 0, true); rowsOk(t);
  assert.equal(c0.a.rowspan, '3');
  deleteRow(t, 2); rowsOk(t);
  deleteCol(t, 3); rowsOk(t);
  deleteRow(t, 0); rowsOk(t);
  for (const tr of t.c) assert.ok(tr.c.length > 0);
  setBorders(t, { r1: 0, c1: 0, r2: 1, c2: 1 }, 'outer');
  assert.ok(cellsOf(t).every((td) => typeof td.a.style === 'string'));
});

test('번호 목록: 새 목록 만들기, 글머리는 재사용, 표지 계산', () => {
  const m = parseNumbering(null);
  const b = m.ensureList('bullet');
  assert.equal(m.ensureList('bullet'), b);
  const n1 = m.ensureList('number');
  const n2 = m.ensureList('number');
  assert.notEqual(n1, n2);
  assert.equal(m.kindOf(n1), 'number');
  assert.equal(m.kindOf(b), 'bullet');
  const marks = m.markers([{ nid: n1, ilvl: '0' }, { nid: n1, ilvl: '0' }, null, { nid: n1, ilvl: '1' }, { nid: n1, ilvl: '0' }]);
  assert.equal(marks[0], '1.'); assert.equal(marks[1], '2.'); assert.equal(marks[2], null); assert.equal(marks[4], '3.');
  assert.ok(wellFormed(m.serialize()));
});

test('스타일: 없으면 기본 정의를 덧붙이고 CSS 는 안전한 값만 만든다', () => {
  const s = parseStyles(null);
  const id = s.ensure('h1');
  assert.ok(id && s.added.has(id) && s.dirty);
  assert.ok(wellFormed(s.serialize()));
  assert.ok(!/[<>]|url\(|javascript/i.test(s.css()));
});

test('안전 검사: 위험한 속성, 스타일, 글꼴 이름, 그림 주소를 걸러 낸다', () => {
  assert.equal(cleanAttr('p', 'onclick', 'alert(1)'), null);
  assert.equal(cleanAttr('img', 'onerror', 'x'), null);
  assert.equal(cleanAttr('a', 'href', 'javascript:alert(1)'), '#');
  assert.equal(cleanAttr('img', 'src', 'https://evil.example/x.png'), null);
  assert.equal(cleanAttr('img', 'src', 'data:image/svg+xml;base64,AAAA'), null);
  assert.ok(cleanAttr('img', 'src', 'blob:http://localhost/abc-123'));
  assert.equal(cleanStyle('background:url(http://x)'), '');
  assert.equal(cleanStyle('width:expression(alert(1))'), '');
  assert.equal(cleanStyle('color:red;}</style><script>'), '');
  assert.equal(cleanImgSrc('javascript:alert(1)'), '');
  assert.equal(cleanClass('dx-pb evil onload'), 'dx-pb');
  assert.doesNotMatch(safeFontName("Arial';}</style><script>alert(1)</script>"), /['";{}<>/]/);
  assert.equal(safeFontName('맑은 고딕'), '맑은 고딕');
  assert.equal(parseColor('red;background:url(x)'), null);
});

test('문서 속 스크립트 글자와 javascript 링크는 글자일 뿐 코드가 되지 않는다', async () => {
  const pkg = await open('ko_text');
  pkg.blocks[0].c = ['<script>alert(1)</script>', h('a', { href: 'javascript:alert(1)' }, ['x'])];
  const out = await pkg.save(pkg.blocks);
  const d = await docOf(out);
  assert.ok(wellFormed(d));
  assert.ok(d.includes('&lt;script&gt;'));
  assert.ok(!d.includes('javascript:'));
});

test('큰 문서(문단 5000개)도 읽고 쓰기가 빠르다', async () => {
  const z = await JSZip.loadAsync(sample('docx/ko_text.docx').bytes);
  const x = await z.file('word/document.xml').async('string');
  const body = Array.from({ length: 5000 }, (_, i) => '<w:p><w:r><w:t>문단 ' + i + '</w:t></w:r></w:p>').join('');
  z.file('word/document.xml', x.replace(/<w:body>[\s\S]*<\/w:body>/, '<w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body>'));
  const bytes = await z.generateAsync({ type: 'uint8array' });
  const t0 = performance.now();
  const pkg = await openPackage(bytes, { makeUrl: () => 'blob:t' });
  const out = await pkg.save(pkg.blocks);
  const ms = performance.now() - t0;
  assert.equal(pkg.blocks.length, 5000);
  assert.equal(pkg.lastStats.regen, 0);
  assert.ok(wellFormed(await docOf(out)));
  assert.ok(ms < 4000, 'ms ' + ms);
});

test('리본 계약: 새 항목 종류와 상황별 그룹, 가짜 항목 거절', () => {
  const run = () => {};
  assert.equal(validItem({ label: 'a', run }), true);
  assert.equal(validItem({ label: 'a' }), false);
  assert.equal(validItem({ kind: 'select', label: 'a', options: [], run }), true);
  assert.equal(validItem({ kind: 'select', label: 'a', run }), false);
  assert.equal(validItem({ kind: 'menu', label: 'a', items: [] }), true);
  assert.equal(validItem({ kind: 'menu', label: 'a' }), false);
  assert.equal(validItem({ kind: 'grid', label: 'a', rows: 3, cols: 3, run }), true);
  assert.equal(validItem({ kind: 'grid', label: 'a', rows: 99, cols: 3, run }), false);
  assert.equal(validItem({ kind: 'weird', label: 'a', run }), false);
  let show = false;
  const v = { ribbon: () => [
    { tab: '홈', group: 'g', row: true, items: [{ label: 'x', run }] },
    { tab: '표', ctx: true, show: () => show, group: 'g', items: [{ label: 'y', run }] },
  ] };
  let r = resolveRibbon(v);
  assert.deepEqual(r.tabs.map((x) => x.id), ['홈']);
  assert.equal(r.tabs[0].groups[0].row, true);
  show = true;
  const r2 = resolveRibbon(v);
  assert.deepEqual(r2.tabs.map((x) => x.id), ['홈', '표']);
  assert.equal(r2.tabs[1].ctx, true);
  assert.notEqual(ribbonSig(r), ribbonSig(r2));
  assert.equal(ribbonSig(resolveRibbon(v)), ribbonSig(r2));
});

test('글자 크기, 글자 수 도우미', () => {
  assert.equal(parseFontSize('10.5'), 10.5);
  assert.equal(parseFontSize('abc'), null);
  assert.ok(stepFontSize(10, 1) > 10 && stepFontSize(10, -1) < 10);
  const s = textStats(['안녕 hello world', '']);
  assert.equal(s.paragraphs, 1);
  assert.ok(s.words >= 4);
});

test('읽은 문서의 글자는 모두 보인다(표 칸, 그림 문서 포함)', async () => {
  const pkg = await open('table');
  const txt = pkg.blocks.map(allBlocksText).join('|');
  assert.ok(txt.length > 0);
  assert.equal(pkg.features.drawings, 0);
  const im = await open('image');
  assert.equal(im.features.drawings, 1);
});
