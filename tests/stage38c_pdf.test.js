// 38C PDF: 뒤집힌 글(화면 180도)과 기울어진, 비스듬한 글 고르기, 고치기, 찾기 상자, 미리 보기 행렬.
// 합성 PDF 는 pdf-lib 으로 만든다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { applyEdits } from '../src/pdf/save.js';
import { pageContentBytes } from '../src/pdf/textremove.js';
import { editableRuns, replaceItem, toDisplay, fromDisplay, displayRect, displaySize, axisAngle, textFrame, previewMatrix } from '../src/pdf/edit34.js';
import { pageText, findAll, boxesOf } from '../src/pdf/pdffind.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fontBytes = new Uint8Array(readFileSync(path.join(root, 'src/assets/fonts/NanumGothic-Regular.ttf')));
const open = (bytes) => pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, useSystemFonts: false }).promise;
const textOf = async (bytes) => (await (await (await open(bytes)).getPage(1)).getTextContent()).items;
const allText = async (bytes) => (await textOf(bytes)).map((x) => x.str).join('|');
const dec = (b) => new TextDecoder('latin1').decode(b);
const VIEW = [0, 0, 600, 800];
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const unit = (x, y) => { const h = Math.hypot(x, y); return [x / h, y / h]; };
const sameDir = (p, q) => { const a = unit(p[0], p[1]), b = unit(q[0], q[1]); return a[0] * b[0] + a[1] * b[1] > 0.999; };

// 쪽 회전 rot, 글 [text, X, Y, 사용자 공간 회전(도, 반시계), xSkew(도), size]. X, Y 는 화면 좌표 기준점.
async function pdfWith(rot, lines) {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  if (rot) page.setRotation(degrees(rot));
  for (const [text, X, Y, r = 0, sk = 0, size = 14] of lines) {
    const p = fromDisplay(VIEW, rot, X, Y);
    page.drawText(text, { x: p.x, y: p.y, size, font: f, rotate: degrees(r), ...(sk ? { xSkew: degrees(sk) } : {}) });
  }
  return doc.save();
}

for (const rot of [0, 90, 180, 270]) {
  test(`쪽 회전 ${rot}도의 뒤집힌 글: any 로만 고르고, 지우고, 같은 방향 같은 자리에 새 글`, async () => {
    const ang = (rot + 180) % 360; // 화면에서 180 도
    const bytes = await pdfWith(rot, [['Upside down', 300, 300, ang], ['Keep this', 60, 100, rot]]);
    const items = await textOf(bytes);
    assert.ok(!editableRuns(items, { rot, sideways: true }).some((r) => r.str === 'Upside down'), '37C 기본값은 그대로 고르지 않는다');
    const run = editableRuns(items, { rot, sideways: true, any: true }).find((r) => r.str === 'Upside down');
    assert.ok(run, JSON.stringify(items.map((x) => [x.str, x.transform])));
    assert.equal(run.flipped, true);
    assert.equal(run.rot || 0, ang);
    const d = displayRect(VIEW, rot, run.cover);
    assert.ok(d.w > d.h * 3 && near(d.X + d.w, 300, 2) && d.Y < 300 && d.Y + d.h > 300, JSON.stringify(d));
    const report = [];
    const out = await applyEdits(bytes, [replaceItem(0, run, 'New flip')], { fontBytes, report });
    assert.equal(report[0].method, 'removed', JSON.stringify(report));
    const s = await allText(out);
    assert.ok(!s.includes('Upside down') && s.includes('New flip') && s.includes('Keep this'), s);
    const nw = (await textOf(out)).find((x) => x.str === 'New flip');
    assert.equal(axisAngle(...nw.transform.slice(0, 4)), ang);
    const p = toDisplay(VIEW, rot, nw.transform[4], nw.transform[5]);
    assert.ok(near(p.X, 300, 0.1) && near(p.Y, 300, 0.1), JSON.stringify(p));
    // 미리 보기 행렬: 화면에서 글 진행은 왼쪽, 아래쪽은 위
    const pm = previewMatrix(VIEW, rot, replaceItem(0, run, 'x'));
    assert.ok(near(pm.m[0], -1, 1e-6) && near(pm.m[3], -1, 1e-6) && near(pm.X, 300, 0.1), JSON.stringify(pm));
  });
}

const SLANTS = [[30, 0], [135, 0], [0, 20], [45, 15]];
for (const rot of [0, 90]) {
  for (const [r, sk] of SLANTS) {
    test(`쪽 회전 ${rot}도, 글 회전 ${r}도 기울임 ${sk}도: 고르고 지우고 같은 행렬로 새 글, 찾기 상자`, async () => {
      const bytes = await pdfWith(rot, [['Slanted text', 250, 400, r, sk], ['Keep this', 60, 100, rot]]);
      const items = await textOf(bytes);
      assert.ok(!editableRuns(items, { rot, sideways: true }).some((x) => x.str === 'Slanted text'), '기본값은 고르지 않는다');
      const run = editableRuns(items, { rot, sideways: true, any: true }).find((x) => x.str === 'Slanted text');
      assert.ok(run && run.mat, JSON.stringify(items.map((x) => [x.str, x.transform])));
      const P = fromDisplay(VIEW, rot, 250, 400);
      assert.ok(near(run.x, P.x, 0.01) && near(run.y, P.y, 0.01));
      assert.ok(run.cover[0] <= P.x && run.cover[2] >= P.x && run.cover[1] <= P.y && run.cover[3] >= P.y, JSON.stringify(run.cover));
      const it = replaceItem(0, run, 'Fresh words');
      assert.deepEqual(it.mat, run.mat);
      const report = [];
      const out = await applyEdits(bytes, [it], { fontBytes, report });
      assert.equal(report[0].method, 'removed', JSON.stringify(report));
      const s = await allText(out);
      assert.ok(!s.includes('Slanted') && s.includes('Fresh words') && s.includes('Keep this'), s);
      const nw = (await textOf(out)).find((x) => x.str === 'Fresh words');
      assert.ok(sameDir(nw.transform, run.mat) && sameDir(nw.transform.slice(2), run.mat.slice(2)), JSON.stringify([nw.transform, run.mat]));
      assert.ok(near(nw.transform[4], P.x, 0.01) && near(nw.transform[5], P.y, 0.01));
      assert.ok(near(Math.hypot(nw.transform[2], nw.transform[3]), run.size, 0.01), '같은 글자 크기');
      assert.ok(!pageContentBytes(await PDFDocument.load(out), 0).map(dec).join('\n').includes('1 1 1 rg'), '지웠으니 흰 칠 없음');
      // 찾기 상자: 화면 경계 상자가 기준점을 품는다
      const pt = pageText(items);
      const m = findAll(pt.text, 'Slanted')[0];
      const [b] = boxesOf(pt.spans, m.start, m.end, VIEW, rot);
      const ds = displaySize(VIEW, rot);
      const X = b.l * ds.width, Y = b.t * ds.height, w = b.w * ds.width, h = b.h * ds.height;
      assert.ok(X <= 251 && X + w >= 249 && Y <= 401 && Y + h >= 399 && w > 5 && h > 5, JSON.stringify({ X, Y, w, h }));
    });
  }
}

test('기울어진 글을 지울 수 없을 때(cover)는 글 틀 평행사변형만 흰색으로 덮고 새 글을 쓴다', async () => {
  const bytes = await pdfWith(0, [['Tilted', 200, 300, 30]]);
  const run = editableRuns(await textOf(bytes), { any: true }).find((x) => x.str === 'Tilted');
  const report = [];
  const out = await applyEdits(bytes, [{ ...replaceItem(0, run, 'Over'), mode: 'cover' }], { fontBytes, report });
  assert.equal(report[0].method, 'covered');
  const content = pageContentBytes(await PDFDocument.load(out), 0).map(dec).join('\n');
  assert.ok(/0\.866 0\.5 -0\.5 0\.866 [\d.]+ [\d.]+ cm\s+1 1 1 rg[\s\S]*re\s+f/.test(content), content.slice(-600));
  const s = await allText(out);
  assert.ok(s.includes('Tilted') && s.includes('Over'), s);
});

test('textFrame: 납작하거나 거울인 행렬은 고르지 않는다', () => {
  assert.equal(textFrame([10, 0, 10, 0]), null);
  assert.equal(textFrame([10, 0, 0, -10]), null);
  const fr = textFrame([10, 0, 0, 12]);
  assert.equal(fr.sx, 10);
  assert.equal(fr.size, 12);
  assert.equal(editableRuns([{ str: 'mirror', transform: [-10, 0, 0, 10, 5, 5], width: 30 }], { any: true }).length, 0);
});

test('미리 보기 행렬: 회전 없는 똑바른 글은 단위 행렬, 가로 배율은 반영', () => {
  const pm = previewMatrix(VIEW, 0, { x: 100, y: 700, size: 10 });
  assert.deepEqual(pm.m.map((v) => Math.round(v * 1e6) / 1e6 + 0), [1, 0, 0, 1]);
  assert.ok(near(pm.X, 100, 1e-9) && near(pm.Y, 100, 1e-9));
  const pm2 = previewMatrix(VIEW, 0, { x: 0, y: 0, size: 10, mat: [20, 0, 0, 10] });
  assert.ok(near(pm2.m[0], 2, 1e-9));
});
