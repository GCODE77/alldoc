// 28단계: 마크다운 서식 순수 함수, HTML 시각 편집 정화, 텍스트 찾기/바꾸기, Mermaid 템플릿
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, wrapInline, setHeading, headingLevelAt, toggleLinePrefix, lineKindAt, toggleTaskCheck, insertTable, insertCodeBlock, insertHr, insertLink, insertImage, normalizeUrl, outline, stats } from '../src/md/mdedit.js';
import { renderMarkdown } from '../src/md/mdsafe.js';
import { finalizeVisualHtml, safeHref, safeImageSrc, tableHtml } from '../src/html/htmledit.js';
import { stripHtml } from '../src/html/htmlsafe.js';
import { findAll, nextMatch, replaceAll, lineCol, lineStart } from '../src/txt/txtedit.js';
import { mermaidTemplates } from '../src/diagram/mermaidtpl.js';

const ap = (text, ed) => applyEdit(text, ed);

test('마크다운: 굵게/기울임 감싸기와 풀기(선택 안/밖), ** 안의 * 는 건드리지 않음', () => {
  const t0 = '안녕 세계 입니다';
  const s = t0.indexOf('세계');
  let ed = wrapInline(t0, s, s + 2, '**', '**', 'x');
  assert.equal(ap(t0, ed), '안녕 **세계** 입니다');
  assert.equal(t0.slice(0, ed.from), '안녕 ');
  // 감싼 글 다시 누르면 풀림
  const t1 = ap(t0, ed);
  const ed2 = wrapInline(t1, ed.selStart, ed.selEnd, '**', '**', 'x');
  assert.equal(ap(t1, ed2), t0);
  // 선택이 표지까지 포함해도 풀림
  const ed3 = wrapInline(t1, 3, t1.length - 4, '**', '**', 'x');
  assert.equal(ap(t1, ed3), t0);
  // 빈 선택은 자리 글을 넣고 그 글을 선택
  const e4 = wrapInline('', 0, 0, '*', '*', '글');
  assert.equal(ap('', e4), '*글*');
  assert.equal(['*글*'][0].slice(e4.selStart, e4.selEnd), '글');
  // 굵은 글(**x**) 안에서 기울임: 굵게 표지의 일부를 풀지 않고 감싼다
  const b = '**x**';
  assert.equal(ap(b, wrapInline(b, 2, 3, '*', '*', 'y')), '***x***');
  // 이모지/한글 위치
  const em = 'a😀b';
  assert.equal(ap(em, wrapInline(em, 1, 3, '`', '`', '')), 'a`😀`b');
});

test('마크다운: 제목 수준 바꾸기/해제/같은 수준 다시 누르면 본문', () => {
  assert.equal(ap('제목', setHeading('제목', 0, 0, 2)), '## 제목');
  assert.equal(ap('# 제목', setHeading('# 제목', 2, 2, 3)), '### 제목');
  assert.equal(ap('## 제목', setHeading('## 제목', 0, 0, 2)), '제목');
  assert.equal(ap('## 제목', setHeading('## 제목', 0, 0, 0)), '제목');
  const multi = '가\n\n나\n다';
  assert.equal(ap(multi, setHeading(multi, 0, multi.length, 1)), '# 가\n\n# 나\n# 다');
  // 바깥 줄은 그대로
  const doc = '앞줄\n본문\n뒷줄';
  const s = doc.indexOf('본문');
  assert.equal(ap(doc, setHeading(doc, s, s, 1)), '앞줄\n# 본문\n뒷줄');
  assert.equal(headingLevelAt('### 가', 3), 3);
  assert.equal(headingLevelAt('가', 0), 0);
  assert.equal(headingLevelAt('####### 일곱', 0), 0);
});

test('마크다운: 목록/체크리스트/인용 켜고 끄기, 목록끼리 바꾸기, 번호 매기기', () => {
  const d = '가\n나\n다';
  const ul = ap(d, toggleLinePrefix(d, 0, d.length, 'ul'));
  assert.equal(ul, '- 가\n- 나\n- 다');
  assert.equal(ap(ul, toggleLinePrefix(ul, 0, ul.length, 'ul')), d);
  const ol = ap(ul, toggleLinePrefix(ul, 0, ul.length, 'ol'));
  assert.equal(ol, '1. 가\n2. 나\n3. 다');
  const task = ap(ol, toggleLinePrefix(ol, 0, ol.length, 'task'));
  assert.equal(task, '- [ ] 가\n- [ ] 나\n- [ ] 다');
  assert.equal(lineKindAt(task, 2), 'task');
  assert.equal(lineKindAt(ul, 0), 'ul');
  assert.equal(ap(task, toggleLinePrefix(task, 0, task.length, 'ul')), ul, '체크리스트 -> 글머리로 바꾸면 체크 상자가 빠진다');
  const q = ap(d, toggleLinePrefix(d, 0, d.length, 'quote'));
  assert.equal(q, '> 가\n> 나\n> 다');
  assert.equal(ap(q, toggleLinePrefix(q, 0, q.length, 'quote')), d);
  // 빈 줄은 건너뜀, 들여쓰기 유지
  const m = '가\n\n  나';
  assert.equal(ap(m, toggleLinePrefix(m, 0, m.length, 'ul')), '- 가\n\n  - 나');
  // 체크 표시 뒤집기
  const ck = '- [ ] 일';
  assert.equal(ap(ck, toggleTaskCheck(ck, 3)), '- [x] 일');
  assert.equal(ap('- [x] 일', toggleTaskCheck('- [x] 일', 0)), '- [ ] 일');
  assert.equal(toggleTaskCheck('그냥 글', 0), null);
});

test('마크다운: 표/코드 블록/가로줄 삽입은 앞뒤 빈 줄을 맞추고 앞 글을 바꾸지 않는다', () => {
  const doc = '앞\n뒤';
  const ed = insertTable(doc, 0, 0, 3, 2);
  const out = ap(doc, ed);
  assert.ok(out.startsWith('앞\n\n| 열 1 | 열 2 |\n| --- | --- |\n|'));
  assert.ok(out.endsWith('\n\n뒤'));
  assert.equal(out.split('\n').filter((l) => l.startsWith('|')).length, 4, '머리글 + 구분선 + 본문 2줄');
  const rendered = renderMarkdown(out).html;
  assert.ok(rendered.includes('<table>') && rendered.includes('<th>열 1</th>'));
  assert.equal(ap('가', insertHr('가', 1, 1)), '가\n\n---');
  assert.equal(ap('', insertHr('', 0, 0)), '---');
  // 코드 블록: 선택 줄을 울타리로 감싸고, 다시 하면 벗긴다
  const c = '나\n다';
  const cb = ap(c, insertCodeBlock(c, 0, c.length));
  assert.equal(cb, '```\n나\n다\n```');
  assert.equal(ap(cb, insertCodeBlock(cb, 0, cb.length)), c);
  assert.equal(ap('', insertCodeBlock('', 0, 0)), '```\n\n```');
  // 표 크기 한계
  assert.ok(ap('', insertTable('', 0, 0, 999, 999)).split('\n').length <= 52);
});

test('마크다운: 링크 삽입은 http/https/mailto/상대 경로만, javascript:/data: 는 거절', () => {
  assert.equal(ap('글', insertLink('글', 0, 1, 'https://a.com/x')), '[글](https://a.com/x)');
  assert.equal(normalizeUrl('a.com'), 'https://a.com');
  assert.equal(normalizeUrl('mailto:a@b.c'), 'mailto:a@b.c');
  assert.equal(normalizeUrl('#개요'), '#개요');
  for (const bad of ['javascript:alert(1)', ' JaVa\tScRiPt:alert(1)', 'vbscript:x', 'data:text/html,<b>', 'file:///c:/x', 'ftp://a', '', 'a<b']) assert.equal(normalizeUrl(bad), null, bad);
  assert.equal(insertLink('x', 0, 1, 'javascript:alert(1)'), null);
  assert.equal(normalizeUrl('https://a.com/a b(1)'), 'https://a.com/a%20b%281%29');
  // 그림: data:image 만
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(ap('', insertImage('', 0, 0, png, '로고')), '![로고](' + png + ')');
  for (const bad of ['data:text/html;base64,AAAA', 'data:image/svg+xml;base64,AAAA', 'https://a.com/x.png', 'javascript:alert(1)', 'data:image/png;base64,A"onerror=']) assert.equal(insertImage('', 0, 0, bad), null, bad);
  // 렌더링 결과도 안전: 삽입한 그림은 허용 목록을 통과하고, 가짜 그림은 글자로만
  assert.ok(renderMarkdown(ap('', insertImage('', 0, 0, png, 'a'))).html.includes('<img src="' + png));
});

test('마크다운: 개요는 코드 울타리 안 # 를 무시하고 위치를 돌려준다', () => {
  const doc = '# 하나\n본문\n```\n# 코드 안\n```\n## 둘 *강조* [링크](http://a)\n셋\n===\n\n- # 목록 안\n';
  const o = outline(doc);
  assert.deepEqual(o.map((x) => [x.level, x.text]), [[1, '하나'], [2, '둘 강조 링크'], [1, '셋']]);
  for (const x of o) assert.ok(doc.slice(x.offset).startsWith(doc.split('\n')[x.line]));
  assert.deepEqual(outline(''), []);
  assert.deepEqual(stats('안녕 세계\n두 줄'), { chars: 6, words: 4, lines: 2 });
});

test('마크다운: 건드리지 않은 글은 편집 서술자 범위 밖이라 그대로(무작위 점검)', () => {
  const doc = '# 제목\r\n\r\n본문 **굵게** 와 `코드`\r\n\r\n- 가\r\n- 나\r\n';
  const edits = [wrapInline(doc, 8, 10, '*', '*', 'x'), toggleLinePrefix(doc, 0, 3, 'quote'), insertHr(doc, 5, 5), setHeading(doc, 0, 0, 0)];
  for (const ed of edits) {
    const out = ap(doc, ed);
    assert.equal(out.slice(0, ed.from), doc.slice(0, ed.from));
    assert.equal(out.slice(out.length - (doc.length - ed.to)), doc.slice(ed.to));
  }
});

test('HTML 시각 편집: 저장 직렬화는 stripHtml 을 다시 통과한다(스크립트, on*, javascript:, http-equiv 제거)', () => {
  const dirty = '<html><head><meta http-equiv="refresh" content="0;url=http://e.x"><script>alert(1)</script></head><body onload="x()"><p onclick="y()">글<a href="javascript:alert(1)">링</a><img src="x" onerror="z()"></p><iframe src="http://e.x"></iframe></body></html>';
  const out = finalizeVisualHtml(dirty, true);
  assert.ok(out.startsWith('<!DOCTYPE html>\n'));
  assert.ok(!/<script|onload|onclick|onerror|javascript:|http-equiv|<iframe/i.test(out), out);
  assert.ok(out.includes('<p>글'));
  assert.ok(!finalizeVisualHtml('<p>a</p>', false).startsWith('<!DOCTYPE'));
  const body = out.replace(/^<!DOCTYPE html>\n/, '').replace(/\n$/, '');
  assert.equal(stripHtml(body), body, '두 번 거쳐도 그대로(멱등)');
});

test('HTML 시각 편집: 링크, 그림, 표 도우미 입력 검증', () => {
  assert.equal(safeHref('https://a.com'), 'https://a.com');
  assert.equal(safeHref('a.com'), 'https://a.com');
  assert.equal(safeHref('mailto:a@b.c'), 'mailto:a@b.c');
  for (const bad of ['javascript:alert(1)', 'java\nscript:alert(1)', '&#106;avascript:alert(1)', 'data:text/html,<script>', 'vbscript:x', 'ftp://a.b', 'a"b', '']) assert.equal(safeHref(bad), null, bad);
  assert.ok(safeImageSrc('data:image/png;base64,AAAA'));
  for (const bad of ['data:image/svg+xml;base64,AAAA', 'http://a/b.png', 'data:image/png;base64,AA"AA', 'javascript:1']) assert.equal(safeImageSrc(bad), null);
  const h = tableHtml(3, 4);
  assert.equal((h.match(/<tr>/g) || []).length, 3);
  assert.equal((h.match(/<th /g) || []).length, 4);
  assert.equal(stripHtml(h), h, '표 조각은 정화로 변하지 않는다');
  assert.ok(!/script|on\w+=/i.test(h));
});

test('텍스트 찾기/바꾸기: 대소문자, 겹침 없음, $ 패턴 없는 바꾸기, 되돌아 찾기', () => {
  const s = 'Abc abc ABC 한글 한글';
  assert.deepEqual(findAll(s, 'abc'), [0, 4, 8]);
  assert.deepEqual(findAll(s, 'abc', { matchCase: true }), [4]);
  assert.deepEqual(findAll('aaaa', 'aa'), [0, 2]);
  assert.deepEqual(findAll(s, ''), []);
  assert.deepEqual(findAll('a.b*c', '.b*'), [1], '정규식 기호는 글자 그대로');
  assert.deepEqual(replaceAll(s, '한글', '$&$1'), { text: 'Abc abc ABC $&$1 $&$1', count: 2 });
  assert.deepEqual(replaceAll(s, 'zzz', 'x'), { text: s, count: 0 });
  assert.equal(nextMatch(s, 'abc', 1), 4);
  assert.equal(nextMatch(s, 'abc', 9), 0, '끝에서 처음으로 한 바퀴');
  assert.equal(nextMatch(s, 'abc', 4, { backward: true }), 0);
  assert.equal(nextMatch(s, 'abc', 0, { backward: true }), 8);
  assert.equal(nextMatch(s, 'q', 0), -1);
  assert.deepEqual(lineCol('가\n나다\n라', 3), { line: 2, col: 2 });
  assert.equal(lineStart('가\n나다\n라', 3), 5);
  assert.equal(lineStart('가\n나', 99), 2);
});

test('Mermaid 템플릿 4종: 순서도, 시퀀스, 간트, 클래스는 각 종류의 첫 줄로 시작', () => {
  const tp = mermaidTemplates();
  assert.deepEqual(tp.map((x) => x.id), ['flow', 'seq', 'gantt', 'class']);
  const first = tp.map((x) => x.text.split('\n')[0]);
  assert.deepEqual(first, ['flowchart TD', 'sequenceDiagram', 'gantt', 'classDiagram']);
  for (const x of tp) assert.ok(x.text.endsWith('\n') && x.text.length < 1000);
});

// ---- PDF 글자 찾기 계산(28단계) ----
import { pageText, findAll as pdfFindAll, boxesOf, parsePageNo } from '../src/pdf/pdffind.js';

test('PDF 찾기: 쪽 글 합치기, 대소문자 무시, 겹치지 않게, 상자는 쪽 안의 비율', () => {
  const items = [
    { str: 'Hello ', transform: [12, 0, 0, 12, 50, 700], width: 40, height: 12, hasEOL: false },
    { str: 'World', transform: [12, 0, 0, 12, 90, 700], width: 40, height: 12, hasEOL: true },
    { str: '다음 줄 hello', transform: [12, 0, 0, 12, 50, 680], width: 80, height: 12, hasEOL: false },
    null,
    { nostr: 1 },
  ];
  const pt = pageText(items);
  assert.equal(pt.spans.length, 3);
  const hits = pdfFindAll(pt.text, 'HELLO');
  assert.equal(hits.length, 2);
  assert.deepEqual(pdfFindAll(pt.text, '  '), []);
  assert.deepEqual(pdfFindAll('aaaa', 'aa').length, 2, '겹치지 않는 결과만');
  const view = [0, 0, 600, 800];
  const bx = boxesOf(pt.spans, hits[0].start, hits[0].end, view);
  assert.equal(bx.length, 1);
  assert.ok(bx[0].l > 0 && bx[0].l < 1 && bx[0].t > 0 && bx[0].t < 1 && bx[0].w > 0 && bx[0].h > 0);
  assert.ok(Math.abs(bx[0].l - 50 / 600) < 1e-9);
  // 두 항목에 걸친 글("lo Wor")은 상자 둘
  const cross = pdfFindAll(pt.text, 'lo Wor')[0];
  assert.equal(boxesOf(pt.spans, cross.start, cross.end, view).length, 2);
  // 엉뚱한 값이 와도 0~1 밖으로 나가지 않는다
  const bad = boxesOf([{ start: 0, len: 3, it: { transform: [1, 0, 0, 1, 1e9, -1e9], width: NaN, height: Infinity } }], 0, 3, view);
  for (const b of bad) assert.ok(b.l >= 0 && b.l + b.w <= 1.0001 && b.t >= 0 && b.t + b.h <= 1.0001);
  assert.deepEqual(boxesOf(pt.spans, 0, 3, [0, 0, 0, 0]), []);
});

test('PDF 쪽 번호 입력 해석', () => {
  assert.equal(parsePageNo(' 3 ', 10), 2);
  assert.equal(parsePageNo('1', 10), 0);
  assert.equal(parsePageNo('10', 10), 9);
  for (const s of ['0', '11', '-1', '1.5', 'a', '', null, '99999999']) assert.equal(parsePageNo(s, 10), null, String(s));
});
