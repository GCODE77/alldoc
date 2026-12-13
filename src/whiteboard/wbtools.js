// 화이트보드 도구 부품(28단계, 자체 설계): 요소 만들기(도형 8종, 화살표, 연결선, 글상자, 스티커 메모), 템플릿 7종, 맞춤/분포 계산.
// DOM 이 없고 wbsvg 를 부르지 않는다(Node 시험 가능). 만든 요소는 모두 Excalidraw 가 읽을 수 있는 요소다.
import { N_, t } from '../common/i18n.js';
import { measureText } from './wbmodel.js';

export const SHAPE_KINDS = [
  { id: 'rect', label: N_('사각형') },
  { id: 'round', label: N_('둥근 사각형') },
  { id: 'ellipse', label: N_('타원') },
  { id: 'diamond', label: N_('마름모') },
  { id: 'triangle', label: N_('삼각형') },
  { id: 'hexagon', label: N_('육각형') },
  { id: 'star', label: N_('별') },
  { id: 'parallelogram', label: N_('평행사변형') },
];
export const STICKY_COLORS = [
  { id: 'yellow', label: N_('노랑'), fill: '#fff2a8', mark: '#f2c500' },
  { id: 'orange', label: N_('주황'), fill: '#ffd8a8', mark: '#fd7e14' },
  { id: 'red', label: N_('빨강'), fill: '#ffc9c9', mark: '#fa5252' },
  { id: 'pink', label: N_('분홍'), fill: '#fcc2d7', mark: '#e64980' },
  { id: 'purple', label: N_('보라'), fill: '#e5dbff', mark: '#7950f2' },
  { id: 'blue', label: N_('파랑'), fill: '#d0ebff', mark: '#228be6' },
  { id: 'teal', label: N_('청록'), fill: '#c3fae8', mark: '#12b886' },
  { id: 'green', label: N_('연두'), fill: '#d8f5a2', mark: '#74b816' },
];
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const rnd = () => Math.floor(Math.random() * 2147483646) + 1;
export function newId() {
  const A = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
  let s = '';
  for (let i = 0; i < 21; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}
const r2 = (n) => Math.round(n * 100) / 100;

function base(type, x, y, w, h, st = {}) {
  return {
    id: newId(), type, x: r2(x), y: r2(y), width: r2(w), height: r2(h), angle: 0,
    strokeColor: st.stroke || '#1e1e1e', backgroundColor: st.fill || 'transparent', fillStyle: 'solid',
    strokeWidth: st.width || 2, strokeStyle: st.dash || 'solid', roughness: 0, opacity: st.opacity == null ? 100 : st.opacity,
    groupIds: [], frameId: null, index: null, roundness: null, seed: rnd(), version: 1, versionNonce: rnd(),
    isDeleted: false, boundElements: null, updated: Date.now(), link: null, locked: false,
  };
}

// 닫힌 다각형 꼭짓점(0..w, 0..h 안, 마지막 점은 첫 점과 같다)
export function polyPoints(kind, w, h) {
  let p;
  if (kind === 'triangle') p = [[w / 2, 0], [w, h], [0, h]];
  else if (kind === 'hexagon') p = [[w * 0.25, 0], [w * 0.75, 0], [w, h / 2], [w * 0.75, h], [w * 0.25, h], [0, h / 2]];
  else if (kind === 'parallelogram') p = [[w * 0.2, 0], [w, 0], [w * 0.8, h], [0, h]];
  else if (kind === 'star') {
    p = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const k = i % 2 === 0 ? 1 : 0.4;
      p.push([w / 2 + Math.cos(a) * (w / 2) * k, h / 2 + Math.sin(a) * (h / 2) * k]);
    }
  } else return null;
  return [...p, p[0]];
}

// 도형 하나. kind 는 SHAPE_KINDS 의 id. 사각형/둥근 사각형/타원/마름모는 도형 요소, 나머지는 닫힌 선(line + polygon).
export function makeShape(kind, x, y, w, h, st = {}) {
  w = Math.max(4, w);
  h = Math.max(4, h);
  const fill = st.fill == null ? '#d0ebff' : st.fill;
  const s = { stroke: '#1971c2', ...st, fill };
  if (kind === 'ellipse') return base('ellipse', x, y, w, h, s);
  if (kind === 'diamond') return base('diamond', x, y, w, h, s);
  if (kind === 'rect' || kind === 'round') {
    const el = base('rectangle', x, y, w, h, s);
    if (kind === 'round') el.roundness = { type: 3 };
    return el;
  }
  const pts = polyPoints(kind, w, h);
  if (!pts) throw new Error('unknown shape ' + kind);
  const [px, py] = pts[0];
  const rel = pts.map(([a, b]) => [r2(a - px), r2(b - py)]);
  const el = base('line', x + px, y + py, w, h, s);
  el.points = rel;
  el.polygon = true;
  el.lastCommittedPoint = null;
  el.startBinding = null;
  el.endBinding = null;
  el.startArrowhead = null;
  el.endArrowhead = null;
  const xs = rel.map((q) => q[0]);
  const ys = rel.map((q) => q[1]);
  el.width = r2(Math.max(...xs) - Math.min(...xs));
  el.height = r2(Math.max(...ys) - Math.min(...ys));
  return el;
}

export function makeLine(x1, y1, x2, y2, st = {}, arrow = false) {
  const el = base(arrow ? 'arrow' : 'line', x1, y1, Math.abs(x2 - x1), Math.abs(y2 - y1), { stroke: '#1e1e1e', ...st });
  el.points = [[0, 0], [r2(x2 - x1), r2(y2 - y1)]];
  el.lastCommittedPoint = null;
  el.startBinding = null;
  el.endBinding = null;
  el.startArrowhead = null;
  el.endArrowhead = arrow ? 'arrow' : null;
  if (arrow) el.elbowed = false;
  return el;
}

export function makeText(x, y, text, st = {}) {
  const fs = st.fontSize || 20;
  const m = measureText(text, fs, 1.25);
  const el = base('text', x, y, m.width, m.height, { stroke: '#1e1e1e', ...st });
  Object.assign(el, { fontSize: fs, fontFamily: 2, text, textAlign: st.align || 'left', verticalAlign: st.vAlign || 'top', containerId: null, originalText: text, autoResize: true, lineHeight: 1.25 });
  return el;
}

// 도형 안 글: 글 요소를 만들어 도형에 묶는다(도형 boundElements 에 등록). 도형과 글 요소 2개를 돌려준다.
export function bindText(container, text, st = {}) {
  const el = makeText(container.x, container.y, text, { fontSize: st.fontSize || 18, align: 'center', vAlign: st.vAlign || 'middle', stroke: st.stroke || '#1e1e1e' });
  el.containerId = container.id;
  container.boundElements = [...(Array.isArray(container.boundElements) ? container.boundElements : []), { id: el.id, type: 'text' }];
  return [container, el];
}

export function makeSticky(x, y, colorId, text, w = 160, h = 120) {
  const c = STICKY_COLORS.find((k) => k.id === colorId) || STICKY_COLORS[0];
  const rect = base('rectangle', x, y, w, h, { fill: c.fill, stroke: '#868e96', width: 1 });
  rect.roundness = { type: 3 };
  return bindText(rect, text, { fontSize: 18 });
}

// 두 도형을 잇는 화살표(연결선): 중심을 잇는 선이 각 도형 외곽 상자와 만나는 곳에서 시작/끝나고, 양쪽에 binding 이 걸린다.
export function boxCenter(el) {
  return { x: el.x + el.width / 2, y: el.y + el.height / 2 };
}
function edgePoint(el, toward) {
  const c = boxCenter(el);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (!dx && !dy) return c;
  const sx = el.width / 2 / Math.abs(dx || 1e-9);
  const sy = el.height / 2 / Math.abs(dy || 1e-9);
  const k = Math.min(sx, sy);
  return { x: c.x + dx * k, y: c.y + dy * k };
}
export function makeConnector(a, b, st = {}) {
  const ca = boxCenter(a);
  const cb = boxCenter(b);
  const p1 = edgePoint(a, cb);
  const p2 = edgePoint(b, ca);
  const el = makeLine(p1.x, p1.y, p2.x, p2.y, { stroke: '#495057', ...st }, true);
  el.startBinding = { elementId: a.id, focus: 0, gap: 4 };
  el.endBinding = { elementId: b.id, focus: 0, gap: 4 };
  for (const s of [a, b]) s.boundElements = [...(Array.isArray(s.boundElements) ? s.boundElements : []), { id: el.id, type: 'arrow' }];
  return el;
}

// ---------------------------------------------------------------- 맞춤, 분포
// units: [{ els, box:{x,y,w,h} }]. 맞춤: 선택 전체 상자를 기준으로 각 단위의 이동량 [dx,dy] 목록.
export function alignDeltas(boxes, how) {
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return boxes.map((b) => {
    if (how === 'left') return [x0 - b.x, 0];
    if (how === 'right') return [x1 - (b.x + b.w), 0];
    if (how === 'centerH') return [(x0 + x1) / 2 - (b.x + b.w / 2), 0];
    if (how === 'top') return [0, y0 - b.y];
    if (how === 'bottom') return [0, y1 - (b.y + b.h)];
    if (how === 'centerV') return [0, (y0 + y1) / 2 - (b.y + b.h / 2)];
    return [0, 0];
  });
}
// 같은 간격으로 늘어놓기(3개 이상). 양 끝 단위는 그대로 두고 가운데 것을 옮긴다. axis: 'h' | 'v'
export function distributeDeltas(boxes, axis) {
  const n = boxes.length;
  const out = boxes.map(() => [0, 0]);
  if (n < 3) return out;
  const pos = axis === 'h' ? 'x' : 'y';
  const len = axis === 'h' ? 'w' : 'h';
  const order = boxes.map((b, i) => i).sort((i, j) => boxes[i][pos] - boxes[j][pos]);
  const first = boxes[order[0]];
  const last = boxes[order[n - 1]];
  const total = last[pos] + last[len] - first[pos];
  const used = order.reduce((s, i) => s + boxes[i][len], 0);
  const gap = (total - used) / (n - 1);
  let cur = first[pos] + first[len] + gap;
  for (let k = 1; k < n - 1; k++) {
    const b = boxes[order[k]];
    const d = cur - b[pos];
    out[order[k]] = axis === 'h' ? [d, 0] : [0, d];
    cur += b[len] + gap;
  }
  return out;
}

// ---------------------------------------------------------------- 템플릿 7종
export const TEMPLATES = [
  { id: 'kanban', label: N_('칸반 보드') },
  { id: 'swot', label: N_('SWOT 분석') },
  { id: 'kpt', label: N_('KPT 회고') },
  { id: 'flow', label: N_('플로우차트') },
  { id: 'matrix', label: N_('우선순위 매트릭스') },
  { id: 'roadmap', label: N_('로드맵') },
  { id: 'minutes', label: N_('회의록') },
];

function panel(x, y, w, h, title, fill, stroke = '#868e96') {
  const r = makeShape('rect', x, y, w, h, { fill, stroke, width: 2 });
  return bindText(r, title, { fontSize: 22, vAlign: 'top' });
}

// 템플릿 한 개를 (ox, oy) 왼쪽 위 기준으로 만든 요소 목록
export function buildTemplate(id, ox = 0, oy = 0) {
  const out = [];
  const add = (...els) => { out.push(...els.flat()); };
  if (id === 'kanban') {
    const cols = [[t('할 일'), '#fff9db'], [t('진행 중'), '#e7f5ff'], [t('완료'), '#ebfbee']];
    cols.forEach(([title, fill], i) => add(panel(ox + i * 280, oy, 260, 460, title, fill)));
    add(makeSticky(ox + 50, oy + 70, 'yellow', t('할 일 1')), makeSticky(ox + 50, oy + 210, 'yellow', t('할 일 2')), makeSticky(ox + 330, oy + 70, 'blue', t('진행 중인 일')), makeSticky(ox + 610, oy + 70, 'green', t('끝낸 일')));
  } else if (id === 'swot') {
    const q = [[t('강점 (Strengths)'), '#d3f9d8', 0, 0], [t('약점 (Weaknesses)'), '#ffe3e3', 1, 0], [t('기회 (Opportunities)'), '#d0ebff', 0, 1], [t('위협 (Threats)'), '#fff3bf', 1, 1]];
    for (const [title, fill, cx, cy] of q) add(panel(ox + cx * 340, oy + cy * 280, 320, 260, title, fill));
  } else if (id === 'kpt') {
    const cols = [[t('유지 (Keep)'), '#d3f9d8'], [t('문제 (Problem)'), '#ffe3e3'], [t('시도 (Try)'), '#d0ebff']];
    cols.forEach(([title, fill], i) => add(panel(ox + i * 300, oy, 280, 420, title, fill)));
    add(makeSticky(ox + 60, oy + 80, 'green', t('계속할 것')), makeSticky(ox + 360, oy + 80, 'red', t('어려웠던 것')), makeSticky(ox + 660, oy + 80, 'blue', t('해 볼 것')));
  } else if (id === 'flow') {
    const mk = (kind, x, y, w, h, text, fill, stroke) => bindText(makeShape(kind, ox + x, oy + y, w, h, { fill, stroke }), text);
    const s = mk('ellipse', 100, 0, 160, 70, t('시작'), '#d3f9d8', '#2f9e44');
    const p = mk('rect', 100, 130, 160, 80, t('처리'), '#d0ebff', '#1971c2');
    const d = mk('diamond', 80, 280, 200, 130, t('조건?'), '#fff3bf', '#f08c00');
    const y = mk('rect', 100, 480, 160, 80, t('예: 완료'), '#d0ebff', '#1971c2');
    const n = mk('rect', 400, 305, 160, 80, t('아니오: 다시 처리'), '#ffe3e3', '#e03131');
    add(s, p, d, y, n);
    const link = (a, b, label) => {
      const c = makeConnector(a[0], b[0]);
      add(c);
      if (label) add(makeText(c.x + c.points[1][0] / 2 + 8, c.y + c.points[1][1] / 2 - 22, label, { fontSize: 16 }));
    };
    link(s, p);
    link(p, d);
    link(d, y, t('예'));
    link(d, n, t('아니오'));
  } else if (id === 'matrix') {
    const q = [[t('중요하고 급함: 지금 하기'), '#ffe3e3', 1, 0], [t('중요하지만 급하지 않음: 계획하기'), '#d3f9d8', 0, 0], [t('급하지만 덜 중요: 맡기기'), '#fff3bf', 1, 1], [t('급하지도 중요하지도 않음: 안 하기'), '#f1f3f5', 0, 1]];
    for (const [title, fill, cx, cy] of q) add(panel(ox + 60 + cx * 320, oy + cy * 240, 300, 220, title, fill));
    add(makeLine(ox + 40, oy + 480, ox + 40, oy - 10, { stroke: '#495057' }, true), makeText(ox - 10, oy - 40, t('중요도'), { fontSize: 18 }));
    add(makeLine(ox + 60, oy + 500, ox + 680, oy + 500, { stroke: '#495057' }, true), makeText(ox + 640, oy + 510, t('긴급도'), { fontSize: 18 }));
  } else if (id === 'roadmap') {
    add(makeLine(ox, oy + 60, ox + 880, oy + 60, { stroke: '#495057', width: 3 }, true));
    const ph = [[t('1단계: 준비'), '#d0ebff', 'blue'], [t('2단계: 실행'), '#d3f9d8', 'green'], [t('3단계: 확산'), '#fff3bf', 'yellow']];
    ph.forEach(([title, fill, col], i) => {
      add(panel(ox + i * 290, oy + 100, 270, 70, title, fill));
      add(makeSticky(ox + 20 + i * 290, oy + 200, col, t('핵심 목표'), 230, 100));
      add(makeSticky(ox + 20 + i * 290, oy + 320, col, t('할 일'), 230, 100));
    });
    add(makeText(ox, oy + 20, t('로드맵'), { fontSize: 24 }));
  } else if (id === 'minutes') {
    const rows = [[t('회의록'), 60, 1], [t('일시와 장소'), 70, 0], [t('참석자'), 70, 0], [t('안건'), 100, 0], [t('논의 내용'), 180, 0], [t('결정 사항'), 120, 0], [t('할 일 (담당, 기한)'), 140, 0]];
    let y = oy;
    for (const [title, h, head] of rows) {
      add(panel(ox, y, 640, h, title, head ? '#e7f5ff' : '#ffffff'));
      y += h + 12;
    }
  } else throw new Error('unknown template ' + id);
  // 만든 요소가 서로 같은 id 를 갖지 않게(가능성은 낮지만) 한 번 검사
  const seen = new Set();
  for (const e of out) { if (seen.has(e.id)) e.id = newId(); seen.add(e.id); }
  return out;
}
