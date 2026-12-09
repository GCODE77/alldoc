// 7단계: 안드로이드 런처 아이콘과 시작 화면 이미지를 직접 생성한다(외부 자산 없음). 실행: node scripts/make_android_assets.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePng } from '../tests/lib/png.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const res = path.join(root, 'android/app/src/main/res');
const BLUE = [31, 95, 209, 255];
const WHITE = [255, 255, 255, 255];

// a, b: 0..1 좌표의 문서 그림. 문서(흰색)와 줄(파랑). 배경 투명이면 null 반환
function docPixel(a, b) {
  const doc = a > 0.28 && a < 0.72 && b > 0.18 && b < 0.82;
  const fold = a > 0.58 && b < 0.32 && a - 0.58 + (0.32 - b) > 0.14;
  if (!doc || fold) return null;
  const line = [0.42, 0.52, 0.62, 0.72].some((t) => Math.abs(b - t) < 0.012) && a > 0.34 && a < 0.66;
  return line ? BLUE : WHITE;
}
const write = (rel, buf) => { fs.mkdirSync(path.dirname(path.join(res, rel)), { recursive: true }); fs.writeFileSync(path.join(res, rel), buf); };

const LEGACY = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const FG = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
for (const [d, s] of Object.entries(LEGACY)) {
  const sq = makePng(s, s, (x, y) => docPixel(x / s, y / s) || BLUE);
  const round = makePng(s, s, (x, y) => {
    const u = x / s - 0.5, v = y / s - 0.5;
    if (Math.hypot(u, v) > 0.5) return [0, 0, 0, 0];
    return docPixel(x / s, y / s) || BLUE;
  });
  write(`mipmap-${d}/ic_launcher.png`, sq);
  write(`mipmap-${d}/ic_launcher_round.png`, round);
}
// 적응형 아이콘 전경: 108dp 중 가운데 66%만 보이므로 문서를 그 안쪽(가운데 60%)에 맞춘다
for (const [d, s] of Object.entries(FG)) {
  write(`mipmap-${d}/ic_launcher_foreground.png`, makePng(s, s, (x, y) => {
    const k = 0.6, o = (1 - k) / 2;
    const p = docPixel((x / s - o) / k, (y / s - o) / k);
    return p && (x / s - o) / k >= 0 && (x / s - o) / k <= 1 ? p : [0, 0, 0, 0];
  }));
}
fs.writeFileSync(path.join(res, 'values/ic_launcher_background.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1F5FD1</color>\n</resources>\n');
// 시작 화면: 단색 파랑 한 장으로 모든 밀도 대체(Capacitor 기본 로고 제거)
const splash = makePng(8, 8, () => BLUE);
for (const dir of fs.readdirSync(res).filter((n) => /^drawable(-(land|port)-.*)?$/.test(n) && fs.existsSync(path.join(res, n, 'splash.png')))) write(`${dir}/splash.png`, splash);
console.log('안드로이드 아이콘과 시작 화면 생성 완료');
