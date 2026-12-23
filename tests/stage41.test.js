// 41단계: 뮤즈 연결, 연결 확인, 복사해서 쓰기, 글쓰기 스킬, 마크다운 -> 한글/워드. 실제 전송 없음, 키는 가짜.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import JSZip from 'jszip';
import { PROVIDERS, buildCopyPrompt, buildRequest, createAiStore, listModels, parseResponse, restorePseudo, runAi } from '../src/ai/aicore.js';
import { WRITE_SKILLS, WRITE_SYSTEM, asWriteSkill, buildWriteInstruction, cleanAnswer, parseSkillMd, titleOf } from '../src/ai/skills.js';
import { mdBlocks, mdToDocx, mdToHwpx } from '../src/newdoc/mdoffice.js';
import { initSync, HwpDocument } from '@rhwp/core';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const ready = (p) => { const s = createAiStore(mem()); s.setEnabled(true); s.setProvider(p); if (p !== 'ollama') s.setKey('fake-key'); return s; };
const json = (d, status = 200) => ({ ok: status < 400, status, json: async () => d });
const MD = '# 제목 & <시험>\n\n첫 문단 **굵게** *기울임* 끝\n\n## 소제목\n\n- 하나\n- 둘\n  - 둘의 안\n\n1. 가\n2. 나\n\n| 항목 | 값 |\n|---|---|\n| 사과 | 3 |\n| 배 | **5** |\n\n마지막 문단\n';

test('뮤즈: OpenAI 호환 주소와 머리말, 안내 순서가 있는 공급자', () => {
  const r = buildRequest({ provider: 'meta', key: 'fake-key', model: 'muse-spark-1.3', text: '문서', instruction: '지시' });
  assert.equal(r.url, 'https://api.meta.ai/v1/chat/completions');
  assert.equal(r.init.headers.authorization, 'Bearer fake-key');
  assert.equal(JSON.parse(r.init.body).messages.length, 2);
  for (const p of PROVIDERS) { assert.ok(p.steps.length >= 3, p.id); assert.match(p.keyUrl, /^https:\/\//); }
});

test('거절된 답은 빈 결과나 정상 결과로 다루지 않는다', async () => {
  assert.equal(parseResponse('anthropic', { content: [], stop_reason: 'refusal' }).refused, true);
  assert.equal(parseResponse('openai', { output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] }).refused, true);
  assert.equal(parseResponse('gemini', { promptFeedback: { blockReason: 'SAFETY' } }).refused, true);
  assert.equal(parseResponse('meta', { choices: [{ message: { content: 'x' }, finish_reason: 'content_filter' }] }).refused, true);
  await assert.rejects(() => runAi({ store: ready('anthropic'), confirm: async () => true, text: 'a', instruction: 'b', fetchImpl: async () => json({ content: [{ type: 'text', text: '반쪽' }], stop_reason: 'refusal' }) }), (e) => e.code === 'refused');
});

test('연결 확인: 공급자마다 맞는 주소, 키는 머리말에만, 문서 글은 보내지 않는다', async () => {
  const data = {
    anthropic: { data: [{ id: 'claude-opus-5-6' }, { id: 'other' }] }, openai: { data: [{ id: 'gpt-6.1-terra' }, { id: 'gpt-image-9' }, { id: 'whisper-1' }] },
    gemini: { models: [{ name: 'models/gemini-helium', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-embed', supportedGenerationMethods: ['embedContent'] }] },
    meta: { data: [{ id: 'muse-spark-1.3' }] }, openrouter: { data: [{ id: 'meta/muse-spark-1.3' }, { id: 'a/b:batch' }] }, orfree: { data: [{ id: 'openai/gpt-6.1-terra' }, { id: 'a/b:free' }] }, ollama: { models: [{ name: 'llama3.2' }] },
  };
  const want = { anthropic: ['claude-opus-5-6'], openai: ['gpt-6.1-terra'], gemini: ['gemini-helium'], meta: ['muse-spark-1.3'], openrouter: ['meta/muse-spark-1.3'], orfree: ['a/b:free'], ollama: ['llama3.2'] };
  for (const p of PROVIDERS) {
    const calls = [];
    const got = await listModels({ store: ready(p.id), fetchImpl: async (u, i) => { calls.push([u, i]); return json(data[p.id]); } });
    assert.deepEqual(got, want[p.id], p.id);
    for (const [u, i] of calls) { assert.equal(new URL(u).host, p.host); assert.ok(!u.includes('fake-key')); assert.equal(i.body, undefined); }
  }
  // OpenRouter: 목록은 공개라 틀린 키를 먼저 걸러야 한다
  await assert.rejects(() => listModels({ store: ready('openrouter'), fetchImpl: async (u) => (u.endsWith('/key') ? json({}, 401) : json(data.openrouter)) }), (e) => e.code === 'http401');
  await assert.rejects(() => listModels({ store: ready('gemini'), fetchImpl: async () => json({}, 400) }), (e) => /키/.test(e.userMessage));
});

test('새 글쓰기: 문서 없이 지시와 자료만, 빈칸의 개인정보도 가리고 되돌린다', async () => {
  const s = WRITE_SKILLS.find((x) => x.id === 'w-email');
  const instruction = buildWriteInstruction(s, { topic: '문의는 hong@example.com 으로' });
  let sent = '';
  let info = null;
  const r = await runAi({ store: ready('anthropic'), system: WRITE_SYSTEM, text: '', instruction, refs: [{ name: '자료', text: '전화 010-1234-5678' }], confirm: async (n, i) => { info = i; return true; }, fetchImpl: async (u, i) => { sent = i.body; return json({ content: [{ type: 'text', text: '# 메일\n<<이메일_1>>' }], stop_reason: 'end_turn' }); } });
  assert.ok(!sent.includes('hong@example.com') && !sent.includes('010-1234-5678'));
  assert.equal(JSON.parse(sent).system, WRITE_SYSTEM);
  assert.ok(!JSON.parse(sent).messages[0].content.includes('<document>'));
  assert.equal(info.hidden, 2);
  assert.equal(info.writing, true);
  assert.equal(r.text, '# 메일\nhong@example.com');
  assert.throws(() => buildWriteInstruction(s, { topic: '  ' }), (e) => e.code === 'noinstr');
  assert.equal(new Set(WRITE_SKILLS.map((x) => x.id)).size, WRITE_SKILLS.length);
});

test('복사해서 쓰기: 개인정보를 가린 글을 만들고 되붙인 답에서 되돌린다', () => {
  const q = buildCopyPrompt({ text: '연락 010-1234-5678', instruction: '고쳐' });
  assert.ok(!q.prompt.includes('010-1234-5678') && q.prompt.includes('<<전화_1>>') && q.prompt.includes('고쳐'));
  assert.equal(restorePseudo('답 <<전화_1>>', q.map), '답 010-1234-5678');
  assert.throws(() => buildCopyPrompt({ text: 'a', instruction: ' ' }), (e) => e.code === 'noinstr');
});

test('답 정리: 전체를 감싼 코드 블록만 벗긴다', () => {
  assert.equal(cleanAnswer('```markdown\n# 가\n```\n'), '# 가');
  assert.equal(cleanAnswer('```\na\n```\n글\n```\nb\n```'), '```\na\n```\n글\n```\nb\n```');
  assert.equal(titleOf('머리\n## **제목** 줄'), '제목 줄');
});

test('SKILL.md 읽기: 머리말, 여러 줄 설명, 머리말 없는 파일, 잘못된 파일', () => {
  const s = parseSkillMd('\ufeff---\r\nname: "weekly-report"\r\ndescription: >\r\n  주간 보고를\r\n  씁니다\r\nlicense: MIT\r\n---\r\n# 방법\r\n표로 쓴다\r\n');
  assert.deepEqual(s, { name: 'weekly-report', description: '주간 보고를 씁니다', instruction: '# 방법\n표로 쓴다' });
  assert.equal(parseSkillMd('# 내 스킬\n지시').name, '내 스킬');
  assert.throws(() => parseSkillMd('그냥 글'), (e) => e.code === 'skill');
  assert.throws(() => parseSkillMd('---\nname: a\n---\n' + 'x'.repeat(20001)), (e) => e.code === 'skill');
  const st = createAiStore(mem());
  const long = 'x'.repeat(15000);
  assert.equal(asWriteSkill(st.addSkill('긴 것', long)).ins.length, 15000, '긴 지시문이 잘리지 않는다');
});

test('마크다운 블록: 제목, 굵게, 겹친 목록, 표. 스크립트는 들어오지 않는다', () => {
  const b = mdBlocks(MD);
  const txt = (x) => x.runs.map((r) => r.text).join('');
  assert.deepEqual(b.filter((x) => x.type === 'p').map((x) => [x.level, x.indent, txt(x)]), [
    [1, 0, '제목 & <시험>'], [0, 0, '첫 문단 굵게 기울임 끝'], [2, 0, '소제목'], [0, 1, '• 하나'], [0, 1, '• 둘'], [0, 2, '• 둘의 안'], [0, 1, '1. 가'], [0, 1, '2. 나'], [0, 0, '마지막 문단'],
  ]);
  assert.deepEqual(b.find((x) => x.type === 'table').rows.map((r) => r.map((c) => c.map((y) => y.text).join(''))), [['항목', '값'], ['사과', '3'], ['배', '5']]);
  assert.ok(!JSON.stringify(mdBlocks('<script>alert(1)</script>\n\n글')).includes('"b":true'));
});

test('워드 문서: 제목 스타일, 표, 글자가 들어간다', async () => {
  const z = await JSZip.loadAsync(await mdToDocx(MD));
  const x = await z.file('word/document.xml').async('string');
  assert.match(x, /w:pStyle w:val="Heading1"/);
  assert.equal((x.match(/<w:tr>/g) || []).length, 3);
  assert.ok(x.includes('제목 &amp; &lt;시험&gt;') && x.includes('<w:b/>') && x.includes('<w:i/>'));
});

test('한글 문서: 한글 엔진이 열고 글, 표가 맞으며 HWP 로도 바꿀 수 있다', async () => {
  initSync({ module: fs.readFileSync('node_modules/@rhwp/core/rhwp_bg.wasm') });
  const doc = new HwpDocument(await mdToHwpx(MD, { title: '시험' }));
  assert.equal(doc.getSourceFormat(), 'hwpx');
  const paras = Array.from({ length: doc.getParagraphCount(0) }, (_, p) => { const n = doc.getParagraphLength(0, p); return n ? doc.getTextRange(0, p, 0, n) : ''; }).filter((s) => s.trim());
  assert.deepEqual(paras, ['제목 & <시험>', '첫 문단 굵게 기울임 끝', '소제목', '• 하나', '• 둘', '• 둘의 안', '1. 가', '2. 나', '마지막 문단']);
  assert.equal(JSON.parse(doc.getControls()).filter((c) => String(c.ctrlId).trim() === 'tbl').length, 1);
  const h = JSON.parse(doc.getCharPropertiesAt(0, 0, 0));
  assert.equal(h.bold, true);
  const { writeHwp } = await import('../src/hwp/hwpsave.js');
  const r = await writeHwp({ HwpDocument }, doc, 'hwp', null);
  assert.equal(r.bytes[0], 0xd0);
  assert.equal(r.losses, 0);
});
