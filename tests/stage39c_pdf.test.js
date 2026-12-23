// 39C PDF: 기울어진 글의 찾기, 고르기 상자를 실제 기울기대로, 기울어진 글 여러 줄 고치기(저장과 미리 보기 같은 줄 간격),
// 거울 행렬 글 고르기, 고치기, 지우기, 덮기, 찾기 상자. 합성 PDF 는 pdf-lib 으로 만든다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, degrees, pushGraphicsState, popGraphicsState, concatTransformationMatrix } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { applyEdits } from '../src/pdf/save.js';
import { editableRuns, replaceItem, replaceText, textFrame, frameQuad, inQuad, quadBox, toDisplay, previewMatrix, REPLACE_LINE_HEIGHT } from '../src/pdf/edit34.js';
import { pageText, findAll, boxesOf } from '../src/pdf/pdffind.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fontBytes = new Uint8Array(readFileSync(path.join(root, 'src/assets/fonts/NanumGothic-Regular.ttf')));
const open = (bytes) => pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, useSystemFonts: false }).promise;
const textOf = async (bytes) => (await (await (await open(bytes)).getPage(1)).getTextContent()).items;
const allText = async (bytes) => (await textOf(bytes)).map((x) => x.str).join('|');
const VIEW = [0, 0, 600, 800];
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const det = (m) => m[0] * m[3] - m[1] * m[2];

// 글 [text, x, y, cm 행렬(없으면 단위), 회전(도), 기울임(도)]
async function pdfWith(lines, rot = 0) {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  if (rot) page.setRotation(degrees(rot));
  for (const [text, x, y, cm, r = 0, sk = 0] of lines) {
    if (cm) page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...cm));
    page.drawText(text, { x, y, size: 14, font: f, rotate: degrees(r), ...(sk ? { xSkew: degrees(sk) } : {}) });
    if (cm) page.pushOperators(popGraphicsState());
  }
  return doc.save();
}

const MIRRORS = [
  ['좌우 거울', [-1, 0, 0, 1, 600, 0], 'Mirror text'],
  ['상하 거울', [1, 0, 0, -1, 0, 800], 'Flip text'],
  ['거울 + 30도', null, 'Turned mirror'],
];

for (const [name, cm, str] of MIRRORS) {
  test(`${name}: mirror 로만 고르고, 지우고, 같은 행렬로 새 글, 찾기 상자`, async () => {
    const line = cm ? [str, 200, 300, cm] : [str, 200, 300, [-1, 0, 0, 1, 600, 0], 30];
    const bytes = await pdfWith([line, ['Keep this', 60, 100]]);
    const items = await textOf(bytes);
    assert.ok(!editableRuns(items, { any: true }).some((r) => r.str === str), '38C 기본값은 거울 글을 고르지 않는다');
    const run = editableRuns(items, { any: true, mirror: true }).find((r) => r.str === str);
    assert.ok(run, JSON.stringify(items.map((x) => [x.str, x.transform])));
    assert.equal(run.mirror, true);
    assert.ok(det(run.mat) < 0);
    assert.ok(inQuad(run.quad, run.x + run.mat[0] / Math.hypot(run.mat[0], run.mat[1]) * 5 + run.mat[2] / 14 * 4, run.y + run.mat[1] / Math.hypot(run.mat[0], run.mat[1]) * 5 + run.mat[3] / 14 * 4), '글 안쪽 점');
    assert.ok(!inQuad(run.quad, run.x - run.mat[2] / 14 * 30, run.y - run.mat[3] / 14 * 30), '글 아래 먼 점');
    // 저장: 옛 글 지움, 새 글은 같은 행렬
    const report = [];
    const out = await applyEdits(bytes, [replaceItem(0, run, 'New mirror')], { fontBytes, report });
    assert.equal(report[0].method, 'removed', JSON.stringify(report));
    const s = await allText(out);
    assert.ok(!s.includes(str) && s.includes('New mirror') && s.includes('Keep this'), s);
    const nw = (await textOf(out)).find((x) => x.str === 'New mirror');
    for (let k = 0; k < 4; k++) assert.ok(near(nw.transform[k], run.mat[k], 0.01), JSON.stringify([nw.transform, run.mat]));
    assert.ok(near(nw.transform[4], run.x, 0.01) && near(nw.transform[5], run.y, 0.01));
    // 덮기로 강제: 옛 글은 남지만 새 글은 쓰고 흰 평행사변형만 칠한다
    const r2 = [];
    const out2 = await applyEdits(bytes, [{ ...replaceItem(0, run, 'Covered'), mode: 'cover' }], { fontBytes, report: r2 });
    assert.equal(r2[0].method, 'covered');
    assert.ok((await allText(out2)).includes('Covered'));
    // 찾기 상자: 경계 상자는 기준점 품음, 돌린 상자는 거울(행렬식 음수)
    const pt = pageText(items);
    const m = findAll(pt.text, str)[0];
    const bx = boxesOf(pt.spans, m.start, m.end, VIEW, 0);
    assert.equal(bx.length, 1);
    const p = toDisplay(VIEW, 0, run.x, run.y);
    assert.ok(p.X / 600 >= bx[0].l - 1e-6 && p.X / 600 <= bx[0].l + bx[0].w + 1e-6 && p.Y / 800 >= bx[0].t - 1e-6 && p.Y / 800 <= bx[0].t + bx[0].h + 1e-6);
    assert.ok(bx[0].q && det(bx[0].q.m) < 0, JSON.stringify(bx[0]));
    // 미리 보기 행렬도 거울
    assert.ok(det(previewMatrix(VIEW, 0, replaceItem(0, run, 'x')).m) < 0);
  });
}

test('textFrame: 거울은 mirror 옵션이 있을 때만, 납작한 행렬은 여전히 제외', () => {
  assert.equal(textFrame([10, 0, 0, -10]), null);
  const fr = textFrame([10, 0, 0, -10], { mirror: true });
  assert.equal(fr.mirror, true);
  assert.equal(textFrame([10, 0, 10, 0], { mirror: true }), null);
  assert.equal(textFrame([10, 0, 0, 10]).mirror, undefined);
});

for (const rot of [0, 90]) {
  for (const [r, sk] of [[30, 0], [135, 0], [0, 20], [45, 15]]) {
    test(`쪽 회전 ${rot}, 글 회전 ${r} 기울임 ${sk}: 고르기 상자와 찾기 상자가 글 틀 모양 그대로`, async () => {
      const bytes = await pdfWith([['Slanted words', 250, 400, null, r, sk]], rot);
      const items = await textOf(bytes);
      const run = editableRuns(items, { rot, sideways: true, any: true, mirror: true }).find((x) => x.str === 'Slanted words');
      assert.ok(run && run.quad);
      const qb = quadBox(VIEW, rot, run.quad);
      // 상자 네 모서리(CSS 행렬 적용) == 글 틀 네 모서리(화면)
      const corner = (fx, fy) => [qb.X + qb.m[0] * qb.w * fx + qb.m[2] * qb.h * fy, qb.Y + qb.m[1] * qb.w * fx + qb.m[3] * qb.h * fy];
      const q = run.quad;
      const want = (su, sv) => toDisplay(VIEW, rot, q.o[0] + su * q.u[0] + sv * q.v[0], q.o[1] + su * q.u[1] + sv * q.v[1]);
      for (const [fx, fy, su, sv] of [[0, 0, 0, 1], [1, 0, 1, 1], [0, 1, 0, 0], [1, 1, 1, 0]]) {
        const c = corner(fx, fy), w = want(su, sv);
        assert.ok(near(c[0], w.X, 1e-6) && near(c[1], w.Y, 1e-6), JSON.stringify([fx, fy, c, w]));
      }
      // 돌린 상자 넓이는 경계 상자보다 작거나 같다(45도 근처에서 덜 넓다)
      const ds = { w: rot % 180 ? 800 : 600, h: rot % 180 ? 600 : 800 };
      const pt = pageText(items);
      const m = findAll(pt.text, 'Slanted')[0];
      const [b] = boxesOf(pt.spans, m.start, m.end, VIEW, rot);
      assert.ok(b.q, JSON.stringify(b));
      const area = (b.q.w * ds.w) * (b.q.h * ds.h) * Math.abs(det(b.q.m));
      assert.ok(area <= b.w * ds.w * b.h * ds.h + 1e-6);
      // 찾기 상자 모서리(기준점 쪽 아래 왼쪽)는 글 기준점에서 글자 크기 이내
      const p = toDisplay(VIEW, rot, run.x, run.y);
      const qx = b.q.l * ds.w, qy = b.q.t * ds.h;
      assert.ok(Math.hypot(qx - p.X, qy - p.Y) < 20, JSON.stringify([qx, qy, p]));
      // 눌러 고르기: 글 가운데는 안, 경계 상자 모서리 바깥쪽은 밖(회전 30, 45 도에서)
      const mid = [q.o[0] + 0.5 * q.u[0] + 0.5 * q.v[0], q.o[1] + 0.5 * q.u[1] + 0.5 * q.v[1]];
      assert.ok(inQuad(q, ...mid));
      if (r === 30 || r === 45) {
        const [x1, , , y2] = run.cover;
        assert.ok(!inQuad(q, x1 + 0.5, y2 - 0.5), '경계 상자 왼쪽 위 모서리는 글 틀 밖');
      }
    });
  }
}

test('기울어진 글 여러 줄: 저장은 줄마다 글자 아래 방향으로 같은 줄 간격, 미리 보기 줄 간격도 같은 값', async () => {
  const bytes = await pdfWith([['Two lines here', 200, 400, null, 30, 10]]);
  const run = editableRuns(await textOf(bytes), { any: true, mirror: true }).find((x) => x.str === 'Two lines here');
  const it = replaceItem(0, run, 'First line\r\nSecond line');
  assert.equal(it.text, 'First line\nSecond line');
  assert.equal(replaceText('a\r\nb'), 'a\nb', '40B 부터 모든 글이 줄바꿈을 남긴다');
  const out = await applyEdits(bytes, [it], { fontBytes });
  const its = await textOf(out);
  const a = its.find((x) => x.str === 'First line'), b = its.find((x) => x.str === 'Second line');
  assert.ok(a && b, JSON.stringify(its.map((x) => x.str)));
  const [, , c, d] = run.mat;
  assert.ok(near(b.transform[4], run.x - REPLACE_LINE_HEIGHT * c, 0.01) && near(b.transform[5], run.y - REPLACE_LINE_HEIGHT * d, 0.01), JSON.stringify([b.transform, run]));
  for (let k = 0; k < 4; k++) assert.ok(near(b.transform[k], run.mat[k], 0.01));
  assert.ok(!(await allText(out)).includes('Two lines here'));
  // 미리 보기: 지역 y(글자 아래) 로 줄 높이 size*REPLACE_LINE_HEIGHT 만큼 가면 저장한 둘째 줄 기준점
  const pm = previewMatrix(VIEW, 0, it);
  const step = it.size * REPLACE_LINE_HEIGHT;
  const want = toDisplay(VIEW, 0, b.transform[4], b.transform[5]);
  assert.ok(near(pm.X + pm.m[2] * step, want.X, 0.05) && near(pm.Y + pm.m[3] * step, want.Y, 0.05), JSON.stringify([pm, want]));
});
