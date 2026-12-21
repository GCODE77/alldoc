// 32단계 AI: 개인정보 가리기와 @ 참고 문서. 실제 전송 없이 가짜 fetch 로만 시험한다(AI 키도 가짜).
import test from 'node:test';
import assert from 'node:assert/strict';
import { pseudonymize, restorePseudo, runAi, buildRequest } from '../src/ai/aicore.js';

const store = (pseudo = true) => ({ isEnabled: () => true, hasKey: () => true, getKey: () => 'sk-fake', getModel: () => 'm', isPseudo: () => pseudo });

test('개인정보 가리기: 주민번호, 카드, 이메일, 전화를 표시로 바꾸고, 같은 값은 같은 표시, 되돌리면 원문', () => {
  const src = ['연락처 010-1234-5678 / a.b@c.co.kr / 900101-1234567 / 1234-5678-9012-3456 / 다시 010-1234-5678', '참고 a.b@c.co.kr, 02-123-4567'];
  const r = pseudonymize(src);
  assert.equal(r.count, 5);
  for (const s of r.texts) assert.ok(!/010-1234|a\.b@|900101|1234-5678-9012|02-123/.test(s), s);
  assert.ok(r.texts[1].includes('<<이메일_1>>'), '문서가 달라도 같은 값은 같은 표시');
  assert.deepEqual(r.texts.map((s) => restorePseudo(s, r.map)), src);
  // 원문에 표시 모양 글이 이미 있으면 가리지 않는다(되돌릴 때 섞이지 않게)
  assert.equal(pseudonymize(['<<전화_1>> 010-1234-5678']).skipped, true);
  // 평범한 숫자, 날짜, 금액은 건드리지 않는다
  assert.equal(pseudonymize(['2026-12-13 회의, 금액 1,234,000원, 쪽 12']).count, 0);
});

test('runAi: 가린 글만 보내고 결과는 되돌리며, @ 참고 문서를 reference 로 붙인다', async () => {
  let sent = null;
  let asked = null;
  const fetchImpl = async (u, init) => {
    sent = JSON.parse(init.body);
    const content = sent.messages[0].content;
    const doc = /<document>\n([\s\S]*)\n<\/document>/.exec(content)[1];
    return { ok: true, json: async () => ({ content: [{ type: 'text', text: doc.toUpperCase().replace(/<<([^>]+)>>/g, (m) => m.replace(/[A-Z]/g, (c) => c.toLowerCase())) + ' 끝' }], stop_reason: 'end_turn' }) };
  };
  const r = await runAi({ store: store(true), fetchImpl, confirm: async (n, info) => { asked = info; return true; }, text: 'mail me: x@y.com', instruction: '대문자로', refs: [{ name: '참고.md', text: '전화 010-9999-8888' }] });
  const body = sent.messages[0].content;
  assert.ok(!body.includes('x@y.com') && !body.includes('010-9999-8888'), '원래 값은 보내지 않는다');
  assert.ok(body.includes('<reference name="참고.md">'));
  assert.deepEqual(asked, { refs: ['참고.md'], hidden: 2, skipped: false });
  assert.equal(r.text, 'MAIL ME: x@y.com 끝');
  assert.equal(r.hidden, 2);
  // 끄면 그대로 보낸다
  await runAi({ store: store(false), fetchImpl, confirm: async () => true, text: 'x@y.com', instruction: 'a' });
  assert.ok(sent.messages[0].content.includes('x@y.com'));
});

test('참고 문서 이름의 따옴표와 꺾쇠는 태그를 깨지 않게 바꾼다', () => {
  const q = buildRequest({ key: 'k', model: 'm', text: 'a', instruction: 'b', refs: [{ name: 'a"><x', text: 'r' }] });
  assert.ok(JSON.parse(q.init.body).messages[0].content.startsWith('<reference name="a___x">'));
});
