// 합성 화이트보드(.excalidraw) 시험 샘플을 만든다(모두문서 13단계). 사용: node scripts/make_whiteboard_samples.mjs [출력폴더, 기본 samples/whiteboard]
// 글은 모두 직접 지어 쓴 문장이다(저작권 문제 없음).
// 만드는 것: basic_shapes.excalidraw(도형, 선, 여러 줄 글, 지운 요소), bound_arrows.excalidraw(도형 안 글, 화살표 binding, 화살표 글, 그룹, 모르는 필드),
//           freedraw.excalidraw.json(한 줄로 압축된 JSON, 손그림), unknown_elements.excalidraw(그림, 틀, 삽입, 모르는 종류), hostile.excalidraw, expected.json
// expected.json: elements = isDeleted 가 아닌 요소 수, deleted = 지운 요소 수, types = 종류별 살아 있는 요소 수
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || path.join(here, '..', 'samples', 'whiteboard');
fs.mkdirSync(out, { recursive: true });
const expected = {};
let seed = 1000;
const nextSeed = () => (seed += 7919);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function el(type, id, x, y, w, h, extra = {}) {
  return {
    id, type, x, y, width: w, height: h, angle: 0,
    strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100,
    groupIds: [], frameId: null, index: 'a' + id, roundness: null, seed: nextSeed(), version: 3, versionNonce: nextSeed() * 13,
    isDeleted: false, boundElements: null, updated: 1767225600000, link: null, locked: false, ...extra,
  };
}
const text = (id, x, y, t, extra = {}) => {
  const lines = t.split('\n');
  const fs_ = extra.fontSize || 20;
  let w = 0;
  for (const ln of lines) {
    let lw = 0;
    for (const c of ln) lw += c.charCodeAt(0) > 0x2e7f ? fs_ : fs_ * 0.58;
    w = Math.max(w, lw);
  }
  return el('text', id, x, y, Math.round(w), Math.round(lines.length * fs_ * 1.25), { fontSize: fs_, fontFamily: 1, text: t, textAlign: 'left', verticalAlign: 'top', containerId: null, originalText: t, autoResize: true, lineHeight: 1.25, ...extra });
};
const base = (elements, files = {}, extraTop = {}) => ({ type: 'excalidraw', version: 2, source: 'https://excalidraw.com', elements, appState: { gridSize: null, viewBackgroundColor: '#ffffff' }, files, ...extraTop });
const live = (els) => els.filter((e) => e.isDeleted !== true);
const types = (els) => live(els).reduce((m, e) => ((m[e.type] = (m[e.type] || 0) + 1), m), {});
function write(name, data, indent = 2, extra = {}) {
  const els = data.elements;
  fs.writeFileSync(path.join(out, name), JSON.stringify(data, null, indent || undefined));
  expected[name] = { elements: live(els).length, deleted: els.length - live(els).length, types: types(els), ...extra };
}

// 1) 기본 도형
const basic = [
  el('rectangle', 'r1', 40, 40, 160, 90, { backgroundColor: '#a5d8ff', strokeColor: '#1971c2', roundness: { type: 3 } }),
  el('ellipse', 'e1', 260, 40, 140, 90, { backgroundColor: '#b2f2bb', strokeColor: '#2f9e44' }),
  el('diamond', 'd1', 460, 30, 130, 110, { backgroundColor: '#ffec99', strokeColor: '#f08c00', strokeStyle: 'dashed' }),
  el('line', 'l1', 40, 200, 200, 60, { points: [[0, 0], [100, 60], [200, 10]], lastCommittedPoint: null, startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null }),
  el('arrow', 'a1', 300, 220, 180, 0, { points: [[0, 0], [180, 0]], lastCommittedPoint: null, startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: 'arrow', strokeColor: '#c92a2a' }),
  text('t1', 40, 320, '첫째 줄: 안녕하세요\n둘째 줄: Whiteboard test\n셋째 줄: 가나다 123', { fontSize: 24 }),
  text('t2', 420, 320, '가운데 정렬 글', { textAlign: 'center', strokeColor: '#862e9c' }),
  el('rectangle', 'gone1', 600, 300, 80, 40, { isDeleted: true, version: 5 }),
  text('gonet', 620, 310, '지워진 글', { isDeleted: true }),
];
write('basic_shapes.excalidraw', base(basic), 2, { sample: { id: 't1', text: '첫째 줄: 안녕하세요\n둘째 줄: Whiteboard test\n셋째 줄: 가나다 123' } });

// 2) 도형 안 글, 화살표 binding, 그룹, 모르는 필드
const A = el('rectangle', 'boxA', 60, 80, 180, 80, { backgroundColor: '#d0bfff', roundness: { type: 3 }, boundElements: [{ id: 'txtA', type: 'text' }, { id: 'arr1', type: 'arrow' }], customData: { keep: 'me', n: [1, 2, 3] } });
const B = el('ellipse', 'boxB', 400, 70, 160, 100, { backgroundColor: '#ffc9c9', boundElements: [{ id: 'txtB', type: 'text' }, { id: 'arr1', type: 'arrow' }] });
const C = el('diamond', 'boxC', 230, 260, 160, 120, { boundElements: [{ id: 'txtC', type: 'text' }] });
const arr = el('arrow', 'arr1', 240, 120, 160, 0, {
  points: [[0, 0], [160, 0]], lastCommittedPoint: null, startArrowhead: null, endArrowhead: 'triangle',
  startBinding: { elementId: 'boxA', focus: 0, gap: 1 }, endBinding: { elementId: 'boxB', focus: 0, gap: 1 }, boundElements: [{ id: 'txtArr', type: 'text' }],
});
const g1 = el('rectangle', 'gr1', 460, 260, 70, 50, { groupIds: ['grpX'], backgroundColor: '#ffd8a8' });
const g2 = el('ellipse', 'gr2', 540, 280, 70, 50, { groupIds: ['grpX'], backgroundColor: '#99e9f2' });
const bound = [
  A, B, C, arr, g1, g2,
  text('txtA', 70, 100, '시작 단계', { containerId: 'boxA', textAlign: 'center', verticalAlign: 'middle', width: 100, height: 25 }),
  text('txtB', 430, 100, '끝 단계', { containerId: 'boxB', textAlign: 'center', verticalAlign: 'middle' }),
  text('txtC', 270, 300, '판단\n여부', { containerId: 'boxC', textAlign: 'center', verticalAlign: 'middle' }),
  text('txtArr', 300, 100, '다음', { containerId: 'arr1', textAlign: 'center', verticalAlign: 'middle', fontSize: 16 }),
  text('free', 60, 420, '떠 있는 글(도형에 묶이지 않음)'),
];
write('bound_arrows.excalidraw', base(bound, {}, { custom: { topLevel: true } }), 2, { sample: { id: 'boxA', text: '시작 단계' }, bound: { boxA: 'txtA', boxB: 'txtB', boxC: 'txtC', arr1: 'txtArr' } });

// 3) 손그림(한 줄 JSON, 파일 이름이 .excalidraw.json)
const wave = Array.from({ length: 40 }, (_, i) => [i * 5, Math.round(Math.sin(i / 3) * 30 * 10) / 10]);
const fd = [
  el('freedraw', 'f1', 60, 100, 195, 60, { points: wave, pressures: wave.map(() => 0.5), simulatePressure: true, lastCommittedPoint: wave[wave.length - 1], strokeColor: '#e03131' }),
  el('freedraw', 'f2', 100, 220, 120, 80, { points: [[0, 0], [30, 40], [60, 80], [90, 40], [120, 0]], pressures: [], simulatePressure: true, lastCommittedPoint: [120, 0], strokeColor: '#1971c2', strokeWidth: 4 }),
  el('freedraw', 'f3', 300, 200, 0, 0, { points: [[0, 0]], pressures: [0.5], simulatePressure: true, lastCommittedPoint: [0, 0] }),
  text('ft', 60, 40, '손그림 시험'),
];
write('freedraw.excalidraw.json', base(fd), 0);

// 4) 모르는 요소: 그림(data png), 틀, 삽입, 모르는 종류
const unk = [
  el('image', 'img1', 40, 40, 120, 80, { status: 'saved', fileId: 'fileA', scale: [1, 1] }),
  el('image', 'img2', 200, 40, 120, 80, { status: 'saved', fileId: 'missing', scale: [1, 1] }),
  el('frame', 'fr1', 40, 160, 300, 160, { name: '틀 이름' }),
  el('embeddable', 'emb1', 380, 40, 200, 120, { link: 'https://example.com/embed' }),
  el('iframe', 'ifr1', 380, 180, 200, 120, { customData: { generationData: 'x' } }),
  el('futuristic-shape', 'unk1', 620, 40, 90, 90, { weird: { deeply: { nested: [1, 2, { z: null }] } } }),
  el('rectangle', 'rk', 60, 200, 100, 60, { backgroundColor: '#ffe3e3', frameId: 'fr1' }),
];
write('unknown_elements.excalidraw', base(unk, { fileA: { mimeType: 'image/png', id: 'fileA', dataURL: PNG, created: 1767225600000, lastRetrieved: 1767225600000 } }), 2, { placeholders: ['img2', 'fr1', 'emb1', 'ifr1', 'unk1'] });

// 5) 악성
const evil = [
  text('h1', 40, 40, '</text><script>window.__pwn=1</script>'),
  text('h2', 40, 100, '"onload="window.__pwn=2" x=" <img src=x onerror=window.__pwn=3>'),
  el('rectangle', 'h3', 40, 160, 160, 80, { strokeColor: 'url(javascript:window.__pwn=4)', backgroundColor: 'red;background:url(http://evil.example/x)', boundElements: [{ id: 'h3t', type: 'text' }], link: 'javascript:window.__pwn=5' }),
  text('h3t', 50, 180, '</tspan><foreignObject><body onload=alert(1)>', { containerId: 'h3', textAlign: 'center', verticalAlign: 'middle', strokeColor: 'url(#x)' }),
  el('ellipse', 'h4', 260, 160, 120, 80, { strokeColor: 'expression(alert(1))', backgroundColor: 'transparent' }),
  el('image', 'h5', 420, 40, 100, 80, { fileId: 'extimg', status: 'saved' }),
  el('image', 'h6', 540, 40, 100, 80, { fileId: 'svgimg', status: 'saved' }),
  el('image', 'h7', 660, 40, 100, 80, { fileId: 'jsimg', status: 'saved' }),
  el('rectangle', 'h8', 1e300, -1e300, 1e300, 1e300, { strokeWidth: 1e9 }),
  text('h9', 100, 300, '엄청 큰 글자', { fontSize: 1e9, lineHeight: -5 }),
  el('arrow', 'h10', 420, 200, 100, 100, { points: [[0, 0], [1e300, 1e300], [-1e300, 5], ['x', null], [3]], startArrowhead: '"><script>', endArrowhead: 'url(javascript:1)', lastCommittedPoint: null, startBinding: null, endBinding: null }),
  el('freedraw', 'h11', 700, 200, 10, 10, { points: [[0, 0], [9007199254740993, 4], [1, 1]], pressures: [] }),
  el('rectangle', 'h12', 20, 400, 50, 50, { angle: 1e30, opacity: 1e9, fillStyle: '<x>', strokeStyle: 'javascript:' }),
];
write('hostile.excalidraw', base(evil, {
  extimg: { mimeType: 'image/png', id: 'extimg', dataURL: 'https://evil.example/track.png' },
  svgimg: { mimeType: 'image/svg+xml', id: 'svgimg', dataURL: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIi8+' },
  jsimg: { mimeType: 'image/png', id: 'jsimg', dataURL: 'javascript:window.__pwn=6' },
}), 2);

fs.writeFileSync(path.join(out, 'expected.json'), JSON.stringify(expected, null, 2) + '\n');
console.log('만든 파일: ' + Object.keys(expected).length + '개 -> ' + out);
