// 슬라이드 크기, 맞춤선, 확대 단계. 크기 단위는 EMU(1mm = 36000)
const MM = 36000;
const INCH = 914400;
export const SLIDE_SIZE_PRESETS = {
  '16:9': { cx: (40 / 3) * INCH, cy: 7.5 * INCH },
  '4:3': { cx: 10 * INCH, cy: 7.5 * INCH },
  A4: { cx: 297 * MM, cy: 210 * MM },
  A3: { cx: 420 * MM, cy: 297 * MM },
};
export const presetSize = (key, portrait) => { const { cx, cy } = SLIDE_SIZE_PRESETS[key]; return portrait ? { cx: cy, cy: cx } : { cx, cy }; };
// 방향과 관계없이 0.5mm 안으로 맞는 이름. 없으면 null
export function matchSlideSizePreset(size) {
  const near = (a, b) => Math.abs(a - b) <= MM / 2;
  const fits = (p) => (near(p.cx, size.cx) && near(p.cy, size.cy)) || (near(p.cx, size.cy) && near(p.cy, size.cx));
  return Object.keys(SLIDE_SIZE_PRESETS).find((k) => fits(SLIDE_SIZE_PRESETS[k])) || null;
}

// 상자의 양 끝과 가운데를 가까운 선에 붙인다. targets: [{ v: [x], h: [y] }] -> { x|null, y|null, guides: [{ axis, pos }] }
export function computeSnap(box, targets, reach = 6) {
  const guides = [];
  const along = (axis, start, size) => {
    let gap = Infinity; let moved = null; let at = 0;
    for (const pos of targets.flatMap((g) => g[axis])) {
      for (const part of [0, 0.5, 1]) {
        const to = pos - size * part;
        if (Math.abs(to - start) <= reach && Math.abs(to - start) < gap) { gap = Math.abs(to - start); moved = to; at = pos; }
      }
    }
    if (moved !== null) guides.push({ axis, pos: at });
    return moved;
  };
  const x = along('v', box.x, box.w);
  const y = along('h', box.y, box.h);
  return { x, y, guides };
}

const ZOOMS = [0.1, 0.25, 0.33, 0.5, 0.66, 0.75, 1, 1.5, 2, 3, 4];
const [LEAST, MOST] = [ZOOMS[0], ZOOMS[ZOOMS.length - 1]];
export const clampZoom = (z) => Math.max(LEAST, Math.min(MOST, z));
// 0.5% 안은 같은 단계로 본다
export const nextPreset = (z) => ZOOMS.filter((s) => s - z > 0.005)[0] || MOST;
export const prevPreset = (z) => ZOOMS.filter((s) => z - s > 0.005).pop() || LEAST;
