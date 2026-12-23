// 33단계 AI 공급자: 요청 모양, 응답 읽기, 저장소(공급자별 키·모델), CSP. 실제 전송 없음, 키는 가짜.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildRequest, parseResponse, runAi, createAiStore, PROVIDERS, DEFAULT_MODEL } from '../src/ai/aicore.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('요청 모양: OpenAI, OpenRouter, Ollama, Gemini, Anthropic', () => {
  const base = { key: 'fake-key', model: 'mdl', text: '문서', instruction: '지시' };
  const o = buildRequest({ ...base, provider: 'openai' });
  assert.equal(o.url, 'https://api.openai.com/v1/responses');
  assert.equal(o.init.headers.authorization, 'Bearer fake-key');
  const ob = JSON.parse(o.init.body);
  assert.equal(ob.model, 'mdl');
  assert.equal(ob.store, false, 'OpenAI 에 답을 보관하지 않게 한다');
  assert.ok(ob.instructions.length > 0);
  assert.ok(ob.input.includes('<document>\n문서\n</document>'));
  const r = buildRequest({ ...base, provider: 'openrouter' });
  assert.equal(r.url, 'https://openrouter.ai/api/v1/chat/completions');
  const l = buildRequest({ ...base, provider: 'ollama' });
  assert.equal(l.url, 'http://localhost:11434/api/chat');
  assert.equal(l.init.headers.authorization, undefined, 'Ollama 에는 키를 보내지 않는다');
  assert.equal(JSON.parse(l.init.body).stream, false);
  const g = buildRequest({ ...base, provider: 'gemini' });
  assert.equal(g.url, 'https://generativelanguage.googleapis.com/v1beta/models/mdl:generateContent');
  assert.equal(g.init.headers['x-goog-api-key'], 'fake-key');
  assert.ok(!g.url.includes('fake-key'), '키는 주소에 넣지 않는다');
  assert.throws(() => buildRequest({ ...base, model: '../x', provider: 'gemini' }));
  assert.equal(buildRequest({ ...base, provider: 'anthropic' }).url, 'https://api.anthropic.com/v1/messages');
});

test('응답 읽기와 잘림 표시', () => {
  assert.deepEqual(parseResponse('openai', { output: [{ type: 'reasoning', summary: [] }, { type: 'message', content: [{ type: 'output_text', text: 'A' }] }], incomplete_details: { reason: 'max_output_tokens' } }), { out: 'A', truncated: true });
  assert.deepEqual(parseResponse('openrouter', { choices: [{ message: { content: 'B' }, finish_reason: 'stop' }] }), { out: 'B', truncated: false });
  assert.deepEqual(parseResponse('ollama', { message: { content: 'C' }, done_reason: 'stop' }), { out: 'C', truncated: false });
  assert.deepEqual(parseResponse('gemini', { candidates: [{ content: { parts: [{ text: '생각', thought: true }, { text: 'D' }, { text: 'E' }] }, finishReason: 'MAX_TOKENS' }] }), { out: 'DE', truncated: true });
  assert.deepEqual(parseResponse('anthropic', { content: [{ type: 'text', text: 'F' }], stop_reason: 'end_turn' }), { out: 'F', truncated: false });
  assert.deepEqual(parseResponse('openai', {}), { out: '', truncated: false });
});

test('저장소: 공급자마다 키와 모델을 따로 기억하고, Anthropic 예전 키는 그대로 쓴다', () => {
  const s = mem();
  s.setItem('alldoc.ai.key', 'old-anthropic');
  const st = createAiStore(s);
  assert.equal(st.getProvider(), 'anthropic');
  assert.equal(st.getKey(), 'old-anthropic');
  assert.equal(st.getModel(), DEFAULT_MODEL);
  st.setProvider('openai');
  assert.equal(st.hasKey(), false);
  st.setKey('fake-openai');
  assert.equal(st.getModel(), PROVIDERS.find((p) => p.id === 'openai').defaultModel);
  st.setModel('my-model-1');
  assert.equal(st.getModel(), 'my-model-1');
  assert.throws(() => st.setModel('나쁜 이름 <x>'));
  st.setProvider('ollama');
  assert.equal(st.hasKey(), true, 'Ollama 는 키가 없어도 된다');
  st.setProvider('anthropic');
  assert.equal(st.getKey(), 'old-anthropic');
  st.setProvider('openai');
  assert.equal(st.getKey(), 'fake-openai');
  st.setProvider('없는것');
  assert.equal(st.getProvider(), 'openai');
});

test('runAi: 고른 공급자로 보내고 결과를 읽는다(가짜 응답)', async () => {
  const s = mem();
  const st = createAiStore(s);
  st.setEnabled(true);
  st.setProvider('gemini');
  st.setKey('fake-gemini');
  let url = '';
  const r = await runAi({ store: st, confirm: async () => true, text: '가', instruction: '나', pseudo: false, fetchImpl: async (u) => { url = u; return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '결과' }] } }] }) }; } });
  assert.ok(url.startsWith('https://generativelanguage.googleapis.com/'));
  assert.equal(r.text, '결과');
});

test('CSP: 승인한 공급자 주소만 connect-src 에 있다', () => {
  const v = fs.readFileSync('vite.config.js', 'utf8');
  const line = /"connect-src ([^"]+)"/.exec(v)[1];
  const hosts = line.split(/\s+/).filter((x) => /^https?:/.test(x));
  assert.deepEqual(hosts.sort(), ['http://127.0.0.1:11434', 'http://localhost:11434', 'https://api.anthropic.com', 'https://api.meta.ai', 'https://api.openai.com', 'https://generativelanguage.googleapis.com', 'https://openrouter.ai'].sort());
});
