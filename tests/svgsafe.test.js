import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SVG_NS, safeColor, safeLink, safeNum, safeText, svgEl } from '../src/common/svgsafe.js';

// node 에는 DOM 이 없어서 필요한 만큼만 흉내 낸 문서를 넣는다
function fakeDoc() {
  return {
    createElementNS(ns, tag) {
      const attrs = {};
      return { ns, tag, attrs, textContent: '', setAttribute(k, v) { attrs[k] = String(v); } };
    },
  };
}

test('safeColor: 허용 형식', () => {
  for (const c of ['#fff', '#FFFF', '#1e3a8a', '#1e3a8aff', 'red', 'RebeccaPurple', 'none', 'transparent', 'rgb(1,2,3)', 'rgba(255, 0, 0, 0.5)', 'rgb(10% 20% 30%)', ' #abc ']) {
    assert.equal(safeColor(c, 'X'), c.trim(), c);
  }
});

test('safeColor: 악성과 비정상 입력은 fallback', () => {
  const bad = [
    'url(javascript:alert(1))', 'url(#x)', 'URL(https://evil.example/a.png)', 'red; background:url(x)', 'red"onload="alert(1)', '#12', '#12345', '#ggg',
    'var(--x)', 'expression(alert(1))', 'javascript:alert(1)', 'rgb(1,2,3', 'rgb(url(x),1,2)', 'notacolor', '', '   ', '<script>', "red'", 'calc(1+1)', 'x'.repeat(200),
    null, undefined, 123, {}, ['red'],
  ];
  for (const c of bad) assert.equal(safeColor(c, 'FB'), 'FB', String(c));
  assert.equal(safeColor('url(x)'), 'none');
});

test('safeText: 제어문자와 양방향 문자 제거, 길이 제한, 태그는 글자 그대로(해석은 textContent 가 막는다)', () => {
  assert.equal(safeText('a\u0000b\u0007c‮d'), 'abcd');
  assert.equal(safeText('줄1\n줄2\t끝'), '줄1\n줄2\t끝');
  assert.equal(safeText(null), '');
  assert.equal(safeText(undefined), '');
  assert.equal(safeText(42), '42');
  assert.equal(safeText('x'.repeat(10), 4), 'xxxx');
  assert.equal(safeText('</text><script>alert(1)</script>'), '</text><script>alert(1)</script>');
});

test('safeNum 과 safeLink', () => {
  assert.equal(safeNum('12.5'), 12.5);
  assert.equal(safeNum('1e3'), 1000);
  assert.equal(safeNum('abc', 7), 7);
  assert.equal(safeNum(NaN, 3), 3);
  assert.equal(safeNum(Infinity, 3), 3);
  assert.equal(safeNum('12px', 0), 0);
  assert.equal(safeLink('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(safeLink('mailto:a@b.co'), 'mailto:a@b.co');
  for (const l of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '//evil.example', 'https://a.com/"onclick=', ' ', null, 5]) assert.equal(safeLink(l), null, String(l));
});

test('svgEl: 네임스페이스 요소를 만들고 글은 textContent 로만 넣는다', () => {
  const doc = fakeDoc();
  const e = svgEl('text', { x: 10, y: 20, fill: '#123456' }, '</text><script>alert(1)</script>', doc);
  assert.equal(e.ns, SVG_NS);
  assert.equal(e.tag, 'text');
  assert.equal(e.textContent, '</text><script>alert(1)</script>');
  assert.deepEqual(e.attrs, { x: '10', y: '20', fill: '#123456' });
});

test('svgEl: 허용하지 않는 태그는 던진다', () => {
  const doc = fakeDoc();
  for (const t of ['script', 'foreignObject', 'image', 'use', 'style', 'a', 'iframe', 'animate', 'set', 'SCRIPT', 'text onload=x']) {
    assert.throws(() => svgEl(t, {}, undefined, doc), /허용하지 않는/, t);
  }
});

test('svgEl: on* 속성, href, style, 악성 색은 만들어지지 않는다', () => {
  const doc = fakeDoc();
  const e = svgEl('rect', {
    x: 1, onload: 'alert(1)', onclick: 'x()', onmouseover: 'x', href: 'javascript:alert(1)', 'xlink:href': 'javascript:alert(1)', style: 'fill:url(x)',
    fill: 'url(javascript:alert(1))', stroke: 'red;x', 'stroke-width': 2, transform: 'url(x)', d: 'M0 0 javascript:x',
  }, undefined, doc);
  assert.deepEqual(e.attrs, { x: '1', fill: 'none', stroke: 'none', 'stroke-width': '2' });
  for (const k of Object.keys(e.attrs)) assert.ok(!/^on/i.test(k) && !/href|style/i.test(k));
});

test('svgEl: 화살표 marker 는 같은 문서 안의 #id 만', () => {
  const doc = fakeDoc();
  const ok = svgEl('line', { 'marker-end': 'url(#arrow)' }, undefined, doc);
  assert.equal(ok.attrs['marker-end'], 'url(#arrow)');
  const bad = svgEl('line', { 'marker-end': 'url(https://evil.example/x.svg#a)', 'marker-start': 'url(javascript:alert(1))' }, undefined, doc);
  assert.deepEqual(bad.attrs, {});
});

test('svgEl: 숫자가 아닌 값(NaN, Infinity)은 속성으로 넣지 않는다', () => {
  const doc = fakeDoc();
  const e = svgEl('circle', { cx: NaN, cy: Infinity, r: 5 }, undefined, doc);
  assert.deepEqual(e.attrs, { r: '5' });
});

test('소스 점검: svgsafe.js 는 innerHTML 이나 문자열 조립을 쓰지 않는다', () => {
  const src = readFileSync(new URL('../src/common/svgsafe.js', import.meta.url), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|DOMParser|document\.write/.test(src.replace(/\/\/.*$/gm, '')));
});
