// 16단계 AI 도우미 핵심 논리 시험. fetch 는 가짜이고 실제 네트워크는 쓰지 않는다. 키는 가짜 값만 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_ENDPOINT, AI_VERSION, MAX_TOKENS, AiError, BUILTIN_SKILLS, DEFAULT_MODEL, createAiStore, createEditSession, diffLines, runAi } from '../src/ai/aicore.js';

const FAKE = 'sk-test-xxx-1234567890';

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}
function mockFetch(handler) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init }); return handler(url, init); };
  f.calls = calls;
  return f;
}
const okRes = (text, extra = {}) => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn', ...extra }) });
const errRes = (status) => ({ ok: false, status, json: async () => ({ error: { message: 'invalid x-api-key ' + FAKE } }) });
function ready() {
  const store = createAiStore(memStorage());
  store.setEnabled(true);
  store.setKey(FAKE);
  return store;
}

test('키가 없거나 꺼져 있으면 전송 0건', async () => {
  const f = mockFetch(() => okRes('x'));
  const store = createAiStore(memStorage());
  await assert.rejects(() => runAi({ store, fetchImpl: f, confirm: async () => true, text: '안녕', instruction: '고쳐' }), (e) => e instanceof AiError && e.code === 'nokey');
  store.setKey(FAKE); // 키만 있고 꺼짐
  await assert.rejects(() => runAi({ store, fetchImpl: f, confirm: async () => true, text: '안녕', instruction: '고쳐' }), (e) => e.code === 'nokey');
  store.setEnabled(true);
  store.clearKey(); // 켜졌지만 키 없음
  await assert.rejects(() => runAi({ store, fetchImpl: f, confirm: async () => true, text: '안녕', instruction: '고쳐' }), (e) => e.code === 'nokey');
  assert.equal(f.calls.length, 0);
});

test('확인에서 거절하면 전송 0건', async () => {
  const f = mockFetch(() => okRes('x'));
  const r = await runAi({ store: ready(), fetchImpl: f, confirm: async () => false, text: '안녕', instruction: '고쳐' });
  assert.equal(r.status, 'cancelled');
  assert.equal(f.calls.length, 0);
});

test('확인에는 글자 수가 전달되고 승인 뒤에만 전송한다', async () => {
  const f = mockFetch(() => okRes('결과'));
  let asked = -1;
  const r = await runAi({ store: ready(), fetchImpl: f, confirm: async (n) => { asked = n; assert.equal(f.calls.length, 0); return true; }, text: '가나다라마', instruction: '고쳐' });
  assert.equal(asked, 5);
  assert.equal(r.status, 'ok');
  assert.equal(r.text, '결과');
  assert.equal(f.calls.length, 1);
});

test('요청 주소, 헤더, 본문', async () => {
  const f = mockFetch(() => okRes('결과'));
  const store = ready();
  store.setModel('claude-haiku-5-5');
  await runAi({ store, fetchImpl: f, confirm: async () => true, text: '원문 내용', instruction: '요약해' });
  const { url, init } = f.calls[0];
  assert.equal(url, AI_ENDPOINT);
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['x-api-key'], FAKE);
  assert.equal(init.headers['anthropic-version'], AI_VERSION);
  assert.equal(init.headers['anthropic-version'], '2023-06-01');
  assert.equal(init.headers['content-type'], 'application/json');
  assert.equal(init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  const body = JSON.parse(init.body);
  assert.equal(body.model, 'claude-haiku-5-5');
  assert.equal(body.max_tokens, MAX_TOKENS);
  assert.equal(body.max_tokens, 16000);
  assert.equal(body.messages.length, 1);
  assert.equal(body.messages[0].role, 'user');
  assert.ok(body.messages[0].content.includes('원문 내용') && body.messages[0].content.includes('요약해'));
  assert.ok(!init.body.includes(FAKE), '키는 본문에 들어가지 않는다');
});

test('기본 모델과 잘못된 모델 값', () => {
  const store = createAiStore(memStorage());
  assert.equal(store.getModel(), DEFAULT_MODEL);
  assert.equal(DEFAULT_MODEL, 'claude-sonnet-5-6');
  store.setModel('evil-model');
  assert.equal(store.getModel(), DEFAULT_MODEL);
  store.setModel('claude-opus-5-5');
  assert.equal(store.getModel(), 'claude-opus-5-5');
});

test('오류 문구에 키가 들어가지 않고 한국어 안내가 나온다', async () => {
  const cases = [[401, /API 키/], [403, /API 키/], [429, /한도|많/], [500, /서버/], [529, /서버/], [400, /받아들/]];
  for (const [status, re] of cases) {
    const f = mockFetch(() => errRes(status));
    await assert.rejects(
      () => runAi({ store: ready(), fetchImpl: f, confirm: async () => true, text: '안녕', instruction: '고쳐' }),
      (e) => {
        assert.ok(e instanceof AiError);
        assert.match(e.userMessage, re);
        assert.ok(!e.message.includes(FAKE) && !e.userMessage.includes(FAKE) && !String(e.stack).includes(FAKE), '키 노출 없음');
        return true;
      },
    );
  }
  // 네트워크 오류: 원인 문구에 키가 있어도 그대로 옮기지 않는다
  const net = mockFetch(() => { throw new TypeError('Failed to fetch ' + FAKE); });
  await assert.rejects(
    () => runAi({ store: ready(), fetchImpl: net, confirm: async () => true, text: '안녕', instruction: '고쳐' }),
    (e) => e.code === 'network' && /인터넷/.test(e.userMessage) && !e.message.includes(FAKE) && !String(e.stack).includes(FAKE),
  );
  // 오프라인이면 요청하지 않는다
  const f = mockFetch(() => okRes('x'));
  await assert.rejects(() => runAi({ store: ready(), fetchImpl: f, confirm: async () => true, text: '안녕', instruction: '고쳐', isOnline: () => false }), (e) => e.code === 'offline');
  assert.equal(f.calls.length, 0);
});

test('빈 결과, 잘린 결과, 너무 큰 문서, 빈 지시', async () => {
  const f1 = mockFetch(() => ({ ok: true, status: 200, json: async () => ({ content: [] }) }));
  await assert.rejects(() => runAi({ store: ready(), fetchImpl: f1, confirm: async () => true, text: 'a', instruction: 'b' }), (e) => e.code === 'empty-result');
  const f2 = mockFetch(() => okRes('절반', { stop_reason: 'max_tokens' }));
  const r = await runAi({ store: ready(), fetchImpl: f2, confirm: async () => true, text: 'a', instruction: 'b' });
  assert.equal(r.truncated, true);
  const f3 = mockFetch(() => okRes('x'));
  await assert.rejects(() => runAi({ store: ready(), fetchImpl: f3, confirm: async () => true, text: 'a'.repeat(100001), instruction: 'b' }), (e) => e.code === 'toobig');
  await assert.rejects(() => runAi({ store: ready(), fetchImpl: f3, confirm: async () => true, text: 'a', instruction: '  ' }), (e) => e.code === 'noinstr');
  assert.equal(f3.calls.length, 0);
});

test('키는 저장소에만 들어가고 지우면 사라진다', () => {
  const st = memStorage();
  const store = createAiStore(st);
  store.setKey('  ' + FAKE + '  ');
  assert.equal(store.getKey(), FAKE);
  assert.ok(store.hasKey());
  assert.throws(() => store.setKey('sk 한글 키'), (e) => e.code === 'badkey' && !e.message.includes('한글 키'));
  store.clearKey();
  assert.equal(store.hasKey(), false);
  assert.equal(store.getKey(), '');
  assert.equal([...st._m.values()].some((v) => v.includes(FAKE)), false);
});

test('적용 뒤 되돌리면 원문과 정확히 같다', () => {
  const original = '첫 줄\r\n  둘째 줄  \n\n끝 ✓\t';
  let text = original;
  const viewer = { getText: () => text, setText: (t) => { text = t; } };
  const s = createEditSession(viewer);
  assert.equal(s.canUndo(), false);
  s.apply('전혀 다른 글');
  assert.equal(text, '전혀 다른 글');
  assert.equal(s.canUndo(), true);
  assert.equal(s.undo(), true);
  assert.equal(text, original);
  assert.equal(s.canUndo(), false);
  assert.equal(s.undo(), false);
});

test('스킬 CRUD', () => {
  const store = createAiStore(memStorage());
  assert.deepEqual(store.listSkills().map((s) => s.name), ['맞춤법 고치기', '요약하기', '공손하게 바꾸기']);
  assert.equal(BUILTIN_SKILLS.length, 3);
  const a = store.addSkill(' 영어로 ', ' 영어로 번역해 주세요 ');
  assert.equal(a.name, '영어로');
  assert.equal(a.instruction, '영어로 번역해 주세요');
  assert.equal(store.listSkills().length, 4);
  store.updateSkill(a.id, '영문 번역', '자연스러운 영어로 번역');
  const got = store.listSkills().find((s) => s.id === a.id);
  assert.equal(got.name, '영문 번역');
  assert.equal(got.instruction, '자연스러운 영어로 번역');
  assert.throws(() => store.addSkill('', '내용'), (e) => e.code === 'skill');
  assert.throws(() => store.addSkill('이름', '  '), (e) => e.code === 'skill');
  assert.throws(() => store.updateSkill('없는id', 'a', 'b'), (e) => e.code === 'skill');
  assert.equal(store.removeSkill('builtin-spell'), false); // 기본 스킬은 못 지운다
  assert.equal(store.listSkills().length, 4);
  assert.equal(store.removeSkill(a.id), true);
  assert.equal(store.listSkills().length, 3);
  // 같은 저장소를 다시 열어도 유지
  const st = memStorage();
  const s1 = createAiStore(st);
  s1.addSkill('유지', '내용');
  assert.equal(createAiStore(st).listSkills().length, 4);
  // 깨진 저장값은 무시
  st.setItem('alldoc.ai.skills', '{깨짐');
  assert.equal(createAiStore(st).listSkills().length, 3);
});

test('diffLines', () => {
  const ops = diffLines('가\n나\n다', '가\n나2\n다\n라');
  assert.deepEqual(ops.map((o) => o.t + ':' + o.s), ['same:가', 'del:나', 'add:나2', 'same:다', 'add:라']);
  assert.deepEqual(diffLines('같음', '같음').map((o) => o.t), ['same']);
});
