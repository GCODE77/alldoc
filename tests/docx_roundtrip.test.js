import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { openDocx, setParagraph, saveDocx, listParagraphs, replaceParagraphText } from '../src/docx/docxmodel.js';
import { sample } from './helpers.js';

const NAMES = ['ko_text', 'table', 'image', 'mixed', 'long'];
const load = (n) => sample('docx/' + n + '.docx').bytes;

// 태그 균형만 보는 독립 검사(XML 구조 오류 0 확인용)
function balanced(x) {
  const st = [];
  const re = /<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g;
  let m;
  while ((m = re.exec(x))) {
    if (!m[2] || m[4]) continue;
    if (m[1]) {
      if (st.pop() !== m[2]) return false;
    } else st.push(m[2]);
  }
  return st.length === 0;
}
async function entries(bytes) {
  const z = await JSZip.loadAsync(bytes);
  const out = {};
  for (const n of Object.keys(z.files)) if (!z.files[n].dir) out[n] = Buffer.from(await z.file(n).async('uint8array')).toString('base64');
  return out;
}

for (const n of NAMES) {
  test('열기 수정 저장 재열기: ' + n, async () => {
    const orig = load(n);
    const m = await openDocx(orig);
    assert.ok(m.paras.length > 0, '문단 목록');
    const before = m.paras.map((p) => p.text);
    const i = Math.min(1, m.paras.length - 1);
    const marker = '<수정&확인>';
    const newText = before[i] + marker;
    setParagraph(m, i, newText);
    const saved = await saveDocx(m);
    // 재열기: 수정 문장 일치, 나머지 문단 그대로
    const m2 = await openDocx(saved);
    const after = m2.paras.map((p) => p.text);
    assert.equal(after[i], newText);
    assert.deepEqual(after.filter((_, k) => k !== i), before.filter((_, k) => k !== i));
    // 구조: document.xml 균형, 문단 수 같음
    const z2 = await JSZip.loadAsync(saved);
    const xml2 = await z2.file('word/document.xml').async('string');
    assert.ok(balanced(xml2), 'XML 균형');
    const cnt = (x) => (x.match(/<w:p[ >]/g) || []).length;
    assert.equal(cnt(xml2), cnt(m.xml.length ? (await JSZip.loadAsync(orig).then((z) => z.file('word/document.xml').async('string'))) : ''));
    // 고치지 않은 항목은 내용이 같다
    const e1 = await entries(orig);
    const e2 = await entries(saved);
    assert.deepEqual(Object.keys(e2).sort(), Object.keys(e1).sort());
    for (const k of Object.keys(e1)) if (k !== 'word/document.xml') assert.equal(e2[k], e1[k], k);
  });
}

test('서식 섞인 문단: 일부만 고치면 안 고친 조각의 서식은 그대로', async () => {
  const m = await openDocx(load('mixed'));
  const i = m.paras.findIndex((p) => p.text.includes('굵은'));
  assert.equal(m.paras[i].text, '굵은 기울인 큰 글자 보통 글자');
  const runsBefore = m.xml.match(/<w:r>[\s\S]*?<\/w:r>/g) || m.xml.match(/<w:r[ >][\s\S]*?<\/w:r>/g);
  setParagraph(m, i, '굵은 기울인 큰 글자 바뀐 글자');
  const runsAfter = m.xml.match(/<w:r[ >][\s\S]*?<\/w:r>/g);
  assert.equal(runsAfter.length, runsBefore.length, '조각 수 유지');
  // 앞 3조각은 완전히 같고 마지막 조각만 글자가 바뀐다
  for (let k = 0; k < 3; k++) assert.equal(runsAfter[k], runsBefore[k]);
  assert.match(runsAfter[3], /바뀐 글자/);
  assert.match(runsAfter[0], /<w:b\/>|<w:b /);
  assert.match(runsAfter[1], /<w:i\/>|<w:i /);
});

test('가운데 글자를 지우고 다른 조각에 걸쳐 바꾸기', async () => {
  const m = await openDocx(load('mixed'));
  const i = m.paras.findIndex((p) => p.text.includes('굵은'));
  setParagraph(m, i, '굵X글자 보통 글자'); // "은 기울인 큰 " 삭제 + X 삽입(굵 조각 뒤)
  assert.equal(m.paras[i].text, '굵X글자 보통 글자');
});

test('표 칸 글자도 목록에 있고 고칠 수 있다', async () => {
  const m = await openDocx(load('table'));
  const cells = m.paras.filter((p) => p.inTable).map((p) => p.text);
  assert.deepEqual(cells, ['이름', '수량', '비고', '사과', '3', '빨강', '포도', '10', '보라']);
  const i = m.paras.findIndex((p) => p.text === '사과');
  setParagraph(m, i, '배');
  const m2 = await openDocx(await saveDocx(m));
  assert.equal(m2.paras[i].text, '배');
  assert.equal(m2.paras[i].inTable, true);
});

test('공백으로 시작하거나 끝나는 글자는 xml:space 를 붙인다', () => {
  const xml = '<w:document><w:body><w:p><w:r><w:t>가나</w:t></w:r></w:p></w:body></w:document>';
  const out = replaceParagraphText(xml, 0, '가나 ');
  assert.match(out, /<w:t xml:space="preserve">가나 <\/w:t>/);
});

test('글상자 안 문단과 빈 문단은 목록에 넣지 않는다', () => {
  const xml =
    '<w:document><w:body><w:p><w:r><w:t>본문</w:t></w:r><w:r><mc:AlternateContent><w:txbxContent><w:p><w:r><w:t>상자</w:t></w:r></w:p></w:txbxContent></mc:AlternateContent></w:r></w:p><w:p/><w:p><w:pPr/></w:p></w:body></w:document>';
  assert.deepEqual(listParagraphs(xml).map((p) => p.text), ['본문']);
});

test('수정하지 않으면 저장해도 문단과 항목 내용이 같다', async () => {
  const orig = load('ko_text');
  const m = await openDocx(orig);
  const saved = await saveDocx(m);
  assert.deepEqual(await entries(saved), await entries(orig));
});

test('잘못된 입력: zip 이 아닌 바이트와 document.xml 없는 zip', async () => {
  await assert.rejects(openDocx(new Uint8Array([1, 2, 3])), (e) => /읽지 못했습니다/.test(e.userMessage));
  const z = new JSZip();
  z.file('a.txt', 'x');
  await assert.rejects(openDocx(await z.generateAsync({ type: 'uint8array' })), (e) => /docx 구조/.test(e.userMessage));
});
