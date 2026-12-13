// 34B PDF -> 워드(.docx), 엑셀(.xlsx), 파워포인트(.pptx) 변환. 글자 기반 변환이다(그림, 표 선, 글꼴 모양은 옮기지 않음).
// DOM 에 의존하지 않는다. pdf.js 문서 객체를 받고, 글자 인식(OCR) 결과가 있으면 그 쪽의 글 조각으로 함께 쓴다.
// pptx 는 쪽 그림(JPEG 바이트)을 주면 배경으로 깔고 그 위에 글 상자를 둔다(renderPage 는 브라우저에서만 준다).
import { t } from '../common/i18n.js';
import JSZip from 'jszip';
import { pageToParagraphs, cleanText } from './pdf2hwpx.js';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const esc = (s) => cleanText(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const OFFICE_MIME = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
export const OFFICE_NOTICE = t('글자만 옮깁니다. 글꼴, 표 선, 그림 배치는 원본과 다를 수 있습니다');
export const NO_TEXT_OFFICE = t('이 PDF에는 옮길 글자가 없습니다. 스캔한 PDF라면 먼저 글자 인식(OCR)을 실행하세요.');

export function officeName(name, ext) {
  return String(name || 'document.pdf').replace(/\.pdf$/i, '') + '_converted.' + ext;
}

// 쪽마다 글 조각 목록을 모은다. extra: Map(쪽 번호 0부터 -> pdf.js 모양 글 조각 목록)
export async function collectPages(pdf, { extra, onProgress } = {}) {
  const pages = [];
  let chars = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const items = tc.items.filter((it) => it && typeof it.str === 'string');
    if (extra && extra.get(i - 1)) items.push(...extra.get(i - 1));
    const v = page.view;
    pages.push({ items, width: v[2] - v[0], height: v[3] - v[1], view: v });
    for (const it of items) chars += cleanText(it.str).replace(/\s/g, '').length;
    if (typeof page.cleanup === 'function') page.cleanup();
    if (onProgress) onProgress(i, pdf.numPages);
  }
  if (!chars) {
    const e = new Error('no text');
    e.userMessage = NO_TEXT_OFFICE;
    e.noText = true;
    throw e;
  }
  return pages;
}

// 글 조각 -> 줄 목록(위에서 아래). 줄마다 조각은 왼쪽부터. 각 조각 {str, x, y, h, w}
export function pageLines(items) {
  const frags = [];
  for (const it of items || []) {
    if (!it || typeof it.str !== 'string' || !it.transform) continue;
    const str = cleanText(it.str);
    if (!str.trim()) continue;
    const h = Math.abs(it.height) || Math.abs(it.transform[3]) || 10;
    frags.push({ str, x: it.transform[4], y: it.transform[5], h, w: Math.abs(it.width) || 0 });
  }
  frags.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const f of frags) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - f.y) <= Math.max(last.h, f.h) * 0.5) {
      last.frags.push(f);
      last.h = Math.max(last.h, f.h);
    } else lines.push({ y: f.y, h: f.h, frags: [f] });
  }
  for (const ln of lines) ln.frags.sort((a, b) => a.x - b.x);
  return lines;
}

// 한 줄의 조각을 칸으로 묶는다: 앞 조각 끝과 다음 조각 시작 사이가 글자 높이보다 넓으면 새 칸
function lineCells(ln) {
  const cells = [];
  let cur = null;
  for (const f of ln.frags) {
    if (cur && f.x - cur.end <= Math.max(f.h, 4)) {
      cur.text += (f.x - cur.end > f.h * 0.25 && !/\s$/.test(cur.text) ? ' ' : '') + f.str;
      cur.end = Math.max(cur.end, f.x + f.w);
    } else {
      cur = { x: f.x, end: f.x + f.w, text: f.str };
      cells.push(cur);
    }
  }
  for (const c of cells) c.text = c.text.replace(/\s+/g, ' ').trim();
  return cells.filter((c) => c.text);
}

// 쪽 -> 표(행 x 열). 칸 시작 x 를 묶어(가까우면 같은 열) 열 번호를 정한다.
export function pageTable(items) {
  const lines = pageLines(items);
  const rows = lines.map(lineCells).filter((r) => r.length);
  const xs = rows.flat().map((c) => c.x).sort((a, b) => a - b);
  const hs = lines.map((l) => l.h).sort((a, b) => a - b);
  const tol = Math.max(6, (hs[Math.floor(hs.length / 2)] || 10) * 1.2);
  const cols = [];
  for (const x of xs) {
    const last = cols[cols.length - 1];
    if (last && x - last.max <= tol) last.max = x;
    else cols.push({ min: x, max: x });
  }
  const colOf = (x) => {
    const k = cols.findIndex((c) => x >= c.min - 0.01 && x <= c.max + 0.01);
    return k < 0 ? 0 : k;
  };
  return rows.map((r) => {
    const out = [];
    for (const c of r) {
      let k = colOf(c.x);
      while (out[k] !== undefined) k++;
      out[k] = c.text;
    }
    return out;
  });
}

// ----- 워드 -----
export async function buildDocx(pages) {
  const paras = [];
  pages.forEach((p, i) => {
    const list = pageToParagraphs(p.items);
    if (!list.length) list.push('');
    list.forEach((text, k) => {
      const br = i > 0 && k === 0 ? '<w:r><w:br w:type="page"/></w:r>' : '';
      paras.push('<w:p>' + br + (text ? '<w:r><w:t xml:space="preserve">' + esc(text) + '</w:t></w:r>' : '') + '</w:p>');
    });
  });
  const z = new JSZip();
  z.file('[Content_Types].xml', XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels', XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml', XML + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + paras.join('') + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>');
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: OFFICE_MIME.docx });
}

// ----- 엑셀 (쪽마다 시트 하나, 글은 inline 문자열) -----
const colName = (n) => {
  let s = '';
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
export async function buildXlsx(pages) {
  const z = new JSZip();

  const sheets = pages.map((p) => pageTable(p.items));
  z.file('[Content_Types].xml', XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>');
  z.file('_rels/.rels', XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  z.file('xl/workbook.xml', XML + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    sheets.map((_, i) => '<sheet name="' + esc(t('{n}쪽', { n: i + 1 })).slice(0, 31) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels', XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '</Relationships>');
  sheets.forEach((rows, i) => {
    const body = rows.map((r, ri) => '<row r="' + (ri + 1) + '">' + r.map((v, ci) => (v === undefined ? '' : '<c r="' + colName(ci) + (ri + 1) + '" t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>')).join('') + '</row>').join('');
    z.file('xl/worksheets/sheet' + (i + 1) + '.xml', XML + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + body + '</sheetData></worksheet>');
  });
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: OFFICE_MIME.xlsx });
}

// ----- 파워포인트 (쪽마다 슬라이드 하나, 슬라이드 크기 = 첫 쪽 크기) -----
const EMU = 12700; // 1pt
const NS_P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (items) => XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + items.map(([id, type, target]) => '<Relationship Id="' + id + '" Type="' + REL_NS + '/' + type + '" Target="' + target + '"/>').join('') + '</Relationships>';
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
function themeXml() {
  const c = (n, v) => '<a:' + n + '><a:srgbClr val="' + v + '"/></a:' + n + '>';
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const ln = (w) => '<a:ln w="' + w + '"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>';
  return XML + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>' +
    c('dk2', '1F2937') + c('lt2', 'F3F4F6') + c('accent1', '1E3A8A') + c('accent2', 'B45309') + c('accent3', '047857') + c('accent4', '7C3AED') + c('accent5', 'BE123C') + c('accent6', '0E7490') + c('hlink', '1D4ED8') + c('folHlink', '6D28D9') +
    '</a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
    '<a:fmtScheme name="Office"><a:fillStyleLst>' + fill + fill + fill + '</a:fillStyleLst><a:lnStyleLst>' + ln(6350) + ln(12700) + ln(19050) + '</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>' + fill + fill + fill + '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
}

// images: 쪽마다 JPEG 바이트 또는 null(글만)
export async function buildPptx(pages, { images = [] } = {}) {
  const W = Math.round(pages[0].width * EMU);
  const H = Math.round(pages[0].height * EMU);
  const z = new JSZip();
  const slides = pages.map((p, i) => {
    const sx = W / (p.width * EMU), sy = H / (p.height * EMU);
    let id = 2;
    let shapes = '';
    const img = images[i];
    if (img) {
      shapes += '<p:pic><p:nvPicPr><p:cNvPr id="' + id++ + '" name="Page"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + W + '" cy="' + H + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
    }
    for (const ln of pageLines(p.items)) {
      for (const c of lineCells(ln)) {
        const x = Math.round((c.x - p.view[0]) * EMU * sx);
        const y = Math.round((p.view[3] - ln.y - ln.h) * EMU * sy);
        const cx = Math.max(EMU, Math.round((c.end - c.x + ln.h) * EMU * sx));
        const cy = Math.round(ln.h * 1.4 * EMU * sy);
        const sz = Math.max(100, Math.round(ln.h * sy * 100));
        // 배경 그림이 있으면 글은 투명(선택, 찾기, 고치기용)으로, 없으면 검정 글로 보인다
        const fill = img ? '<a:solidFill><a:srgbClr val="000000"><a:alpha val="0"/></a:srgbClr></a:solidFill>' : '<a:solidFill><a:srgbClr val="000000"/></a:solidFill>';
        shapes += '<p:sp><p:nvSpPr><p:cNvPr id="' + id++ + '" name="Text"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="' + Math.max(0, x) + '" y="' + Math.max(0, y) + '"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>' +
          '<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR" sz="' + sz + '" dirty="0">' + fill + '</a:rPr><a:t>' + esc(c.text) + '</a:t></a:r></a:p></p:txBody></p:sp>';
      }
    }
    return XML + '<p:sld ' + NS_P + '><p:cSld><p:spTree>' + GRP + shapes + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
  });
  z.file('[Content_Types].xml', XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>' +
    '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
    slides.map((_, i) => '<Override PartName="/ppt/slides/slide' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join('') + '</Types>');
  z.file('_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']]));
  z.file('ppt/presentation.xml', XML + '<p:presentation ' + NS_P + '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' +
    slides.map((_, i) => '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 2) + '"/>').join('') + '</p:sldIdLst><p:sldSz cx="' + W + '" cy="' + H + '"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>');
  z.file('ppt/_rels/presentation.xml.rels', rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...slides.map((_, i) => ['rId' + (i + 2), 'slide', 'slides/slide' + (i + 1) + '.xml']), ['rId' + (slides.length + 2), 'theme', 'theme/theme1.xml']]));
  z.file('ppt/slideMasters/slideMaster1.xml', XML + '<p:sldMaster ' + NS_P + '><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>' + GRP + '</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>');
  z.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]));
  z.file('ppt/slideLayouts/slideLayout1.xml', XML + '<p:sldLayout ' + NS_P + ' type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>' + GRP + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>');
  z.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]));
  z.file('ppt/theme/theme1.xml', themeXml());
  slides.forEach((x, i) => {
    z.file('ppt/slides/slide' + (i + 1) + '.xml', x);
    const r = [['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']];
    if (images[i]) {
      r.push(['rId2', 'image', '../media/page' + (i + 1) + '.jpeg']);
      z.file('ppt/media/page' + (i + 1) + '.jpeg', images[i]);
    }
    z.file('ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', rels(r));
  });
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: OFFICE_MIME.pptx });
}

// kind: 'docx' | 'xlsx' | 'pptx'. renderPage(i) -> JPEG 바이트(pptx 배경용, 없으면 글만)
export async function convertPdfToOffice(pdf, name, kind, { extra, onProgress, renderPage } = {}) {
  if (!OFFICE_MIME[kind]) throw new Error('unknown kind: ' + kind);
  const pages = await collectPages(pdf, { extra, onProgress });
  let bytes;
  if (kind === 'docx') bytes = await buildDocx(pages);
  else if (kind === 'xlsx') bytes = await buildXlsx(pages);
  else {
    const images = [];
    if (renderPage) for (let i = 0; i < pages.length; i++) images.push(await renderPage(i));
    bytes = await buildPptx(pages, { images });
  }
  return { bytes, name: officeName(name, kind), mime: OFFICE_MIME[kind] };
}
