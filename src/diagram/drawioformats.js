// 34A단계: drawio 변형 형식(.drawio.svg, .drawio.png)과 비지오(.vsdx) 가져오기. DOM 에 의존하지 않는다(노드 시험 가능).
// .drawio.svg: 루트 <svg> 의 content 속성에 mxfile XML 이 들어 있다(속성 값이라 엔티티로 감싸져 있음).
// .drawio.png: PNG 의 tEXt(또는 zTXt, iTXt) 조각, 키워드 mxfile(옛 판은 mxGraphModel) 값에 퍼센트 부호화한 XML 이 들어 있다.
// .vsdx: zip 안 visio/pages/pageN.xml 의 Shape(PinX, PinY, Width, Height, Text)와 Connect 를 drawio 셀로 옮긴다(모양은 사각형·타원·마름모만).
import pako from 'pako';
import JSZip from 'jszip';
import { t } from '../common/i18n.js';
import { decodeEntities, escapeAttr, parseXml, elChildren, getAttr, textOf } from '../mindmap/xmlmini.js';
import { decompressDiagram, MAX_INFLATED_BYTES } from './drawiomodel.js';

function userError(msg, user) {
  return Object.assign(new Error(msg), { userMessage: user });
}
const enc = new TextEncoder();
const latin1 = (u) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return s;
};

// 속성·조각에서 꺼낸 글이 XML 이 아니면(퍼센트 부호화, 압축 base64) 풀어 본다
function normalizeXml(s) {
  let x = String(s || '').trim();
  if (x.startsWith('%3C') || x.startsWith('%3c')) {
    try { x = decodeURIComponent(x); } catch { /* 그대로 */ }
  }
  if (!x.startsWith('<') && /^[A-Za-z0-9+/=\s]+$/.test(x)) {
    try { x = decompressDiagram(x); } catch { /* 아래에서 거절 */ }
  }
  if (!/^<(mxfile|mxGraphModel)\b/.test(x)) throw userError('no mxfile', t('이 파일에서 drawio 도형 정보를 찾지 못했습니다.'));
  return x;
}

// ---------- SVG ----------
export function extractFromSvg(bytes) {
  const text = new TextDecoder('utf-8').decode(bytes);
  const m = /<svg\b[^>]*?\scontent\s*=\s*("([^"]*)"|'([^']*)')/.exec(text);
  if (!m) throw userError('no content attr', t('이 SVG 파일에는 drawio 도형 정보가 들어 있지 않아 열 수 없습니다.'));
  const raw = m[2] != null ? m[2] : m[3];
  return normalizeXml(decodeEntities(raw));
}

// 그린 SVG 문자열의 루트에 content 속성을 넣는다(이미 있으면 바꾼다)
export function embedInSvg(svgText, xml) {
  const attr = ' content="' + escapeAttr(xml) + '"';
  const s = String(svgText).replace(/(<svg\b[^>]*?)\scontent\s*=\s*("[^"]*"|'[^']*')/, '$1');
  const i = s.indexOf('<svg');
  if (i < 0) throw new Error('svg root missing');
  return s.slice(0, i + 4) + attr + s.slice(i + 4);
}

// ---------- PNG ----------
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CRC_TABLE = (() => {
  const tb = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tb[n] = c >>> 0;
  }
  return tb;
})();
function crc32(u) {
  let c = 0xffffffff;
  for (let i = 0; i < u.length; i++) c = CRC_TABLE[(c ^ u[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function pngChunks(bytes) {
  for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIG[i]) throw userError('not png', t('PNG 그림 파일이 아닙니다.'));
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  let p = 8;
  while (p + 12 <= bytes.length) {
    const len = dv.getUint32(p);
    const type = latin1(bytes.subarray(p + 4, p + 8));
    if (p + 12 + len > bytes.length) throw userError('png truncated', t('PNG 그림 파일이 손상되었습니다.'));
    out.push({ type, start: p, data: bytes.subarray(p + 8, p + 8 + len) });
    p += 12 + len;
    if (type === 'IEND') break;
  }
  return out;
}
function inflateLimited(u8) {
  const out = pako.inflate(u8);
  if (out.length > MAX_INFLATED_BYTES) throw userError('too large', t('압축을 풀면 너무 커지는 파일이라 열 수 없습니다.'));
  return out;
}
export function extractFromPng(bytes) {
  for (const c of pngChunks(bytes)) {
    if (c.type !== 'tEXt' && c.type !== 'zTXt' && c.type !== 'iTXt') continue;
    const z = c.data.indexOf(0);
    if (z < 0) continue;
    const key = latin1(c.data.subarray(0, z));
    if (key !== 'mxfile' && key !== 'mxGraphModel') continue;
    let val;
    if (c.type === 'tEXt') val = latin1(c.data.subarray(z + 1));
    else if (c.type === 'zTXt') val = latin1(inflateLimited(c.data.subarray(z + 2)));
    else {
      const comp = c.data[z + 1];
      let q = z + 3;
      q = c.data.indexOf(0, q) + 1; // 언어 태그
      q = c.data.indexOf(0, q) + 1; // 번역 키워드
      const body = c.data.subarray(q);
      val = new TextDecoder('utf-8').decode(comp ? inflateLimited(body) : body);
    }
    return normalizeXml(val);
  }
  throw userError('no mxfile chunk', t('이 PNG 그림에는 drawio 도형 정보가 들어 있지 않아 열 수 없습니다.'));
}

// PNG 의 옛 mxfile 조각을 빼고 IEND 앞에 새 tEXt(mxfile, 퍼센트 부호화 XML) 조각을 넣는다
export function embedInPng(pngBytes, xml) {
  const chunks = pngChunks(pngBytes);
  const payload = enc.encode('mxfile\0' + encodeURIComponent(xml)); // 퍼센트 부호화라 모두 ASCII
  const chunk = new Uint8Array(12 + payload.length);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, payload.length);
  chunk.set(enc.encode('tEXt'), 4);
  chunk.set(payload, 8);
  dv.setUint32(8 + payload.length, crc32(chunk.subarray(4, 8 + payload.length)));
  const parts = [pngBytes.subarray(0, 8)];
  for (const c of chunks) {
    const whole = pngBytes.subarray(c.start, c.start + 12 + c.data.length);
    if (c.type === 'IEND') parts.push(chunk);
    if (c.type === 'tEXt' || c.type === 'zTXt' || c.type === 'iTXt') {
      const z = c.data.indexOf(0);
      const key = z > 0 ? latin1(c.data.subarray(0, z)) : '';
      if (key === 'mxfile' || key === 'mxGraphModel') continue;
    }
    parts.push(whole);
  }
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------- VSDX ----------
const PX = 96; // 1인치 = 96px
const MAX_VSDX_SHAPES = 5000;

function cellMap(shapeEl) {
  const m = {};
  for (const c of elChildren(shapeEl, 'Cell')) {
    const n = getAttr(c, 'N');
    const v = Number(getAttr(c, 'V'));
    if (n && Number.isFinite(v)) m[n] = v;
  }
  return m;
}
function shapeText(shapeEl) {
  const tx = elChildren(shapeEl, 'Text')[0];
  return tx ? textOf(tx).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim() : '';
}

function kindOf(name) {
  const n = String(name || '').toLowerCase();
  if (/ellipse|circle|oval|원|타원/.test(n)) return 'ellipse';
  if (/diamond|decision|마름모|판단/.test(n)) return 'rhombus';
  if (/dynamic connector|connector|line|arrow|연결선/.test(n)) return 'edge';
  return 'rect';
}

export async function vsdxToMxfile(bytes) {
  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw userError('vsdx zip', t('비지오(vsdx) 파일을 읽지 못했습니다. 파일이 손상되었을 수 있습니다.'));
  }
  const readXml = async (p) => {
    const f = zip.file(p);
    return f ? parseXml(await f.async('string')) : null;
  };
  // 마스터 이름(ID -> NameU): 모양 판단에만 쓴다
  const masters = {};
  const md = await readXml('visio/masters/masters.xml');
  if (md) for (const m of elChildren(md.root, 'Master')) masters[getAttr(m, 'ID')] = getAttr(m, 'NameU') || getAttr(m, 'Name') || '';
  const pageNames = [];
  const pageSizes = [];
  const pd = await readXml('visio/pages/pages.xml');
  if (pd) {
    for (const p of elChildren(pd.root, 'Page')) {
      pageNames.push(getAttr(p, 'NameU') || getAttr(p, 'Name') || '');
      const sheet = elChildren(p, 'PageSheet')[0];
      pageSizes.push(sheet ? cellMap(sheet).PageHeight : undefined);
    }
  }
  const pageFiles = Object.keys(zip.files).filter((n) => /^visio\/pages\/page\d+\.xml$/.test(n)).sort((a, b) => Number(/(\d+)\.xml$/.exec(a)[1]) - Number(/(\d+)\.xml$/.exec(b)[1]));
  if (!pageFiles.length) throw userError('no pages', t('비지오 파일에서 페이지를 찾지 못했습니다.'));
  let total = 0;
  const lost = { group: 0, image: 0 };
  const diagrams = [];
  for (let pi = 0; pi < pageFiles.length; pi++) {
    const doc = await readXml(pageFiles[pi]);
    const pageH = pageSizes[pi] || 11;
    const cells = [];
    const idMap = {};
    const connectorIds = new Set();
    const connects = {};
    const connEl = doc ? elChildren(doc.root, 'Connects')[0] : null;
    if (connEl) {
      for (const c of elChildren(connEl, 'Connect')) {
        const from = getAttr(c, 'FromSheet');
        const fc = getAttr(c, 'FromCell');
        const to = getAttr(c, 'ToSheet');
        connectorIds.add(from);
        const e = (connects[from] = connects[from] || {});
        if (fc === 'BeginX') e.src = to;
        else if (fc === 'EndX') e.dst = to;
      }
    }
    const visit = (shapesEl, ox, oy) => {
      for (const sh of elChildren(shapesEl, 'Shape')) {
        if (++total > MAX_VSDX_SHAPES) throw userError('too many', t('도형이 너무 많아 열 수 없습니다.'));
        const id = getAttr(sh, 'ID');
        const c = cellMap(sh);
        const name = getAttr(sh, 'NameU') || getAttr(sh, 'Name') || masters[getAttr(sh, 'Master')] || '';
        const text = shapeText(sh);
        const isEdge = connectorIds.has(id) || ('BeginX' in c && 'EndX' in c && kindOf(name) === 'edge');
        if (isEdge) {
          cells.push({ edge: true, id, text, c, ox, oy });
          continue;
        }
        const w = c.Width != null ? c.Width : 1;
        const h = c.Height != null ? c.Height : 0.75;
        const pinX = (c.PinX != null ? c.PinX : w / 2) + ox;
        const pinY = (c.PinY != null ? c.PinY : h / 2) + oy;
        const lpx = c.LocPinX != null ? c.LocPinX : w / 2;
        const lpy = c.LocPinY != null ? c.LocPinY : h / 2;
        const left = pinX - lpx;
        const bottom = pinY - lpy;
        const sub = elChildren(sh, 'Shapes')[0];
        if (getAttr(sh, 'Type') === 'Group' && sub) {
          lost.group++;
          if (text) cells.push({ id, text, kind: 'rect', x: left, y: bottom, w, h, group: true });
          visit(sub, left, bottom);
          continue;
        }
        if (getAttr(sh, 'Type') === 'Foreign') lost.image++;
        cells.push({ id, text, kind: kindOf(name), x: left, y: bottom, w, h });
      }
    };
    const shapesEl = doc ? elChildren(doc.root, 'Shapes')[0] : null;
    if (shapesEl) visit(shapesEl, 0, 0);
    // drawio 셀 XML
    let n = 2;
    const out = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>'];
    const px = (v) => Math.round(v * PX * 100) / 100;
    for (const s of cells) {
      if (s.edge) continue;
      const cid = 'v' + n++;
      idMap[s.id] = cid;
      const style = s.group ? 'text;html=0;whiteSpace=wrap;align=center;verticalAlign=top;' : s.kind === 'ellipse' ? 'ellipse;whiteSpace=wrap;html=0;' : s.kind === 'rhombus' ? 'rhombus;whiteSpace=wrap;html=0;' : 'rounded=0;whiteSpace=wrap;html=0;';
      out.push('<mxCell id="' + cid + '" value="' + escapeAttr(s.text) + '" style="' + style + '" vertex="1" parent="1"><mxGeometry x="' + px(s.x) + '" y="' + px(pageH - s.y - s.h) + '" width="' + px(s.w) + '" height="' + px(s.h) + '" as="geometry"/></mxCell>');
    }
    for (const s of cells) {
      if (!s.edge) continue;
      const cid = 'e' + n++;
      const cn = connects[s.id] || {};
      const src = cn.src && idMap[cn.src];
      const dst = cn.dst && idMap[cn.dst];
      let geo = '<mxGeometry relative="1" as="geometry">';
      if (!src && s.c.BeginX != null) geo += '<mxPoint x="' + px(s.c.BeginX + s.ox) + '" y="' + px(pageH - s.c.BeginY - s.oy) + '" as="sourcePoint"/>';
      if (!dst && s.c.EndX != null) geo += '<mxPoint x="' + px(s.c.EndX + s.ox) + '" y="' + px(pageH - s.c.EndY - s.oy) + '" as="targetPoint"/>';
      geo += '</mxGeometry>';
      out.push('<mxCell id="' + cid + '" value="' + escapeAttr(s.text) + '" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=0;endArrow=classic;" edge="1" parent="1"' + (src ? ' source="' + src + '"' : '') + (dst ? ' target="' + dst + '"' : '') + '>' + geo + '</mxCell>');
    }
    diagrams.push('<diagram id="vsdx-' + (pi + 1) + '" name="' + escapeAttr(pageNames[pi] || t('페이지 {n}', { n: pi + 1 })) + '"><mxGraphModel dx="800" dy="600" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="850" pageHeight="1100"><root>' + out.join('') + '</root></mxGraphModel></diagram>');
  }
  const xml = '<mxfile host="AllDoc">' + diagrams.join('') + '</mxfile>';
  return { xml, pages: pageFiles.length, shapes: total, lost };
}
