// drawio 편집기 도형 팔레트와 색 견본(순수 데이터, node 시험 가능). 그릴 수 있는 모양만 둔다(사각형, 둥근 사각형, 타원, 마름모, 삼각형, 육각형, 평행사변형, 글).
import { t, N_ } from '../common/i18n.js';

export const PALETTE = [
  {
    id: 'general',
    label: N_('일반'),
    shapes: [
      { id: 'rect', label: N_('사각형'), style: 'rounded=0;whiteSpace=wrap;', w: 120, h: 60 },
      { id: 'rounded', label: N_('둥근 사각형'), style: 'rounded=1;whiteSpace=wrap;', w: 120, h: 60 },
      { id: 'text', label: N_('텍스트'), style: 'text;whiteSpace=wrap;', w: 100, h: 30, text: N_('텍스트') },
      { id: 'ellipse', label: N_('타원'), style: 'ellipse;whiteSpace=wrap;', w: 120, h: 70 },
      { id: 'square', label: N_('정사각형'), style: 'rounded=0;whiteSpace=wrap;', w: 80, h: 80 },
      { id: 'circle', label: N_('원'), style: 'ellipse;whiteSpace=wrap;', w: 80, h: 80 },
      { id: 'diamond', label: N_('마름모'), style: 'rhombus;whiteSpace=wrap;', w: 100, h: 80 },
      { id: 'triangle', label: N_('삼각형'), style: 'triangle;whiteSpace=wrap;', w: 80, h: 80 },
      { id: 'hexagon', label: N_('육각형'), style: 'shape=hexagon;whiteSpace=wrap;', w: 120, h: 80 },
      { id: 'parallelogram', label: N_('평행사변형'), style: 'shape=parallelogram;whiteSpace=wrap;', w: 120, h: 60 },
    ],
  },
];

// 연결선 종류(두 도형을 이어 준다)
export const EDGE_KINDS = [
  { id: 'straight', label: N_('직선 연결선'), style: 'endArrow=classic;html=0;' },
  { id: 'ortho', label: N_('직각 연결선'), style: 'edgeStyle=orthogonalEdgeStyle;endArrow=classic;html=0;' },
];

// 색 견본: 채우기 + 선 색 짝
export const SWATCHES = [
  ['#ffffff', '#000000'], ['#dbeafe', '#3b82f6'], ['#dcfce7', '#22c55e'], ['#ffedd5', '#f97316'],
  ['#fef9c3', '#eab308'], ['#fee2e2', '#ef4444'], ['#ede9fe', '#8b5cf6'], ['#f3f4f6', '#6b7280'],
];

// 모양 이름으로 찾기(번역된 이름 기준, 대소문자 무시). 빈 검색은 전부.
export function searchShapes(query, shapes = PALETTE.flatMap((g) => g.shapes)) {
  const q = String(query || '').trim().toLocaleLowerCase();
  if (!q) return shapes;
  return shapes.filter((s) => t(s.label).toLocaleLowerCase().includes(q) || s.id.includes(q));
}

// #rgb / #rrggbb 만 색 입력칸에 쓸 수 있다. 그 밖(이름, none, 빈 값)은 fallback.
export function toHex(v, fallback) {
  const s = String(v || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
  if (m) return ('#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toLowerCase();
  return fallback;
}

export const snap = (v, on, step = 10) => (on ? Math.round(v / step) * step : Math.round(v * 100) / 100);

// 크기 끌기: 손잡이 이름(n, s, e, w, ne, nw, se, sw)과 이동량으로 새 위치·크기. 최소 크기 min.
export function resizeRect(rect, handle, dx, dy, { min = 10, snapOn = true } = {}) {
  let { x, y, w, h } = rect;
  const right = x + w;
  const bottom = y + h;
  if (handle.includes('e')) w = Math.max(min, w + dx);
  if (handle.includes('s')) h = Math.max(min, h + dy);
  if (handle.includes('w')) { const nx = Math.min(right - min, x + dx); w = right - nx; x = nx; }
  if (handle.includes('n')) { const ny = Math.min(bottom - min, y + dy); h = bottom - ny; y = ny; }
  return { x: snap(x, snapOn), y: snap(y, snapOn), w: Math.max(min, snap(w, snapOn)), h: Math.max(min, snap(h, snapOn)) };
}
