// 41단계: 마크다운 -> 워드(.docx), 한글(.hwpx). 제목, 문단, 굵게/기울임, 목록, 표를 옮긴다. DOM 에 의존하지 않는다.
// 마크다운은 md/mdsafe.js 허용 목록을 거친 HTML 트리로 읽으므로 스크립트나 위험한 주소는 들어오지 않는다(링크는 글자만 남긴다).
import JSZip from 'jszip';
import { renderMarkdown } from '../md/mdsafe.js';
import { bodyNodes, htmlToTree } from '../export/core.js';
import { buildHwpx } from '../pdf/pdf2hwpx.js';

// eslint 없이도 읽히게: XML 1.0 에 쓸 수 없는 제어 문자는 버린다
const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'table', 'blockquote', 'pre', 'hr', 'div', 'section', 'dl']);

// 블록: { type:'p', level(제목 1~3, 본문 0), indent, runs:[{text,b,i}] } | { type:'table', rows:[[runs]] , head }
export function mdBlocks(md) {
  const r = renderMarkdown(String(md));
  if (r.tooLarge) throw new Error('too large');
  const out = [];
  const inline = (nodes, st, acc) => {
    for (const n of nodes) {
      if (typeof n === 'string') { const x = st.pre ? n : n.replace(/\s+/g, ' '); if (x) acc.push({ text: x, b: !!st.b, i: !!st.i }); continue; }
      if (!n || !n.tag) continue;
      if (n.tag === 'br') { acc.push({ text: '\n', b: false, i: false }); continue; }
      if (n.tag === 'img') { const alt = n.attrs && n.attrs.alt; if (alt) acc.push({ text: '[' + alt + ']', b: false, i: false }); continue; }
      inline(n.children || [], { ...st, b: st.b || n.tag === 'strong' || n.tag === 'b' || n.tag === 'th', i: st.i || n.tag === 'em' || n.tag === 'i' }, acc);
    }
    return acc;
  };
  const trim = (runs) => {
    const a = runs.map((x) => ({ ...x }));
    while (a.length && !a[0].text.trim()) a.shift();
    while (a.length && !a[a.length - 1].text.trim()) a.pop();
    if (a.length) { a[0].text = a[0].text.replace(/^\s+/, ''); a[a.length - 1].text = a[a.length - 1].text.replace(/\s+$/, ''); }
    return a;
  };
  const para = (runs, level, indent) => { const x = trim(runs); if (x.length) out.push({ type: 'p', level, indent, runs: x }); };
  const find = (n, tag, acc = []) => { for (const c of n.children || []) { if (c && c.tag === tag) acc.push(c); else if (c && c.tag && c.tag !== 'table') find(c, tag, acc); } return acc; };
  const walk = (nodes, indent) => {
    let buf = [];
    const flush = () => { if (buf.length) { para(inline(buf, {}, []), 0, indent); buf = []; } };
    for (const n of nodes) {
      if (typeof n === 'string' || !n || !BLOCK.has(n.tag)) { if (n) buf.push(n); continue; }
      flush();
      if (/^h[1-6]$/.test(n.tag)) para(inline(n.children, {}, []), Math.min(3, Number(n.tag[1])), 0);
      else if (n.tag === 'p') para(inline(n.children, {}, []), 0, indent);
      else if (n.tag === 'pre') for (const line of inline(n.children, { pre: true }, []).map((x) => x.text).join('').replace(/\n$/, '').split('\n')) out.push({ type: 'p', level: 0, indent: indent + 1, runs: [{ text: line || ' ', b: false, i: false }] });
      else if (n.tag === 'hr') continue;
      else if (n.tag === 'ul' || n.tag === 'ol') {
        let k = Number(n.attrs && n.attrs.start) || 1;
        for (const li of (n.children || []).filter((c) => c && c.tag === 'li')) {
          const from = out.length;
          walk(li.children || [], indent + 1);
          const mark = n.tag === 'ol' ? k++ + '. ' : '• ';
          if (out[from] && out[from].type === 'p') out[from].runs.unshift({ text: mark, b: false, i: false });
        }
      } else if (n.tag === 'table') {
        const rows = find(n, 'tr').map((tr) => (tr.children || []).filter((c) => c && (c.tag === 'td' || c.tag === 'th')).map((c) => trim(inline([c], {}, []))));
        const cols = Math.max(0, ...rows.map((x) => x.length));
        if (cols) out.push({ type: 'table', rows: rows.map((x) => Array.from({ length: cols }, (_, i) => x[i] || [])) });
      } else walk(n.children || [], n.tag === 'blockquote' ? indent + 1 : indent);
    }
    flush();
  };
  walk(bodyNodes(htmlToTree(r.html)), 0);
  return out;
}

// ---------- 워드 ----------
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const wRuns = (runs) => runs.map((r) => {
  const pr = (r.b ? '<w:b/>' : '') + (r.i ? '<w:i/>' : '');
  const body = r.text.split('\n').map((s) => (s ? '<w:t xml:space="preserve">' + esc(s) + '</w:t>' : '')).join('<w:br/>');
  return '<w:r>' + (pr ? '<w:rPr>' + pr + '</w:rPr>' : '') + body + '</w:r>';
}).join('');
const wPara = (b) => {
  const pr = (b.level ? '<w:pStyle w:val="Heading' + b.level + '"/>' : '') + (b.indent ? '<w:ind w:left="' + b.indent * 400 + '"/>' : '');
  return '<w:p>' + (pr ? '<w:pPr>' + pr + '</w:pPr>' : '') + wRuns(b.runs) + '</w:p>';
};
const BODY_W = 9026;
function wTable(b) {
  const n = b.rows[0].length;
  const w = Math.floor(BODY_W / n);
  const side = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => '<w:' + s + ' w:val="single" w:sz="4" w:space="0" w:color="808080"/>').join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="' + w * n + '" w:type="dxa"/><w:tblBorders>' + side + '</w:tblBorders></w:tblPr><w:tblGrid>' + ('<w:gridCol w:w="' + w + '"/>').repeat(n) + '</w:tblGrid>' +
    b.rows.map((r) => '<w:tr>' + r.map((c) => '<w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr>' + wRuns(c) + '</w:p></w:tc>').join('') + '</w:tr>').join('') + '</w:tbl><w:p/>';
}
export async function mdToDocx(md) {
  const body = mdBlocks(md).map((b) => (b.type === 'table' ? wTable(b) : wPara(b))).join('') || '<w:p/>';
  const hs = (n, sz, before) => '<w:style w:type="paragraph" w:styleId="Heading' + n + '"><w:name w:val="heading ' + n + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="' + before + '" w:after="120"/><w:outlineLvl w:val="' + (n - 1) + '"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + sz + '"/></w:rPr></w:style>';
  const z = new JSZip();
  z.file('[Content_Types].xml', HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  z.file('_rels/.rels', HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/_rels/document.xml.rels', HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  z.file('word/styles.xml', HEAD + '<w:styles ' + W + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="맑은 고딕" w:hAnsi="맑은 고딕" w:eastAsia="맑은 고딕"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' + hs(1, 36, 0) + hs(2, 28, 280) + hs(3, 24, 200) + '</w:styles>');
  z.file('word/document.xml', HEAD + '<w:document ' + W + '><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>');
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: DOCX_MIME });
}

// ---------- 한글 ----------
// 글자 모양: 0 본문, 1 굵게, 2 기울임, 3 굵은 기울임, 4~6 제목 1~3. 문단 모양: 0 본문, 1~4 들여쓰기 단계, 5 제목.
const H_SIZES = { 4: 1800, 5: 1400, 6: 1200 };
const TBL_W = 42000;
export async function mdToHwpx(md, { title = '' } = {}) {
  const blocks = mdBlocks(md);
  const base = await buildHwpx([{ text: '' }], { title: title || '문서', fontSize: 1100 });
  const z = await JSZip.loadAsync(base);
  let head = await z.file('Contents/header.xml').async('string');
  const swap = (re, fn) => { if (!re.test(head)) throw new Error('hwpx header'); head = head.replace(re, fn); };
  swap(/<hh:charProperties itemCnt="1">([\s\S]*?)<\/hh:charProperties>/, (_, c) => {
    const mk = (id, b, i, size) => {
      let x = c.replace('id="0"', 'id="' + id + '"');
      if (size) x = x.replace(/height="\d+"/, 'height="' + size + '"');
      return x.replace('<hh:underline', (b ? '<hh:bold/>' : '') + (i ? '<hh:italic/>' : '') + '<hh:underline');
    };
    return '<hh:charProperties itemCnt="7">' + c + mk(1, 1, 0) + mk(2, 0, 1) + mk(3, 1, 1) + [4, 5, 6].map((id) => mk(id, 1, 0, H_SIZES[id])).join('') + '</hh:charProperties>';
  });
  swap(/<hh:paraProperties itemCnt="1">([\s\S]*?)<\/hh:paraProperties>/, (_, c) => '<hh:paraProperties itemCnt="6">' + c +
    [1, 2, 3, 4].map((n) => c.replace('id="0"', 'id="' + n + '"').replace(/<hc:left value="0"/g, '<hc:left value="' + n * 1500 + '"')).join('') +
    c.replace('id="0"', 'id="5"').replace('keepWithNext="0"', 'keepWithNext="1"').replace(/<hc:prev value="0"/g, '<hc:prev value="1000"').replace(/<hc:next value="0"/g, '<hc:next value="500"') + '</hh:paraProperties>');
  swap(/<hh:borderFills itemCnt="2">([\s\S]*?)<\/hh:borderFills>/, (_, c) => {
    const line = (n) => '<hh:' + n + 'Border type="SOLID" width="0.12 mm" color="#000000"/>';
    return '<hh:borderFills itemCnt="3">' + c + '<hh:borderFill id="3" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>' + ['left', 'right', 'top', 'bottom'].map(line).join('') + '<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/></hh:borderFill></hh:borderFills>';
  });
  z.file('Contents/header.xml', head);

  let pid = 1;
  const run = (r, lv) => '<hp:run charPrIDRef="' + (lv ? lv + 3 : (r.b ? 1 : 0) + (r.i ? 2 : 0)) + '"><hp:t>' + esc(r.text) + '</hp:t></hp:run>';
  // 줄바꿈이 든 문단은 여러 문단으로 나눈다
  const lines = (runs) => {
    const out = [[]];
    for (const r of runs) r.text.split('\n').forEach((s, i) => { if (i) out.push([]); if (s) out[out.length - 1].push({ ...r, text: s }); });
    return out;
  };
  const p = (inner, pr = 0) => '<hp:p id="' + pid++ + '" paraPrIDRef="' + pr + '" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">' + inner + '</hp:p>';
  const EMPTY = '<hp:run charPrIDRef="0"/>';
  const paras = (b) => lines(b.runs).map((l) => p(l.map((r) => run(r, b.level)).join('') || EMPTY, b.level ? 5 : Math.min(4, b.indent || 0))).join('');
  const table = (b) => {
    const n = b.rows[0].length;
    const w = Math.floor(TBL_W / n);
    const H = 1900;
    const cell = (c, ri, ci) => '<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="3"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">' + paras({ runs: c, level: 0 }) +
      '</hp:subList><hp:cellAddr colAddr="' + ci + '" rowAddr="' + ri + '"/><hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="' + w + '" height="' + H + '"/><hp:cellMargin left="510" right="510" top="141" bottom="141"/></hp:tc>';
    const id = 1000 + pid;
    return p('<hp:run charPrIDRef="0"><hp:tbl id="' + id + '" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="0" rowCnt="' + b.rows.length + '" colCnt="' + n + '" cellSpacing="0" borderFillIDRef="3" noAdjust="0"><hp:sz width="' + w * n + '" widthRelTo="ABSOLUTE" height="' + H * b.rows.length + '" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="283" right="283" top="283" bottom="283"/><hp:inMargin left="510" right="510" top="141" bottom="141"/>' +
      b.rows.map((r, ri) => '<hp:tr>' + r.map((c, ci) => cell(c, ri, ci)).join('') + '</hp:tr>').join('') + '</hp:tbl><hp:t></hp:t></hp:run>');
  };
  let sec = await z.file('Contents/section0.xml').async('string');
  // 구역 설정이 든 첫 문단에 첫 블록(보통 제목)을 넣어 맨 위에 빈 줄이 생기지 않게 한다
  const rest = blocks.slice();
  let first = '';
  let firstPr = 0;
  if (rest[0] && rest[0].type === 'p' && !rest[0].runs.some((r) => r.text.includes('\n'))) {
    const b = rest.shift();
    first = b.runs.map((r) => run(r, b.level)).join('');
    firstPr = b.level ? 5 : Math.min(4, b.indent || 0);
  }
  const tail = '<hp:run charPrIDRef="0"/></hp:p></hs:sec>';
  if (!sec.endsWith(tail)) throw new Error('hwpx section');
  sec = sec.slice(0, -tail.length).replace('paraPrIDRef="0"', 'paraPrIDRef="' + firstPr + '"') + (first || EMPTY) + '</hp:p>' + rest.map((b) => (b.type === 'table' ? table(b) : paras(b))).join('') + '</hs:sec>';
  z.file('Contents/section0.xml', sec);
  z.file('Preview/PrvText.txt', blocks.map((b) => (b.type === 'table' ? b.rows.map((r) => r.map((c) => c.map((x) => x.text).join('')).join(' ')).join('\r\n') : b.runs.map((r) => r.text).join(''))).join('\r\n').slice(0, 1000));
  z.file('mimetype', 'application/hwp+zip', { compression: 'STORE' });
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 }, mimeType: 'application/hwp+zip' });
}
export const MD_TARGETS = {
  hwpx: { mime: 'application/hwp+zip', build: mdToHwpx },
  docx: { mime: DOCX_MIME, build: mdToDocx },
  md: { mime: 'text/markdown;charset=utf-8', build: async (md) => new TextEncoder().encode(String(md).trim() + '\n') },
};
