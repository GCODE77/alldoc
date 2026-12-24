// 68단계: ExcelJS 가 망가뜨리는 링크(DOM 없음). 링크 걸린 칸이 숫자, 수식, 참/거짓, 부분 서식 글이면 ExcelJS 는 칸을 링크 글로 바꿔 버리고,
// 여러 칸에 걸친 링크와 시트 안으로 가는 링크는 버린다. 그런 링크는 읽기 전에 떼어 칸의 custom.xl.link 에 싣고, 저장할 때 XML 에 다시 적는다.
// 보통 글에 걸린 웹 링크는 그대로 두어 화면에서 누를 수 있게 한다.
import JSZip from 'jszip';
import { decodeEntities, escapeAttr } from '../../mindmap/xmlmini.js';
import { sheetPaths } from '../chart/chartxml.js';

const MAX = 5000; // 링크 하나가 덮는 칸 수의 한도
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const attr = (s, k) => { const m = new RegExp('\\s' + k + '="([^"]*)"').exec(s); return m ? decodeEntities(m[1]) : undefined; };
const relPath = (p) => p.replace(/([^/]+)$/, '_rels/$1.rels');
const colNo = (s) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const name = (r, c) => { let s = ''; for (let n = c + 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s + (r + 1); };
const LINK = /<hyperlink\b[^>]*?(?:\/>|>\s*<\/hyperlink>)/g;

// -> { bytes, links: Map(시트 이름 -> [{ r, c, link }]), cut: 너무 넓어 앞부분만 읽은 링크가 있는지 }
export async function splitLinks(bytes, isWeb) {
  const zip = await JSZip.loadAsync(bytes);
  const links = new Map(); let rich = null; let cut = false;
  for (const [sheet, path] of await sheetPaths(zip)) {
    const f = path && zip.file(path);
    const xml = f ? await f.async('string') : '';
    if (!/<hyperlink\b/.test(xml)) continue;
    if (!rich) { const s = zip.file('xl/sharedStrings.xml'); rich = s ? [...(await s.async('string')).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => /<r\b/.test(m[1] || '')) : []; }
    const rf = zip.file(relPath(path)); const rels = new Map([...(rf ? await rf.async('string') : '').matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')]));
    const all = [...xml.matchAll(LINK)].map((m) => m[0]);
    const single = new Set(all.map((x) => attr(x, 'ref')).filter((x) => x && !x.includes(':')));
    // 링크 걸린 칸이 보통 글인지
    const text = new Set();
    for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = attr(m[1], 'r');
      if (!single.has(at)) continue;
      const t = attr(m[1], 't'); const body = m[2] || '';
      if (!/<f\b/.test(body) && ((t === 's' && !rich[Number((/<v>(\d+)<\/v>/.exec(body) || [])[1])]) || (t === 'inlineStr' && !/<r\b/.test(body)))) text.add(at);
    }
    const list = [];
    const kept = xml.replace(LINK, (x) => {
      const ref = attr(x, 'ref'); const target = rels.get(attr(x, 'r:id')); const location = attr(x, 'location');
      const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(ref || '');
      if (!m || (!target && !location)) return '';
      if (text.has(ref) && target && isWeb(target) && !location) { const tip = attr(x, 'tooltip'); if (tip) list.push({ r: m[2] - 1, c: colNo(m[1]), tip: [target, tip] }); return x; }
      const link = { ...(target ? { t: target } : {}), ...(location ? { l: location } : {}), ...(attr(x, 'tooltip') ? { tip: attr(x, 'tooltip') } : {}) };
      const [c0, r0] = [colNo(m[1]), m[2] - 1]; const [c1, r1] = m[3] ? [colNo(m[3]), m[4] - 1] : [c0, r0];
      let n = 0;
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { if (n++ >= MAX) { cut = true; return ''; } list.push({ r, c, link }); }
      return '';
    });
    if (!list.length) continue;
    links.set(sheet, list);
    zip.file(path, kept.replace(/<hyperlinks\b[^>]*>\s*<\/hyperlinks>/, ''));
  }
  return { bytes: links.size ? await zip.generateAsync({ type: 'uint8array' }) : bytes, links, cut };
}

export function applyLinks(snap, links) {
  for (const sh of Object.values(snap.sheets)) for (const { r, c, link, tip } of (links && links.get(sh.name)) || []) {
    const row = (sh.cellData[r] ||= {}); const x = (row[c] ||= {});
    x.custom = { ...(x.custom || {}), xl: { ...((x.custom || {}).xl || {}), ...(tip ? { tip } : { link }) } };
    sh.rowCount = Math.max(sh.rowCount || 0, r + 1); sh.columnCount = Math.max(sh.columnCount || 0, c + 1);
  }
}

const AFTER = /<(?:printOptions|pageMargins|pageSetup|headerFooter|rowBreaks|colBreaks|customProperties|cellWatches|ignoredErrors|smartTags|drawing|legacyDrawing|legacyDrawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)\b|<\/worksheet>/;
export async function writeLinks(bytes, snap, titleOf) {
  const todo = [];
  for (const [sid, sh] of Object.entries(snap.sheets)) {
    const list = [];
    for (const [r, row] of Object.entries(sh.cellData || {})) for (const [c, x] of Object.entries(row || {})) { const link = x && x.custom && x.custom.xl && x.custom.xl.link; if (link) list.push([name(Number(r), Number(c)), link]); }
    if (list.length) todo.push([sid, list]);
  }
  if (!todo.length) return bytes;
  const zip = await JSZip.loadAsync(bytes);
  const paths = await sheetPaths(zip);
  for (const [sid, list] of todo) {
    const path = paths.get(titleOf(sid)); const f = zip.file(path || '');
    if (!f) continue;
    const xml = await f.async('string');
    const has = new Set([...xml.matchAll(LINK)].map((m) => attr(m[0], 'ref'))); // 앱에서 새로 건 링크가 먼저다
    const ids = new Map(); let out = '';
    for (const [at, { t, l, tip }] of list) {
      if (has.has(at)) continue;
      if (t && !ids.has(t)) ids.set(t, 'rIdLink' + (ids.size + 1));
      out += '<hyperlink ref="' + at + '"' + (t ? ' r:id="' + ids.get(t) + '"' : '') + (l ? ' location="' + escapeAttr(l) + '"' : '') + (tip ? ' tooltip="' + escapeAttr(tip) + '"' : '') + '/>';
    }
    if (!out) continue;
    const from = Math.max(xml.search(/<\/sheetData>|<sheetData\s*\/>/), xml.lastIndexOf('</conditionalFormatting>'));
    zip.file(path, /<\/hyperlinks>/.test(xml) ? xml.replace('</hyperlinks>', () => out + '</hyperlinks>') : xml.slice(0, from) + xml.slice(from).replace(AFTER, (m) => '<hyperlinks>' + out + '</hyperlinks>' + m));
    if (!ids.size) continue;
    const rp = relPath(path); const rf = zip.file(rp);
    const rels = rf ? await rf.async('string') : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    const add = [...ids].map(([t, id]) => '<Relationship Id="' + id + '" Type="' + REL + '/hyperlink" Target="' + escapeAttr(t) + '" TargetMode="External"/>').join('');
    zip.file(rp, /<\/Relationships>/.test(rels) ? rels.replace('</Relationships>', () => add + '</Relationships>') : rels.replace(/<Relationships\b([^>]*?)\/>/, (m, a) => '<Relationships' + a + '>' + add + '</Relationships>'));
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
