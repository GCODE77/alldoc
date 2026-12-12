// 29단계 마인드맵: xmind 연결선/경계/요약/그림, FreeMind arrowlink/cloud 저장 왕복, OPML 은 끔
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import JSZip from 'jszip';
import { openMindmap } from '../src/mindmap/mmmodel.js';
import { layoutTree } from '../src/mindmap/mmlayout.js';
import { buildSvg } from '../src/mindmap/mmsvg.js';
import { sniffImage, imageSize, fitSize, MAX_MM_IMAGE } from '../src/mindmap/mmimg.js';

const load = (f) => new Uint8Array(fs.readFileSync('samples/mindmap/' + f));
const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
// 100x40 짜리 PNG 머리(크기 읽기와 배치 시험용; 그림 내용은 필요 없다)
const PNG_100x40 = (() => { const b = new Uint8Array(PNG); b[16] = 0; b[17] = 0; b[18] = 0; b[19] = 100; b[20] = 0; b[21] = 0; b[22] = 0; b[23] = 40; return b; })();
const flat = (root) => { const out = []; const st = [root]; while (st.length) { const n = st.pop(); out.push(n); st.push(...[...n.children].reverse()); } return out; };
const find = (root, text) => flat(root).find((n) => n.text === text);
const jsonOf = async (bytes) => JSON.parse(await (await JSZip.loadAsync(bytes)).file('content.json').async('string'));
function fakeDoc() {
  const mk = (tag) => ({ tag, attrs: {}, children: [], textContent: '', setAttribute(k, v) { this.attrs[k] = String(v); }, appendChild(c) { this.children.push(c); return c; }, append(...cs) { for (const c of cs) this.children.push(c); }, insertBefore(c, ref) { const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }, get firstChild() { return this.children[0] || null; } });
  return { createElementNS: (ns, tag) => mk(tag), createElement: mk };
}
const walkSvg = (e, fn) => { fn(e); (e.children || []).forEach((c) => walkSvg(c, fn)); };
async function sameOtherParts(a, b, except = []) {
  const za = await JSZip.loadAsync(a);
  const zb = await JSZip.loadAsync(b);
  for (const f of Object.keys(za.files)) {
    if (za.files[f].dir || except.includes(f)) continue;
    assert.ok(zb.file(f), f + ' 가 남아 있다');
    assert.deepEqual(await zb.file(f).async('uint8array'), await za.file(f).async('uint8array'), f + ' 는 바이트 그대로');
  }
}
const strip = (obj, keys) => JSON.parse(JSON.stringify(obj, (k, v) => (keys.includes(k) ? undefined : v)));

test('그림 도우미: 형식 판별, 크기 읽기, 화면 크기 맞춤', () => {
  assert.equal(sniffImage(PNG), 'image/png');
  assert.deepEqual(imageSize(PNG), { w: 1, h: 1 });
  assert.deepEqual(imageSize(PNG_100x40), { w: 100, h: 40 });
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])), 'image/jpeg');
  assert.equal(sniffImage(new TextEncoder().encode('GIF89a\u0001\u0000\u0001\u0000xxxx')), 'image/gif');
  assert.equal(sniffImage(new TextEncoder().encode('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ')), 'image/webp');
  assert.equal(sniffImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), '', 'svg 는 받지 않는다');
  assert.equal(sniffImage(new Uint8Array(3)), '');
  assert.deepEqual(fitSize(100, 40), { w: 100, h: 40 });
  assert.deepEqual(fitSize(320, 240), { w: 160, h: 120 });
  assert.ok(fitSize(0, 0).w > 0);
});

test('xmind 연결선: 만들기, 저장, 다시 열기, 지우기. 안 건드린 부분은 그대로', async () => {
  const bytes = load('basic_ko.xmind');
  const m = await openMindmap(bytes, 'a.xmind');
  const sh = m.sheets[0];
  const a = find(sh.root, 'KTX 예약');
  const b = find(sh.root, '호텔');
  assert.ok(a && b);
  const base = m.listRelations(sh).length; // 샘플에 이미 연결선이 하나 있다
  assert.equal(base, 1);
  const rel = m.addRelation(sh, a, b, '이어서');
  assert.equal(rel.title, '이어서');
  assert.throws(() => m.addRelation(sh, a, b), (e) => /이미/.test(e.userMessage), '같은 방향 중복');
  assert.throws(() => m.addRelation(sh, a, a), (e) => /두 가지/.test(e.userMessage));
  const out = await m.save();
  const j = await jsonOf(out);
  assert.equal(j[0].relationships.length, base + 1);
  const mine = j[0].relationships[base];
  assert.deepEqual([mine.end1Id, mine.end2Id, mine.title], [a.src.id, b.src.id, '이어서']);
  assert.ok(mine.id);
  assert.deepEqual(j[0].relationships.slice(0, base), (await jsonOf(bytes))[0].relationships, '원래 연결선은 그대로');
  assert.deepEqual(strip(j, ['relationships']), strip(await jsonOf(bytes), ['relationships']), 'relationships 외에는 원본과 같다');
  await sameOtherParts(bytes, out, ['content.json']);
  const r = await openMindmap(out, 'a.xmind');
  const all = r.listRelations(r.sheets[0]);
  assert.equal(all.length, base + 1);
  const rs = all.filter((x) => x.a.text === 'KTX 예약');
  assert.equal(rs.length, 1);
  assert.equal(rs[0].b.text, '호텔');
  assert.equal(rs[0].title, '이어서');
  assert.equal(r.setRelationTitle(rs[0], '바꾼 이름'), true);
  assert.equal(r.removeRelation(r.sheets[0], rs[0]), true);
  const back = await r.save();
  assert.deepEqual(await jsonOf(back), await jsonOf(bytes), '지우면 원래 content.json 과 같다');
});

test('xmind 연결선: 연결 끝 가지를 지우면 연결선도 같이 지워진다', async () => {
  const m = await openMindmap(load('basic_ko.xmind'), 'a.xmind');
  const sh = m.sheets[0];
  const a = find(sh.root, 'KTX 예약');
  const b = find(sh.root, '조식 포함 여부');
  const base = m.listRelations(sh).filter((r) => !['교통', '기차', 'KTX 예약', '좌석 선택', '버스', '렌터카'].includes(r.a.text) && !['교통', '기차', 'KTX 예약', '좌석 선택', '버스', '렌터카'].includes(r.b.text)).length;
  m.addRelation(sh, a, b);
  m.addRelation(sh, b, find(sh.root, '버스'));
  assert.equal(m.listRelations(sh).length >= 2, true);
  m.remove(find(sh.root, '교통')); // KTX 예약, 버스가 이 아래
  const left = m.listRelations(sh);
  assert.equal(left.length, base, '교통 아래를 끝으로 하던 연결선은 모두 사라진다');
  const j = await jsonOf(await m.save());
  assert.equal((j[0].relationships || []).length, base);
});

test('xmind 경계: 이 가지 전체와 하위 가지 범위, 저장 왕복, 형제 추가 때 범위가 따라간다', async () => {
  const bytes = load('basic_ko.xmind');
  const m = await openMindmap(bytes, 'a.xmind');
  const root = m.sheets[0].root;
  const trip = find(root, '교통'); // 하위: 기차, 버스, 렌터카
  assert.equal(trip.children.length, 3);
  assert.equal(m.addBoundary(trip, null), true);
  assert.equal(m.addBoundary(trip, { from: 1, to: 2 }), true);
  assert.throws(() => m.addBoundary(trip, null), (e) => /이미/.test(e.userMessage));
  assert.throws(() => m.addBoundary(find(root, '버스'), { from: 0, to: 0 }), (e) => /하위 가지가 없/.test(e.userMessage));
  const out = await m.save();
  const j = await jsonOf(out);
  const tj = j[0].rootTopic.children.attached[0];
  assert.deepEqual(tj.boundaries.map((b) => b.range), ['master', '(1,2)']);
  assert.deepEqual(strip(j, ['boundaries']), strip(await jsonOf(bytes), ['boundaries']));
  await sameOtherParts(bytes, out, ['content.json']);
  const r = await openMindmap(out, 'a.xmind');
  const rt = find(r.sheets[0].root, '교통');
  const bs = r.listBoundaries(rt);
  assert.deepEqual(bs.map((b) => [b.master, b.from, b.to]), [[true, 0, 0], [false, 1, 2]]);
  // 범위 안 앞쪽에 형제를 넣으면 범위가 밀린다: 기차 뒤에 새 가지 -> 인덱스 1 에 들어가 (1,2) 는 (2,3)
  const train = find(r.sheets[0].root, '기차');
  r.addSibling(train, '새 가지');
  assert.deepEqual(r.listBoundaries(rt).filter((b) => !b.master).map((b) => [b.from, b.to]), [[2, 3]]);
  // 맨 뒤에 추가하면 범위는 그대로
  r.addChild(rt, '끝 가지');
  assert.deepEqual(r.listBoundaries(rt).filter((b) => !b.master).map((b) => [b.from, b.to]), [[2, 3]]);
  // 범위 안 가지를 지우면 줄고, 범위 앞 가지를 지우면 밀린다
  r.remove(find(r.sheets[0].root, '렌터카'));
  assert.deepEqual(r.listBoundaries(rt).filter((b) => !b.master).map((b) => [b.from, b.to]), [[2, 2]]);
  r.remove(find(r.sheets[0].root, '새 가지'));
  assert.deepEqual(r.listBoundaries(rt).filter((b) => !b.master).map((b) => [b.from, b.to]), [[1, 1]]);
  // 경계 지우기
  for (const b of r.listBoundaries(rt)) r.removeBoundary(rt, b);
  assert.equal('boundaries' in rt.src, false);
});

test('xmind 요약: 만들기, 글 고치기, 저장 왕복, 지우기, 범위 가지가 사라지면 같이 정리', async () => {
  const bytes = load('basic_ko.xmind');
  const m = await openMindmap(bytes, 'a.xmind');
  const root = m.sheets[0].root;
  const trip = find(root, '교통');
  assert.equal(m.canSummarize(trip), true);
  assert.equal(m.canSummarize(find(root, '버스')), false, '하위 가지가 없으면 요약 못 함');
  const s1 = m.addSummary(trip, 0, 2, '이동 수단');
  assert.equal(s1.text, '이동 수단');
  const s2 = m.addSummary(trip, 2, 2, '렌터카 요약');
  assert.throws(() => m.addSummary(trip, 0, 2, 'x'), (e) => /이미/.test(e.userMessage));
  const out = await m.save();
  const j = await jsonOf(out);
  const tj = j[0].rootTopic.children.attached[0];
  assert.deepEqual(tj.summaries.map((s) => s.range), ['(0,2)', '(2,2)']);
  assert.deepEqual(tj.children.summary.map((s) => s.title), ['이동 수단', '렌터카 요약']);
  assert.equal(tj.summaries[0].topicId, tj.children.summary[0].id);
  assert.deepEqual(tj.children.attached.length, 3, 'attached 하위는 그대로');
  await sameOtherParts(bytes, out, ['content.json']);
  assert.deepEqual(strip(j, ['summaries', 'summary']), strip(await jsonOf(bytes), ['summaries', 'summary']));
  const r = await openMindmap(out, 'a.xmind');
  const rt = find(r.sheets[0].root, '교통');
  const ls = r.listSummaries(rt);
  assert.deepEqual(ls.map((x) => [x.from, x.to, x.text]), [[0, 2, '이동 수단'], [2, 2, '렌터카 요약']]);
  assert.equal(r.setSummaryText(rt, ls[0], '교통편'), true);
  // 요약 범위가 하나뿐인 가지를 지우면 그 요약(과 요약 토픽)도 사라진다
  r.remove(find(r.sheets[0].root, '렌터카'));
  assert.deepEqual(r.listSummaries(rt).map((x) => [x.from, x.to, x.text]), [[0, 1, '교통편']], '(0,2) 는 (0,1) 로 줄고 (2,2) 는 삭제');
  assert.equal(rt.src.children.summary.length, 1);
  // 마지막 요약 지우기: 빈 키가 남지 않는다
  assert.equal(r.removeSummary(rt, r.listSummaries(rt)[0]), true);
  assert.equal('summaries' in rt.src, false);
  assert.equal('summary' in rt.src.children, false);
  // 요약/경계 범위가 걸린 부모의 가지는 옮길 수 없다(범위가 어긋나므로)
  r.addSummary(rt, 0, 1, '다시');
  assert.equal(r.canMove(find(r.sheets[0].root, '기차'), find(r.sheets[0].root, '숙소')), false);
  assert.equal(r.canMove(find(r.sheets[0].root, '숙소'), find(r.sheets[0].root, '교통')), false);
});

test('xmind 그림: 넣기, 저장 왕복(부품과 manifest), 안 건드린 zip 항목은 바이트 그대로, 지우기', async () => {
  const bytes = load('multi_sheet.xmind');
  const m = await openMindmap(bytes, 'a.xmind');
  const n = m.sheets[0].root.children[0];
  assert.equal(m.canImage(n), true);
  assert.equal(m.setImage(n, PNG_100x40), true);
  assert.equal(n.image.w, 100);
  assert.equal(n.image.h, 40);
  assert.match(n.image.uri, /^data:image\/png;base64,/);
  const out = await m.save();
  const z = await JSZip.loadAsync(out);
  const res = Object.keys(z.files).filter((f) => /^resources\/[^/]+\.png$/.test(f));
  assert.equal(res.length, 1);
  assert.deepEqual(await z.file(res[0]).async('uint8array'), PNG_100x40);
  assert.equal(Object.keys(z.files).includes('resources/'), false, '폴더 항목은 만들지 않는다');
  const j = await jsonOf(out);
  const tj = j[0].rootTopic.children.attached[0];
  assert.equal(tj.image.src, 'xap:' + res[0]);
  assert.deepEqual([tj.image.width, tj.image.height], [100, 40]);
  const man = JSON.parse(await z.file('manifest.json').async('string'));
  assert.ok(res[0] in man['file-entries']);
  assert.deepEqual(strip(j, ['image']), strip(await jsonOf(bytes), ['image']));
  await sameOtherParts(bytes, out, ['content.json', 'manifest.json']);
  // 다시 열면 그림이 읽히고 배치에 자리를 차지하며, SVG 에 image 가 그려진다
  const r = await openMindmap(out, 'a.xmind');
  const rn = r.sheets[0].root.children[0];
  assert.ok(rn.image && rn.image.w === 100 && rn.image.h === 40);
  const lay = layoutTree(r.sheets[0].root, () => false);
  const rec = lay.byNode.get(rn);
  assert.ok(rec.h >= 40 + 6 + 36 - 10, '그림만큼 높이가 늘었다: ' + rec.h);
  const lay0 = layoutTree((await openMindmap(bytes, 'a.xmind')).sheets[0].root, () => false);
  assert.ok(rec.h > lay0.nodes[1].h);
  const svg = buildSvg(lay, { doc: fakeDoc(), zoom: 1 });
  let imgs = 0;
  walkSvg(svg, (e) => { if (e.tag === 'image') imgs++; });
  assert.equal(imgs, 1);
  // 지우기: 부품과 manifest 항목이 같이 사라진다
  assert.equal(r.removeImage(rn), true);
  const back = await r.save();
  const zb = await JSZip.loadAsync(back);
  assert.equal(Object.keys(zb.files).some((f) => /^resources\/[^/]+\.png$/.test(f)), false);
  const man2 = JSON.parse(await zb.file('manifest.json').async('string'));
  assert.equal(Object.keys(man2['file-entries']).some((k) => k.endsWith('.png')), false);
  assert.deepEqual(await jsonOf(back), await jsonOf(bytes));
  await sameOtherParts(bytes, back, ['manifest.json']);
});

test('xmind 그림: 거절(형식, 크기, svg), 바꾸기는 예전 부품 정리, 가지를 지우면 부품도 정리', async () => {
  const m = await openMindmap(load('basic_ko.xmind'), 'a.xmind');
  const n = m.sheets[0].root.children[0];
  assert.throws(() => m.setImage(n, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"></svg>')), (e) => /PNG/.test(e.userMessage));
  assert.throws(() => m.setImage(n, new Uint8Array(0)));
  const big = new Uint8Array(MAX_MM_IMAGE + 1); big.set(PNG);
  assert.throws(() => m.setImage(n, big), (e) => /큽니다/.test(e.userMessage));
  m.setImage(n, PNG);
  const first = n.image.path;
  m.setImage(n, PNG_100x40);
  assert.notEqual(n.image.path, first);
  assert.equal(m.zip.file(first), null, '바꾼 예전 그림 부품은 지운다');
  assert.equal(Object.keys(m.zip.files).filter((f) => f.startsWith('resources/') && !m.zip.files[f].dir).length, 1);
  // 그림이 달린 가지(와 하위)를 지우면 부품도 정리
  const p = n.image.path;
  m.remove(n);
  assert.equal(m.zip.file(p), null);
  const man = JSON.parse(await (await JSZip.loadAsync(await m.save())).file('manifest.json').async('string'));
  assert.equal(p in man['file-entries'], false);
});

test('xmind: 해로운 그림 참조(경로 탈출, 없는 부품, 그림 아닌 부품)는 그냥 보이지 않고 파일은 그대로', async () => {
  const zip = await JSZip.loadAsync(load('basic_ko.xmind'));
  const j = JSON.parse(await zip.file('content.json').async('string'));
  const kids = j[0].rootTopic.children.attached;
  kids[0].image = { src: 'xap:resources/../../etc/passwd' };
  kids[1].image = { src: 'xap:resources/none.png' };
  kids[2] = kids[2] || {};
  zip.file('resources/fake.png', new TextEncoder().encode('이건 그림이 아니다 이건 그림이 아니다'));
  kids[2].image = { src: 'xap:resources/fake.png' };
  zip.file('content.json', JSON.stringify(j));
  const m = await openMindmap(await zip.generateAsync({ type: 'uint8array' }), 'a.xmind');
  for (const n of m.sheets[0].root.children) assert.equal(n.image, null);
  const out = await JSZip.loadAsync(await m.save());
  assert.ok(out.file('resources/fake.png'), '안 건드린 부품은 그대로 남는다');
});

test('mm(FreeMind): 연결선(arrowlink)과 경계(cloud) 저장 왕복, 원문 보존, 지우면 원문 그대로', async () => {
  const bytes = load('freemind_ko.mm');
  const orig = new TextDecoder().decode(bytes);
  const m = await openMindmap(bytes, 'a.mm');
  assert.deepEqual(m.caps, { relations: true, boundaries: true, summaries: false, images: false });
  const sh = m.sheets[0];
  const a = find(sh.root, '요구사항 정리');
  const b = find(sh.root, '데이터베이스');
  const rel = m.addRelation(sh, a, b);
  assert.equal(rel.a, a);
  assert.throws(() => m.addRelation(sh, a, b), (e) => /이미/.test(e.userMessage));
  const dev = find(sh.root, '개발');
  assert.equal(m.addBoundary(dev, null), true);
  assert.throws(() => m.addBoundary(dev, null), (e) => /이미/.test(e.userMessage));
  const out = await m.save();
  const text = new TextDecoder().decode(out);
  assert.match(text, /<arrowlink [^>]*DESTINATION="ID_100000008"[^>]*\/>/);
  assert.match(text, /<cloud [^>]*\/>/);
  // 새 요소가 들어간 줄(요구사항 정리 가지)과 구름 줄 말고는 원문 줄이 모두 그대로 있다
  const origLines = orig.split('\n');
  const newLines = text.split('\n');
  for (const l of origLines) if (!/ID_100000003/.test(l)) assert.ok(newLines.includes(l), '원문 줄 유지: ' + l);
  assert.equal(newLines.length, origLines.length + 1, '구름 요소 한 줄만 늘었다');
  const r = await openMindmap(out, 'a.mm');
  const rs = r.listRelations(r.sheets[0]);
  assert.equal(rs.length, 1);
  assert.equal(rs[0].a.text, '요구사항 정리');
  assert.equal(rs[0].b.text, '데이터베이스');
  const rb = r.listBoundaries(find(r.sheets[0].root, '개발'));
  assert.equal(rb.length, 1);
  assert.equal(rb[0].master, true);
  // 지우기: 만든 모델에서 지우면 원문으로 돌아간다(<node/> 모양까지)
  assert.equal(m.removeRelation(sh, rel), true);
  assert.equal(m.removeBoundary(dev, m.listBoundaries(dev)[0]), true);
  assert.equal(new TextDecoder().decode(await m.save()), orig);
  // 저장해 다시 연 모델에서 지워도 연결 요소만 사라진다
  assert.equal(r.removeRelation(r.sheets[0], rs[0]), true);
  assert.equal(r.removeBoundary(find(r.sheets[0].root, '개발'), rb[0]), true);
  assert.equal(r.listRelations(r.sheets[0]).length, 0);
  assert.equal(new TextDecoder().decode(await r.save()).replace(/<node ID="ID_100000003" TEXT="요구사항 정리"><\/node>/, '<node ID="ID_100000003" TEXT="요구사항 정리"/>'), orig);
});

test('mm: 연결 끝 가지를 지우면 arrowlink 도 지워지고, ID 없는 가지는 연결할 때 ID 가 생긴다', async () => {
  const m = await openMindmap(new TextEncoder().encode('<map version="1.0.1">\n<node TEXT="루트">\n<node TEXT="가"/>\n<node TEXT="나"/>\n<node TEXT="다"/>\n</node>\n</map>'), 'a.mm');
  const sh = m.sheets[0];
  const [ga, na, da] = sh.root.children;
  m.addRelation(sh, ga, na);
  m.addRelation(sh, na, da);
  assert.match(String(ga.src.attrs.find((x) => x.name === 'ID').value), /^ID_/);
  assert.equal(m.listRelations(sh).length, 2);
  m.remove(na);
  assert.equal(m.listRelations(sh).length, 0, '나 를 가리키거나 나 에서 나가던 연결선이 모두 사라짐');
  const text = new TextDecoder().decode(await m.save());
  assert.equal(/arrowlink/.test(text), false);
});

test('mm 과 OPML: 못 담는 것(요약, 그림, OPML 의 연결선과 경계)은 이유와 함께 거절하고 단추는 끈다', async () => {
  const mm = await openMindmap(load('freemind_ko.mm'), 'a.mm');
  const n = mm.sheets[0].root.children[0];
  assert.equal(mm.canSummarize(n), false);
  assert.equal(mm.canImage(n), false);
  assert.match(mm.extraReason, /요약과 그림/);
  assert.throws(() => mm.addSummary(n, 0, 0, 'x'), (e) => /요약과 그림/.test(e.userMessage));
  assert.throws(() => mm.setImage(n, PNG), (e) => /요약과 그림/.test(e.userMessage));
  assert.throws(() => mm.setRelationTitle({ src: {} }, 'x'));
  for (const f of ['outline_ko.opml', 'feeds_en.opml']) {
    const op = await openMindmap(load(f), f);
    const o = op.sheets[0].root.children[0];
    assert.deepEqual(op.caps, { relations: false, boundaries: false, summaries: false, images: false });
    assert.match(op.extraReason, /OPML/);
    for (const can of ['canRelate', 'canBound', 'canSummarize', 'canImage']) assert.equal(op[can](o), false, f + can);
    assert.throws(() => op.addRelation(op.sheets[0], o, op.sheets[0].root.children[1]), (e) => /OPML/.test(e.userMessage));
    assert.throws(() => op.addBoundary(o, null), (e) => /OPML/.test(e.userMessage));
    assert.throws(() => op.addSummary(o, 0, 0, 'x'), (e) => /OPML/.test(e.userMessage));
    assert.throws(() => op.setImage(o, PNG), (e) => /OPML/.test(e.userMessage));
    assert.deepEqual(op.listRelations(op.sheets[0]), []);
    assert.deepEqual(op.listBoundaries(o), []);
  }
  const legacy = await openMindmap(load('legacy_xml.xmind'), 'a.xmind');
  assert.equal(legacy.canRelate(legacy.sheets[0].root.children[0] || legacy.sheets[0].root), false);
  assert.throws(() => legacy.addRelation(legacy.sheets[0], legacy.sheets[0].root, legacy.sheets[0].root.children[0] || legacy.sheets[0].root));
});

test('그리기: 경계 상자, 요약 괄호와 글, 연결선(이름 포함)이 SVG 에 나오고 글은 textContent 로만', async () => {
  const m = await openMindmap(load('basic_ko.xmind'), 'a.xmind');
  const sh = m.sheets[0];
  const trip = find(sh.root, '교통');
  m.addBoundary(trip, { from: 0, to: 1 });
  m.addSummary(trip, 0, 2, '<b>요약</b>');
  m.addRelation(sh, find(sh.root, '버스'), find(sh.root, '호텔'), '연결 <이름>');
  const lay = layoutTree(sh.root, () => false);
  const extras = {
    boundaries: m.listBoundaries(trip).map((b) => ({ node: trip, ...b })),
    summaries: m.listSummaries(trip).map((s) => ({ node: trip, from: s.from, to: s.to, text: s.text })),
    relations: m.listRelations(sh),
  };
  const svg = buildSvg(lay, { doc: fakeDoc(), zoom: 1, extras });
  const kinds = {};
  let texts = [];
  walkSvg(svg, (e) => { if (e.attrs && e.attrs['data-extra']) kinds[e.attrs['data-extra']] = (kinds[e.attrs['data-extra']] || 0) + 1; if (e.tag === 'text') texts.push(e.textContent); });
  assert.deepEqual(kinds, { boundary: 1, summary: 1, relation: 2 }, '샘플에 있던 연결선 1개와 새로 만든 1개');
  assert.ok(texts.includes('<b>요약</b>'), '마크업이 아닌 글자 그대로');
  assert.ok(texts.includes('연결 <이름>'));
  // 접어서 보이지 않는 가지는 건너뛴다(오류 없이)
  const lay2 = layoutTree(sh.root, (n) => n === trip);
  assert.doesNotThrow(() => buildSvg(lay2, { doc: fakeDoc(), zoom: 1, extras }));
});
