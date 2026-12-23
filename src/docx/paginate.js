// 39A 쪽 나누기 계산(DOM 없음, 노드 시험): 구역(쪽 묶음) 안 본문 블록의 위·아래 위치(px, 쪽 묶음 맨 위 기준, 밀기 전)를 받아
// 쪽 경계에 걸치는 블록을 다음 쪽 글 영역 맨 위로 미는 양과 쪽 수를 돌려준다.
// 쪽 k 는 k*(H+gap) 에서 시작하고, 글 영역은 그 안의 [T, H-B] 이다. 한 쪽보다 긴 블록(긴 표 등)은 나누지 못해 밀지 않는다.
// 40C: 블록에 표시가 있으면 따른다. brk = 새 쪽에서 시작(앞 블록 끝의 쪽 나눔, 문단 앞에서 쪽 나누기), keep = 다음 문단과 함께.
// keep 으로 이어진 묶음이 쪽 경계에 걸치면 묶음 첫 블록부터 다음 쪽으로 민다(묶음이 한 쪽보다 길면 따로 다룬다).
export function planPages(blocks, { H, T, B, gap = 18 }) {
  const pitch = H + gap;
  const usable = H - T - B;
  const push = [];
  let shift = 0;
  let end = T;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    let j = i;
    while (blocks[j].keep && j + 1 < blocks.length && !blocks[j + 1].brk) j++;
    const chain = blocks[j].bottom - b.top;
    let top = b.top + shift;
    const hgt = Math.max(0, b.bottom - b.top);
    let d = 0;
    const k0 = Math.max(0, Math.floor(top / pitch));
    const off0 = top - k0 * pitch;
    if (b.brk && i > 0 && off0 > T + 0.5) d = (k0 + 1) * pitch + T - top;
    else if (j > i && usable > 0 && chain <= usable + 0.5 && off0 >= T - 0.5 && off0 + chain > H - B + 0.5 && off0 > T + 0.5) d = (k0 + 1) * pitch + T - top;
    else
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
