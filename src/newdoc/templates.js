// 17단계 새로 만들기: 형식별 시작 문서(템플릿). DOM 에 의존하지 않는다(node 시험 가능).
// 만든 바이트는 평소 파일처럼 열기 검증을 거쳐 새 탭으로 열린다.
import JSZip from 'jszip';
import { t, getLang } from '../common/i18n.js';
import { buildHwpx } from '../pdf/pdf2hwpx.js';

const enc = (s) => new TextEncoder().encode(s);
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

// ---- 텍스트 계열 ----
function txtDoc() {
  return enc('');
}
function mdDoc() {
  return enc('# ' + t('새 문서') + '\n\n' + t('여기에 내용을 적으세요.') + '\n\n- ' + t('첫째 항목') + '\n- ' + t('둘째 항목') + '\n');
}
function htmlDoc() {
  const title = xmlEsc(t('새 문서'));
  const body = xmlEsc(t('여기에 내용을 적으세요.'));
  return enc(
    '<!DOCTYPE html>\n<html lang="' + getLang() + '">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + title + '</title>\n' +
      '<style>\nbody { font-family: sans-serif; max-width: 40em; margin: 2em auto; padding: 0 1em; line-height: 1.7; color: #222; }\nh1 { font-size: 1.6em; }\n</style>\n</head>\n<body>\n<h1>' + title + '</h1>\n<p>' + body + '</p>\n</body>\n</html>\n',
  );
}

// ---- 마인드맵(.mm, FreeMind) ----
function mmDoc() {
  const n = (txt, kids = '') => '<node TEXT="' + xmlEsc(txt) + '">' + kids + '</node>';
  return enc('<map version="1.0.1">\n' + n(t('새 마인드맵'), n(t('가지 1')) + n(t('가지 2')) + n(t('가지 3'))) + '\n</map>\n');
}

// ---- 화이트보드(.excalidraw) ----
function excalidrawDoc() {
  const data = { type: 'excalidraw', version: 2, source: 'alldoc', elements: [], appState: { viewBackgroundColor: '#ffffff', gridSize: null }, files: {} };
  return enc(JSON.stringify(data, null, 2));
}

// ---- 다이어그램(.drawio, 압축 안 함) ----
function drawioDoc() {
  const box = (id, label, x) =>
    '<mxCell id="' + id + '" value="' + xmlEsc(label) + '" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="' + x + '" y="60" width="120" height="60" as="geometry"/></mxCell>';
  return enc(
    '<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="alldoc" version="24.0.0">\n  <diagram id="new1" name="' + xmlEsc(t('페이지 1')) + '">\n' +
      '    <mxGraphModel dx="800" dy="600" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="827" pageHeight="1169"><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
      box('b1', t('상자 1'), 80) + box('b2', t('상자 2'), 320) +
      '<mxCell id="e1" value="" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=classic;" edge="1" parent="1" source="b1" target="b2"><mxGeometry relative="1" as="geometry"/></mxCell>' +
      '</root></mxGraphModel>\n  </diagram>\n</mxfile>\n',
  );
}

// ---- 한글(.hwpx): PDF 변환기의 HWPX 작성기를 다시 쓴다 ----
async function hwpxDoc() {
  const title = t('새 문서');
  return buildHwpx([{ text: title }, { text: '' }, { text: t('여기에 내용을 적으세요.') }], { title });
}

// ---- 발표 자료(.pptx): 최소한의 올바른 pptx(제목 슬라이드 1장 + 내용 슬라이드 2장) ----
const NS_P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const SLIDE_W = 9144000;
const SLIDE_H = 5143500; // 16:9

function textShape(id, name, x, y, cx, cy, paras, { sz, bold, algn = 'l', anchor = 't' }) {
  const ps = paras
    .map((tx) => '<a:p><a:pPr algn="' + algn + '"/><a:r><a:rPr lang="ko-KR" sz="' + sz + '"' + (bold ? ' b="1"' : '') + ' dirty="0"><a:solidFill><a:srgbClr val="1F2937"/></a:solidFill></a:rPr><a:t>' + xmlEsc(tx) + '</a:t></a:r></a:p>')
    .join('');
  return (
    '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + xmlEsc(name) + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="' + x + '" y="' + y + '"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>' +
    '<p:txBody><a:bodyPr wrap="square" rtlCol="0" anchor="' + anchor + '"><a:normAutofit/></a:bodyPr><a:lstStyle/>' + ps + '</p:txBody></p:sp>'
  );
}
function slideXml(shapes) {
  return (
    XML + '<p:sld ' + NS_P + '><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + shapes + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
  );
}
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (items) => XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + items.map(([id, type, target]) => '<Relationship Id="' + id + '" Type="' + REL_NS + '/' + type + '" Target="' + target + '"/>').join('') + '</Relationships>';

function themeXml() {
  const c = (n, v) => '<a:' + n + '><a:srgbClr val="' + v + '"/></a:' + n + '>';
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const ln = (w) => '<a:ln w="' + w + '" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>';
  return (
    XML + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements>' +
    '<a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
    c('dk2', '1F2937') + c('lt2', 'F3F4F6') + c('accent1', '1E3A8A') + c('accent2', 'B45309') + c('accent3', '047857') + c('accent4', '7C3AED') + c('accent5', 'BE123C') + c('accent6', '0E7490') + c('hlink', '1D4ED8') + c('folHlink', '6D28D9') +
    '</a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
    '<a:fmtScheme name="Office"><a:fillStyleLst>' + fill + fill + fill + '</a:fillStyleLst><a:lnStyleLst>' + ln(6350) + ln(12700) + ln(19050) + '</a:lnStyleLst>' +
    '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
    '<a:bgFillStyleLst>' + fill + fill + fill + '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>'
  );
}

async function pptxDoc() {
  const W = SLIDE_W;
  const title = textShape(2, 'Title', 685800, 1700000, W - 1371600, 1000000, [t('발표 제목')], { sz: 4400, bold: true, algn: 'ctr', anchor: 'ctr' }) +
    textShape(3, 'Subtitle', 685800, 2800000, W - 1371600, 600000, [t('부제목 또는 발표자')], { sz: 2400, algn: 'ctr', anchor: 't' });
  const content = (head, items) =>
    textShape(2, 'Title', 457200, 300000, W - 914400, 800000, [head], { sz: 3600, bold: true, anchor: 'ctr' }) +
    textShape(3, 'Content', 457200, 1300000, W - 914400, 3300000, items, { sz: 2400 });
  const slides = [
    slideXml(title),
    slideXml(content(t('내용 1'), [t('첫째 항목'), t('둘째 항목'), t('셋째 항목')])),
    slideXml(content(t('내용 2'), [t('핵심 내용을 적으세요'), t('마지막 항목')])),
  ];
  const z = new JSZip();
  z.file('[Content_Types].xml', XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
    '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
    '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
    '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
    slides.map((_, i) => '<Override PartName="/ppt/slides/slide' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join('') +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>');
  z.file('_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']]).replace('</Relationships>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="' + REL_NS + '/extended-properties" Target="docProps/app.xml"/></Relationships>'));
  z.file('docProps/core.xml', XML + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + xmlEsc(t('발표 제목')) + '</dc:title><dc:creator>AllDoc</dc:creator></cp:coreProperties>');
  z.file('docProps/app.xml', XML + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>AllDoc</Application><Slides>3</Slides></Properties>');
  z.file('ppt/presentation.xml', XML + '<p:presentation ' + NS_P + '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' +
    slides.map((_, i) => '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 2) + '"/>').join('') +
    '</p:sldIdLst><p:sldSz cx="' + SLIDE_W + '" cy="' + SLIDE_H + '"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>');
  z.file('ppt/_rels/presentation.xml.rels', rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...slides.map((_, i) => ['rId' + (i + 2), 'slide', 'slides/slide' + (i + 1) + '.xml']), ['rId' + (slides.length + 2), 'theme', 'theme/theme1.xml']]));
  z.file('ppt/slideMasters/slideMaster1.xml', XML + '<p:sldMaster ' + NS_P + '><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>' +
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>');
  z.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]));
  z.file('ppt/slideLayouts/slideLayout1.xml', XML + '<p:sldLayout ' + NS_P + ' type="blank" preserve="1"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>');
  z.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]));
  z.file('ppt/theme/theme1.xml', themeXml());
  slides.forEach((x, i) => {
    z.file('ppt/slides/slide' + (i + 1) + '.xml', x);
    z.file('ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']]));
  });
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}

// 목록 순서가 새로 만들기 시트의 순서다. icon 은 장식 글자.
export const TEMPLATES = [
  { id: 'txt', icon: '📄', label: t('텍스트'), ext: 'txt', mime: 'text/plain;charset=utf-8', build: txtDoc },
  { id: 'md', icon: '📝', label: t('마크다운'), ext: 'md', mime: 'text/markdown;charset=utf-8', build: mdDoc },
  { id: 'html', icon: '🌐', label: t('HTML 페이지'), ext: 'html', mime: 'text/html;charset=utf-8', build: htmlDoc },
  { id: 'mm', icon: '🧠', label: t('마인드맵'), ext: 'mm', mime: 'application/x-freemind', build: mmDoc },
  { id: 'pptx', icon: '📊', label: t('발표 자료'), ext: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', build: pptxDoc },
  { id: 'hwpx', icon: '📃', label: t('한글'), ext: 'hwpx', mime: 'application/hwp+zip', build: hwpxDoc },
  { id: 'excalidraw', icon: '🎨', label: t('화이트보드'), ext: 'excalidraw', mime: 'application/vnd.excalidraw+json', build: excalidrawDoc },
  { id: 'drawio', icon: '🔷', label: t('다이어그램'), ext: 'drawio', mime: 'application/vnd.jgraph.mxfile', build: drawioDoc },
];

export function templateById(id) {
  return TEMPLATES.find((x) => x.id === id) || null;
}

// "새 문서.md", 이미 열려 있으면 "새 문서 (2).md" ...
export function newDocName(tpl, taken = []) {
  const set = new Set(taken);
  const base = t('새 문서');
  let name = base + '.' + tpl.ext;
  for (let i = 2; set.has(name); i++) name = base + ' (' + i + ').' + tpl.ext;
  return name;
}

export async function buildTemplate(id, taken = []) {
  const tpl = templateById(id);
  if (!tpl) throw new Error('unknown template: ' + id);
  const bytes = await tpl.build();
  return { name: newDocName(tpl, taken), bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), mime: tpl.mime };
}
