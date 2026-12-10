// 마인드맵 모델 (11단계): .xmind(zip: content.json 우선, 구형 content.xml 은 보기만), .mm(FreeMind XML), .opml(XML 개요).
// DOM 에 의존하지 않는다(노드 시험 가능). 세 형식을 공통 가지 트리로 바꿔 화면에 주고, 저장은 원본 구조를 보존한다.
//   xmind: content.json 만 다시 쓰고 나머지 zip 항목은 압축된 바이트 그대로. 모르는 필드는 원본 객체 그대로 유지.
//   mm / opml: 바뀐 속성(TEXT, text)과 넣은 요소만 달라지고 나머지는 원문 그대로(xmlmini.js).
// 가지 수 정의: xmind = 시트마다 rootTopic + attached 하위 전부 + detached(떠 있는 주제)와 그 하위. summary 주제는 세지 않음.
//   mm = node 요소 전부(richcontent 노드 포함). opml = outline 요소 전부(화면의 가상 루트는 제외).
import { t } from '../common/i18n.js';
import JSZip from 'jszip';
import { readZipParts } from '../common/zipgate.js';
import { cleanXmlText, elChildren, getAttr, insertChildEl, localName, newEl, parseXml, removeChildEl, serializeXml, setAttr, textOf } from './xmlmini.js';

export const MM_MIMES = { xmind: 'application/vnd.xmind.workbook', mm: 'application/x-freemind', opml: 'text/x-opml' };
export const MAX_TEXT_BYTES = 8 * 1024 * 1024; // 구조 파일 하나의 상한
export const MAX_NODE_TEXT = 5000;

function userError(msg, user) {
  const e = new Error(msg);
  e.userMessage = user;
  return e;
}

export function cleanInput(s) {
  let t = cleanXmlText(String(s ?? '')).replace(/\t/g, ' ');
  if (t.length > MAX_NODE_TEXT) t = t.slice(0, MAX_NODE_TEXT);
  return t;
}

function randId(prefix = '') {
  const a = new Uint8Array(13);
  if (globalThis.crypto && globalThis.crypto.getRandomValues) globalThis.crypto.getRandomValues(a);
  else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
  return prefix + Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 26);
}

// 공통 가지: { text, children[], parent, folded, color, fill, ro(글 수정 불가), virtual(가상 루트), src, loc }
function mk(text, src, parent) {
  return { text, children: [], parent: parent || null, folded: false, color: '', fill: '', ro: false, virtual: false, src, loc: null };
}

export function countNodes(root) {
  let n = 0;
  const st = [root];
  while (st.length) {
    const x = st.pop();
    if (!x.virtual) n++;
    for (const c of x.children) st.push(c);
  }
  return n;
}
export function depthOf(root) {
  let d = 0;
  const walk = (x, k) => {
    d = Math.max(d, k);
    for (const c of x.children) walk(c, k + 1);
  };
  walk(root, 0);
  return d;
}

function decodeUtf8(u8, what) {
  if (u8.length > MAX_TEXT_BYTES) throw userError(what + ' too large', t('구조 파일({what})이 너무 커서 열 수 없습니다.', { what }));
  let bom = false;
  let b = u8;
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) {
    bom = true;
    b = b.subarray(3);
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), bom };
  } catch {
    throw userError('not utf-8: ' + what, t('UTF-8 글자 코드가 아닌 파일은 열 수 없습니다.'));
  }
}

// ================= xmind =================
function xmindFromTopic(t, parent, list, ownerTopic, key) {
  const title = t && typeof t.title === 'string' ? t.title : '';
  const n = mk(title, t, parent);
  n.loc = { owner: ownerTopic, key, list };
  const props = t && t.style && t.style.properties;
  if (props && typeof props === 'object') {
    if (typeof props['svg:fill'] === 'string') n.fill = props['svg:fill'];
    if (typeof props['fo:color'] === 'string') n.color = props['fo:color'];
  }
  n.folded = !!t && t.branch === 'folded';
  return n;
}
function buildXmindTree(topic) {
  const root = xmindFromTopic(topic, null, null, null, null);
  const st = [root];
  while (st.length) {
    const n = st.pop();
    const ch = n.src && n.src.children;
    if (!ch || typeof ch !== 'object') continue;
    for (const key of ['attached', 'detached']) {
      const arr = ch[key];
      if (!Array.isArray(arr)) continue;
      for (const t of arr) {
        if (!t || typeof t !== 'object') continue;
        const c = xmindFromTopic(t, n, arr, n.src, key);
        n.children.push(c);
        st.push(c);
      }
    }
  }
  return root;
}
function xmindDetachedFlag(n) {
  return n.loc && n.loc.key === 'detached';
}

async function openXmind(bytes) {
  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (e) {
    throw userError('xmind zip: ' + (e && e.message), t('xmind 파일을 읽지 못했습니다. 파일이 손상되었을 수 있습니다.'));
  }
  const model = { format: 'xmind', zip, originalBytes: bytes, dirty: false, readOnly: false, notice: '', sheets: [], ops: null };
  const jf = zip.file('content.json');
  if (jf) {
    const { text, bom } = decodeUtf8(await jf.async('uint8array'), 'content.json');
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw userError('content.json parse', t('xmind 내용(content.json)을 읽지 못했습니다.'));
    }
    if (!Array.isArray(data) || !data.length) throw userError('content.json empty', t('이 xmind 파일에는 시트가 없습니다.'));
    model.json = data;
    model.jsonBom = bom;
    model.jsonPretty = /\n/.test(text.slice(0, 400));
    for (const sh of data) {
      if (!sh || typeof sh !== 'object' || !sh.rootTopic || typeof sh.rootTopic !== 'object') continue;
      const root = buildXmindTree(sh.rootTopic);
      model.sheets.push({ title: typeof sh.title === 'string' && sh.title ? sh.title : root.text || t('시트'), root });
    }
    if (!model.sheets.length) throw userError('no rootTopic', t('이 xmind 파일에서 마인드맵(rootTopic)을 찾지 못했습니다.'));
    model.ops = {
      setText(n, t) {
        n.src.title = t;
      },
      add(parent, afterNode, text) {
        const t = { id: randId(), class: 'topic', title: text };
        let arr;
        let owner;
        let key;
        if (afterNode && afterNode.loc && afterNode.loc.list) {
          arr = afterNode.loc.list;
          owner = afterNode.loc.owner;
          key = afterNode.loc.key;
          arr.splice(arr.indexOf(afterNode.src) + 1, 0, t);
        } else {
          if (!parent.src.children || typeof parent.src.children !== 'object') parent.src.children = {};
          if (!Array.isArray(parent.src.children.attached)) parent.src.children.attached = [];
          arr = parent.src.children.attached;
          owner = parent.src;
          key = 'attached';
          arr.push(t);
        }
        const c = xmindFromTopic(t, parent, arr, owner, key);
        return c;
      },
      remove(n) {
        const i = n.loc.list.indexOf(n.src);
        if (i >= 0) n.loc.list.splice(i, 1);
      },
      // 새 가지를 부모의 화면 목록(attached 뒤, detached 앞)에 맞춰 넣을 위치
      childIndex(parent, c) {
        void parent;
        void c;
        return -1;
      },
    };
    return model;
  }
  // 구형 content.xml (XMind 8 이하): 보기만
  const xf = zip.file('content.xml');
  if (!xf) throw userError('no content', t('이 xmind 파일에서 내용(content.json, content.xml)을 찾지 못했습니다.'));
  const { text } = decodeUtf8(await xf.async('uint8array'), 'content.xml');
  const doc = parseXml(text);
  const sheets = elChildren(doc.root, 'sheet');
  const readTopic = (el, parent, list, owner, key) => {
    const tt = elChildren(el, 'title')[0];
    const n = mk(tt ? textOf(tt) : '', el, parent);
    n.ro = true;
    n.folded = getAttr(el, 'branch') === 'folded';
    const st = [[el, n]];
    while (st.length) {
      const [e, node] = st.pop();
      for (const chs of elChildren(e, 'children')) {
        for (const tps of elChildren(chs, 'topics')) {
          for (const t of elChildren(tps, 'topic')) {
            const tt2 = elChildren(t, 'title')[0];
            const c = mk(tt2 ? textOf(tt2) : '', t, node);
            c.ro = true;
            c.folded = getAttr(t, 'branch') === 'folded';
            c.loc = { key: getAttr(tps, 'type') === 'detached' ? 'detached' : 'attached' };
            node.children.push(c);
            st.push([t, c]);
          }
        }
      }
    }
    void list; void owner; void key;
    return n;
  };
  for (const sh of sheets) {
    const rt = elChildren(sh, 'topic')[0];
    if (!rt) continue;
    const root = readTopic(rt, null);
    const st = elChildren(sh, 'title')[0];
    model.sheets.push({ title: (st && textOf(st)) || root.text || t('시트'), root });
  }
  if (!model.sheets.length) throw userError('legacy no topic', t('이 xmind 파일에서 마인드맵을 찾지 못했습니다.'));
  model.readOnly = true;
  model.notice = t('구형 XMind(content.xml) 파일이라 보기만 됩니다. 수정·저장은 지원하지 않습니다.');
  model.ops = null;
  return model;
}

async function saveXmind(model) {
  if (model.readOnly) throw userError('read only', t('이 파일은 보기만 됩니다.'));
  const zip = model.zip;
  let methods = new Map();
  try {
    for (const p of readZipParts(model.originalBytes)) methods.set(p.name, p.method);
  } catch {
    methods = new Map();
  }
  for (const [name, obj] of Object.entries(zip.files)) {
    if (obj.dir) continue;
    obj.options.compression = methods.get(name) === 0 ? 'STORE' : 'DEFLATE';
  }
  const json = (model.jsonBom ? '﻿' : '') + (model.jsonPretty ? JSON.stringify(model.json, null, 2) : JSON.stringify(model.json));
  const old = zip.files['content.json'];
  zip.file('content.json', new TextEncoder().encode(json), { compression: methods.get('content.json') === 0 ? 'STORE' : 'DEFLATE', date: old ? old.date : new Date(), createFolders: false, binary: true });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ================= XML (mm, opml) =================
function xmlPrep(bytes, what) {
  const { text, bom } = decodeUtf8(bytes, what);
  const doc = parseXml(text);
  const enc = /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([^"']+)["']/i.exec(doc.prolog);
  const nonUtf8 = !!enc && !/^utf-?8$/i.test(enc[1]);
  return { doc, bom, nonUtf8, encName: enc ? enc[1] : '' };
}
function finishXml(model, p) {
  model.doc = p.doc;
  model.bom = p.bom;
  if (p.nonUtf8) {
    model.readOnly = true;
    model.notice = t('이 파일의 글자 코드 선언({enc})이 UTF-8 이 아니어서 보기만 됩니다.', { enc: p.encName });
  }
}

function mmNodeText(el) {
  const t = getAttr(el, 'TEXT');
  if (t != null) return { text: t, ro: false };
  for (const rc of elChildren(el, 'richcontent')) {
    if (getAttr(rc, 'TYPE') === 'NODE') return { text: textOf(rc).replace(/\s+/g, ' ').trim(), ro: true };
  }
  return { text: '', ro: false };
}
function buildMm(el, parent) {
  const tx = mmNodeText(el);
  const n = mk(tx.text, el, parent);
  n.ro = tx.ro;
  n.color = getAttr(el, 'COLOR') || '';
  n.fill = getAttr(el, 'BACKGROUND_COLOR') || '';
  n.folded = getAttr(el, 'FOLDED') === 'true';
  return n;
}
function buildGeneric(rootEl, childName, mkNode) {
  const root = mkNode(rootEl, null);
  const st = [root];
  while (st.length) {
    const n = st.pop();
    for (const c of elChildren(n.src, childName)) {
      const k = mkNode(c, n);
      n.children.push(k);
      st.push(k);
    }
  }
  return root;
}

async function openMm(bytes) {
  const p = xmlPrep(bytes, '.mm');
  if (localName(p.doc.root.name) !== 'map') throw userError('not map', t('FreeMind(.mm) 파일이 아닙니다(map 요소가 없음).'));
  const model = { format: 'mm', dirty: false, readOnly: false, notice: '', sheets: [], ops: null };
  finishXml(model, p);
  const tops = elChildren(p.doc.root, 'node');
  if (!tops.length) throw userError('no node', t('이 .mm 파일에는 가지(node)가 없습니다.'));
  let root;
  if (tops.length === 1) root = buildGeneric(tops[0], 'node', buildMm);
  else {
    root = mk(t('(여러 루트)'), p.doc.root, null);
    root.virtual = true;
    root.ro = true;
    for (const t of tops) {
      const c = buildGeneric(t, 'node', buildMm);
      c.parent = root;
      root.children.push(c);
    }
  }
  model.sheets.push({ title: root.text || t('마인드맵'), root });
  model.ops = {
    setText(n, t) {
      setAttr(n.src, 'TEXT', t);
    },
    add(parent, afterNode, text) {
      const el = newEl('node', [['ID', 'ID_' + String(Math.floor(Math.random() * 2147483647)).padStart(10, '0')], ['TEXT', text]]);
      const c = buildMm(el, parent);
      if (afterNode) insertChildEl(afterNode.parent.src, el, afterNode.src, 'node');
      else insertChildEl(parent.src, el, null, 'node');
      return c;
    },
    remove(n) {
      removeChildEl(n.parent.src, n.src);
    },
  };
  return model;
}
async function saveXmlDoc(model, mime) {
  if (model.readOnly) throw userError('read only', t('이 파일은 보기만 됩니다.'));
  const s = (model.bom ? '﻿' : '') + serializeXml(model.doc);
  void mime;
  return new TextEncoder().encode(s);
}

const olText = (el) => {
  const t = getAttr(el, 'text');
  return t != null ? t : getAttr(el, 'title') || '';
};
function buildOpml(el, parent) {
  const n = mk(olText(el), el, parent);
  n.folded = false;
  return n;
}
async function openOpml(bytes) {
  const p = xmlPrep(bytes, '.opml');
  if (localName(p.doc.root.name) !== 'opml') throw userError('not opml', t('OPML 파일이 아닙니다(opml 요소가 없음).'));
  const bodyEl = elChildren(p.doc.root, 'body')[0];
  if (!bodyEl) throw userError('no body', t('이 OPML 파일에는 본문(body)이 없습니다.'));
  const model = { format: 'opml', dirty: false, readOnly: false, notice: '', sheets: [], ops: null };
  finishXml(model, p);
  const head = elChildren(p.doc.root, 'head')[0];
  const ht = head && elChildren(head, 'title')[0];
  const root = mk((ht && textOf(ht).trim()) || 'OPML', bodyEl, null);
  root.virtual = true;
  root.ro = true;
  for (const o of elChildren(bodyEl, 'outline')) {
    const c = buildGeneric(o, 'outline', buildOpml);
    c.parent = root;
    root.children.push(c);
  }
  model.sheets.push({ title: root.text, root });
  model.ops = {
    setText(n, t) {
      const useTitle = getAttr(n.src, 'text') == null && getAttr(n.src, 'title') != null;
      setAttr(n.src, useTitle ? 'title' : 'text', t);
    },
    add(parent, afterNode, text) {
      const el = newEl('outline', [['text', text]]);
      const c = buildOpml(el, parent);
      if (afterNode) insertChildEl(afterNode.parent.src, el, afterNode.src, 'outline');
      else insertChildEl(parent.src, el, null, 'outline');
      return c;
    },
    remove(n) {
      removeChildEl(n.parent.src, n.src);
    },
  };
  return model;
}

// ================= 공통 진입점 =================
export async function openMindmap(bytes, name) {
  const ext = (/\.([^./\\]+)$/.exec(String(name || '')) || [])[1]?.toLowerCase();
  let model;
  if (ext === 'xmind') model = await openXmind(bytes);
  else if (ext === 'mm') model = await openMm(bytes);
  else if (ext === 'opml') model = await openOpml(bytes);
  else throw userError('ext ' + ext, t('마인드맵 형식(.xmind, .mm, .opml)이 아닙니다.'));
  model.sheets.forEach((s) => (s.count = countNodes(s.root)));
  model.count = () => model.sheets.reduce((a, s) => a + countNodes(s.root), 0);
  attachApi(model);
  return model;
}

function attachApi(model) {
  const must = () => {
    if (model.readOnly || !model.ops) throw userError('read only', t('이 파일은 보기만 됩니다.'));
  };
  model.canEditText = (n) => !model.readOnly && !!model.ops && !n.ro && !n.virtual;
  model.canAdd = (n) => !model.readOnly && !!model.ops && !(n.virtual && model.format === 'xmind');
  model.canAddSibling = (n) => !model.readOnly && !!model.ops && !!n.parent;
  model.canRemove = (n) => !model.readOnly && !!model.ops && !!n.parent && !n.virtual;
  model.setText = (n, text) => {
    must();
    if (!model.canEditText(n)) throw userError('locked', t('이 가지는 서식 있는 글이라 글자를 고칠 수 없습니다.'));
    const nt = cleanInput(text);
    if (nt === n.text) return false;
    model.ops.setText(n, nt);
    n.text = nt;
    model.dirty = true;
    return true;
  };
  const place = (parent, c, after) => {
    // 화면 목록: xmind 는 attached 뒤에 detached 가 오므로 새 가지는 같은 종류 끝/바로 뒤에 넣는다
    if (after) parent.children.splice(parent.children.indexOf(after) + 1, 0, c);
    else {
      let k = parent.children.length;
      while (k > 0 && model.format === 'xmind' && xmindDetachedFlag(parent.children[k - 1])) k--;
      parent.children.splice(k, 0, c);
    }
  };
  model.addChild = (n, text = t('새 가지')) => {
    must();
    const c = model.ops.add(n, null, cleanInput(text));
    place(n, c, null);
    model.dirty = true;
    return c;
  };
  model.addSibling = (n, text = t('새 가지')) => {
    must();
    if (!n.parent) throw userError('root sibling', t('맨 위 가지에는 형제를 추가할 수 없습니다.'));
    const c = model.ops.add(n.parent, n, cleanInput(text));
    place(n.parent, c, n);
    model.dirty = true;
    return c;
  };
  model.remove = (n) => {
    must();
    if (!model.canRemove(n)) throw userError('cannot remove', t('이 가지는 삭제할 수 없습니다.'));
    model.ops.remove(n);
    const arr = n.parent.children;
    arr.splice(arr.indexOf(n), 1);
    model.dirty = true;
    return n.parent;
  };
  model.save = async () => {
    if (model.format === 'xmind') return saveXmind(model);
    return saveXmlDoc(model, MM_MIMES[model.format]);
  };
}

export function mimeFor(format) {
  return MM_MIMES[format] || 'application/octet-stream';
}
