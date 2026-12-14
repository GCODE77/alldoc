// 37B 시험: PPT 강조 효과(펄스, 회전, 채우기 색), 직선 이동 경로, 지연과 반복, 모르는 효과 보존, 정규식 찾기 시간 제한.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { Worker as NodeWorker } from 'node:worker_threads';
import { sample } from './helpers.js';
import { openDeck } from '../src/pptx/deck.js';
import { topShapes, shapeId } from '../src/pptx/shapes.js';
import { setAnim, setEmph, emphOf, setPath, pathOf, listEffects, setEffectProps, animTimeline } from '../src/pptx/themeanim.js';
import { findAllGuarded, findAll } from '../src/common/srcview.js';
import { scanWithDeadline, WORKER_SRC } from '../src/common/regexguard.js';
import { buildRibbon } from '../src/pptx/ribbonspec.js';
import { parseXml } from '../src/mindmap/xmlmini.js';

async function sameExcept(origBytes, outBytes, changed) {
  const a = await JSZip.loadAsync(origBytes);
  const b = await JSZip.loadAsync(outBytes);
  for (const n of Object.keys(a.files).filter((x) => !a.files[x].dir)) {
    if (changed.includes(n)) continue;
    const x = await a.file(n).async('uint8array');
    const y = await b.file(n).async('uint8array');
    assert.ok(Buffer.from(x).equals(Buffer.from(y)), '바이트 다름: ' + n);
  }
}
async function deck() {
  const src = sample('pptx/text_only.pptx').bytes;
  const d = await openDeck(src);
  const p = d.slide(0).part;
  const ids = topShapes(p).map(shapeId).filter(Boolean);
  return { src, d, p, ids };
}

test('PPT 강조 효과 3종과 직선 이동 경로: 프리셋 XML, 저장 후 다시 읽기, 다른 부품 바이트 보존', async () => {
  const { src, d, p, ids } = await deck();
  const [a, b] = ids;
  setEmph(p, a, 'pulse');
  setEmph(p, b, 'spin');
  setPath(p, a, 'left');
  assert.equal(emphOf(p, a), 'pulse');
  assert.equal(pathOf(p, a), 'left');
  let xml = p.xml();
  parseXml(xml);
  assert.match(xml, /presetID="26" presetClass="emph"[\s\S]*<p:animScale><p:cBhvr><p:cTn id="\d+" dur="500" autoRev="1"/);
  assert.match(xml, /presetID="8" presetClass="emph"[\s\S]*<p:animRot by="21600000">/);
  assert.match(xml, /presetID="35" presetClass="path"[\s\S]*path="M 0 0 L -0.25 0 E"/);
  // 펄스를 색 바꾸기로 바꾸면 같은 개체의 강조는 하나만 남는다
  setEmph(p, a, 'clr', '00ff00');
  assert.equal(emphOf(p, a), 'clr');
  xml = p.xml();
  assert.match(xml, /presetID="1" presetClass="emph" presetSubtype="2"[\s\S]*<p:animClr clrSpc="rgb" dir="cw">[\s\S]*<a:srgbClr val="00FF00"\/>/);
  assert.ok(!/animScale/.test(xml));
  const fx = listEffects(p);
  assert.deepEqual(fx.map((x) => [x.cls, x.kind, x.dir, x.color]), [['emph', 'spin', null, null], ['path', 'path', 'left', null], ['emph', 'clr', null, '00FF00']]);
  setEffectProps(p, 1, { dir: 'up', dur: 1000 });
  setEffectProps(p, 2, { color: 'FF00FF' });
  assert.throws(() => setEffectProps(p, 1, { dir: 'bottom' })); // 이동 경로에 날아오기 방향은 안 됨
  assert.equal(setEffectProps(p, 0, { color: '123456' }), false); // 회전에는 색 없음
  const out = await d.save();
  await sameExcept(src, out, [d.slide(0).path]);
  const r = await openDeck(out);
  assert.deepEqual(listEffects(r.slide(0).part).map((x) => [x.kind, x.dir, x.color, x.dur]), [['spin', null, null, 2000], ['path', 'up', null, 1000], ['clr', null, 'FF00FF', 500]]);
  setPath(p, a, null);
  assert.equal(pathOf(p, a), null);
  // 리본에 강조 효과와 이동 경로 그룹이 있다
  const calls = [];
  const E = new Proxy({ deck: d, cur: 0, selCount: 0, zoom: 1, state: () => ({}), shapeStyleState: () => ({}), currentLayout: () => '', animKind: () => null, exitKind: () => null, emphKind: () => null, pathDir: () => null, canAnim: () => true, animPaneOpen: () => false }, {
    get(o, k) { return k in o ? o[k] : (...x) => calls.push([k, ...x]); },
  });
  const groups = buildRibbon(E, { startShow: () => {} });
  const em = groups.find((g) => g.group === '강조 효과');
  assert.deepEqual(em.items.map((x) => x.label), ['펄스(커졌다 돌아오기)', '회전', '채우기 색 바꾸기', '글꼴 색 바꾸기', '강조 없음']);
  em.items[1].run();
  const mp = groups.find((g) => g.group === '이동 경로').items[0];
  mp.items()[2].run();
  assert.deepEqual(calls.filter((c) => c[0] === 'setEmph' || c[0] === 'setPath'), [['setEmph', 'spin'], ['setPath', 'left']]);
});

test('PPT 지연과 반복: cTn delay/repeatCount 로 저장, 시간표에 반영, 모르는 효과도 제자리 수정', async () => {
  const { d, p, ids } = await deck();
  const [a, b] = ids;
  setAnim(p, a, 'fade');
  setEmph(p, b, 'spin');
  setEffectProps(p, 1, { start: 'after', delay: 1500, repeat: 3 });
  setEffectProps(p, 0, { delay: 250 });
  let xml = p.xml();
  assert.match(xml, /presetID="8" presetClass="emph"[^>]*nodeType="afterEffect"[^>]*><p:stCondLst><p:cond delay="1500"\/>/);
  assert.match(xml, /presetID="8"[^>]*repeatCount="3000"/);
  const fx = listEffects(p);
  assert.deepEqual(fx.map((x) => [x.delay, x.repeat]), [[250, 1], [1500, 3]]);
  const tl = animTimeline(p);
  // 첫 묶음 길이 = 250 + 500, 두 번째는 그만큼 늦게 시작하고 지연 1500 을 더한다
  assert.deepEqual(tl.clicks[0].map((x) => [x.kind, x.at, x.repeat]), [['fade', 250, 1], ['spin', 750 + 1500, 3]]);
  assert.throws(() => setEffectProps(p, 0, { delay: -1 }));
  assert.throws(() => setEffectProps(p, 0, { repeat: 0 }));
  assert.throws(() => setEffectProps(p, 0, { repeat: 1.5 }));
  setEffectProps(p, 1, { repeat: 1 });
  assert.ok(!/repeatCount/.test(p.xml()));
  // 모르는 효과(문단별 강조 등 우리가 다루지 않는 프리셋): 지연·반복만 제자리에서 바꾸고 나머지 XML 은 그대로
  const r = await openDeck(await d.save());
  const deck2 = await openDeck(await (async () => {
    const z = await JSZip.loadAsync(await r.save());
    z.file(r.slide(0).path, (await z.file(r.slide(0).path).async('string')).replace('presetID="8" presetClass="emph"', 'presetID="27" presetClass="emph"'));
    return z.generateAsync({ type: 'uint8array' });
  })());
  const p3 = deck2.slide(0).part;
  const before = listEffects(p3);
  assert.equal(before[1].kind, null);
  const animRot = p3.xml().match(/<p:animRot[\s\S]*?<\/p:animRot>/)[0];
  assert.equal(setEffectProps(p3, 1, { delay: 400, repeat: 2 }), true);
  assert.equal(setEffectProps(p3, 1, { dur: 900 }), false); // 모르는 효과는 길이를 못 바꾼다
  const x3 = p3.xml();
  assert.match(x3, /presetID="27" presetClass="emph"[^>]*repeatCount="2000"/);
  assert.ok(x3.includes(animRot), '모르는 효과 안쪽 XML 보존');
  assert.deepEqual(listEffects(p3).map((x) => [x.delay, x.repeat]), [[250, 1], [400, 2]]);
  // 모르는 강조는 setEmph 로 다른 강조를 넣어도 남는다
  setEmph(p3, b, 'pulse');
  assert.ok(listEffects(p3).some((x) => x.cls === 'emph' && x.kind === null));
});

test('정규식 찾기 시간 제한: 결과 같음, 시간 넘으면 멈춤, 틀린 식은 오류', async () => {
  const text = 'a1 b22 c333 고양이';
  // Worker 가 없는 환경(Node)은 바로 찾는다
  const r0 = await findAllGuarded(text, '([a-z])(\\d+)', { regex: true });
  assert.deepEqual(r0.list, findAll(text, '([a-z])(\\d+)', { regex: true }).list);
  assert.equal(r0.timedOut, false);
  const bad = await findAllGuarded(text, '([a-', { regex: true });
  assert.ok(bad.error && !bad.timedOut);
  // 일반 찾기는 Worker 를 쓰지 않는다
  let made = 0;
  await findAllGuarded(text, 'b22', {}, 10000, { createWorker: () => { made++; return null; } });
  assert.equal(made, 0);
  // node worker_threads 로 같은 Worker 코드를 돌리는 어댑터
  const nodeWorker = () => {
    const w = new NodeWorker('const { parentPort } = require("node:worker_threads"); const self = { postMessage: (m) => parentPort.postMessage(m) };\n' + WORKER_SRC + '\nparentPort.on("message", (data) => self.onmessage({ data }));', { eval: true });
    const ad = { onmessage: null, onerror: null, postMessage: (m) => w.postMessage(m), terminate: () => w.terminate() };
    w.on('message', (data) => ad.onmessage && ad.onmessage({ data }));
    w.on('error', (e) => ad.onerror && ad.onerror(e));
    return ad;
  };
  const r1 = await findAllGuarded(text, '([a-z])(\\d+)', { regex: true }, 10000, { createWorker: nodeWorker });
  assert.deepEqual(r1.list, r0.list);
  assert.equal(r1.timedOut, false);
  // 재앙적 되추적: (a+)+$ 에 a 30개 + '!' 는 수십 초 이상 걸린다. 300ms 에서 멈춰야 한다
  const t0 = Date.now();
  const r2 = await findAllGuarded('a'.repeat(30) + '!', '(a+)+$', { regex: true }, 10000, { createWorker: nodeWorker, timeoutMs: 300 });
  assert.equal(r2.timedOut, true);
  assert.deepEqual(r2.list, []);
  assert.ok(Date.now() - t0 < 5000);
  // 가짜 Worker: 응답이 없으면 시간 제한으로 끝내고 terminate 를 부른다
  let terminated = false;
  const r3 = await scanWithDeadline({ src: 'x', body: 'x', flags: 'g', limit: 10, groups: false }, { timeoutMs: 20, createWorker: () => ({ postMessage() {}, terminate() { terminated = true; } }), syncScan: () => ({ list: [], error: null }) });
  assert.equal(r3.timedOut, true);
  assert.equal(terminated, true);
});
