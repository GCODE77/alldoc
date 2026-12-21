// 39A 쪽 나누기 계산(DOM 없음, 노드 시험): 구역(쪽 묶음) 안 본문 블록의 위·아래 위치(px, 쪽 묶음 맨 위 기준, 밀기 전)를 받아
// 쪽 경계에 걸치는 블록을 다음 쪽 글 영역 맨 위로 미는 양과 쪽 수를 돌려준다.
// 쪽 k 는 k*(H+gap) 에서 시작하고, 글 영역은 그 안의 [T, H-B] 이다. 한 쪽보다 긴 블록(긴 표 등)은 나누지 못해 밀지 않는다.
export function planPages(blocks, { H, T, B, gap = 18 }) {
  const pitch = H + gap;
  const usable = H - T - B;
  const push = [];
  let shift = 0;
  let end = T;
  for (const b of blocks) {
    let top = b.top + shift;
    const hgt = Math.max(0, b.bottom - b.top);
    let d = 0;
    if (usable > 0 && hgt <= usable + 0.5) {
      const k = Math.max(0, Math.floor(top / pitch));
      const off = top - k * pitch;
      if (off < T - 0.5) d = T - off; // 쪽 위 여백이나 쪽 사이 틈에서 시작: 이 쪽 글 영역 맨 위로
      else if (off + hgt > H - B + 0.5) d = (k + 1) * pitch + T - top; // 글 영역 아래로 넘친다: 다음 쪽으로
    }
    d = Math.max(0, Math.round(d * 100) / 100);
    push.push(d);
    shift += d;
    top += d;
    end = Math.max(end, top + hgt);
  }
  const pages = Math.max(1, Math.floor(Math.max(0, end - 1) / pitch) + 1);
  return { push, pages, height: pages * pitch - gap };
}
