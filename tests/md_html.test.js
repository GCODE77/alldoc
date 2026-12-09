import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, allowlistHtml } from '../src/md/mdsafe.js';
import { stripHtml, stripHtmlDetailed, buildSrcdoc, isDangerousUrl, CSP_META } from '../src/html/htmlsafe.js';
import { decodeText, encodeText } from '../src/txt/txt.js';
import { validateFile } from '../src/common/detect.js';
import { sample } from './helpers.js';

const MD = ['md/basic.md', 'md/korean_crlf.md', 'md/malicious.md'];
const HTML = ['html/simple.html', 'html/styled_table.html', 'html/malicious.html'];

// ---- 열기 수정 저장 재열기 ----
for (const rel of [...MD, ...HTML]) {
  test('열기 수정 저장 재열기 일치: ' + rel, () => {
    const s = sample(rel);
    const v = validateFile({ name: s.name, size: s.size, bytes: s.bytes });
    assert.equal(v.ok, true, v.message);
    assert.equal(v.format, rel.startsWith('md/') ? 'md' : 'html');
    const a = decodeText(s.bytes);
    assert.equal(a.encoding, 'utf-8');
    // 수정 없이 저장하면 원본 바이트와 같다
    assert.deepEqual(Buffer.from(encodeText(a.text, a.eol)), Buffer.from(s.bytes));
    // 수정 후 저장, 다시 열기
    const edited = a.text + '\n수정 추가 줄 abc 한글\n';
    const b = decodeText(encodeText(edited, a.eol));
    assert.equal(b.text, edited);
    assert.equal(b.eol, a.eol);
  });
}

test('확장자 md, markdown, html, htm 판별과 내용 불일치 거부', () => {
  for (const n of ['a.md', 'a.markdown', 'A.HTML', 'a.htm']) {
    assert.equal(validateFile({ name: n, size: 3, bytes: new TextEncoder().encode('abc') }).ok, true, n);
  }
  const pdf = new TextEncoder().encode('%PDF-1.4\n');
  assert.equal(validateFile({ name: 'x.html', size: 9, bytes: pdf }).code, 'mismatch');
  assert.equal(validateFile({ name: 'x.md', size: 9, bytes: pdf }).code, 'mismatch');
});

// ---- 마크다운 ----
test('마크다운: 코드 블록, 표, 인용, 목록, 수평선, 링크가 렌더된다', () => {
  const { html } = renderMarkdown(new TextDecoder().decode(sample('md/basic.md').bytes));
  for (const t of ['<h1>', '<h2>', '<pre><code class="language-js">', '</code></pre>', '<table>', '<thead>', '<tbody>', '<th style="text-align:left">', '<td style="text-align:right">', '<blockquote>', '<hr>', '<ol>', '<ul>', '<li>', '<strong>', '<em>', '<s>']) {
    assert.ok(html.includes(t), '없음: ' + t);
  }
  assert.ok(html.includes('<a href="https://example.com/" rel="noopener noreferrer" target="_blank">'));
  assert.ok(html.includes('mailto:a@example.com'));
  // 코드 안의 <b> 는 글자로 남는다
  assert.ok(html.includes('&lt;b&gt;'));
  assert.ok(!/<b>/.test(html));
});

test('마크다운: 악성 입력에서 script, on*, javascript:, 외부 그림이 나오지 않는다', () => {
  const { html } = renderMarkdown(new TextDecoder().decode(sample('md/malicious.md').bytes));
  assert.ok(!/<script/i.test(html));
  for (const tag of html.match(/<[^>]*>/g) || []) assert.ok(!/\son\w+=/i.test(tag) && !/javascript:/i.test(tag), tag);
  assert.ok(!/href="data:/i.test(html));
  // 외부, 상대 그림은 img 가 아니라 글자(링크)
  const imgs = html.match(/<img [^>]*>/g) || [];
  assert.equal(imgs.length, 1);
  assert.ok(imgs[0].includes('src="data:image/png;base64,'));
  assert.ok(html.includes('[그림: 외부 그림]'));
  assert.ok(html.includes('[그림: 상대 그림]'));
  assert.ok(!html.includes('<a href="./local.png"'));
  // 태그 속성의 문자열이 태그 밖으로 새지 않는다(원시 HTML 은 이스케이프)
  assert.ok(html.includes('&lt;script&gt;'));
});

test('마크다운: 허용 목록 통과기가 허용 밖 태그, 속성, 주소를 제거', () => {
  assert.equal(allowlistHtml('<script>x</script><p onclick="a()">t</p>'), 'x<p>t</p>');
  assert.equal(allowlistHtml('<a href="javascript:alert(1)">l</a>'), '<a>l</a>');
  assert.equal(allowlistHtml('<a href="http://a.b/" onmouseover="x">l</a>'), '<a href="http://a.b/">l</a>');
  assert.equal(allowlistHtml('<img src="http://a.b/x.png">'), '');
  assert.equal(allowlistHtml('<img src="data:image/svg+xml;base64,AAAA">'), '');
  assert.equal(allowlistHtml('<img src="data:image/png;base64,AAAA" alt="x">'), '<img src="data:image/png;base64,AAAA" alt="x">');
  assert.equal(allowlistHtml('<iframe src="x"></iframe>'), '');
  assert.equal(allowlistHtml('<code class="x onfoo">a</code>'), '<code>a</code>');
  assert.equal(allowlistHtml('<td style="background:url(x)">a</td>'), '<td>a</td>');
  assert.ok(!/<script/i.test(allowlistHtml('<<script>script>')));
});

test('마크다운: 큰 파일은 미리보기를 만들지 않는다', () => {
  const r = renderMarkdown('a'.repeat(2 * 1024 * 1024 + 1));
  assert.equal(r.tooLarge, true);
  assert.equal(r.html, '');
});

// ---- HTML ----
test('HTML: 악성 샘플에서 script, on*, meta refresh, base, javascript:, iframe, 주석이 제거된다', () => {
  const src = new TextDecoder().decode(sample('html/malicious.html').bytes);
  const { html, stats } = stripHtmlDetailed(src);
  assert.ok(!/<script/i.test(html));
  assert.ok(!/\son[a-z]+\s*=/i.test(html));
  assert.ok(!/http-equiv/i.test(html));
  assert.ok(!/<base/i.test(html));
  assert.ok(!/<iframe/i.test(html));
  assert.ok(!/javascript:/i.test(html));
  assert.ok(!/java&#x73;cript/i.test(html));
  assert.ok(!/alert\(/.test(html));
  assert.equal(stats.script, 3); // head, body, svg
  assert.equal(stats.metaRefresh, 1);
  assert.equal(stats.base, 1);
  assert.ok(stats.on >= 3);
  assert.ok(stats.url >= 2);
  // 정상 내용은 남는다
  assert.ok(html.includes('악성 HTML 시험(보이면 정상'));
  assert.ok(html.includes('<form'));
});

test('HTML: 우회 시도(엔티티, 공백, 대소문자, 따옴표 없는 속성, 슬래시)', () => {
  assert.ok(isDangerousUrl('  JaVa\nScRiPt:alert(1)'));
  assert.ok(isDangerousUrl('java&#x09;script:alert(1)'));
  assert.ok(isDangerousUrl('&#106;avascript:alert(1)'));
  assert.ok(isDangerousUrl('javascript&colon;alert(1)'));
  assert.ok(isDangerousUrl('&amp;#106;avascript:x'));
  assert.ok(isDangerousUrl('data:text/html,<script>1</script>'));
  assert.ok(isDangerousUrl('vbscript:x'));
  assert.ok(!isDangerousUrl('data:image/png;base64,AAAA'));
  assert.ok(!isDangerousUrl('https://a.b/c'));
  assert.ok(!isDangerousUrl('#anchor'));
  const cases = [
    '<img src=x onerror=alert(1)>',
    '<img/src=x/onerror=alert(1)>',
    '<IMG SRC=x ONERROR="alert(1)">',
    '<svg/onload=alert(1)>',
    '<a href=javascript:alert(1)>x</a>',
    '<a href="&#x6A;avascript:alert(1)">x</a>',
    '<body onload=alert(1)>',
    '<div onclick = "alert(1)">x</div>',
    '<SCRIPT>alert(1)</SCRIPT >',
    '<script\n>alert(1)</script\n>',
    '<script src=//evil.example/x.js></script>',
    '<meta http-equiv=REFRESH content="0;url=//x">',
    '<meta http-equiv="  refresh " content="0">',
    '<BASE href=//x/>',
    '<math><script>alert(1)</script></math>',
    '<a href="x" onclick=alert(1)//>x</a>',
    '<img src="x" alt=">" onerror="alert(1)">',
  ];
  for (const c of cases) {
    const out = stripHtml(c);
    assert.ok(!/<script/i.test(out), c + ' -> ' + out);
    assert.ok(!/\son[a-z]+\s*=/i.test(out), c + ' -> ' + out);
    assert.ok(!/javascript:/i.test(out), c + ' -> ' + out);
    assert.ok(!/http-equiv/i.test(out), c + ' -> ' + out);
    assert.ok(!/<base/i.test(out), c + ' -> ' + out);
  }
});

test('HTML: 정상 문서는 내용이 보존된다(charset 메타, style, 일반 링크, 그림)', () => {
  const src = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>p{color:red}</style></head><body><p class="a">한글 <a href="https://a.b/c">링크</a></p><img src="data:image/png;base64,AAAA"></body></html>';
  const out = stripHtml(src);
  assert.equal(out, src);
});

test('HTML: srcdoc 맨 앞(doctype 바로 뒤)에 CSP 메타가 들어간다', () => {
  const a = buildSrcdoc('<!DOCTYPE html><html><head><title>t</title></head><body>x</body></html>');
  assert.ok(a.startsWith('<!DOCTYPE html>' + CSP_META));
  const b = buildSrcdoc('<p>조각</p>');
  assert.ok(b.startsWith(CSP_META));
  assert.ok(CSP_META.includes("default-src 'none'; img-src data:; style-src 'unsafe-inline'"));
  // 사용자 CSP 메타는 사라지고 우리 것만 남는다
  const c = buildSrcdoc('<meta http-equiv="Content-Security-Policy" content="default-src *"><p>x</p>');
  assert.equal((c.match(/Content-Security-Policy/g) || []).length, 1);
});

test('HTML: 수정하지 않으면 저장 바이트는 원본과 같다(미리보기 전처리는 저장에 쓰이지 않는다)', () => {
  for (const rel of HTML) {
    const s = sample(rel);
    const a = decodeText(s.bytes);
    buildSrcdoc(a.text); // 미리보기를 만들어도 원문은 그대로
    assert.deepEqual(Buffer.from(encodeText(a.text, a.eol)), Buffer.from(s.bytes), rel);
  }
});
