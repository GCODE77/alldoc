// 42단계: 무료 AI 와 로그인 연결, 한글·워드 문단 고치기, Claude 데스크톱용 플러그인. 실제 전송 없음, 키는 가짜.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import JSZip from 'jszip';
import { buildRequest, createAiStore, listModels, runAi } from '../src/ai/aicore.js';
import { K_PENDING, finishLogin, readCallback, startLogin } from '../src/ai/orlogin.js';
import { PARA_SYSTEM, numberParas, parseParaAnswer, textHunks } from '../src/ai/paraedit.js';
import { buildPlugin } from '../scripts/plugin.mjs';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const json = (d, status = 200) => ({ ok: status < 400, status, json: async () => d });

test('무료 AI: 요금 나는 모델은 저장도 전송도 되지 않고, 키는 OpenRouter 와 함께 쓴다', async () => {
  const st = createAiStore(mem());
  st.setProvider('orfree');
  assert.throws(() => st.setModel('openai/gpt-6.1-terra'), (e) => e.code === 'badmodel');
  const base = { provider: 'orfree', key: 'fake', text: '가', instruction: '나' };
  assert.throws(() => buildRequest({ ...base, model: 'openai/gpt-6.1-terra' }));
  const b = JSON.parse(buildRequest({ ...base, model: st.getModel() }).init.body);
  assert.ok([b.model, ...b.models].every((m) => m === 'openrouter/free' || m.endsWith(':free')));
  st.setKey('fake-or');
  st.setProvider('openrouter');
  assert.equal(st.getKey(), 'fake-or');
  st.setProvider('orfree');
  const list = await listModels({ store: st, fetchImpl: async () => json({ data: [{ id: 'a/paid' }, { id: 'a/x:free' }, { id: 'openrouter/free' }] }) });
  assert.deepEqual(list, ['a/x:free', 'openrouter/free']);
  st.setEnabled(true);
  await assert.rejects(() => runAi({ store: st, confirm: async () => true, text: '가', instruction: '나', fetchImpl: async () => json({}, 429) }), (e) => /무료/.test(e.userMessage));
});

test('로그인 연결: PKCE, 확인 값, 시간 제한, 한 번만 쓰기', async () => {
  const s = mem();
  const u = new URL(await startLogin(s, { callback: 'https://example.org/app/?orlogin=1', now: 1000 }));
  assert.equal(u.origin + u.pathname, 'https://openrouter.ai/auth');
  const p = JSON.parse(s.getItem(K_PENDING));
  assert.equal(u.searchParams.get('code_challenge'), crypto.createHash('sha256').update(p.verifier).digest('base64url'));
  assert.ok(!u.toString().includes(p.verifier), '비밀 값은 주소에 넣지 않는다');
  assert.equal(readCallback('?code=x'), null);
  const cb = readCallback('?orlogin=1&code=abc&state=' + p.state);
  let sent = null;
  const ok = async (url, i) => { sent = { url, body: JSON.parse(i.body) }; return json({ key: 'fake-key' }); };
  await assert.rejects(() => finishLogin(s, { code: 'abc', state: '다른 값', needState: true, fetchImpl: ok, now: 2000 }));
  await assert.rejects(() => finishLogin(s, { ...cb, needState: true, fetchImpl: ok, now: 1000 + 11 * 60000 }));
  assert.equal(sent, null);
  assert.equal(await finishLogin(s, { ...cb, needState: true, fetchImpl: ok, now: 2000 }), 'fake-key');
  assert.deepEqual(sent, { url: 'https://openrouter.ai/api/v1/auth/keys', body: { code: 'abc', code_verifier: p.verifier, code_challenge_method: 'S256' } });
  await assert.rejects(() => finishLogin(s, { ...cb, needState: true, fetchImpl: ok, now: 2000 }));
});

test('문단 답 읽기: 바뀐 문단만, 없는 번호와 겹친 번호와 빈 글은 버린다', () => {
  const ps = ['하나', '  둘 ', '셋', '넷'];
  assert.equal(numberParas(['가\n나', '다']), '[1] 가 나\n[2] 다');
  const r = parseParaAnswer('```\n[1] 하나\n[2] 두울\n[3] \n[9] 없음\n설명\n[4] 가\n[4] 나\n```', ps);
  assert.deepEqual([...r.edits], [[1, '  두울 ']]);
  assert.equal(r.bad, 4);
  assert.equal(parseParaAnswer('[없음]', ps).edits.size, 0);
});

test('글자 차이만 바꾸기: 뒤에서부터 적용하면 새 글과 같다', () => {
  const cases = [['나는 학교에 갔읍니다 그리고 밥을 먹었다', '나는 학교에 갔습니다. 그리고 밥을 먹었다'], ['가 😀 나', '가 😁 나 다'], ['abc', ''], ['', 'x y'], ['a b c d', 'a c x d e']];
  for (const [a, b] of cases) {
    let s = a;
    for (const h of textHunks(a, b)) s = s.slice(0, h.at) + h.ins + s.slice(h.at + h.del);
    assert.equal(s, b);
  }
  assert.ok(textHunks('굵은 말은 그대로 두고 끗', '굵은 말은 그대로 두고 끝').every((h) => h.del <= 1));
});

test('문단 고치기 전송: 문단 규칙을 보내고 개인정보를 가린다', async () => {
  const st = createAiStore(mem());
  st.setEnabled(true); st.setKey('fake');
  let body;
  const r = await runAi({ store: st, paras: true, system: PARA_SYSTEM, confirm: async (n, i) => !i.writing, text: numberParas(['전화 010-1234-5678 임니다']), instruction: '맞춤법', fetchImpl: async (u, i) => { body = i.body; return json({ content: [{ type: 'text', text: '[1] 전화 <<전화_1>> 입니다' }] }); } });
  assert.ok(!body.includes('010-1234-5678') && body.includes('[번호]'));
  assert.equal(r.text, '[1] 전화 010-1234-5678 입니다');
});

test('플러그인: 문서를 만들고 읽으며, 폴더 밖과 덮어쓰기는 막는다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alldoc-'));
  try {
    const out = path.join(dir, 'p.mcpb');
    await buildPlugin(out);
    const z = await JSZip.loadAsync(fs.readFileSync(out));
    const mf = JSON.parse(await z.file('manifest.json').async('string'));
    assert.equal(mf.manifest_version, '0.3');
    const js = path.join(dir, 'index.cjs');
    const code = await z.file('server/index.js').async('string');
    assert.ok(!/require\("(node:)?(https?|net|child_process)"\)/.test(code), '네트워크와 다른 프로그램 실행을 쓰지 않는다');
    fs.writeFileSync(js, code);
    const docs = path.join(dir, '문서');
    fs.mkdirSync(docs);
    fs.writeFileSync(path.join(dir, 'secret.txt'), '비밀');
    const ps = spawn(process.execPath, [js, docs]);
    const wait = new Map();
    let buf = '';
    ps.stdout.setEncoding('utf8').on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); wait.get(m.id)(m); } });
    let id = 0;
    const rpc = (method, params) => new Promise((res) => { wait.set(++id, res); ps.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
    const call = async (name, a) => (await rpc('tools/call', { name, arguments: a })).result;
    try {
      assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
      assert.equal((await rpc('tools/list')).result.tools.length, 3);
      assert.equal((await rpc('prompts/list')).result.prompts.length, 10);
      assert.equal((await rpc('nope')).error.code, -32601);
      const md = '# 제목 & 시험\n\n본문 **굵게**\n\n| 가 | 나 |\n|---|---|\n| 1 | 2 |\n';
      for (const format of ['hwpx', 'docx', 'md']) {
        assert.ok(!(await call('create_document', { title: '../시험', markdown: md, format })).isError);
        const names = (await call('list_documents')).content[0].text.split('\n');
        const name = names.find((n) => n.endsWith('.' + format));
        const text = (await call('read_document', { file: name })).content[0].text;
        assert.ok(text.includes('제목 & 시험') && text.includes('굵게') && text.includes('2'), format + text);
      }
      await call('create_document', { title: '../시험', markdown: 'x', format: 'md' });
      assert.equal(fs.readdirSync(docs).filter((n) => n.endsWith('.md')).length, 2, '덮어쓰지 않는다');
      assert.deepEqual(fs.readdirSync(dir).sort(), ['index.cjs', 'p.mcpb', 'secret.txt', '문서'].sort(), '폴더 밖에 만들지 않는다');
      for (const f of ['../secret.txt', '..\\secret.txt', path.join(dir, 'secret.txt')]) assert.equal((await call('read_document', { file: f })).isError, true);
    } finally { ps.kill(); await new Promise((r) => ps.once('close', r)); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('안드로이드 앱이 채팅 사이트와 로그인 주소를 열 수 있다', async () => {
  const { CHAT_SITES } = await import('../src/ai/aiwrite.js');
  const java = fs.readFileSync('android/app/src/main/java/kr/docedit/app/DocBridgePlugin.java', 'utf8');
  for (const s of CHAT_SITES) assert.ok(java.includes('url.equals("' + s.url + '")'), s.url);
});
