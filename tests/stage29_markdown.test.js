// 29단계 마크다운 블록 단위 보이는 대로 편집: 인라인 5종 왕복, 안 고친 블록은 바이트 그대로, 되돌릴 수 없으면 거절
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseBlocks, blockEdit, htmlToTree, canonical, treeToMarkdown } from '../src/md/mdblock.js';
import { createMd } from '../src/md/mdsafe.js';

const T = (s) => ({ t: 'text', s });
const C = (s) => ({ t: 'code', s });
const BR = { t: 'br' };
const el = (tag, ...kids) => ({ t: 'el', tag, kids });
const A = (href, ...kids) => ({ t: 'el', tag: 'a', href, kids });
const B = (...k) => el('strong', ...k);
const I = (...k) => el('em', ...k);
const S = (...k) => el('s', ...k);

const DOC = '# 제목 *강조*\n\n첫 문단 **굵게** 와 `코드`\n둘째 줄 [링크](https://a.com/x)\n\n- 항목 하나\n- 항목 **둘**\n  이어진 줄\n\n> 인용 글\n> 둘째\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nconst x = 1;\n```\n\n![그림](data:image/png;base64,AAAA) 그림 문단\n\n마지막 문단\n';

// 블록의 지금 인라인 모양을 그대로 트리로(사용자가 아무것도 안 고친 상태와 같다)
function treeOfBlock(text, idx) {
  const md = createMd();
  const toks = md.parse(text, {});
  const inl = toks.filter((t) => t.type === 'inline')[idx];
  return htmlToTree(md.renderer.renderInline(inl.children, md.options, {})).kids;
}
const render = (src) => { const md = createMd(); const t = md.parse(src, {}).filter((x) => x.type === 'inline'); return t.map((x) => canonical(htmlToTree(md.renderer.renderInline(x.children, md.options, {})))); };

test('블록 목록: 문단, 제목, 목록 항목, 인용, data: 그림 든 문단은 편집 가능, 표는 아님, 범위는 원문 글자와 같다', () => {
  const pb = parseBlocks(DOC);
  assert.equal(pb.ok, true);
  const kinds = pb.blocks.map((b) => b.kind + (b.editable ? '+' : '-'));
  assert.deepEqual(kinds, ['h+', 'p+', 'li+', 'li+', 'quote+', 'table-', 'table-', 'table-', 'table-', 'p+', 'p+']);
  assert.equal(DOC.slice(pb.blocks[0].from, pb.blocks[0].to), '제목 *강조*');
  assert.equal(DOC.slice(pb.blocks[1].from, pb.blocks[1].to), '첫 문단 **굵게** 와 `코드`\n둘째 줄 [링크](https://a.com/x)');
  assert.equal(DOC.slice(pb.blocks[2].from, pb.blocks[2].to), '항목 하나');
  assert.equal(DOC.slice(pb.blocks[3].from, pb.blocks[3].to), '항목 **둘**\n  이어진 줄', '목록 이어진 줄의 들여쓰기는 범위 안에 남는다');
  assert.equal(DOC.slice(pb.blocks[4].from, pb.blocks[4].to), '인용 글\n> 둘째');
  assert.equal(pb.blocks[9].editable, true, 'data: 그림이 든 문단(31단계부터 편집 가능)');
  assert.equal(pb.blocks[5].reason, 'kind');
  // 코드 블록은 인라인 블록이 아니므로 목록에 없다(블록 번호가 하나도 안 밀린다)
  assert.equal(pb.inlineCount, 11);
});

test('안 고친 블록은 바이트 그대로: 모든 편집 가능 블록에서 변경 없음으로 처리된다', () => {
  const pb = parseBlocks(DOC);
  for (const b of pb.blocks.filter((x) => x.editable)) {
    const r = blockEdit(DOC, b.index, treeOfBlock(DOC, b.index));
    assert.deepEqual(r, { ok: true, changed: false }, '블록 ' + b.index);
  }
});

test('글만 고치기: 그 블록의 범위만 바뀌고 앞뒤 원문은 한 글자도 안 바뀐다', () => {
  const pb = parseBlocks(DOC);
  // 문단: 첫머리 글만 바꾸고 굵게, 코드, 링크는 유지
  const tree = [T('바뀐 문단 '), B(T('굵게')), T(' 와 '), C('코드'), T('\n둘째 줄 '), A('https://a.com/x', T('링크'))];
  const r = blockEdit(DOC, 1, tree);
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  const b = pb.blocks[1];
  assert.equal(r.text, DOC.slice(0, b.from) + '바뀐 문단 **굵게** 와 `코드`\n둘째 줄 [링크](https://a.com/x)' + DOC.slice(b.to));
  assert.equal(r.text.slice(0, b.from), DOC.slice(0, b.from));
  assert.equal(r.text.slice(r.from + r.insert.length), DOC.slice(b.to));
  // 다른 블록들의 변환 결과는 그대로
  const before = render(DOC);
  const after = render(r.text);
  assert.deepEqual(after.filter((_, i) => i !== 1), before.filter((_, i) => i !== 1));
  // 제목
  const h = blockEdit(DOC, 0, [T('새 제목 '), I(T('강조'))]);
  assert.equal(h.ok, true);
  assert.ok(h.text.startsWith('# 새 제목 *강조*\n\n첫 문단'));
  // 목록 항목(이어진 줄의 들여쓰기를 지킨다)
  const li = blockEdit(DOC, 3, [T('항목 '), B(T('둘')), T('\n이어진 줄 수정')]);
  assert.equal(li.ok, true);
  assert.ok(li.text.includes('- 항목 **둘**\n  이어진 줄 수정\n\n> 인용 글'));
  // 인용(둘째 줄의 > 표지를 지킨다)
  const q = blockEdit(DOC, 4, [T('인용 글\n둘째 바뀜')]);
  assert.equal(q.ok, true);
  assert.ok(q.text.includes('> 인용 글\n> 둘째 바뀜\n\n| a | b |'));
  // 표, 코드 블록, 그림 문단, 마지막 문단은 그대로
  for (const part of ['| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nconst x = 1;\n```\n\n![그림](data:image/png;base64,AAAA) 그림 문단\n\n마지막 문단\n']) assert.ok(q.text.endsWith(part));
});

test('서식 5종(굵게, 기울임, 취소선, 코드, 링크)과 줄바꿈 왕복: 마크다운 -> 트리 -> 마크다운 -> 같은 모양', () => {
  const sources = [
    '**굵게** 와 *기울임* 과 ~~취소선~~ 과 `코드` 와 [링크](https://example.com/a?b=1&c=2) 가 모두 있는 문단',
    '앞 **굵게 안의 *기울임* 과 `코드`** 뒤',
    '[**굵은 링크**](mailto:a@b.co) 와 [링크 안 `코드`](https://x.io)',
    '줄 하나\n줄 둘\n줄 셋',
    '하드 브레이크\\\n다음 줄',
    '글자 ~~지운 *기울임*~~ 끝',
    '한글 **굵은 한글** 문장, 이모지 😀 도 **포함** 됩니다',
    '특수문자 \\*별\\* 와 \\_밑줄\\_ 와 \\# 와 1\\. 와 &amp; 와 &lt;태그&gt;',
  ];
  for (const src of sources) {
    const doc = src + '\n';
    const tree = treeOfBlock(doc, 0);
    // 마지막에 글 한 조각을 덧붙여 반드시 "바뀐" 것으로 만든다
    const r = blockEdit(doc, 0, [...tree, T(' 끝')]);
    assert.equal(r.ok, true, src + ' -> ' + (r.reason || ''));
    assert.equal(r.changed, true);
    // 덧붙인 글만 다르고 나머지 인라인 모양(canonical)은 같다
    const want = canonical([...tree, T(' 끝')]);
    assert.equal(render(r.text)[0], want, src);
    // 바뀌지 않은 부분의 원문도 거의 그대로: 한 번 더 고치지 않으면 변경 없음
    assert.deepEqual(blockEdit(r.text, 0, treeOfBlock(r.text, 0)), { ok: true, changed: false });
  }
});

test('특수문자가 든 글은 이스케이프되어 다시 열어도 같은 글이고 다른 블록 구조를 깨지 않는다', () => {
  const doc = '첫째\n\n둘째\n\n- 항목\n';
  const nasty = ['a*b*c', 'x_y_z', '# 제목처럼', '- 목록처럼', '1. 번호처럼', '> 인용처럼', '+ 더하기', '=== 밑줄', '--- 줄', '<b>태그</b>', '&amp; 엔티티', '[대괄호](링크처럼)', '`백틱`', '~~물결~~', '역슬래시 \\ 끝', '| 표 | 처럼 |', '    들여쓰기'];
  for (const n of nasty) {
    const r = blockEdit(doc, 1, [T(n)]);
    if (!r.ok) { assert.ok(/mismatch|structure/.test(r.reason), n + ' 거절 사유 ' + r.reason); continue; }
    const again = parseBlocks(r.text);
    assert.equal(again.blocks.length, 3, n + ': 블록 수 그대로');
    assert.equal(again.blocks[1].canon, canonical([T(n.replace(/^ +/, ''))]) === again.blocks[1].canon ? again.blocks[1].canon : canonical([T(n)]), n);
    assert.equal(again.blocks[0].canon, 'T"첫째"');
    assert.equal(again.blocks[2].canon, 'T"항목"');
  }
  // 대표 사례는 반드시 성공한다
  for (const n of ['a*b*c', 'x_y_z', '# 제목처럼', '- 목록처럼', '1. 번호처럼', '> 인용처럼', '<b>태그</b>', '&amp; 엔티티', '[대괄호](링크처럼)', '`백틱`', '~~물결~~']) {
    const r = blockEdit(doc, 1, [T(n)]);
    assert.equal(r.ok, true, n);
    assert.equal(parseBlocks(r.text).blocks[1].canon, 'T' + JSON.stringify(n), n);
  }
});

test('코드 안의 백틱, 굵게 안쪽 공백, 링크 주소의 괄호와 공백도 되돌린다', () => {
  assert.equal(treeToMarkdown([C('a`b')]), '``a`b``');
  assert.equal(treeToMarkdown([C('`x`')]), '`` `x` ``');
  assert.equal(treeToMarkdown([T('가'), B(T(' 공백 ')), T('나')]), '가 **공백** 나', '굵게 안쪽 공백은 바깥으로');
  assert.equal(treeToMarkdown([B(T('  '))]), '', '공백뿐인 굵게는 사라진다');
  assert.equal(treeToMarkdown([A('https://a.b/x (1) y', T('가'))]), '[가](https://a.b/x%20%281%29%20y)');
  assert.equal(treeToMarkdown([T('foo #')], 'h'), 'foo \\#');
  // 화면(DOM)의 href 는 이미 퍼센트 부호화되어 있다
  const r = blockEdit('글\n', 0, [A('https://a.b/x%20%281%29', T('링크')), T(' 뒤')]);
  assert.equal(r.ok, true);
  assert.equal(r.text, '[링크](https://a.b/x%20%281%29) 뒤\n');
});

test('되돌릴 수 없는 편집은 거절한다: 사유별', () => {
  const doc = DOC;
  // 편집 불가 블록(표, 그림 든 문단)
  assert.deepEqual(blockEdit(doc, 5, [T('x')]), { ok: false, reason: 'not-editable:kind' });
  assert.deepEqual(blockEdit('![웹](https://a.com/p.png) 글\n', 0, [T('x')]), { ok: false, reason: 'not-editable:img' }, '미리보기에 글자로만 보이는 그림');
  assert.equal(blockEdit(doc, 99, [T('x')]).reason, 'missing');
  // 지원하지 않는 요소(그림, 밑줄 아님의 알 수 없는 태그)
  assert.equal(blockEdit(doc, 10, [T('a'), el('img')]).reason, 'unsupported');
  assert.equal(blockEdit(doc, 10, [el('table', T('x'))]).reason, 'unsupported');
  // 제목 안의 줄바꿈, 코드 안의 줄바꿈
  assert.equal(blockEdit(doc, 0, [T('가'), BR, T('나')]).reason, 'unsupported');
  assert.equal(blockEdit(doc, 10, [C('한 줄\n두 줄')]).reason, 'unsupported');
  // 안전하지 않은 링크 주소
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///c:/a', '', '/상대/경로', 'ftp://x']) assert.equal(blockEdit(doc, 10, [A(bad, T('x'))]).reason, 'unsupported', bad);
  // 모두 지우면 블록이 사라져 구조가 바뀌므로 거절(원본 편집에서 지우도록)
  assert.equal(blockEdit(doc, 10, []).reason, 'empty');
  assert.equal(blockEdit(doc, 10, [T('   ')]).reason, 'empty');
  // 빈 줄을 넣으면 문단이 둘로 갈라진다: 구조가 바뀌므로 거절
  assert.equal(blockEdit(doc, 10, [T('가\n\n나')]).reason, 'structure');
  // 목록 이어진 줄이 있는 블록에서 줄 수를 바꾸면 거절(들여쓰기를 보장할 수 없음)
  assert.equal(blockEdit(doc, 3, [T('항목'), BR, T('가'), BR, T('나')]).reason, 'lines');
  // 구두점과 붙은 굵게는 마크다운으로 다시 읽으면 굵게가 아니다: 다시 변환해 보고 달라서 거절
  const bad = blockEdit(doc, 10, [B(T('“굵게”')), T('글')]);
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'mismatch');
  // 거절되면 원문은 아무것도 안 바뀐다(blockEdit 은 새 글을 돌려줄 뿐 입력을 건드리지 않는다)
  assert.equal(doc, DOC);
});

test('원문이 CRLF 이거나 NUL 이 있으면 블록 편집을 하지 않는다(원본 편집만)', () => {
  assert.equal(parseBlocks('a\r\nb\r\n').ok, false);
  assert.equal(parseBlocks('a\u0000b').ok, false);
  assert.equal(blockEdit('a\r\n', 0, [T('x')]).ok, false);
});

test('안전하지 않은 링크가 든 블록은 편집 가능으로 치지 않는다(제목 있는 링크는 31단계부터 가능)', () => {
  const pb = parseBlocks('[제목 있는](https://a.b "제목")\n\n[상대](./x.md)\n\n[안전](https://a.b)\n\n<https://auto.link> 글\n');
  assert.deepEqual(pb.blocks.map((b) => b.editable), [true, false, true, true]);
  assert.equal(pb.blocks[1].reason, 'link');
});

test('참조 링크와 자동 링크도 되돌려 쓸 수 있으면 직접 링크로 바꾸되 구조는 유지된다', () => {
  const doc = '[참조][r] 글\n\n[r]: https://ref.example/a\n';
  const pb = parseBlocks(doc);
  assert.equal(pb.blocks[0].editable, true);
  const r = blockEdit(doc, 0, [A('https://ref.example/a', T('참조')), T(' 글 수정')]);
  assert.equal(r.ok, true);
  assert.ok(r.text.startsWith('[참조](https://ref.example/a) 글 수정'));
  assert.ok(r.text.endsWith('[r]: https://ref.example/a\n'), '정의 줄은 그대로');
});

test('샘플 마크다운 파일: 모든 편집 가능 블록이 변경 없음으로 왕복하고, 한 블록을 고쳐도 다른 부분은 같다', () => {
  for (const f of ['basic.md', 'malicious.md']) {
    const doc = fs.readFileSync('samples/md/' + f, 'utf8').replace(/\r\n/g, '\n');
    const pb = parseBlocks(doc);
    assert.equal(pb.ok, true, f);
    const eds = pb.blocks.filter((b) => b.editable);
    assert.ok(eds.length > 0, f);
    for (const b of eds) assert.deepEqual(blockEdit(doc, b.index, treeOfBlock(doc, b.index)), { ok: true, changed: false }, f + ' 블록 ' + b.index);
    const b = eds[0];
    const r = blockEdit(doc, b.index, [...treeOfBlock(doc, b.index), T(' (고침)')]);
    if (r.ok) {
      assert.equal(r.text.slice(0, b.from), doc.slice(0, b.from));
      assert.equal(r.text.slice(r.from + r.insert.length), doc.slice(b.to));
    } else assert.ok(/mismatch|structure|unsupported/.test(r.reason), f + ' ' + r.reason);
  }
});

// ---------------------------------------------------------------- 31단계: 그림 문단, 제목 달린 링크
const IMG = (src, alt) => ({ t: 'img', src, alt });
const PNG = 'data:image/png;base64,AAAA';
test('31단계: 그림이 든 문단의 글을 고쳐도 그림(주소, 대체 글, 제목)이 그대로 남는다', () => {
  const doc = '앞\n\n![고양이](' + PNG + ' "제목 \\"따옴\\"") 그림 설명\n\n뒤\n';
  const pb = parseBlocks(doc);
  assert.equal(pb.blocks[1].editable, true);
  const r = blockEdit(doc, 1, [IMG(PNG, '고양이'), T(' 고친 '), { t: 'el', tag: 'strong', kids: [T('설명')] }]);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.text, '앞\n\n![고양이](' + PNG + ' "제목 \\"따옴\\"") 고친 **설명**\n\n뒤\n');
  // 그림을 지우는 것도 된다
  const d = blockEdit(doc, 1, [T('그림 없음')]);
  assert.equal(d.ok, true);
  assert.equal(d.text, '앞\n\n그림 없음\n\n뒤\n');
  // 미리보기에 없는 새 그림 주소는 거절
  assert.equal(blockEdit(doc, 1, [IMG('https://x.com/a.png', 'a'), T('x')]).ok, false);
});

test('31단계: 제목이 달린 링크가 든 문단을 고쳐도 링크 제목이 남는다', () => {
  const doc = '[가](https://a.com "첫 제목") 와 [나](https://b.com "둘째") 끝\n';
  assert.equal(parseBlocks(doc).blocks[0].editable, true);
  const A2 = (href, ...kids) => ({ t: 'el', tag: 'a', href, kids });
  const r2 = blockEdit(doc, 0, [A2('https://a.com', T('가')), T(' 그리고 '), A2('https://b.com', T('나')), T(' 끝')]);
  assert.equal(r2.ok, true, JSON.stringify(r2));
  assert.equal(r2.text, '[가](https://a.com "첫 제목") 그리고 [나](https://b.com "둘째") 끝\n');
  // 링크 하나를 지우면 남은 링크의 제목만 남는다
  const r3 = blockEdit(doc, 0, [T('가 와 '), A2('https://b.com', T('나')), T(' 끝')]);
  assert.equal(r3.ok, true, JSON.stringify(r3));
  assert.equal(r3.text, '가 와 [나](https://b.com "둘째") 끝\n');
});
