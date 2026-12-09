// 합성 마인드맵 시험 샘플을 만든다(모두문서 11단계). 사용: node scripts/make_mindmap_samples.mjs [출력폴더, 기본 samples/mindmap]
// 글은 모두 직접 지어 쓴 문장이다(저작권 문제 없음).
// 만드는 것: basic_ko.xmind(content.json, 한글, 떠 있는 주제·모르는 필드 포함), multi_sheet.xmind(시트 3개, 압축 방식 섞음),
//           legacy_xml.xmind(구형 content.xml, 보기만), hostile.xmind, freemind_ko.mm, freeplane_en.mm, hostile.mm,
//           outline_ko.opml, feeds_en.opml(BOM, CRLF, 작은따옴표)
// expected.json 에 파일마다 형식, 가지 수(형식별 정의), 시트별 수, 루트 글, 최대 깊이를 적는다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const JSZip = createRequire(import.meta.url)('jszip');

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || path.join(here, '..', 'samples', 'mindmap');
fs.mkdirSync(out, { recursive: true });
const DATE = new Date('2026-01-01T00:00:00Z');
const expected = {};

// ---- xmind(content.json) ----
let seq = 0;
const tid = () => 'topic' + String(++seq).padStart(4, '0') + 'abcdefghijklmnopqrstu'.slice(0, 16);
function T(title, kids = [], extra = {}) {
  const t = { id: tid(), class: 'topic', title, ...extra };
  if (kids.length) t.children = { attached: kids };
  return t;
}
function countJson(t) {
  let n = 1;
  for (const k of ['attached', 'detached']) for (const c of (t.children && t.children[k]) || []) n += countJson(c);
  return n;
}
function depthJson(t, d = 0) {
  let m = d;
  for (const k of ['attached', 'detached']) for (const c of (t.children && t.children[k]) || []) m = Math.max(m, depthJson(c, d + 1));
  return m;
}
async function writeZip(name, files, { store = [] } = {}) {
  const z = new JSZip();
  for (const [n, data] of files) z.file(n, data, { date: DATE, compression: store.includes(n) ? 'STORE' : 'DEFLATE', createFolders: false });
  fs.writeFileSync(path.join(out, name), await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}
const manifestJson = JSON.stringify({ 'file-entries': { 'content.json': {}, 'metadata.json': {} } });
const metaJson = JSON.stringify({ creator: { name: 'synthetic-sample' } });
const fakeThumb = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082', 'hex');

function recordXmind(name, sheets, extra = {}) {
  expected[name] = { format: 'xmind', nodes: sheets.reduce((a, s) => a + countJson(s.rootTopic), 0), sheets: sheets.map((s) => countJson(s.rootTopic)), rootTitles: sheets.map((s) => s.rootTopic.title), maxDepth: Math.max(...sheets.map((s) => depthJson(s.rootTopic))), readOnly: false, ...extra };
}

{
  const root = T('여행 계획', [
    T('교통', [T('기차', [T('KTX 예약'), T('좌석 선택')]), T('버스'), T('렌터카', [], { labels: ['보험 확인'] })]),
    T('숙소', [T('호텔', [T('조식 포함 여부'), T('취소 규정')]), T('게스트하우스')], { branch: 'folded', markers: [{ markerId: 'priority-1' }] }),
    T('예산', [T('교통비'), T('숙박비'), T('식비')], { notes: { plain: { content: '대략 50만 원 안쪽으로 맞춘다.' } } }),
    T('준비물', [T('충전기'), T('여권'), T('우산')]),
  ], { structureClass: 'org.xmind.ui.map.unbalanced', extensions: [{ provider: 'org.xmind.ui.map.unbalanced', content: [{ name: 'right-number', content: '3' }] }] });
  root.children.detached = [T('떠 있는 메모', [T('나중에 정리')], { position: { x: 300, y: -120 } })];
  const sheets = [{ id: 'sheet0001abcdefghijklmnopqr', class: 'sheet', title: '여행', rootTopic: root, relationships: [{ id: 'rel00001', end1Id: root.children.attached[0].id, end2Id: root.children.attached[1].id, title: '연결' }], topicPositioning: 'fixed', unknownSheetField: { keep: ['me', 1, true] } }];
  recordXmind('basic_ko.xmind', sheets);
  await writeZip('basic_ko.xmind', [['content.json', JSON.stringify(sheets)], ['metadata.json', metaJson], ['manifest.json', manifestJson], ['Thumbnails/thumbnail.png', fakeThumb]], { store: ['Thumbnails/thumbnail.png'] });
}
{
  const mk = (title, kids) => ({ id: 'sheet' + String(++seq).padStart(4, '0') + 'abcdefghijklmnopqr', class: 'sheet', title, rootTopic: T(title + ' 중심', kids) });
  const sheets = [
    mk('Project Alpha', [T('Goals', [T('Ship v1'), T('Reduce bugs')]), T('Risks', [T('Schedule'), T('Budget', [T('Cloud costs')])]), T('Team')]),
    mk('공부 계획', [T('국어', [T('독서'), T('작문')]), T('수학'), T('영어', [T('단어'), T('듣기'), T('말하기')])]),
    mk('Reading list', [T('Fiction'), T('Non-fiction', [T('History'), T('Science')])]),
  ];
  recordXmind('multi_sheet.xmind', sheets);
  await writeZip('multi_sheet.xmind', [['content.json', JSON.stringify(sheets, null, 2)], ['metadata.json', metaJson], ['manifest.json', manifestJson], ['resources/note.txt', 'keep me exactly\n'], ['Thumbnails/thumbnail.png', fakeThumb]], { store: ['resources/note.txt', 'metadata.json'] });
}
{
  const sheets = [{ id: 'sheet9001abcdefghijklmnopqr', class: 'sheet', title: '해로운 글', rootTopic: T('</text><script>window.__pwn=1</script>', [
    T('"onload="window.__pwn=2" x="', [], { style: { id: 's1', properties: { 'svg:fill': 'url(javascript:window.__pwn=3)', 'fo:color': 'red;background:url(x)' } } }),
    T('<img src=x onerror=window.__pwn=4>', [], { style: { id: 's2', properties: { 'svg:fill': '#ff0000', 'fo:color': 'url(#evil)' } } }),
    T('javascript:window.__pwn=5'),
    T('&lt;b&gt;&amp; 이미 이스케이프된 글'),
    T('긴 글 '.repeat(120)),
  ]) }];
  recordXmind('hostile.xmind', sheets);
  await writeZip('hostile.xmind', [['content.json', JSON.stringify(sheets)], ['metadata.json', metaJson], ['manifest.json', manifestJson]]);
}
{
  // 구형(XMind 8 이하): content.xml 만, mimetype 없음
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<xmap-content xmlns="urn:xmind:xmap:xmlns:content:2.0" version="2.0">\n<sheet id="s1"><topic id="t1"><title>오래된 지도</title><children><topics type="attached">'
    + '<topic id="t2"><title>가지 하나</title><children><topics type="attached"><topic id="t3"><title>손자 가지</title></topic></topics></children></topic>'
    + '<topic id="t4"><title>가지 둘</title></topic></topics><topics type="detached"><topic id="t5"><title>떠 있는 가지</title></topic></topics></children></topic><title>구형 시트</title></sheet>\n</xmap-content>';
  expected['legacy_xml.xmind'] = { format: 'xmind', nodes: 5, sheets: [5], rootTitles: ['오래된 지도'], maxDepth: 2, readOnly: true };
  await writeZip('legacy_xml.xmind', [['content.xml', xml], ['meta.xml', '<?xml version="1.0"?><meta/>'], ['META-INF/manifest.xml', '<?xml version="1.0"?><manifest/>']]);
}

// ---- mm (FreeMind) ----
const mmKo = `<map version="1.0.1">
<!-- To view this file, download free mind mapping software FreeMind from http://freemind.sourceforge.net -->
<node CREATED="1700000000000" ID="ID_100000001" MODIFIED="1700000000001" TEXT="프로젝트 &amp; 일정">
<font BOLD="true" NAME="SansSerif" SIZE="14"/>
<node CREATED="1700000000002" ID="ID_100000002" MODIFIED="1700000000003" POSITION="right" TEXT="기획" COLOR="#990000">
<icon BUILTIN="idea"/>
<edge COLOR="#ff0000" WIDTH="2"/>
<node ID="ID_100000003" TEXT="요구사항 정리"/>
<node ID="ID_100000004" TEXT="한 줄&#10;두 줄 설명"/>
</node>
<node ID="ID_100000005" POSITION="right" TEXT="개발" FOLDED="true" BACKGROUND_COLOR="#ccffcc">
<node ID="ID_100000006" TEXT="화면"/>
<node ID="ID_100000007" TEXT="서버">
<node ID="ID_100000008" TEXT="데이터베이스"/>
</node>
</node>
<node ID="ID_100000009" POSITION="left">
<richcontent TYPE="NODE"><html>
<head></head>
<body><p>서식 있는 <b>굵은</b> 글</p></body>
</html></richcontent>
<node ID="ID_100000010" TEXT="딸린 가지"/>
</node>
<node ID="ID_100000011" POSITION="left" TEXT="메모 있는 가지">
<richcontent TYPE="NOTE"><html><head></head><body><p>노트 내용</p></body></html></richcontent>
</node>
</node>
</map>
`;
fs.writeFileSync(path.join(out, 'freemind_ko.mm'), mmKo);
expected['freemind_ko.mm'] = { format: 'mm', nodes: 11, sheets: [11], rootTitles: ['프로젝트 & 일정'], maxDepth: 3, readOnly: false, richcontentNodes: 1 };

const mmEn = ("<map version=\"freeplane 1.11.1\">\r\n<node TEXT='Release plan' FOLDED='false' ID='ID_1' CREATED='1' MODIFIED='2'>\r\n<hook NAME='MapStyle'><properties show_icon_for_attributes='true'/></hook>\r\n"
  + "<node TEXT='Design' POSITION='bottom_or_right' ID='ID_2'><attribute NAME='owner' VALUE='kim'/>\r\n<node TEXT='Wireframes' ID='ID_3'/>\r\n<node TEXT='Review &quot;round 2&quot;' ID='ID_4'/>\r\n</node>\r\n"
  + "<node TEXT='Build' POSITION='bottom_or_right' ID='ID_5' LINK='https://example.invalid/build'><node TEXT='CI pipeline' ID='ID_6'/></node>\r\n<node TEXT='Launch' ID='ID_7' POSITION='top_or_left'/>\r\n</node>\r\n</map>\r\n");
fs.writeFileSync(path.join(out, 'freeplane_en.mm'), mmEn);
expected['freeplane_en.mm'] = { format: 'mm', nodes: 7, sheets: [7], rootTitles: ['Release plan'], maxDepth: 2, readOnly: false };

const mmBad = `<map version="1.0.1"><node ID="ID_9" TEXT="&lt;/text&gt;&lt;script&gt;window.__pwn=1&lt;/script&gt;" COLOR="url(javascript:window.__pwn=2)">
<node ID="ID_10" TEXT="&quot; onload=&quot;window.__pwn=3" BACKGROUND_COLOR="url(#x)"/>
<node ID="ID_11" TEXT="color attack" COLOR="red;stroke:url(x)" BACKGROUND_COLOR="#ff0000"/>
<node ID="ID_12" TEXT="&lt;svg onload=window.__pwn=4&gt;" COLOR="javascript:alert(1)"/>
</node></map>
`;
fs.writeFileSync(path.join(out, 'hostile.mm'), mmBad);
expected['hostile.mm'] = { format: 'mm', nodes: 4, sheets: [4], rootTitles: ['</text><script>window.__pwn=1</script>'], maxDepth: 1, readOnly: false };

// ---- opml ----
const opKo = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>할 일 개요</title>
    <dateCreated>Mon, 01 Jan 2026 00:00:00 GMT</dateCreated>
  </head>
  <body>
    <outline text="집안일" _note="주말에 몰아서 한다">
      <outline text="청소">
        <outline text="거실"/>
        <outline text="주방 &amp; 욕실"/>
      </outline>
      <outline text="빨래"/>
    </outline>
    <outline text="공부" type="note">
      <outline text="영어 단어 30개"/>
      <outline text="수학 문제 &quot;5번&quot;"/>
    </outline>
    <outline text="장보기"/>
  </body>
</opml>
`;
fs.writeFileSync(path.join(out, 'outline_ko.opml'), opKo);
expected['outline_ko.opml'] = { format: 'opml', nodes: 9, sheets: [9], rootTitles: ['할 일 개요'], maxDepth: 3, readOnly: false };

const opEn = '﻿<?xml version=\'1.0\' encoding=\'UTF-8\'?>\r\n<opml version=\'1.0\'><head><title>Reading feeds</title></head><body>\r\n'
  + "<outline text='News' title='News'>\r\n<outline type='rss' text='Example feed one' title='Example feed one' xmlUrl='https://example.invalid/one.xml' htmlUrl='https://example.invalid/'/>\r\n<outline type='rss' text='Example feed two' xmlUrl='https://example.invalid/two.xml'/>\r\n</outline>\r\n"
  + "<outline text='Blogs'><outline text='Tech &amp; Science'/></outline>\r\n</body></opml>\r\n";
fs.writeFileSync(path.join(out, 'feeds_en.opml'), opEn);
expected['feeds_en.opml'] = { format: 'opml', nodes: 5, sheets: [5], rootTitles: ['Reading feeds'], maxDepth: 2, readOnly: false };

fs.writeFileSync(path.join(out, 'expected.json'), JSON.stringify(expected, null, 2) + '\n');
console.log('mindmap samples ->', out, Object.keys(expected).length);
