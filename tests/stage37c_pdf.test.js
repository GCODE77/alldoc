// 37C PDF: 회전된 쪽의 찾기 결과 상자, 옆으로 누운 글(글 방향이 쪽 회전과 90, 270 도 어긋남) 고르기와 고치기.
// 합성 PDF 는 pdf-lib 으로 만든다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { applyEdits } from '../src/pdf/save.js';
import { pageContentBytes } from '../src/pdf/textremove.js';
import { editableRuns, replaceItem, toDisplay, fromDisplay, displayRect, displaySize, axisAngle, screenAngle } from '../src/pdf/edit34.js';
import { pageText, findAll, boxesOf } from '../src/pdf/pdffind.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fontBytes = new Uint8Array(readFileSync(path.join(root, 'src/assets/fonts/NanumGothic-Regular.ttf')));
const open = (bytes) => pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, useSystemFonts: false }).promise;
const textOf = async (bytes) => (await (await (await open(bytes)).getPage(1)).getTextContent()).items;
const allText = async (bytes) => (await textOf(bytes)).map((x) => x.str).join('|');
const dec = (b) => new TextDecoder('latin1').decode(b);
const VIEW = [0, 0, 600, 800];
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// 쪽 회전 rot, 글 [text, X, Y, 화면각 sa(시계 방향 도), size] 를 화면 좌표 기준점과 화면 각도로 쓴다
async function pdfWith(rot, lines, { embedded = false } = {}) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = embedded ? await doc.embedFont(fontBytes) : await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  if (rot) page.setRotation(degrees(rot));
  for (const [text, X, Y, sa = 0, size = 14] of lines) {
    const p = fromDisplay(VIEW, rot, X, Y);
    page.drawText(text, { x: p.x, y: p.y, size, font: f, rotate: degrees((rot - sa + 360) % 360) });
  }
  return doc.save();
}

test('screenAngle: 글 방향과 쪽 회전으로 화면 각도', () => {
  assert.equal(screenAngle(0, 0), 0);
  assert.equal(screenAngle(90, 90), 0);
  assert.equal(screenAngle(90, 0), 270);
  assert.equal(screenAngle(0, 90), 90);
  assert.equal(screenAngle(180, 90), 270);
});

for (const rot of [0, 90, 180, 270]) {
  for (const sa of [90, 270]) {
    test(`쪽 회전 ${rot}도, 화면에서 ${sa}도 누운 글: sideways 로만 고르고, 지우고, 같은 방향 같은 자리에 새 글`, async () => {
      const bytes = await pdfWith(rot, [['Side words', 200, 300, sa], ['Keep this', 60, 100, 0]]);
      const items = await textOf(bytes);
      assert.ok(!editableRuns(items, { rot }).some((r) => r.str === 'Side words'), '기본값은 예전처럼 고르지 않는다');
      const runs = editableRuns(items, { rot, sideways: true });
      assert.ok(runs.some((r) => r.str === 'Keep this' && !r.sideways), '똑바른 글도 여전히 고른다');
      const run = runs.find((r) => r.str === 'Side words');
      assert.ok(run, JSON.stringify(items.map((x) => [x.str, x.transform])));
      assert.equal(run.sideways, true);
      const ang = (rot - sa + 360) % 360;
      assert.equal(run.rot || 0, ang);
      assert.equal(screenAngle(run.rot || 0, rot), sa);
      // 덮을 상자는 화면에서 세로로 길고 기준점(200,300) 을 품는다
      const d = displayRect(VIEW, rot, run.cover);
      assert.ok(d.h > d.w * 3, JSON.stringify(d));
      assert.ok(d.X < 200 && d.X + d.w > 200, JSON.stringify(d));
      assert.ok(sa === 90 ? near(d.Y, 300, 2) : near(d.Y + d.h, 300, 2), JSON.stringify(d));
      const it = replaceItem(0, run, 'New side');
      const report = [];
      const out = await applyEdits(bytes, [it], { fontBytes, report });
      assert.equal(report[0].method, 'removed', JSON.stringify(report));
      const s = await allText(out);
      assert.ok(!s.includes('Side words') && s.includes('New side') && s.includes('Keep this'), s);
      const nw = (await textOf(out)).find((x) => x.str === 'New side');
      assert.equal(axisAngle(...nw.transform.slice(0, 4)), ang, '새 글도 같은 방향');
      const p = toDisplay(VIEW, rot, nw.transform[4], nw.transform[5]);
      assert.ok(near(p.X, 200, 0.1) && near(p.Y, 300, 0.1), JSON.stringify(p));
      assert.ok(!pageContentBytes(await PDFDocument.load(out), 0).map(dec).join('\n').includes('1 1 1 rg'), '흰 상자 없음');
    });
  }
}

test('옆으로 누운 한글(임베딩 글꼴)도 지우고 고친다', async () => {
  const bytes = await pdfWith(0, [['누운 한글', 300, 400, 90, 16]], { embedded: true });
  const run = editableRuns(await textOf(bytes), { sideways: true }).find((r) => r.str.includes('누운'));
  assert.ok(run);
  const report = [];
  const out = await applyEdits(bytes, [replaceItem(0, run, '새 글')], { fontBytes, report });
  assert.equal(report[0].method, 'removed');
  const s = await allText(out);
  assert.ok(!s.includes('누운') && s.includes('새 글'), s);
});

test('뒤집힌 글(화면 180도)은 sideways 로도 고르지 않는다', async () => {
  const bytes = await pdfWith(90, [['Upside', 300, 400, 180]]);
  assert.equal(editableRuns(await textOf(bytes), { rot: 90, sideways: true }).filter((r) => r.str === 'Upside').length, 0);
});

for (const rot of [90, 180, 270]) {
  test(`회전 ${rot}도 쪽 찾기 결과 상자가 화면의 글 자리에 그려진다`, async () => {
    const bytes = await pdfWith(rot, [['Find me here', 120, 200, 0], ['Down text', 400, 300, 90]]);
    const pt = pageText(await textOf(bytes));
    const ds = displaySize(VIEW, rot);
    const m = findAll(pt.text, 'me')[0];
    const [b] = boxesOf(pt.spans, m.start, m.end, VIEW, rot);
    assert.ok(b, '상자가 있다');
    // 'Find ' 다음이므로 왼쪽 끝은 120 보다 오른쪽, 기준선 200 을 품고 가로로 길다
    const X = b.l * ds.width, Y = b.t * ds.height, w = b.w * ds.width, h = b.h * ds.height;
    assert.ok(X > 125 && X < 170 && Y < 200 && Y + h > 200 && w > 10, JSON.stringify({ X, Y, w, h }));
    const m2 = findAll(pt.text, 'Down')[0];
    const [c] = boxesOf(pt.spans, m2.start, m2.end, VIEW, rot);
    const cX = c.l * ds.width, cY = c.t * ds.height, cw = c.w * ds.width, ch = c.h * ds.height;
    assert.ok(cX < 400 && cX + cw > 400 && near(cY, 300, 2) && ch > cw, JSON.stringify({ cX, cY, cw, ch }));
  });
}

test('회전 없는 쪽의 똑바른 글 찾기 상자는 예전 값 그대로', async () => {
  const bytes = await pdfWith(0, [['Hello there', 50, 100, 0]]);
  const pt = pageText(await textOf(bytes));
  const m = findAll(pt.text, 'there')[0];
  assert.deepEqual(boxesOf(pt.spans, m.start, m.end, VIEW, 0), boxesOf(pt.spans, m.start, m.end, VIEW));
  const [b] = boxesOf(pt.spans, m.start, m.end, VIEW);
  assert.ok(b.l * 600 > 50 && near(b.t * 800 + b.h * 800 * 0.5, 100, 8), JSON.stringify(b));
});
