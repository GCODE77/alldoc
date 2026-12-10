// 아이콘 생성기. 원본 src/assets/icon/alldoc.svg(rect, polygon 만 사용)를 읽어 직접 래스터화한다(외부 라이브러리 없음, 4x4 슈퍼샘플링).
// 출력: PWA 아이콘 3개(public/icons), 안드로이드 런처 아이콘(mipmap 5개 해상도: 사각, 원형, 적응형 전경)과 적응형 배경 색, 시작 화면, reports/icon_preview.png
// 실행: node scripts/make_icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePng } from '../tests/lib/png.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svg = fs.readFileSync(path.join(root, 'src/assets/icon/alldoc.svg'), 'utf8');

// ---- SVG(단순 부분집합) 읽기 ----
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const attr = (tag, name) => { const m = tag.match(new RegExp('\\s' + name + '="([^"]*)"')); return m ? m[1] : null; };
const shapes = [];
for (const m of svg.matchAll(/<(rect|polygon)\b[^>]*>/g)) {
  const tag = m[0];
  const layer = attr(tag, 'data-layer');
  const fill = hex(attr(tag, 'fill'));
  if (m[1] === 'rect') shapes.push({ t: 'rect', layer, fill, x: +attr(tag, 'x'), y: +attr(tag, 'y'), w: +attr(tag, 'width'), h: +attr(tag, 'height'), rx: +(attr(tag, 'rx') || 0) });
  else shapes.push({ t: 'poly', layer, fill, pts: attr(tag, 'points').trim().split(/\s+/).map((p) => p.split(',').map(Number)) });
}
const BG = shapes.filter((s) => s.layer === 'bg');
const ART = shapes.filter((s) => s.layer === 'art');
const NAVY = BG[0].fill;
const VB = 512;

function inRect(s, x, y) {
  if (x < s.x || x >= s.x + s.w || y < s.y || y >= s.y + s.h) return false;
  if (!s.rx) return true;
  const cx = Math.min(x - s.x, s.x + s.w - x), cy = Math.min(y - s.y, s.y + s.h - y);
  return cx >= s.rx || cy >= s.rx || Math.hypot(s.rx - cx, s.rx - cy) <= s.rx;
}
function inPoly(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const hit = (s, x, y) => (s.t === 'rect' ? inRect(s, x, y) : inPoly(s.pts, x, y));

// mode: any(둥근 사각 배경), round(원형 배경), maskable(꽉 찬 배경, 그림 축소), foreground(배경 없음, 그림 축소), plain(배경만 단색)
// 반환: RGBA Uint8Array
function render(size, mode) {
  const SS = 4;
  const artScale = mode === 'any' ? 1 : mode === 'round' ? 0.8 : 0.85; // 안전 영역에 맞춘 축소
  const out = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((px + (sx + 0.5) / SS) / size) * VB, y = ((py + (sy + 0.5) / SS) / size) * VB;
          let col = null;
          if (mode !== 'foreground') {
            if (mode === 'any') { if (inRect(BG[0], x, y)) col = NAVY; }
            else if (mode === 'round') { if (Math.hypot(x - 256, y - 256) <= 256) col = NAVY; }
            else col = NAVY;
          }
          if (mode !== 'plain') {
            const ax = (x - 256) / artScale + 256, ay = (y - 256) / artScale + 256;
            for (const s of ART) if (hit(s, ax, ay)) col = s.fill;
          }
          if (col) { r += col[0]; g += col[1]; b += col[2]; a += 255; }
        }
      }
      const n = SS * SS, o = (py * size + px) * 4;
      if (a) { out[o] = Math.round(r / (a / 255)); out[o + 1] = Math.round(g / (a / 255)); out[o + 2] = Math.round(b / (a / 255)); out[o + 3] = Math.round(a / n); }
    }
  }
  return out;
}
const png = (size, mode) => { const d = render(size, mode); return makePng(size, size, (x, y) => { const o = (y * size + x) * 4; return [d[o], d[o + 1], d[o + 2], d[o + 3]]; }); };
const write = (p, buf) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, buf); };

// ---- PWA ----
const pub = path.join(root, 'public/icons');
write(path.join(pub, 'icon-192.png'), png(192, 'any'));
write(path.join(pub, 'icon-512.png'), png(512, 'any'));
write(path.join(pub, 'icon-maskable-512.png'), png(512, 'maskable'));

// ---- 안드로이드 ----
const res = path.join(root, 'android/app/src/main/res');
const LEGACY = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const FG = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
for (const [d, s] of Object.entries(LEGACY)) {
  write(path.join(res, `mipmap-${d}/ic_launcher.png`), png(s, 'any'));
  write(path.join(res, `mipmap-${d}/ic_launcher_round.png`), png(s, 'round'));
}
for (const [d, s] of Object.entries(FG)) write(path.join(res, `mipmap-${d}/ic_launcher_foreground.png`), png(s, 'foreground'));
const navyHex = '#' + NAVY.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
write(path.join(res, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${navyHex}</color>\n</resources>\n`);
const splash = makePng(8, 8, () => [...NAVY, 255]);
if (fs.existsSync(res)) for (const dir of fs.readdirSync(res).filter((n) => /^drawable(-(land|port)-.*)?$/.test(n) && fs.existsSync(path.join(res, n, 'splash.png')))) write(path.join(res, dir, 'splash.png'), splash);

// ---- PC 앱(Electron) 아이콘: desktop/build/icon.ico (PNG 내장 ICO, 16~256) ----
{
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const pngs = sizes.map((s) => Buffer.from(png(s, 'any')));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let off = head.length;
  sizes.forEach((s, i) => {
    const o = 6 + i * 16;
    head[o] = s === 256 ? 0 : s; head[o + 1] = s === 256 ? 0 : s;
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(pngs[i].length, o + 8); head.writeUInt32LE(off, o + 12);
    off += pngs[i].length;
  });
  write(path.join(root, 'desktop/build/icon.ico'), Buffer.concat([head, ...pngs]));
}

// ---- 미리보기 시트 (reports/icon_preview.png): 큰 아이콘, 작은 크기 3종, 원형, maskable 을 밝은 배경과 어두운 배경에 나란히 ----
const tiles = [[256, 'any'], [96, 'any'], [48, 'any'], [32, 'any'], [96, 'round'], [96, 'maskable']];
const PAD = 16;
const W = tiles.reduce((a, [s]) => a + s + PAD, PAD), H = 256 + PAD * 2;
const sheet = new Uint8Array(W * H * 4);
for (let i = 0; i < W * H; i++) { const left = (i % W) < W / 2; const bgc = left ? [238, 241, 246] : [32, 36, 44]; sheet.set([...bgc, 255], i * 4); }
let cx = PAD;
for (const [s, mode] of tiles) {
  const d = render(s, mode); const oy = PAD + Math.floor((256 - s) / 2);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const o = (y * s + x) * 4, a = d[o + 3] / 255, p = ((oy + y) * W + cx + x) * 4;
    for (let k = 0; k < 3; k++) sheet[p + k] = Math.round(d[o + k] * a + sheet[p + k] * (1 - a));
  }
  cx += s + PAD;
}
write(path.join(root, 'reports/icon_preview.png'), makePng(W, H, (x, y) => { const o = (y * W + x) * 4; return [sheet[o], sheet[o + 1], sheet[o + 2], 255]; }));
console.log('아이콘 생성 완료 (PWA 3, 안드로이드 mipmap 15, 배경색 ' + navyHex + ', 미리보기)');
