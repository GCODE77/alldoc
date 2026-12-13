// 34A단계: .whiteboard(이음오피스 화이트보드, zip 안 board.json + resources/*) -> 이 앱의 화이트보드(Excalidraw JSON).
// 형식 근거: ../_ref/ieumoffice/packages/whiteboard-engine (types.ts, rust/src/zip_io.rs, model.rs). 코드는 옮기지 않고 새로 작성했다.
// 옮기는 것: 쪽, 스티커 메모, 글상자, 도형(사각형·둥근 사각형·타원·마름모·삼각형·별, 그 밖은 사각형), 연결선(직선으로), 펜 선, 그림.
// 단순하게 옮기는 것: 표(글만 모은 상자), 스티커(이모지 자리 상자), 링크(제목과 주소 글상자), 서식 있는 글(글자만).
// 거꾸로(.whiteboard 로 저장)는 만들지 않는다. 저장은 .excalidraw 로 한다.
import JSZip from 'jszip';
import { t } from '../common/i18n.js';
import { makeShape, makeLine, makeText, bindText, newId } from './wbtools.js';
import { renameExt, addNotice, asConverted } from '../common/convertopen.js';

const MAX_OBJECTS = 20000;
const MAX_RES_BYTES = 25 * 1024 * 1024;
const HEX = /^#[0-9a-fA-F]{6}$/;
const col = (c, d) => (typeof c === 'string' && HEX.test(c) ? c : d);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

export function richToPlain(rt) {
  if (!rt || typeof rt !== 'object' || !Array.isArray(rt.paragraphs)) return typeof rt === 'string' ? rt : '';
  return rt.paragraphs.map((p) => (Array.isArray(p && p.runs) ? p.runs.map((r) => String((r && r.text) || '')).join('') : '')).join('\n');
}

const SHAPE_MAP = { rectangle: 'rect', rounded_rectangle: 'round', ellipse: 'ellipse', diamond: 'diamond', triangle: 'triangle', star: 'star' };
const STICKY_FILL = { yellow: '#ffec99', pink: '#fcc2d7', blue: '#a5d8ff', green: '#b2f2bb', orange: '#ffd8a8', purple: '#d0bfff' };

function bytesToB64(u) {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}

// .whiteboard 바이트 -> { json(Excalidraw 데이터), lost: {kind: n} }
export async function whiteboardToExcalidraw(bytes) {
  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw Object.assign(new Error('not zip'), { userMessage: t('화이트보드(.whiteboard) 파일을 읽지 못했습니다. 파일이 손상되었을 수 있습니다.') });
  }
  const bf = zip.file('board.json');
  if (!bf) throw Object.assign(new Error('no board.json'), { userMessage: t('화이트보드(.whiteboard) 파일에 board.json 이 없습니다.') });
  let doc;
  try {
    doc = JSON.parse((await bf.async('string')).replace(/^﻿/, ''));
  } catch {
    throw Object.assign(new Error('bad json'), { userMessage: t('화이트보드(.whiteboard) 파일의 내용(board.json)이 손상되었습니다.') });
  }
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.pages) || !doc.pages.length) throw Object.assign(new Error('no pages'), { userMessage: t('화이트보드(.whiteboard) 파일에 쪽이 없습니다.') });
  if (doc.schemaVersion !== 1) throw Object.assign(new Error('schema'), { userMessage: t('지원하지 않는 화이트보드 판(schemaVersion {v})입니다.', { v: String(doc.schemaVersion) }) });
  const objects = Array.isArray(doc.objects) ? doc.objects.filter((o) => o && typeof o === 'object' && typeof o.id === 'string') : [];
  if (objects.length > MAX_OBJECTS) throw Object.assign(new Error('too many'), { userMessage: t('요소가 너무 많아 열 수 없습니다(최대 {max}개).', { max: MAX_OBJECTS }) });
  const lost = {};
  const lose = (k) => { lost[k] = (lost[k] || 0) + 1; };
  // 그림 자원 -> files
  const files = {};
  const resources = doc.resources && typeof doc.resources === 'object' ? doc.resources : {};
  let resTotal = 0;
  for (const [rid, meta] of Object.entries(resources)) {
    if (!meta || typeof meta.path !== 'string' || !/^image\/(png|jpeg|gif|webp)$/.test(String(meta.mime))) continue;
    const f = zip.file(meta.path);
    if (!f) continue;
    const b = await f.async('uint8array');
    resTotal += b.length;
    if (resTotal > MAX_RES_BYTES) { lose('image'); continue; }
    files[rid] = { id: rid, mimeType: meta.mime, dataURL: 'data:' + meta.mime + ';base64,' + bytesToB64(b), created: Date.now() };
  }
  const byId = new Map(objects.map((o) => [o.id, o]));
  const centerOf = (end) => {
    if (end && typeof end.objectId === 'string' && byId.has(end.objectId)) {
      const o = byId.get(end.objectId);
      return { x: num(o.x) + num(o.width) * num(end.anchorX, 0.5), y: num(o.y) + num(o.height) * num(end.anchorY, 0.5) };
    }
    return { x: num(end && end.x), y: num(end && end.y) };
  };
  const pages = [...doc.pages].sort((a, b) => String(a.orderKey || '').localeCompare(String(b.orderKey || '')));
  const out = pages.map((pg) => ({ name: String(pg.title || ''), elements: [] }));
  const pageIdx = new Map(pages.map((p, i) => [p.id, i]));
  const sorted = [...objects].sort((a, b) => String(a.orderKey || '').localeCompare(String(b.orderKey || '')));
  for (const o of sorted) {
    const pi = pageIdx.get(o.pageId);
    if (pi == null) continue;
    const list = out[pi].elements;
    const p = o.props && typeof o.props === 'object' ? o.props : {};
    const x = num(o.x);
    const y = num(o.y);
    const w = Math.max(4, num(o.width, 100));
    const h = Math.max(4, num(o.height, 60));
    const angle = (num(o.rotation) * Math.PI) / 180;
    const push = (...els) => {
      for (const e of els) { if (angle && e.type !== 'text') e.angle = angle; list.push(e); }
    };
    const boxWithText = (fill, stroke, text, kind = 'rect') => {
      const r = makeShape(kind, x, y, w, h, { fill, stroke, width: 1 });
      if (text) push(...bindText(r, text, { fontSize: num(p.fontSize, 18) }));
      else push(r);
    };
    switch (o.kind) {
      case 'sticky':
        boxWithText(col(p.color, STICKY_FILL[p.color] || '#ffec99'), '#868e96', richToPlain(p.text));
        break;
      case 'text': {
        const s = richToPlain(p.text);
        if (s) push(makeText(x, y, s, { fontSize: num(p.fontSize, 20), stroke: col(p.color, '#1e1e1e'), align: p.align === 'center' || p.align === 'right' ? p.align : 'left' }));
        break;
      }
      case 'shape': {
        const kind = SHAPE_MAP[p.shape] || 'rect';
        if (!SHAPE_MAP[p.shape]) lose('shape');
        const r = makeShape(kind, x, y, w, h, { fill: col(p.fill, 'transparent'), stroke: col(p.stroke, '#1e1e1e'), width: Math.max(1, Math.min(8, num(p.strokeWidth, 2))), dash: p.lineStyle === 'dashed' ? 'dashed' : p.lineStyle === 'dotted' ? 'dotted' : 'solid' });
        const s = richToPlain(p.text);
        if (s && r.type !== 'line') push(...bindText(r, s, { fontSize: num(p.fontSize, 18) }));
        else {
          push(r);
          if (s) push(makeText(x + w / 4, y + h / 2 - 12, s, { fontSize: num(p.fontSize, 18) }));
        }
        break;
      }
      case 'connector': {
        const a = centerOf(p.start);
        const b = centerOf(p.end);
        const el = makeLine(a.x, a.y, b.x, b.y, { stroke: col(p.color, '#495057'), width: Math.max(1, Math.min(8, num(p.strokeWidth, 2))) }, p.endHead !== 'none');
        if (Array.isArray(p.waypoints) && p.waypoints.length) {
          el.points = [[0, 0], ...p.waypoints.map((q) => [num(q.x) - a.x, num(q.y) - a.y]), [b.x - a.x, b.y - a.y]];
        }
        if (p.startHead && p.startHead !== 'none') el.startArrowhead = 'arrow';
        if (p.routing && p.routing !== 'straight') lose('routing');
        push(el);
        const lbl = richToPlain(p.label);
        if (lbl) push(makeText((a.x + b.x) / 2, (a.y + b.y) / 2 - 10, lbl, { fontSize: 14 }));
        break;
      }
      case 'stroke': {
        const pts = Array.isArray(p.points) ? p.points.filter((q) => Array.isArray(q) && q.length >= 2).slice(0, 3000) : [];
        if (pts.length < 1) break;
        const x0 = num(pts[0][0]);
        const y0 = num(pts[0][1]);
        const el = makeLine(x + x0, y + y0, x + x0, y + y0, { stroke: col(p.color, '#1e1e1e'), width: Math.max(1, Math.min(16, num(p.width, 2))), opacity: p.tool === 'highlighter' ? 35 : Math.round(Math.max(0.05, Math.min(1, num(p.opacity, 1))) * 100) });
        el.type = 'freedraw';
        el.points = pts.map((q) => [num(q[0]) - x0, num(q[1]) - y0]);
        el.pressures = [];
        el.simulatePressure = true;
        el.endArrowhead = null;
        delete el.elbowed;
        const xs = el.points.map((q) => q[0]);
        const ys = el.points.map((q) => q[1]);
        el.width = Math.max(...xs) - Math.min(...xs);
        el.height = Math.max(...ys) - Math.min(...ys);
        push(el);
        break;
      }
      case 'image': {
        if (typeof p.resourceId === 'string' && files[p.resourceId]) {
          const el = makeShape('rect', x, y, w, h, { fill: 'transparent' });
          el.type = 'image';
          el.fileId = p.resourceId;
          el.status = 'saved';
          el.scale = [1, 1];
          push(el);
        } else { lose('image'); boxWithText('#f1f3f5', '#868e96', t('그림')); }
        break;
      }
      case 'table': {
        lose('table');
        const rows = Array.isArray(p.rowIds) ? p.rowIds : [];
        const cols = Array.isArray(p.colIds) ? p.colIds : [];
        const cells = p.cells && typeof p.cells === 'object' ? p.cells : {};
        const lines = rows.map((r) => cols.map((c) => richToPlain(cells[r + ':' + c] || cells[r + '_' + c] || cells[r + '/' + c])).join(' | '));
        boxWithText('#ffffff', '#495057', lines.join('\n'));
        break;
      }
      case 'sticker':
        lose('sticker');
        boxWithText('#fff9db', '#868e96', String(p.stickerId || '').slice(0, 40));
        break;
      case 'link':
        lose('link');
        boxWithText('#e7f5ff', '#1971c2', [String(p.title || ''), String(p.url || '')].filter(Boolean).join('\n'));
        break;
      default:
        lose('other');
    }
  }
  const json = { type: 'excalidraw', version: 2, source: 'alldoc', elements: out[0].elements, appState: { viewBackgroundColor: '#ffffff' }, files, alldocFirstPage: out[0].name || undefined };
  if (out.length > 1) json.alldocPages = out.slice(1).map((pg) => ({ name: pg.name, elements: pg.elements }));
  void newId;
  return { json, lost, pages: out.length };
}

const LOST_LABEL = { table: () => t('표(글만)'), sticker: () => t('스티커(이름만)'), link: () => t('링크(글상자로)'), shape: () => t('일부 도형 모양(사각형으로)'), routing: () => t('꺾인·곡선 연결선(직선으로)'), image: () => t('읽지 못한 그림'), other: () => t('알 수 없는 요소') };
export function lostText(lost) {
  return Object.entries(lost).map(([k, n]) => (LOST_LABEL[k] ? LOST_LABEL[k]() : k) + ' ' + n).join(', ');
}

export async function mountWhiteboardFile(container, ctx) {
  const r = await whiteboardToExcalidraw(ctx.bytes);
  const saveName = renameExt(ctx.name, 'excalidraw');
  const lt = lostText(r.lost);
  addNotice(container, t('화이트보드(.whiteboard) 파일을 이 앱의 화이트보드(Excalidraw)로 바꿔 열었습니다.') + (lt ? ' ' + t('단순하게 옮긴 것: {list}.', { list: lt }) : '') + ' ' + t('.whiteboard 형식으로 다시 저장하지는 못하고 .excalidraw 파일로 저장됩니다.'), 'wbf-note');
  const bytes = new TextEncoder().encode(JSON.stringify(r.json));
  const viewer = await (await import('./wbview.js')).mountWhiteboard(container, { ...ctx, name: saveName, bytes });
  return asConverted(viewer, { saveName, saveType: 'excalidraw', warn: t('이 문서는 .whiteboard 에서 바꾼 것이라 {name} (Excalidraw 형식)으로 저장됩니다. 원본 .whiteboard 파일은 바뀌지 않습니다. 계속할까요?', { name: saveName }) });
}
