// PDF -> 한글(HWPX) 변환 (15단계). 글자만 옮긴다(그림, 표 모양은 옮기지 않음).
// 35C: 스캔본은 보기 > 글자 인식(OCR) 결과(extra: 쪽 번호(0부터) -> pdf.js 모양 글 조각)가 있으면 그 글도 옮긴다.
// 이 파일은 DOM 에 의존하지 않는다. pdf.js 문서 객체(getPage/getTextContent)를 받아 문단 목록을 만들고, 문단 목록으로 HWPX(zip)를 만든다.
// 한컴 한글 프로그램에서 열리는지는 확인하지 않았다(우리 앱의 rhwp 뷰어에서만 확인).
import { t } from '../common/i18n.js';
import JSZip from 'jszip';

export const NO_TEXT_MESSAGE = t('이 PDF에는 옮길 글자가 없습니다. 스캔한 PDF라면 먼저 보기 > 글자 인식(OCR)으로 글자를 인식한 뒤 다시 변환하세요.');
export const NOTICE_MESSAGE = t('그림과 표 모양은 옮겨지지 않습니다');

// XML 1.0 에서 허용되지 않는 제어 문자와 짝 없는 서로게이트를 없앤다. 탭, 줄바꿈은 공백으로.
export function cleanText(s) {
  return String(s)
    .replace(/[\t\r\n\u2028\u2029]/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f\ufdd0-\ufdef\ufff9-\uffff]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
}
export function escapeXml(s) {
  return cleanText(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const median = (a) => {
  if (!a.length) return 10;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

// 한 쪽의 글자 조각들 -> 문단 글자 목록. items: pdf.js getTextContent().items
export function pageToParagraphs(items) {
  const frags = [];
  for (const it of items) {
    if (!it || typeof it.str !== 'string' || !it.transform) continue;
    const str = cleanText(it.str);
    if (!str.replace(/\s/g, '')) continue;
    const h = Math.abs(it.height) || Math.abs(it.transform[3]) || 10;
    frags.push({ str, x: it.transform[4], y: it.transform[5], h, w: Math.abs(it.width) || 0 });
  }
  if (!frags.length) return [];
  const bodyH = median(frags.map((f) => f.h));
  // 줄 묶기: 위에서 아래로 정렬, 높이의 절반 이내로 같은 y 면 한 줄
  frags.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const f of frags) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - f.y) <= Math.max(last.h, f.h) * 0.5) {
      last.frags.push(f);
      last.h = Math.max(last.h, f.h);
    } else lines.push({ y: f.y, h: f.h, frags: [f] });
  }
  for (const ln of lines) {
    ln.frags.sort((a, b) => a.x - b.x);
    let t = '';
    let prevEnd = null;
    for (const f of ln.frags) {
      if (prevEnd !== null && t && !/\s$/.test(t) && !/^\s/.test(f.str)) {
        if (f.x - prevEnd > f.h * 0.25) t += ' ';
      }
      t += f.str;
      prevEnd = f.x + f.w;
    }
    ln.text = t.replace(/\s+/g, ' ').trim();
  }
  // 문단 묶기: 줄 사이 간격이 본문 높이의 1.7배(보통 줄간격 1.2~1.5)를 넘으면 새 문단
  const paras = [];
  let prev = null;
  for (const ln of lines) {
    if (!ln.text) continue;
    const gap = prev ? prev.y - ln.y : 0;
    if (!prev || gap > Math.max(prev.h, bodyH) * 1.7) paras.push(ln.text);
    else paras[paras.length - 1] += ' ' + ln.text;
    prev = ln;
  }
  return paras;
}

// pdf.js 문서 -> [{ text, pageBreak }]. 글자가 한 쪽에도 없으면 userMessage 가 있는 오류.
export async function extractParagraphs(pdf, onProgress, extra = null) {
  const out = [];
  let chars = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const items = extra && extra.has(i - 1) ? [...tc.items, ...extra.get(i - 1)] : tc.items;
    const paras = pageToParagraphs(items).map((text) => ({ text, pageBreak: false }));
    if (i > 1) {
      if (paras.length) paras[0].pageBreak = true;
      else out.push({ text: '', pageBreak: true });
    }
    for (const p of paras) {
      chars += p.text.replace(/\s/g, '').length;
      out.push(p);
    }
    if (typeof page.cleanup === 'function') page.cleanup();
    if (onProgress) onProgress(i, pdf.numPages);
  }
  if (chars === 0) {
    const e = new Error('no text');
    e.userMessage = NO_TEXT_MESSAGE;
    e.noText = true;
    throw e;
  }
  return out;
}

const NS =
  'xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>';

// 글꼴: 함초롬바탕(없으면 한글 프로그램이 대체), 보조로 맑은 고딕. 7개 언어 묶음에 같은 두 글꼴을 둔다.
function fontfaces() {
  const font = (id, face, fam) =>
    `<hh:font id="${id}" face="${face}" type="TTF" isEmbedded="0"><hh:typeInfo familyType="${fam}" weight="6" proportion="4" contrast="0" strokeVariation="1" armStyle="1" letterform="1" midline="1" xHeight="1"/></hh:font>`;
  const langs = ['HANGUL', 'LATIN', 'HANJA', 'JAPANESE', 'OTHER', 'SYMBOL', 'USER'];
  return (
    `<hh:fontfaces itemCnt="7">` +
    langs.map((l) => `<hh:fontface lang="${l}" fontCnt="2">${font(0, '맑은 고딕', 'FCAT_GOTHIC')}${font(1, '함초롬바탕', 'FCAT_MYUNGJO')}</hh:fontface>`).join('') +
    `</hh:fontfaces>`
  );
}
function headerXml(fontSize) {
  const b = (id, fill) =>
    `<hh:borderFill id="${id}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/><hh:leftBorder type="NONE" width="0.1 mm" color="#000000"/><hh:rightBorder type="NONE" width="0.1 mm" color="#000000"/><hh:topBorder type="NONE" width="0.1 mm" color="#000000"/><hh:bottomBorder type="NONE" width="0.1 mm" color="#000000"/><hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>${fill ? '<hc:fillBrush><hc:winBrush faceColor="#FFFFFFFF" hatchColor="#999999" alpha="0"/></hc:fillBrush>' : ''}</hh:borderFill>`;
  const all = (v) => `hangul="${v}" latin="${v}" hanja="${v}" japanese="${v}" other="${v}" symbol="${v}" user="${v}"`;
  const charPr = `<hh:charPr id="0" height="${fontSize}" textColor="#000000" shadeColor="#FFFFFFFF" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2"><hh:fontRef ${all(1)}/><hh:ratio ${all(100)}/><hh:spacing ${all(0)}/><hh:relSz ${all(100)}/><hh:offset ${all(0)}/><hh:underline type="NONE" shape="SOLID" color="#000000"/><hh:strikeout shape="NONE" color="#000000"/><hh:outline type="NONE"/><hh:shadow type="NONE" color="#B2B2B2" offsetX="10" offsetY="10"/></hh:charPr>`;
  const margin = `<hh:margin><hc:intent value="0" unit="HWPUNIT"/><hc:left value="0" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="0" unit="HWPUNIT"/><hc:next value="0" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="PERCENT" value="160" unit="HWPUNIT"/>`;
  const paraPr = `<hh:paraPr id="0" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0"><hh:align horizontal="JUSTIFY" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/><hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">${margin}</hp:case><hp:default>${margin}</hp:default></hp:switch><hh:border borderFillIDRef="2" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>`;
  const heads = Array.from({ length: 10 }, (_, i) => `<hh:paraHead start="1" level="${i + 1}" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="4294967295" checkable="0">^${i + 1}.</hh:paraHead>`).join('');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><hh:head ${NS} version="1.2" secCnt="1"><hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/><hh:refList>` +
    fontfaces() +
    `<hh:borderFills itemCnt="2">${b(1, false)}${b(2, true)}</hh:borderFills>` +
    `<hh:charProperties itemCnt="1">${charPr}</hh:charProperties>` +
    `<hh:tabProperties itemCnt="1"><hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/></hh:tabProperties>` +
    `<hh:numberings itemCnt="1"><hh:numbering id="1" start="0">${heads}</hh:numbering></hh:numberings>` +
    `<hh:paraProperties itemCnt="1">${paraPr}</hh:paraProperties>` +
    `<hh:styles itemCnt="1"><hh:style id="0" type="PARA" name="바탕글" engName="Normal" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="0" langID="1042" lockForm="0"/></hh:styles>` +
    `</hh:refList><hh:compatibleDocument targetProgram="HWP201X"><hh:layoutCompatibility/></hh:compatibleDocument><hh:docOption><hh:linkinfo path="" pageInherit="0" footnoteInherit="0"/></hh:docOption><hh:trackchageConfig flags="56"/></hh:head>`
  );
}

const SEC_PR =
  '<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0"><hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/><hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/><hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/><hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/><hp:pagePr landscape="WIDELY" width="59528" height="84186" gutterType="LEFT_ONLY"><hp:margin header="4252" footer="4252" gutter="0" left="8504" right="8504" top="5668" bottom="4252"/></hp:pagePr><hp:footNotePr><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="-1" type="SOLID" width="0.12 mm" color="#000000"/><hp:noteSpacing betweenNotes="283" belowLine="567" aboveLine="850"/><hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="EACH_COLUMN" beneathText="0"/></hp:footNotePr><hp:endNotePr><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="14692344" type="SOLID" width="0.12 mm" color="#000000"/><hp:noteSpacing betweenNotes="0" belowLine="567" aboveLine="850"/><hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="END_OF_DOCUMENT" beneathText="0"/></hp:endNotePr><hp:pageBorderFill type="BOTH" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill><hp:pageBorderFill type="EVEN" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill><hp:pageBorderFill type="ODD" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill></hp:secPr><hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>';

function sectionXml(paras) {
  const list = paras.length ? paras : [{ text: '', pageBreak: false }];
  const body = list
    .map((p, i) => {
      const text = cleanText(p.text);
      const head = i === 0 ? `<hp:run charPrIDRef="0">${SEC_PR}</hp:run>` : '';
      const run = text ? `<hp:run charPrIDRef="0"><hp:t>${escapeXml(text)}</hp:t></hp:run>` : '<hp:run charPrIDRef="0"/>';
      return `<hp:p id="${i}" paraPrIDRef="0" styleIDRef="0" pageBreak="${p.pageBreak && i > 0 ? 1 : 0}" columnBreak="0" merged="0">${head}${run}</hp:p>`;
    })
    .join('');
  return `${XML}<hs:sec ${NS}>${body}</hs:sec>`;
}

function contentHpf(title) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><opf:package ${NS} version="" unique-identifier="" id=""><opf:metadata><opf:title>${escapeXml(title)}</opf:title><opf:language>ko</opf:language></opf:metadata><opf:manifest><opf:item id="header" href="Contents/header.xml" media-type="application/xml"/><opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/><opf:item id="settings" href="settings.xml" media-type="application/xml"/></opf:manifest><opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>`;
}

// 문단 목록 -> HWPX 바이트. mimetype 이 맨 앞이고 압축하지 않는다.
export async function buildHwpx(paragraphs, { title = '변환 문서', fontSize = 1000 } = {}) {
  const z = new JSZip();
  z.file('mimetype', 'application/hwp+zip', { compression: 'STORE' });
  z.file('version.xml', `${XML}<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="0" buildNumber="1" os="1" xmlVersion="1.5" application="Hancom Office Hangul" appVersion="11, 0, 0, 3524 WIN32LEWindows_8"/>`);
  z.file('META-INF/container.xml', `${XML}<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf"><ocf:rootfiles><ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/><ocf:rootfile full-path="Preview/PrvText.txt" media-type="text/plain"/></ocf:rootfiles></ocf:container>`);
  z.file('META-INF/manifest.xml', `${XML}<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>`);
  z.file('Contents/content.hpf', contentHpf(title));
  z.file('Contents/header.xml', headerXml(fontSize));
  z.file('Contents/section0.xml', sectionXml(paragraphs));
  z.file('settings.xml', `${XML}<ha:HWPApplicationSetting xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"><ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/></ha:HWPApplicationSetting>`);
  z.file('Preview/PrvText.txt', paragraphs.map((p) => cleanText(p.text)).join('\r\n').slice(0, 1000));
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 }, mimeType: 'application/hwp+zip' });
}

// 문단 목록에서 공백을 뺀 글자 열(시험용)
export function charsOf(paragraphs) {
  return paragraphs.map((p) => cleanText(p.text)).join('').replace(/\s/g, '');
}

// section0.xml 에서 문단별 글자를 뽑는다(시험, 점검용)
export function sectionText(xml) {
  const paras = xml.match(/<hp:p [\s\S]*?<\/hp:p>/g) || [];
  return paras.map((p) =>
    [...p.matchAll(/<hp:t>([\s\S]*?)<\/hp:t>/g)].map((m) => m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')).join(''),
  );
}

export function convertedName(name) {
  return String(name || 'document.pdf').replace(/\.pdf$/i, '') + '_converted.hwpx';
}
export async function convertPdfToHwpx(pdf, name, onProgress, extra = null) {
  const paras = await extractParagraphs(pdf, onProgress, extra);
  const bytes = await buildHwpx(paras, { title: String(name || '').replace(/\.pdf$/i, '') || '변환 문서' });
  return { bytes, name: convertedName(name), paragraphs: paras };
}
