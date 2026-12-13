// 34A단계: 다른 마인드맵 형식을 새 형식 xmind(content.json) 로 바꿔 연다.
// - 구형 XMind 8(content.xml): 제목, 가지(붙은·떠 있는), 접힘, 메모(글)만 옮긴다. 스타일, 표식, 관계선, 그림은 옮기지 않는다.
// - 씽크와이즈(.twd, 0407 형식): thinkwise.js(이음오피스에서 옮김)가 주제 나무를 읽는다. 글과 가지 구조만 옮긴다.
import JSZip from 'jszip';
import { t } from '../common/i18n.js';
import { parseXml, elChildren, getAttr, textOf } from './xmlmini.js';
import { listZipEntries } from '../common/detect.js';
import { renameExt, addNotice, asConverted } from '../common/convertopen.js';

const LAYOUT_CLASS = { left: 'org.xmind.ui.logic.left', right: 'org.xmind.ui.logic.right', both: 'org.xmind.ui.map.unbalanced' };
const MAX_NODES = 20000;

function rid() {
  const A = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 22; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

// 단순 나무({title, children, detached?, folded?, note?}) -> xmind 주제 JSON
function toTopic(n, depth = 0) {
  if (depth > 256) throw Object.assign(new Error('too deep'), { userMessage: t('가지가 너무 깊어 열 수 없습니다.') });
  const o = { id: rid(), class: 'topic', title: String(n.title || '') };
  if (n.folded) o.branch = 'folded';
  if (n.note) o.notes = { plain: { content: n.note } };
  const att = (n.children || []).map((c) => toTopic(c, depth + 1));
  const det = (n.detached || []).map((c) => toTopic(c, depth + 1));
  if (att.length || det.length) {
    o.children = {};
    if (att.length) o.children.attached = att;
    if (det.length) o.children.detached = det;
  }
  return o;
}

// [{title, root, layout}] -> 새 형식 xmind 바이트
export async function treeToXmindBytes(sheets) {
  const content = sheets.map((s) => {
    const rootTopic = toTopic(s.root);
    rootTopic.structureClass = LAYOUT_CLASS[s.layout] || LAYOUT_CLASS.both;
    return { id: rid(), class: 'sheet', title: s.title || s.root.title || 'Sheet', rootTopic };
  });
  const zip = new JSZip();
  zip.file('content.json', JSON.stringify(content));
  zip.file('metadata.json', JSON.stringify({ creator: { name: 'AllDoc' } }));
  zip.file('manifest.json', JSON.stringify({ 'file-entries': { 'content.json': {}, 'metadata.json': {} } }));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// 구형 XMind 8 인지(content.xml 만 있고 content.json 이 없음)
export function isLegacyXmind(bytes) {
  const names = listZipEntries(bytes);
  return !!names && names.includes('content.xml') && !names.includes('content.json');
}

export async function xmind8ToSheets(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const f = zip.file('content.xml');
  if (!f) throw Object.assign(new Error('no content.xml'), { userMessage: t('이 xmind 파일에서 내용(content.json, content.xml)을 찾지 못했습니다.') });
  const doc = parseXml((await f.async('string')).replace(/^﻿/, ''));
  let count = 0;
  const lost = new Set();
  const read = (el, depth) => {
    if (++count > MAX_NODES || depth > 256) throw Object.assign(new Error('too many'), { userMessage: t('가지가 너무 많아 열 수 없습니다.') });
    const tt = elChildren(el, 'title')[0];
    const n = { title: tt ? textOf(tt) : '', children: [], detached: [], folded: getAttr(el, 'branch') === 'folded' };
    const notes = elChildren(el, 'notes')[0];
    const plain = notes && elChildren(notes, 'plain')[0];
    if (plain) n.note = textOf(plain).slice(0, 20000);
    if (elChildren(el, 'marker-refs').length) lost.add('marker');
    if (elChildren(el, 'xhtml:img').length || elChildren(el, 'img').length) lost.add('image');
    if (getAttr(el, 'style-id')) lost.add('style');
    for (const chs of elChildren(el, 'children')) {
      for (const tps of elChildren(chs, 'topics')) {
        const list = getAttr(tps, 'type') === 'detached' ? n.detached : n.children;
        for (const tp of elChildren(tps, 'topic')) list.push(read(tp, depth + 1));
      }
    }
    return n;
  };
  const sheets = [];
  for (const sh of elChildren(doc.root, 'sheet')) {
    const rt = elChildren(sh, 'topic')[0];
    if (!rt) continue;
    if (elChildren(sh, 'relationships').length) lost.add('relation');
    const st = elChildren(sh, 'title')[0];
    const root = read(rt, 0);
    const sc = getAttr(rt, 'structure-class') || '';
    sheets.push({ title: (st && textOf(st)) || root.title, root, layout: /\.right$/.test(sc) ? 'right' : /\.left$/.test(sc) ? 'left' : 'both' });
  }
  if (!sheets.length) throw Object.assign(new Error('no sheets'), { userMessage: t('이 xmind 파일에서 마인드맵을 찾지 못했습니다.') });
  return { sheets, lost: [...lost] };
}

const LOST_LABEL = { marker: () => t('표식'), image: () => t('그림'), style: () => t('스타일'), relation: () => t('관계선') };

async function mountMm(container, ctx, bytes, saveName) {
  return (await import('./mmview.js')).mountMindmap(container, { ...ctx, name: saveName, bytes });
}

// .xmind: 구형(content.xml)이면 새 형식으로 바꿔 편집할 수 있게 연다. 아니면 그대로.
export async function mountXmindAny(container, ctx) {
  if (!isLegacyXmind(ctx.bytes)) return mountMm(container, ctx, ctx.bytes, ctx.name);
  let conv;
  try {
    conv = await xmind8ToSheets(ctx.bytes);
  } catch (e) {
    if (e && e.userMessage) throw e;
    return mountMm(container, ctx, ctx.bytes, ctx.name); // 바꾸지 못하면 예전처럼 보기 전용
  }
  const bytes = await treeToXmindBytes(conv.sheets);
  const lostText = conv.lost.map((k) => LOST_LABEL[k]()).join(', ');
  addNotice(container, t('구형 XMind(XMind 8 이하) 파일을 새 xmind 형식으로 바꿔 열었습니다. 제목, 가지, 접힘, 메모만 옮깁니다.') + (lostText ? ' ' + t('옮기지 않은 것: {list}.', { list: lostText }) : '') + ' ' + t('저장하면 새 xmind 형식으로 저장됩니다.'), 'xm8-note');
  const viewer = await mountMm(container, ctx, bytes, ctx.name);
  return asConverted(viewer, { warn: t('구형 XMind 파일을 새 xmind 형식으로 저장합니다. 구형 XMind 프로그램에서는 열리지 않을 수 있습니다. 원본 파일은 바뀌지 않습니다. 계속할까요?') });
}

export async function twdToXmindBytes(bytes, title) {
  const { importThinkWise } = await import('./thinkwise.js');
  let r;
  try {
    r = await importThinkWise(bytes, title);
  } catch (e) {
    throw Object.assign(new Error('twd: ' + ((e && e.message) || e)), { userMessage: t('씽크와이즈(.twd) 파일을 읽지 못했습니다. 예전(0407) 형식만 열 수 있고, 파일이 손상되었을 수 있습니다.') });
  }
  return treeToXmindBytes([{ title: r.root.title || title, root: r.root, layout: r.layout }]);
}

export async function mountTwd(container, ctx) {
  const title = String(ctx.name || '').replace(/\.[^.]+$/, '');
  const bytes = await twdToXmindBytes(ctx.bytes, title);
  const saveName = renameExt(ctx.name, 'xmind');
  addNotice(container, t('씽크와이즈(.twd) 파일을 xmind 마인드맵으로 바꿔 열었습니다. 글과 가지 구조만 옮기며 색, 그림, 서식은 옮기지 않습니다. 저장하면 .xmind 파일로 저장됩니다.'), 'twd-note');
  const viewer = await mountMm(container, ctx, bytes, saveName);
  return asConverted(viewer, { saveName, saveType: 'xmind', warn: t('이 문서는 씽크와이즈(.twd)에서 바꾼 것이라 {name} (xmind 형식)으로 저장됩니다. 원본 .twd 파일은 바뀌지 않습니다. 계속할까요?', { name: saveName }) });
}
