// 화이트보드 크기 조절·회전 계산(29단계, 자체 설계). DOM 이 없어 Node 시험에서 그대로 쓴다.
// 좌표는 모두 장면 좌표. 상자는 {x, y, w, h}(회전하기 전의 틀), 각도는 라디안(Excalidraw angle, 시계 방향이 +).
export const MIN_SIZE = 8;
export const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const HV = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export function rot(x, y, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}
export function normAngle(a) {
  const T = Math.PI * 2;
  let r = a % T;
  if (r < 0) r += T;
  return Math.abs(r - T) < 1e-9 ? 0 : r;
}
export const boxCenterOf = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

// 요소 하나의 (회전 전) 상자. 선·손그림은 점들의 경계, 그 밖은 x, y, width, height(음수 폭은 뒤집어서).
export function boxOf(el) {
  if (Array.isArray(el.points) && el.points.length && (el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw')) {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const p of el.points) {
      if (!Array.isArray(p)) continue;
      const px = num(el.x) + num(p[0]);
      const py = num(el.y) + num(p[1]);
      x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
    }
    if (Number.isFinite(x0)) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  let x = num(el.x); let y = num(el.y); let w = num(el.width); let h = num(el.height);
  if (w < 0) { x += w; w = -w; }
  if (h < 0) { y += h; h = -h; }
  return { x, y, w, h };
}
export function unionBox(boxes) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const b of boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

// 손잡이 id('nw' 등)의 장면 좌표(회전한 틀 위)
export function handlePoint(box, angle, h) {
  const [hx, hy] = HV[h];
  const c = boxCenterOf(box);
  const [dx, dy] = rot((hx * box.w) / 2, (hy * box.h) / 2, angle);
  return { x: c.x + dx, y: c.y + dy };
}
// 회전 손잡이: 위쪽 가운데에서 dist 만큼 바깥
export function rotateHandlePoint(box, angle, dist = 26) {
  const c = boxCenterOf(box);
  const [dx, dy] = rot(0, -(box.h / 2 + dist), angle);
  return { x: c.x + dx, y: c.y + dy };
}
// 틀의 네 모서리(장면 좌표, 시계 방향: 왼위, 오른위, 오른아래, 왼아래)
export function cornersOf(box, angle) {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const c = boxCenterOf(box);
    const [dx, dy] = rot((sx * box.w) / 2, (sy * box.h) / 2, angle);
    return [c.x + dx, c.y + dy];
  });
}

// 손잡이를 장면 좌표로 (dx, dy) 끌었을 때의 새 틀. 반대쪽 손잡이(고정점)의 장면 위치는 변하지 않는다.
// keep: 가로세로 비율 유지(모서리는 더 크게 변한 쪽 기준, 변 손잡이는 반대 방향도 같은 비율로).
export function resizeBox(box, angle, handle, dx, dy, { keep = false } = {}) {
  const hv = HV[handle];
  if (!hv) return { ...box };
  const [hx, hy] = hv;
  const [ldx, ldy] = rot(dx, dy, -angle);
  let nw = hx ? Math.max(MIN_SIZE, box.w + hx * ldx) : box.w;
  let nh = hy ? Math.max(MIN_SIZE, box.h + hy * ldy) : box.h;
  if (keep && box.w > 1e-9 && box.h > 1e-9) {
    let s;
    if (hx && hy) s = Math.max(nw / box.w, nh / box.h);
    else if (hx) s = nw / box.w;
    else s = nh / box.h;
    s = Math.max(s, MIN_SIZE / box.w, MIN_SIZE / box.h);
    nw = box.w * s;
    nh = box.h * s;
  }
  const c = boxCenterOf(box);
  const [ax, ay] = rot(hx ? (-hx * box.w) / 2 : 0, hy ? (-hy * box.h) / 2 : 0, angle);
  const [bx, by] = rot(hx ? (-hx * nw) / 2 : 0, hy ? (-hy * nh) / 2 : 0, angle);
  const cx = c.x + ax - bx;
  const cy = c.y + ay - by;
  return { x: cx - nw / 2, y: cy - nh / 2, w: nw, h: nh };
}

// 회전 중심에서 본 포인터 방향의 각도(위쪽이 0, 시계 방향이 +). snap 이 true 면 15도 단위로 맞춘다.
export function angleFromPoint(center, pt, snap = false) {
  let a = Math.atan2(pt.x - center.x, -(pt.y - center.y));
  if (snap) {
    const k = Math.PI / 12;
    a = Math.round(a / k) * k;
  }
  return normAngle(a);
}
// 처음 각도에서 시작해 포인터가 startPt 에서 pt 로 돌았을 때의 새 각도. snap 이면 결과를 15도 단위로.
export function rotatedAngle(center, startAngle, startPt, pt, snap = false) {
  const a0 = angleFromPoint(center, startPt);
  const a1 = angleFromPoint(center, pt);
  let r = normAngle(startAngle + (a1 - a0));
  if (snap) {
    const k = Math.PI / 12;
    r = normAngle(Math.round(r / k) * k);
  }
  return r;
}
