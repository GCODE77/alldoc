// 19단계 화면 언어: 사전 일치(ko 키 = en 키 = 소스에서 쓰는 키), 자리표시자 일치, 영어 값에 한글 없음, 언어 고르기.
import test from 'node:test';
import assert from 'node:assert/strict';
import ko from '../src/common/locales/ko.js';
import en from '../src/common/locales/en.js';
import { t, _forceLang, getLang, langFromNavigator, resolveLang, fill, keysOfText } from '../src/common/i18n.js';
import { scanKeys, needsEntry } from '../scripts/i18n_scan.mjs';

const used = [...scanKeys().keys()].filter(needsEntry);
const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('모든 ko 키가 en 에 있고, en 키가 ko 에 있다(서로 같은 집합)', () => {
  const k = Object.keys(ko).sort();
  const e = Object.keys(en).sort();
  assert.deepEqual(k.filter((x) => !(x in en)), [], 'en 에 없는 ko 키');
  assert.deepEqual(e.filter((x) => !(x in ko)), [], 'ko 에 없는 en 키');
  assert.equal(k.length, e.length);
});

test('소스가 쓰는 모든 문구 키가 사전에 있고, 쓰이지 않는 사전 키도 없다', () => {
  assert.ok(used.length > 400, '키 수 ' + used.length);
  assert.deepEqual(used.filter((x) => !(x in en)), [], '사전에 없는 키');
  const set = new Set(used);
  assert.deepEqual(Object.keys(en).filter((x) => !set.has(x)), [], '쓰이지 않는 키');
});

test('영어 값에는 한글이 없고(고유 이름 제외), 비어 있지 않으며, 자리표시자가 키와 같다', () => {
  const bad = [];
  for (const [k, v] of Object.entries(en)) {
    if (typeof v !== 'string' || !v.trim()) bad.push('빈 값: ' + k);
    else if (/[가-힣]/.test(v)) bad.push('한글: ' + k + ' -> ' + v);
    else if (ph(k) !== ph(v)) bad.push('자리표시자: ' + k);
  }
  assert.deepEqual(bad, []);
});

test('t(): 한국어는 원문 그대로(자리표시자 채움), 영어는 사전, 없는 키는 원문', () => {
  _forceLang('ko');
  assert.equal(getLang(), 'ko');
  assert.equal(t('저장'), '저장');
  assert.equal(t('탭 닫기: {name}', { name: 'a.txt' }), '탭 닫기: a.txt');
  _forceLang('en');
  assert.equal(t('저장'), 'Save');
  assert.equal(t('탭 닫기: {name}', { name: 'a.txt' }), 'Close tab: a.txt');
  assert.equal(t('사전에 없는 문구'), '사전에 없는 문구');
  assert.equal(t('{n}개 문서를 저장했습니다 (다운로드 폴더)', { n: 3 }), 'Saved 3 documents (Downloads folder)');
  assert.equal(fill('{a}{b}{a}', { a: 1 }), '1{b}1');
  _forceLang('ko');
});

test('기기 언어: ko 로 시작하면 한국어, 그 밖은 영어, 모르면 한국어. 설정이 우선', () => {
  assert.equal(langFromNavigator({ language: 'ko-KR' }), 'ko');
  assert.equal(langFromNavigator({ languages: ['ko', 'en'], language: 'ko' }), 'ko');
  assert.equal(langFromNavigator({ languages: ['en-US', 'ko'], language: 'en-US' }), 'en');
  assert.equal(langFromNavigator({ language: 'ja' }), 'en');
  assert.equal(langFromNavigator({}), 'ko');
  assert.equal(langFromNavigator(undefined), 'ko');
  assert.equal(resolveLang('en', { language: 'ko-KR' }), 'en');
  assert.equal(resolveLang('ko', { language: 'en-US' }), 'ko');
  assert.equal(resolveLang('auto', { language: 'en-US' }), 'en');
});

test('영어 글자에서 한국어 키 찾기(버튼 아이콘용)', () => {
  assert.ok(keysOfText('Save').includes('저장'));
  assert.ok(keysOfText('Open file').includes('파일 열기'));
  assert.deepEqual(keysOfText('no such text'), []);
});

test('새로 만들기 템플릿은 영어 모드에서 영어 글자로 만들어진다(문서 내용)', async () => {
  // 템플릿 모듈의 라벨은 불러올 때 정해지므로 영어로 강제한 뒤 새 인스턴스로 불러온다
  _forceLang('en');
  const { buildTemplate, TEMPLATES } = await import('../src/newdoc/templates.js?en');
  const r = await buildTemplate('md');
  assert.equal(r.name, 'New document.md');
  assert.ok(new TextDecoder().decode(r.bytes).startsWith('# New document'));
  assert.equal(TEMPLATES.find((x) => x.id === 'mm').label, 'Mind map');
  assert.ok(!/[가-힣]/.test(TEMPLATES.map((x) => x.label).join('')));
  const hw = await buildTemplate('hwpx');
  assert.equal(hw.name, 'New document.hwpx');
  _forceLang('ko');
});

test('t() 를 가리는 지역 변수가 없다(가려지면 화면에서 "t is not a function" 오류)', async () => {
  const { findShadows } = await import('../scripts/i18n_shadow.mjs');
  assert.deepEqual(findShadows(), []);
});
