// 23단계 내보내기: CSV, SVG 안전 검사, HTML <-> 마크다운 변환, docx 변환, 내보내기 HTML 문서, PDF 만들기(한글), 리본 그룹.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument } from 'pdf-lib';
import { exportName, toCsv, csvBytes, csvGuard, assertSvgSafe, finalizeSvg, svgSize, htmlToTree, htmlToMd, safeHtmlToMd, treeToMd, buildHtmlDocument, bodyNodes, decodeEntities } from '../src/export/core.js';
import { treeToPdf, textToTree, imagesToPdf, splitTokens, cleanForPdf } from '../src/export/pdfdoc.js';
import { docxToSafeHtml, docxToMd } from '../src/export/docx.js';
import { renderMarkdown } from '../src/md/mdsafe.js';
import { exportKinds, exportGroups } from '../src/export/group.js';
import { pickScale } from '../src/export/raster.js';
import { resolveRibbon } from '../src/ribbon/ribboncore.js';
import { sample } from './helpers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FONT = new Uint8Array(readFileSync(path.join(root, 'src/assets/fonts/NanumGothic-Regular.ttf')));

test('내보내기 파일 이름: 확장자 교체, _edited 꼬리 제거, 금지 문자 치환, 시트 이름 덧붙임', () => {
  assert.equal(exportName('보고서.docx', 'pdf'), '보고서.pdf');
  assert.equal(exportName('보고서_edited_20261210_1530.md', 'html'), '보고서.html');
  assert.equal(exportName('판.excalidraw.json', 'png'), '판.png');
  assert.equal(exportName('a/b:c*.xlsx', 'csv', 'Sheet 1'), 'a_b_c__Sheet 1.csv');
  assert.equal(exportName('', 'pdf'), 'document.pdf');
  assert.equal(exportName('..', 'pdf'), 'document.pdf');
  assert.ok(exportName('x'.repeat(300) + '.txt', 'pdf').length <= 104);
});

test('CSV: UTF-8 BOM, CRLF, 따옴표·쉼표·줄바꿈 감싸기, 한글 그대로', () => {
  const rows = [['이름', '값'], ['가나다', '1,000'], ['줄\n바꿈', 'He said "hi"'], ['', null]];
  const s = toCsv(rows);
  assert.ok(s.startsWith('﻿'));
  assert.equal(s, '﻿이름,값\r\n가나다,"1,000"\r\n"줄\n바꿈","He said ""hi"""\r\n,\r\n');
  const b = csvBytes(rows);
  assert.deepEqual([...b.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(new TextDecoder().decode(b.slice(3)), s.slice(1));
  assert.equal(toCsv([['a']], { bom: false }), 'a\r\n');
  assert.equal(toCsv([]), '﻿');
});

test('CSV 수식 주입 방지: = @ + - 로 시작하는 글은 글자로, 숫자는 그대로', () => {
  assert.equal(csvGuard('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvGuard('@cmd'), "'@cmd");
  assert.equal(csvGuard('+1+1'), "'+1+1");
  assert.equal(csvGuard('-2+3'), "'-2+3");
  assert.equal(csvGuard('-5'), '-5');
  assert.equal(csvGuard('+3.2'), '+3.2');
  assert.equal(csvGuard('1e5'), '1e5');
  assert.equal(csvGuard('일반'), '일반');
  assert.equal(csvGuard(''), '');
  assert.match(toCsv([['=HYPERLINK("http://evil","x")']]), /'=HYPERLINK/);
});

const GOOD_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect x="1" y="1" width="50" height="20" fill="#fff"/><text x="5" y="15">한글 &lt;ok&gt;</text></svg>';

test('SVG 안전 검사: 정상은 통과, 스크립트·이벤트·외부 참조·foreignObject 는 거부', () => {
  assert.equal(assertSvgSafe(GOOD_SVG), GOOD_SVG);
  const bad = [
    '<svg width="1" height="1"><script>alert(1)</script></svg>',
    '<svg width="1" height="1" onload="alert(1)"></svg>',
    '<svg width="1" height="1"><rect onclick = "x()"/></svg>',
    '<svg width="1" height="1"><foreignObject><div/></foreignObject></svg>',
    '<svg width="1" height="1"><image href="http://evil.example/a.png"/></svg>',
    '<svg width="1" height="1"><image xlink:href="javascript:alert(1)"/></svg>',
    '<svg width="1" height="1"><use href="#a"/></svg>',
    '<svg width="1" height="1"><a href="https://x"><rect/></a></svg>',
    '<svg width="1" height="1"><rect fill="url(http://evil.example/x)"/></svg>',
    '<svg width="1" height="1"><style>@import url(x)</style></svg>',
    '<!DOCTYPE svg [<!ENTITY x "y">]><svg width="1" height="1"/>',
    '<svg width="1" height="1"><animate attributeName="href" values="javascript:alert(1)"/></svg>',
    '<html></html>',
  ];
  for (const b of bad) assert.throws(() => assertSvgSafe(b), /./, b);
  // 허용: 안쪽 조각 참조, data:image 그림
  assert.doesNotThrow(() => assertSvgSafe('<svg width="1" height="1"><defs><marker id="m"/></defs><path marker-end="url(#m)" d="M0 0"/><image href="data:image/png;base64,AAAA" width="1" height="1"/></svg>'));
});

test('SVG 정리: XML 선언, 숫자 너비·높이, 흰 배경, 퍼센트 크기는 viewBox 로', () => {
  const out = finalizeSvg(GOOD_SVG);
  assert.ok(out.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg'));
  assert.match(out, /width="200" height="100"/);
  assert.match(out, /<rect x="0" y="0" width="200" height="100" fill="#ffffff"\/>/);
  assert.deepEqual({ w: svgSize(out).w, h: svgSize(out).h }, { w: 200, h: 100 });
  const pct = finalizeSvg('<svg width="100%" height="100%" viewBox="10 20 300 150"><g/></svg>', { background: null });
  assert.match(pct, /width="300" height="150"/);
  assert.match(pct, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.doesNotMatch(pct, /<rect/);
  assert.throws(() => finalizeSvg('<svg><g/></svg>'), /size/);
  assert.throws(() => finalizeSvg('<svg width="9" height="9" onload="x"/>'));
  // 배경 색은 형식을 지킨 값만(속성 주입 방지)
  assert.doesNotMatch(finalizeSvg(GOOD_SVG, { background: '#fff"/><script>' }), /<script/);
});

test('이미지 배율: 기본 2배, 큰 그림은 변과 화소 상한으로 줄이고, 너무 크면 null', () => {
  assert.equal(pickScale(100, 100), 2);
  assert.ok(pickScale(6000, 3000) <= 8192 / 6000 + 1e-9);
  assert.ok(pickScale(10000, 10000) * 10000 <= 8192);
  assert.equal(pickScale(0, 10), null);
  assert.equal(pickScale(100000, 100000), null);
});

test('HTML 트리: 스크립트·스타일·머리글·on* 속성은 담지 않고, 암시적 닫힘과 엔티티를 처리', () => {
  const tree = htmlToTree('<html><head><title>T</title><style>p{}</style></head><body><script>alert(1)</script><p onclick="x()">가<b>나</b> &amp; &#xAC00;<p>둘째<ul><li>a<li>b</ul></body></html>');
  const body = bodyNodes(tree);
  const flat = JSON.stringify(body);
  assert.doesNotMatch(flat, /alert|onclick|T"|p\{\}/);
  assert.equal(body.filter((n) => n.tag === 'p').length, 2);
  assert.equal(body.find((n) => n.tag === 'ul').children.length, 2);
  assert.equal(decodeEntities('&lt;&#65;&nbsp;&bogus;'), '<A &bogus;'.replace(' ', ' '));
  // 깨진 태그가 무한 반복하지 않는다
  assert.doesNotThrow(() => htmlToTree('<a href="x'));
  assert.doesNotThrow(() => htmlToTree('<<<>>><p'));
  assert.doesNotThrow(() => htmlToTree('<div>'.repeat(5000)));
});

test('HTML 트리 속성: 링크는 http/https/mailto 만, 그림은 data:image 만', () => {
  const t = htmlToTree('<a href="javascript:alert(1)">x</a><a href="https://a.example/p?q=1">y</a><img src="http://evil/x.png" alt="e"><img src="data:image/png;base64,AAAA" alt="ok">');
  const links = t.filter((n) => n.tag === 'a');
  assert.equal(links[0].attrs.href, undefined);
  assert.equal(links[1].attrs.href, 'https://a.example/p?q=1');
  const imgs = t.filter((n) => n.tag === 'img');
  assert.equal(imgs[0].attrs.src, undefined);
  assert.equal(imgs[1].attrs.src, 'data:image/png;base64,AAAA');
});

test('HTML -> 마크다운: 제목, 문단, 굵게/기울임, 목록(중첩), 표, 링크, 코드, 인용', () => {
  const html = '<h1>제목</h1><p>첫 <strong>굵게</strong> 와 <em>기울임</em> 그리고 <a href="https://example.com/a">링크</a></p>' +
    '<ul><li>하나<ul><li>안쪽</li></ul></li><li>둘</li></ul><ol start="3"><li>셋</li><li>넷</li></ol>' +
    '<table><thead><tr><th>이름</th><th>값</th></tr></thead><tbody><tr><td>가</td><td>1|2</td></tr></tbody></table>' +
    '<pre>a  b\n  c</pre><blockquote><p>인용문</p></blockquote><hr><h3>작은</h3>';
  const md = htmlToMd(html);
  assert.match(md, /^# 제목\n/);
  assert.match(md, /첫 \*\*굵게\*\* 와 \*기울임\* 그리고 \[링크\]\(https:\/\/example\.com\/a\)/);
  assert.match(md, /- 하나\n  - 안쪽\n- 둘/);
  assert.match(md, /3\. 셋\n4\. 넷/);
  assert.match(md, /\| 이름 \| 값 \|\n\| --- \| --- \|\n\| 가 \| 1\\\|2 \|/);
  assert.match(md, /```\na {2}b\n {2}c\n```/);
  assert.match(md, /> 인용문/);
  assert.match(md, /\n---\n/);
  assert.match(md, /### 작은/);
  assert.ok(md.endsWith('\n') && !md.endsWith('\n\n'));
});

test('HTML -> 마크다운: 스크립트·이벤트·위험 링크는 결과에 남지 않는다(XSS)', () => {
  const md = htmlToMd('<p>안녕 <script>alert(1)</script><img src=x onerror="alert(2)"><a href="javascript:alert(3)">클릭</a> <a href=" JaVaScRiPt:alert(4)">z</a></p><iframe src="https://evil"></iframe><style>body{}</style>');
  assert.doesNotMatch(md, /alert|javascript|onerror|<|iframe|body\{/i);
  assert.match(md, /안녕/);
  assert.match(md, /클릭/);
});

test('마크다운 특수문자는 글자로 이스케이프되고 줄머리 기호가 목록으로 오해되지 않는다', () => {
  const md = htmlToMd('<p>*별* _밑줄_ [대괄호]</p><p>- 하이픈으로 시작</p><p>1. 숫자로 시작</p>');
  assert.match(md, /\\\*별\\\* \\_밑줄\\_ \\\[대괄호\\\]/);
  assert.match(md, /\\- 하이픈으로 시작/);
  assert.match(md, /1\\\. 숫자로 시작|\\1\. 숫자로 시작/);
});

test('docx -> HTML/마크다운: 한글, 표', async () => {
  const ko = sample('docx/ko_text.docx');
  const html = await docxToSafeHtml(ko.bytes);
  assert.match(html, /<p>/);
  assert.doesNotMatch(html, /<script|onerror|javascript:/i);
  const md = await docxToMd(ko.bytes);
  assert.match(md, /[가-힣]/);
  const tb = await docxToMd(sample('docx/table.docx').bytes);
  assert.match(tb, /\| --- \|/);
  const long = await docxToMd(sample('docx/long.docx').bytes);
  assert.ok(long.length > 200);
  const mixed = await docxToMd(sample('docx/mixed.docx').bytes);
  assert.match(mixed, /[가-힣]/);
});

test('내보내기 HTML 문서: CSP 메타, 제목 이스케이프, 마크다운의 스크립트는 글자로만', () => {
  const r = renderMarkdown('# 제목\n\n<script>alert(1)</script>\n\n[x](javascript:alert(2))\n\n![i](http://evil/x.png)\n');
  const doc = buildHtmlDocument({ title: '</title><script>alert(3)</script>', bodyHtml: r.html });
  assert.match(doc, /^<!doctype html>/);
  assert.match(doc, /Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"/);
  assert.match(doc, /<title>&lt;\/title&gt;&lt;script&gt;alert\(3\)&lt;\/script&gt;<\/title>/);
  assert.doesNotMatch(doc, /<script/i);
  assert.doesNotMatch(doc, /href="javascript:/i);
  assert.doesNotMatch(doc, /<img[^>]*evil/i);
  assert.match(doc, /<h1>제목<\/h1>/);
  assert.match(buildHtmlDocument({ title: 'x', bodyHtml: '', lang: 'en' }), /<html lang="en">/);
  assert.match(buildHtmlDocument({ title: 'x', bodyHtml: '', lang: '"><script>' }), /<html lang="ko">/);
});

test('마크다운 왕복: md -> HTML -> md 가 제목·목록·표를 유지', () => {
  const src = '# 제목\n\n문단 **굵게**\n\n- 가\n- 나\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n';
  const md = safeHtmlToMd(renderMarkdown(src).html);
  assert.match(md, /^# 제목/);
  assert.match(md, /문단 \*\*굵게\*\*/);
  assert.match(md, /- 가\n- 나/);
  assert.match(md, /\| a \| b \|\n\| --- \| --- \|\n\| 1 \| 2 \|/);
});

async function pdfText(bytes) {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, useSystemFonts: false }).promise;
  let s = '';
  for (let i = 1; i <= pdf.numPages; i++) s += (await (await pdf.getPage(i)).getTextContent()).items.map((x) => x.str).join('');
  return { text: s.replace(/\s/g, ''), pages: pdf.numPages };
}

test('PDF 만들기: 한글 글자가 PDF 안에 들어가고(글자 추출) 긴 글은 여러 쪽', async () => {
  const md = '# 한글 제목\n\n본문 문단입니다. 가나다라마바사 ABC 123.\n\n- 목록 하나\n- 목록 둘\n\n| 이름 | 값 |\n| --- | --- |\n| 가 | 나 |\n\n> 인용문\n\n```\n코드 블록\n```\n';
  const tree = bodyNodes(htmlToTree(renderMarkdown(md).html));
  const r = await treeToPdf(tree, { fontBytes: FONT, title: '시험' });
  assert.equal(r.truncated, false);
  const { text } = await pdfText(r.bytes);
  for (const w of ['한글제목', '본문문단입니다', '가나다라마바사', 'ABC123', '목록하나', '목록둘', '이름', '인용문', '코드블록']) assert.ok(text.includes(w), w + ' in ' + text);
  // 긴 txt 는 여러 쪽
  const long = Array.from({ length: 200 }, (_, i) => '줄 ' + (i + 1) + ': 한글과 English 가 섞인 긴 문장입니다. '.repeat(3)).join('\n');
  const r2 = await treeToPdf(textToTree(long), { fontBytes: FONT });
  assert.ok(r2.pages > 3);
  const doc = await PDFDocument.load(r2.bytes);
  assert.equal(doc.getPageCount(), r2.pages);
  const t2 = await pdfText(r2.bytes);
  assert.ok(t2.text.includes('줄200'));
});

test('PDF 만들기: 쪽 상한(500)에서 멈추고 truncated, 빈 문서도 1쪽', async () => {
  const many = Array.from({ length: 30000 }, (_, i) => 'x' + i).join('\n');
  const r = await treeToPdf(textToTree(many), { fontBytes: FONT });
  assert.equal(r.truncated, true);
  assert.equal(r.pages, 500);
  const e = await treeToPdf([], { fontBytes: FONT });
  assert.equal(e.pages, 1);
}, { timeout: 120000 });

test('PDF 만들기: 이상한 글자(제어문자, 탭, 이모지)와 긴 단어·표·그림 노드가 오류 없이', async () => {
  const tree = htmlToTree('<p>탭\there \u0000\u0007 😀 ' + 'ㅋ'.repeat(300) + ' ' + 'W'.repeat(400) + '</p><table><tr><td>1</td><td>2</td><td>3</td></tr><tr><td>a</td></tr></table><img src="data:image/png;base64,AAAA" alt="x"><ol><li>a<ul><li>b</li></ul></li></ol>');
  const r = await treeToPdf(tree, { fontBytes: FONT });
  assert.ok(r.pages >= 1);
  assert.equal(cleanForPdf('a\u0000b\tc'), 'ab    c');
  assert.deepEqual(splitTokens('가나 ab cd'), ['가', '나', ' ', 'ab ', 'cd']);
});

test('PDF 만들기: 그림 쪽(imagesToPdf)은 PNG 를 쪽에 맞춰 넣는다', async () => {
  // 1x1 PNG
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const r = await imagesToPdf([{ png, w: 400, h: 200 }, { png, w: 200, h: 400 }], { title: 't' });
  const doc = await PDFDocument.load(r.bytes);
  assert.equal(doc.getPageCount(), 2);
  const [a, b] = doc.getPages();
  assert.ok(a.getWidth() > a.getHeight()); // 가로 그림 -> 가로 쪽
  assert.ok(b.getWidth() < b.getHeight());
});

test('내보내기 리본 그룹: 형식마다 실제로 되는 것만, 뷰어 없으면 없음, 리본 계약과 합쳐진다', () => {
  assert.deepEqual(exportKinds('drawio'), ['print', 'pdf', 'png', 'svg']);
  assert.deepEqual(exportKinds('md'), ['print', 'pdf', 'html']);
  assert.deepEqual(exportKinds('docx'), ['print', 'pdf', 'html', 'md']);
  assert.deepEqual(exportKinds('html'), ['print', 'pdf', 'md']);
  assert.deepEqual(exportKinds('xlsx'), ['print', 'pdf', 'csv']);
  assert.deepEqual(exportKinds('pdf'), ['print']);
  assert.deepEqual(exportKinds('unknown'), []);
  assert.deepEqual(exportGroups(null, {}), []);
  assert.deepEqual(exportGroups({ type: 'md' }, {}), []);
  const tab = { type: 'mermaid', viewer: { exportSvg: () => '<svg/>', canExportSvg: () => false } };
  const g = exportGroups(tab, {});
  assert.equal(g.length, 1);
  assert.equal(g[0].group, '내보내기');
  const byLabel = Object.fromEntries(g[0].items.map((i) => [i.label, i]));
  assert.equal(byLabel['PNG 이미지'].disabled(), true); // 미리보기 전에는 그림 내보내기를 막는다
  assert.equal(byLabel['인쇄'].disabled(), false);
  tab.viewer.canExportSvg = () => true;
  assert.equal(byLabel['PNG 이미지'].disabled(), false);
  // 뷰어에 ribbon() 이 없어도 always 이면 내보내기 그룹만으로 리본이 생기고, 기본(always 없음)은 폴백 null 그대로
  assert.equal(resolveRibbon({}, { extra: g }), null);
  const r = resolveRibbon({}, { extra: g, always: true });
  assert.equal(r.tabs[0].id, '파일');
  assert.equal(resolveRibbon({}, { extra: [], always: true }), null);
});

test('내보내기: 소스에 innerHTML 이 없고 외부 주소 호출이 없다', () => {
  for (const f of ['core.js', 'pdfdoc.js', 'print.js', 'ops.js', 'group.js', 'raster.js', 'svgdom.js', 'docx.js']) {
    const src = readFileSync(path.join(root, 'src/export', f), 'utf8');
    assert.doesNotMatch(src, /\.innerHTML\s*=|insertAdjacentHTML|document\.write|eval\(|new Function/, f);
    assert.doesNotMatch(src.replace(/\/\/.*$/gm, '').replace(/'http:\/\/www\.w3\.org\/2000\/svg'/g, ''), /https?:\/\//, f);
  }
});

test('treeToMd 단독: 빈 입력', () => {
  assert.equal(treeToMd([]), '\n');
  assert.equal(htmlToMd(''), '\n');
});
