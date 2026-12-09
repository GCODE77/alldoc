// 저장된 PDF 에서 편집 항목을 "추출"해 편집 시 기록과 대조한다. Node(legacy 빌드)와 브라우저에서 같이 쓴다.
// pdfjs 는 호출하는 쪽이 넘긴다(pdfjs-dist 네임스페이스).
// 판정은 저장 바이트에서 읽어 낸 값만 쓴다. 저장 모듈의 내부 값을 재사용하지 않는다.
const ASCENT_GUESS = 1.0; // 글자 기준선 위치 허용 오차 계산용(글자 크기 배수)

async function readPage(pdfjs, doc, pageNo) {
  const page = await doc.getPage(pageNo + 1);
  const annots = await page.getAnnotations();
  const text = await page.getTextContent();
  const ops = await page.getOperatorList();
  // 이미지 그리기 위치: 변환 행렬 스택을 따라가며 paintImageXObject 시점의 단위 정사각형 외곽을 계산
  const { OPS } = pdfjs;
  const stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const mul = (m, n) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  const images = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mul(ctm, ops.argsArray[i]);
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageXObjectRepeat) {
      const xs = [ctm[4], ctm[4] + ctm[0], ctm[4] + ctm[2], ctm[4] + ctm[0] + ctm[2]];
      const ys = [ctm[5], ctm[5] + ctm[1], ctm[5] + ctm[3], ctm[5] + ctm[1] + ctm[3]];
      images.push({ rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
    }
  }
  const strs = text.items.filter((t) => typeof t.str === 'string' && t.str.length).map((t) => ({ str: t.str, x: t.transform[4], y: t.transform[5] }));
  return { annots, strs, images };
}

export async function extractAll(pdfjs, bytes) {
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  const pages = [];
  for (let p = 0; p < doc.numPages; p++) pages.push(await readPage(pdfjs, doc, p));
  const n = doc.numPages;
  await task.destroy();
  return { numPages: n, pages };
}

const near = (a, b, tol) => Math.abs(a - b) <= tol;

// original: 편집 전 바이트, saved: 편집 후 바이트, items: 편집 시 기록한 항목(모델 좌표)
// 반환: { ok, checks:[{name, ok, detail}] }  (종류별 개수, 위치, 내용을 모두 항목마다 확인)
export async function verifyEdits(pdfjs, original, saved, items, { tol = 10 } = {}) {
  const base = await extractAll(pdfjs, original);
  const got = await extractAll(pdfjs, saved);
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok: !!ok, detail });

  add('쪽 수 유지', base.numPages === got.numPages, base.numPages + ' -> ' + got.numPages);

  const count = (pages, f) => pages.reduce((s, p) => s + f(p), 0);
  const kinds = ['text', 'highlight', 'memo', 'signature'];
  const expected = Object.fromEntries(kinds.map((k) => [k, items.filter((i) => i.type === k).length]));
  const sub = (p, name) => p.annots.filter((a) => a.subtype === name).length;
  add('형광펜 개수', count(got.pages, (p) => sub(p, 'Highlight')) - count(base.pages, (p) => sub(p, 'Highlight')) === expected.highlight);
  add('메모 개수', count(got.pages, (p) => sub(p, 'Text')) - count(base.pages, (p) => sub(p, 'Text')) === expected.memo);
  add('서명 이미지 개수', count(got.pages, (p) => p.images.length) - count(base.pages, (p) => p.images.length) === expected.signature);
  add('글자 개수', count(got.pages, (p) => p.strs.length) - count(base.pages, (p) => p.strs.length) >= expected.text, '추출 글자 조각 증가분 기준');

  items.forEach((it, idx) => {
    const pg = got.pages[it.page];
    const label = '#' + (idx + 1) + ' ' + it.type + ' p' + (it.page + 1);
    if (!pg) return add(label, false, '쪽 없음');
    if (it.type === 'text') {
      const first = String(it.text).split('\n')[0];
      const hit = pg.strs.find((s) => s.str.includes(first));
      if (!hit) return add(label + ' 내용', false, '추출 글자에서 찾지 못함: ' + first);
      add(label + ' 내용', true);
      add(label + ' 위치', near(hit.x, it.x, tol) && near(hit.y, it.yTop - it.size * ASCENT_GUESS, tol), 'x ' + hit.x.toFixed(1) + ' y ' + hit.y.toFixed(1));
    } else if (it.type === 'highlight') {
      const r = [Math.min(it.rect[0], it.rect[2]), Math.min(it.rect[1], it.rect[3]), Math.max(it.rect[0], it.rect[2]), Math.max(it.rect[1], it.rect[3])];
      const hit = pg.annots.find((a) => a.subtype === 'Highlight' && a.rect.every((v, i) => near(v, r[i], tol)));
      add(label + ' 위치', !!hit, hit ? '' : '같은 위치의 Highlight 없음');
    } else if (it.type === 'memo') {
      const hit = pg.annots.find((a) => a.subtype === 'Text' && a.contentsObj && a.contentsObj.str === it.text);
      if (!hit) return add(label + ' 내용', false, 'Text 주석 내용 불일치');
      add(label + ' 내용', true);
      add(label + ' 위치', near(hit.rect[0], it.x, tol) && near(hit.rect[3], it.yTop, tol), 'rect ' + hit.rect.map((v) => v.toFixed(1)).join(','));
    } else if (it.type === 'signature') {
      const want = [it.x, it.yTop - it.height, it.x + it.width, it.yTop];
      const hit = pg.images.find((im) => im.rect.every((v, i) => near(v, want[i], tol)));
      add(label + ' 위치', !!hit, hit ? '' : '같은 위치의 이미지 없음');
    }
  });
  return { ok: checks.every((c) => c.ok), checks };
}
