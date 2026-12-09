// 합성 EPUB 시험 샘플을 만든다(모두문서 10단계). 사용: node scripts/make_epub_samples.mjs [출력폴더, 기본 samples/epub]
// 글은 모두 직접 지어 쓴 한국어/영어 문장이다(저작권 문제 없음). 그림은 코드로 만든 작은 PNG 다.
// 만드는 것: nav3_ko.epub(EPUB3, nav.xhtml, 한글), ncx2_en.epub(EPUB2, toc.ncx 만, 공백이 든 파일 이름),
//           image3.epub(EPUB3, 표지와 본문 그림), hostile.epub(스크립트, 외부 주소, 내부 링크 등 정화 시험)
// expected.json 에 파일마다 장 수, 목차 수, 첫 장 문단 글자를 적는다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const JSZip = createRequire(import.meta.url)('jszip');

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || path.join(here, '..', 'samples', 'epub');
fs.mkdirSync(out, { recursive: true });

// ---- 작은 PNG 만들기 ----
function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function makePng(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = Math.min(255, rgb[0] + x * 2);
      raw[o + 1] = Math.min(255, rgb[1] + y * 3);
      raw[o + 2] = rgb[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const XML = '<?xml version="1.0" encoding="UTF-8"?>\n';
const container = (opf) =>
  XML + '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n  <rootfiles>\n    <rootfile full-path="' + opf + '" media-type="application/oebps-package+xml"/>\n  </rootfiles>\n</container>\n';
const xhtml = (title, body, lang = 'ko', extra = '') =>
  XML +
  '<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="' + lang + '" xml:lang="' + lang + '">\n<head>\n  <meta charset="utf-8"/>\n  <title>' + title + '</title>\n' + extra + '</head>\n<body>\n' + body + '\n</body>\n</html>\n';
const OPF_NS = 'xmlns="http://www.idpf.org/2007/opf"';
const DC_NS = 'xmlns:dc="http://purl.org/dc/elements/1.1/"';

const expectedAll = {};
async function build(file, entries, expected) {
  const z = new JSZip();
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  for (const [name, data] of entries) z.file(name, data);
  const buf = await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
  fs.writeFileSync(path.join(out, file), buf);
  expectedAll[file] = expected;
  console.log(file, buf.length, 'bytes');
}

// ---- 1. EPUB3 + nav.xhtml, 한국어 ----
{
  const ch = [
    ['text/ch1.xhtml', '첫째 장: 봄의 시작', ['아침 햇살이 창문을 넘어 들어오자 작은 마을이 천천히 깨어났다.', '골목마다 빨래 널리는 소리와 자전거 종소리가 섞여 퍼졌다.', '이 이야기는 시험용으로 새로 지어 쓴 글입니다.']],
    ['text/ch2.xhtml', '둘째 장: 시장 가는 길', ['시장은 언제나 사람으로 붐볐다&nbsp;&mdash; 과일 가게, 생선 가게, 꽃집이 줄지어 있었다.', '주인은 <em>덤으로</em> 귤 두 개를 얹어 주었다.<br/>"내일 또 오세요."']],
    ['text/ch3.xhtml', '셋째 장: 비 오는 날', ['오후가 되자 구름이 낮게 내려앉았고 빗방울이 처마를 두드렸다.', 'AT&amp;T 와 &lt;태그&gt; 같은 기호가 글에 섞여 있어도 저장 후 그대로여야 한다.']],
    ['text/ch4.xhtml', '넷째 장: 저녁', ['해가 지자 마을 사람들은 마당에 모여 이야기를 나누었다.', '끝.']],
  ];
  const entries = [['META-INF/container.xml', container('OEBPS/content.opf')]];
  const manifest = ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>', '<item id="css" href="css/style.css" media-type="text/css"/>'];
  const spine = [];
  ch.forEach(([f, t, ps], i) => {
    let body = '<h1 id="top">' + t + '</h1>\n' + ps.map((p) => '<p>' + p + '</p>').join('\n');
    if (i === 1) body += '\n<h2 id="sec">시장의 소리</h2>\n<p>상인들의 외침이 노래처럼 이어졌다.</p>';
    let doc = xhtml(t, body, 'ko', '  <link rel="stylesheet" type="text/css" href="../css/style.css"/>\n');
    if (i === 1) doc = doc.replace('<!DOCTYPE html>', '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">');
    entries.push(['OEBPS/' + f, doc]);
    manifest.push('<item id="c' + (i + 1) + '" href="' + f + '" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="c' + (i + 1) + '"/>');
  });
  entries.push(['OEBPS/css/style.css', 'body { color: red; background: url(http://example.invalid/bg.png); }\n']);
  entries.push([
    'OEBPS/nav.xhtml',
    xhtml(
      '목차',
      '<nav epub:type="toc" id="toc"><h1>목차</h1>\n<ol>\n<li><a href="text/ch1.xhtml">첫째 장: 봄의 시작</a></li>\n<li><a href="text/ch2.xhtml">둘째 장: 시장 가는 길</a>\n<ol><li><a href="text/ch2.xhtml#sec">시장의 소리</a></li></ol></li>\n<li><a href="text/ch3.xhtml">셋째 장: 비 오는 날</a></li>\n<li><a href="text/ch4.xhtml">넷째 장: 저녁</a></li>\n</ol></nav>'
    ),
  ]);
  entries.push([
    'OEBPS/content.opf',
    XML + '<package ' + OPF_NS + ' version="3.0" unique-identifier="uid">\n<metadata ' + DC_NS + '>\n<dc:identifier id="uid">urn:uuid:11111111-2222-3333-4444-555555555555</dc:identifier>\n<dc:title>시험용 이야기: 봄 마을</dc:title>\n<dc:language>ko</dc:language>\n<meta property="dcterms:modified">2026-12-10T00:00:00Z</meta>\n</metadata>\n<manifest>\n' +
      manifest.join('\n') + '\n</manifest>\n<spine>\n' + spine.join('\n') + '\n</spine>\n</package>\n',
  ]);
  await build('nav3_ko.epub', entries, { version: '3.0', tocKind: 'nav', chapters: 4, toc: 5, firstChapterTitle: '첫째 장: 봄의 시작', firstParagraphs: ['첫째 장: 봄의 시작', ...ch[0][2]] });
}

// ---- 2. EPUB2 + toc.ncx 만, 영어, 공백 든 파일 이름 ----
{
  const ch = [
    ['Text/chapter 1.xhtml', 'Chapter One: The Lighthouse', ['The lighthouse stood at the end of a long, narrow road.', 'Every evening the keeper climbed the stairs and lit the lamp.', 'This story is synthetic text written for testing.']],
    ['Text/chapter 2.xhtml', 'Chapter Two: Fog', ['Fog rolled in from the sea, soft and silent.', 'Ships slowed, and a bell rang twice.']],
    ['Text/chapter 3.xhtml', 'Chapter Three: Morning', ['By dawn the fog had lifted and the water shone like glass.']],
  ];
  const entries = [['META-INF/container.xml', container('content.opf')]];
  const manifest = ['<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'];
  const spine = [];
  ch.forEach(([f, t, ps], i) => {
    let body = '<h1 id="h">' + t + '</h1>\n' + ps.map((p) => '<p>' + p + '</p>').join('\n');
    if (i === 0) body += '\n<h2 id="stairs">The stairs</h2>\n<p>There were one hundred and twelve steps.</p>';
    entries.push([f, xhtml(t, body, 'en')]);
    manifest.push('<item id="c' + (i + 1) + '" href="' + f.replace(' ', '%20') + '" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="c' + (i + 1) + '"/>');
  });
  entries.push([
    'toc.ncx',
    XML + '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n<head><meta name="dtb:uid" content="urn:uuid:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"/></head>\n<docTitle><text>The Lighthouse (synthetic)</text></docTitle>\n<navMap>\n' +
      '<navPoint id="n1" playOrder="1"><navLabel><text>Chapter One: The Lighthouse</text></navLabel><content src="Text/chapter%201.xhtml"/>\n' +
      '  <navPoint id="n1a" playOrder="2"><navLabel><text>The stairs</text></navLabel><content src="Text/chapter%201.xhtml#stairs"/></navPoint></navPoint>\n' +
      '<navPoint id="n2" playOrder="3"><navLabel><text>Chapter Two: Fog</text></navLabel><content src="Text/chapter%202.xhtml"/></navPoint>\n' +
      '<navPoint id="n3" playOrder="4"><navLabel><text>Chapter Three: Morning</text></navLabel><content src="Text/chapter%203.xhtml"/></navPoint>\n</navMap>\n</ncx>\n',
  ]);
  entries.push([
    'content.opf',
    XML + '<package ' + OPF_NS + ' version="2.0" unique-identifier="uid">\n<metadata ' + DC_NS + ' xmlns:opf="http://www.idpf.org/2007/opf">\n<dc:title>The Lighthouse (synthetic)</dc:title>\n<dc:language>en</dc:language>\n<dc:identifier id="uid">urn:uuid:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee</dc:identifier>\n</metadata>\n<manifest>\n' +
      manifest.join('\n') + '\n</manifest>\n<spine toc="ncx">\n' + spine.join('\n') + '\n</spine>\n</package>\n',
  ]);
  await build('ncx2_en.epub', entries, { version: '2.0', tocKind: 'ncx', chapters: 3, toc: 4, firstChapterTitle: 'Chapter One: The Lighthouse', firstParagraphs: ['Chapter One: The Lighthouse', ...ch[0][2], 'The stairs', 'There were one hundred and twelve steps.'] });
}

// ---- 3. EPUB3 + 그림(표지, 본문) ----
{
  const png1 = makePng(120, 160, [30, 60, 140]);
  const png2 = makePng(160, 90, [200, 90, 40]);
  const entries = [['META-INF/container.xml', container('OPS/package.opf')]];
  entries.push(['OPS/images/cover.png', png1]);
  entries.push(['OPS/images/pond.png', png2]);
  entries.push(['OPS/cover.xhtml', xhtml('표지', '<div class="cover"><img src="images/cover.png" alt="표지 그림"/></div>\n<p>그림이 있는 시험용 책</p>')]);
  entries.push(['OPS/ch1.xhtml', xhtml('연못', '<h1>연못가에서</h1>\n<p>연못에는 오리 세 마리가 살고 있었다.</p>\n<figure><img src="images/pond.png" alt="연못 그림"/><figcaption>그림 1. 연못의 아침</figcaption></figure>\n<p>오리들은 해가 뜨면 물 위로 나왔다.</p>')]);
  entries.push(['OPS/ch2.xhtml', xhtml('돌아오는 길', '<h1>돌아오는 길</h1>\n<p>저녁이 되자 모두 둥지로 돌아갔다.</p>\n<p>다시 <a href="ch1.xhtml">연못 장</a>으로 가려면 링크를 누른다.</p>')]);
  entries.push(['OPS/nav.xhtml', xhtml('목차', '<nav epub:type="toc"><ol><li><a href="cover.xhtml">표지</a></li><li><a href="ch1.xhtml">연못가에서</a></li><li><a href="ch2.xhtml">돌아오는 길</a></li></ol></nav>')]);
  entries.push([
    'OPS/package.opf',
    XML + '<package ' + OPF_NS + ' version="3.0" unique-identifier="uid">\n<metadata ' + DC_NS + '>\n<dc:identifier id="uid">urn:uuid:99999999-8888-7777-6666-555555555555</dc:identifier>\n<dc:title>그림이 있는 시험용 책</dc:title>\n<dc:language>ko</dc:language>\n<meta name="cover" content="coverimg"/>\n</metadata>\n<manifest>\n<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>\n<item id="coverimg" href="images/cover.png" media-type="image/png" properties="cover-image"/>\n<item id="pond" href="images/pond.png" media-type="image/png"/>\n<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>\n<item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>\n<item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>\n</manifest>\n<spine>\n<itemref idref="cover"/>\n<itemref idref="c1"/>\n<itemref idref="c2"/>\n</spine>\n</package>\n',
  ]);
  await build('image3.epub', entries, { version: '3.0', tocKind: 'nav', chapters: 3, toc: 3, images: 2, firstChapterTitle: '표지', firstParagraphs: ['그림이 있는 시험용 책'] });
}

// ---- 4. 정화 시험: 스크립트, 외부 그림, 내부 링크 ----
{
  const entries = [['META-INF/container.xml', container('content.opf')]];
  entries.push([
    'ch1.xhtml',
    xhtml(
      '악성 시험',
      '<h1>보이면 정상인 제목</h1>\n<script>document.title="HACKED"; window.__epub_hacked = 1;</script>\n<p onclick="window.__epub_hacked=2">클릭 속성이 있는 문단</p>\n<p><a href="javascript:window.__epub_hacked=3">자바스크립트 링크</a> / <a href="http://example.invalid/ext">외부 링크</a> / <a href="ch2.xhtml#end">둘째 장 끝으로</a></p>\n<p><img src="http://example.invalid/track.png" alt="외부 그림" onerror="window.__epub_hacked=4"/></p>\n<iframe src="http://example.invalid/frame"></iframe>\n<svg xmlns="http://www.w3.org/2000/svg"><script>window.__epub_hacked=5</script><text>svg 글자</text></svg>\n<p style="background:url(http://example.invalid/bg.png);color:red">스타일 속성이 있는 문단</p>',
      'ko',
      '  <style>body{background:url(http://example.invalid/b.png)}</style>\n  <link rel="stylesheet" href="http://example.invalid/x.css"/>\n  <script>window.__epub_hacked=6</script>\n'
    ),
  ]);
  entries.push(['ch2.xhtml', xhtml('둘째', '<h1>둘째 장</h1>\n<p>중간 문단</p>\n<p id="end">끝 문단</p>')]);
  entries.push(['nav.xhtml', xhtml('목차', '<nav epub:type="toc"><ol><li><a href="ch1.xhtml">악성 시험</a></li><li><a href="ch2.xhtml">둘째</a></li></ol></nav>')]);
  entries.push([
    'content.opf',
    XML + '<package ' + OPF_NS + ' version="3.0" unique-identifier="uid">\n<metadata ' + DC_NS + '>\n<dc:identifier id="uid">urn:uuid:00000000-0000-0000-0000-000000000001</dc:identifier>\n<dc:title>정화 시험(악성 요소 포함)</dc:title>\n<dc:language>ko</dc:language>\n</metadata>\n<manifest>\n<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>\n<item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>\n<item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>\n</manifest>\n<spine><itemref idref="c1"/><itemref idref="c2"/></spine>\n</package>\n',
  ]);
  await build('hostile.epub', entries, { version: '3.0', tocKind: 'nav', chapters: 2, toc: 2, firstChapterTitle: '악성 시험' });
}

fs.writeFileSync(path.join(out, 'expected.json'), JSON.stringify(expectedAll, null, 2) + '\n');
