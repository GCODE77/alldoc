// 마인드맵 모델 (11단계): .xmind(zip: content.json 우선, 구형 content.xml 은 보기만), .mm(FreeMind XML), .opml(XML 개요).
// DOM 에 의존하지 않는다(노드 시험 가능). 세 형식을 공통 가지 트리로 바꿔 화면에 주고, 저장은 원본 구조를 보존한다.
//   xmind: content.json 만 다시 쓰고 나머지 zip 항목은 압축된 바이트 그대로. 모르는 필드는 원본 객체 그대로 유지.
//   mm / opml: 바뀐 속성(TEXT, text)과 넣은 요소만 달라지고 나머지는 원문 그대로(xmlmini.js).
// 가지 수 정의: xmind = 시트마다 rootTopic + attached 하위 전부 + detached(떠 있는 주제)와 그 하위. summary 주제는 세지 않음.
//   mm = node 요소 전부(richcontent 노드 포함). opml = outline 요소 전부(화면의 가상 루트는 제외).
import { t } from '../common/i18n.js';
import JSZip from 'jszip';
import { readZipParts } from '../common/zipgate.js';
import { cleanXmlText, delAttr, elChildren, escapeText, getAttr, insertBeforeEl, insertChildEl, localName, newEl, parseXml, removeChildEl, serializeXml, setAttr, textOf } from './xmlmini.js';
import { safeLink } from '../common/svgsafe.js';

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
  // 28단계 필드: bold, size(글자 크기 pt, 0 이면 기본), lineColor/lineStyle(이 가지로 들어오는 선), memo/memoRich(메모), link
  return { text, children: [], parent: parent || null, folded: false, color: '', fill: '', ro: false, virtual: false, src, loc: null, bold: false, size: 0, lineColor: '', lineStyle: '', memo: '', memoRich: false, link: '' };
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
  if (props && typeof props === 'object') {
    n.bold = /bold/i.test(String(props['fo:font-weight'] || ''));
    const fs0 = parseFloat(props['fo:font-size']);
    n.size = Number.isFinite(fs0) && fs0 > 0 && fs0 <= 200 ? fs0 : 0;
    if (typeof props['line-color'] === 'string') n.lineColor = props['line-color'];
    const lc = String(props['line-class'] || '');
    n.lineStyle = /curve/i.test(lc) ? 'curve' : /straight/i.test(lc) ? 'straight' : /elbow/i.test(lc) ? 'elbow' : '';
  }
  if (t && typeof t.href === 'string') n.link = t.href;
  const nt = t && t.notes;
  if (nt && typeof nt === 'object') {
    if (nt.plain && typeof nt.plain.content === 'string') n.memo = nt.plain.content;
    n.memoRich = Object.keys(nt).some((k) => k !== 'plain');
  }
  return n;
}
const XM_LINE = { curve: 'org.xmind.branchConnection.curve', straight: 'org.xmind.branchConnection.straight', elbow: 'org.xmind.branchConnection.elbow' };
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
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
      format(n, p) {
        const t = n.src;
        if (!t.style || typeof t.style !== 'object') t.style = { id: randId(), properties: {} };
        if (!t.style.properties || typeof t.style.properties !== 'object') t.style.properties = {};
        const pr = t.style.properties;
        const put = (k, v) => { if (v === '' || v == null) delete pr[k]; else pr[k] = v; };
        if ('bold' in p) put('fo:font-weight', p.bold ? 'bold' : '');
        if ('color' in p) put('fo:color', p.color);
        if ('fill' in p) put('svg:fill', p.fill);
        if ('size' in p) put('fo:font-size', p.size ? p.size + 'pt' : '');
        if ('lineColor' in p) put('line-color', p.lineColor);
        if ('lineStyle' in p) put('line-class', p.lineStyle ? XM_LINE[p.lineStyle] : '');
      },
      memo(n, text) {
        if (text) n.src.notes = { plain: { content: text } };
        else delete n.src.notes;
      },
      link(n, url) {
        if (url) n.src.href = url;
        else delete n.src.href;
      },
      move(n, oldParent, np, idx) {
        void oldParent;
        const i = n.loc.list.indexOf(n.src);
        if (i >= 0) n.loc.list.splice(i, 1);
        if (!np.src.children || typeof np.src.children !== 'object') np.src.children = {};
        if (!Array.isArray(np.src.children.attached)) np.src.children.attached = [];
        const arr = np.src.children.attached;
        const before = np.children.slice(0, idx).filter((c) => !xmindDetachedFlag(c)).length;
        arr.splice(Math.min(before, arr.length), 0, n.src);
        n.loc = { owner: np.src, key: 'attached', list: arr };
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
  const f = elChildren(el, 'font')[0];
  if (f) {
    n.bold = getAttr(f, 'BOLD') === 'true';
    const sz = Number(getAttr(f, 'SIZE'));
    n.size = Number.isFinite(sz) && sz > 0 && sz <= 200 ? sz : 0;
  }
  const ed = elChildren(el, 'edge')[0];
  if (ed) {
    n.lineColor = getAttr(ed, 'COLOR') || '';
    const st = getAttr(ed, 'STYLE');
    n.lineStyle = st === 'linear' || st === 'sharp_linear' ? 'straight' : st === 'horizontal' || st === 'rectangular' ? 'elbow' : st === 'bezier' || st === 'sharp_bezier' ? 'curve' : '';
  }
  n.link = getAttr(el, 'LINK') || '';
  const note = elChildren(el, 'richcontent').find((r) => getAttr(r, 'TYPE') === 'NOTE');
  if (note) {
    n.memo = textOf(note).replace(/[ \t\r\n]*\n[ \t\r\n]*/g, '\n').trim();
    // 단순한 글(p, br 만)이 아니면 서식 있는 메모: 고치면 글자만 남는다
    n.memoRich = hasRichTags(note);
  }
  return n;
}
function hasRichTags(el) {
  const OK = new Set(['html', 'head', 'body', 'p', 'br']);
  const st = [el];
  while (st.length) {
    const x = st.pop();
    for (const c of x.children) {
      if (c.type !== 'el') continue;
      if (!OK.has(localName(c.name).toLowerCase())) return true;
      if (c.attrs.length && localName(c.name).toLowerCase() !== 'html') return true;
      st.push(c);
    }
  }
  return false;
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
    format(n, p) {
      const el = n.src;
      const attr = (name, v) => { if (v) setAttr(el, name, v); else delAttr(el, name); };
      if ('color' in p) attr('COLOR', p.color);
      if ('fill' in p) attr('BACKGROUND_COLOR', p.fill);
      if ('bold' in p || 'size' in p) {
        let f = elChildren(el, 'font')[0];
        if (!f) { f = newEl('font', [['NAME', 'SansSerif'], ['SIZE', '12']]); insertBeforeEl(el, f, elChildren(el)[0] || null); }
        if ('bold' in p) { if (p.bold) setAttr(f, 'BOLD', 'true'); else delAttr(f, 'BOLD'); }
        if ('size' in p) setAttr(f, 'SIZE', String(p.size || 12));
      }
      if ('lineColor' in p || 'lineStyle' in p) {
        let ed = elChildren(el, 'edge')[0];
        if (!ed) { ed = newEl('edge', []); insertBeforeEl(el, ed, elChildren(el)[0] || null); }
        if ('lineColor' in p) { if (p.lineColor) setAttr(ed, 'COLOR', p.lineColor); else delAttr(ed, 'COLOR'); }
        if ('lineStyle' in p) { if (p.lineStyle) setAttr(ed, 'STYLE', ({ curve: 'bezier', straight: 'linear', elbow: 'horizontal' })[p.lineStyle]); else delAttr(ed, 'STYLE'); }
      }
    },
    memo(n, text) {
      const el = n.src;
      const old = elChildren(el, 'richcontent').find((r) => getAttr(r, 'TYPE') === 'NOTE');
      if (old) removeChildEl(el, old);
      if (!text) return;
      const ps = text.split('\n').map((l) => '<p>' + escapeText(l) + '</p>').join('');
      const rc = parseXml('<richcontent TYPE="NOTE"><html><head></head><body>' + ps + '</body></html></richcontent>').root;
      insertBeforeEl(el, rc, elChildren(el)[0] || null);
    },
    link(n, url) {
      if (url) setAttr(n.src, 'LINK', url);
      else delAttr(n.src, 'LINK');
    },
    move(n, oldParent, np, idx) {
      removeChildEl(oldParent.src, n.src);
      const before = np.children[idx];
      if (before) insertBeforeEl(np.src, n.src, before.src);
      else insertChildEl(np.src, n.src, null, 'node');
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
  n.memo = getAttr(el, '_note') || '';
  n.link = getAttr(el, 'url') || '';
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
    memo(n, text) {
      if (text) setAttr(n.src, '_note', text);
      else delAttr(n.src, '_note');
    },
    link(n, url) {
      if (url) setAttr(n.src, 'url', url);
      else delAttr(n.src, 'url');
    },
    move(n, oldParent, np, idx) {
      removeChildEl(oldParent.src, n.src);
      const before = np.children[idx];
      if (before) insertBeforeEl(np.src, n.src, before.src);
      else insertChildEl(np.src, n.src, null, 'outline');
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
  // ---- 28단계: 서식, 메모, 링크, 이동 ----
  model.canFormat = (n) => !model.readOnly && !!model.ops && !!model.ops.format && !n.virtual;
  model.canMemo = (n) => !model.readOnly && !!model.ops && !!model.ops.memo && !n.virtual;
  model.canLink = (n) => !model.readOnly && !!model.ops && !!model.ops.link && !n.virtual;
  // 이 가지를 np 아래로 옮길 수 있는가(자기 자신과 자기 아래로는 불가, xmind 의 떠 있는 주제는 불가)
  model.canMove = (n, np) => {
    if (model.readOnly || !model.ops || !model.ops.move || !n || !np || !n.parent || n.virtual) return false;
    if (model.format === 'xmind' && (xmindDetachedFlag(n) || np.virtual)) return false;
    for (let p = np; p; p = p.parent) if (p === n) return false;
    return true;
  };
  const cleanColor = (c) => (c === '' || c == null ? '' : COLOR_RE.test(c) ? String(c).toLowerCase() : null);
  // patch: { bold, color, fill, size, lineColor, lineStyle }. 바뀐 게 있으면 true.
  model.setFormat = (n, patch) => {
    must();
    if (!model.canFormat(n)) throw userError('no format', t('이 가지에는 서식을 줄 수 없습니다.'));
    const p = {};
    const badColor = () => userError('bad color', t('색은 #RRGGBB 형식이어야 합니다.'));
    if ('bold' in patch) p.bold = !!patch.bold;
    if ('color' in patch) { p.color = cleanColor(patch.color); if (p.color === null) throw badColor(); }
    if ('fill' in patch) { p.fill = cleanColor(patch.fill); if (p.fill === null) throw badColor(); }
    if ('lineColor' in patch) { p.lineColor = cleanColor(patch.lineColor); if (p.lineColor === null) throw badColor(); }
    if ('size' in patch) { const z = Number(patch.size) || 0; p.size = z > 0 ? Math.max(6, Math.min(72, Math.round(z))) : 0; }
    if ('lineStyle' in patch) {
      if (patch.lineStyle && !['curve', 'straight', 'elbow'].includes(patch.lineStyle)) throw userError('bad style', t('알 수 없는 선 모양입니다.'));
      p.lineStyle = patch.lineStyle || '';
    }
    let changed = false;
    for (const k of Object.keys(p)) if (n[k] !== p[k] && !(!n[k] && !p[k])) changed = true;
    if (!changed) return false;
    model.ops.format(n, p);
    Object.assign(n, p);
    model.dirty = true;
    return true;
  };
  model.setMemo = (n, text) => {
    must();
    if (!model.canMemo(n)) throw userError('no memo', t('이 가지에는 메모를 달 수 없습니다.'));
    const s = String(text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').slice(0, 20000);
    if (s === n.memo && !n.memoRich) return false;
    model.ops.memo(n, s);
    n.memo = s;
    n.memoRich = false;
    model.dirty = true;
    return true;
  };
  model.setLink = (n, url) => {
    must();
    if (!model.canLink(n)) throw userError('no link', t('이 가지에는 링크를 달 수 없습니다.'));
    let v = String(url ?? '').trim();
    if (v) {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = 'https://' + v;
      v = safeLink(v);
      if (!v) throw userError('bad link', t('링크는 http, https, mailto 주소만 넣을 수 있습니다.'));
    }
    if (v === n.link) return false;
    model.ops.link(n, v);
    n.link = v;
    model.dirty = true;
    return true;
  };
  // n 을 np 의 index 번째 자식 자리로 옮긴다(index 는 n 을 뺀 뒤의 자식 목록 기준). 옮겼으면 true.
  model.move = (n, np, index) => {
    must();
    if (!model.canMove(n, np)) throw userError('cannot move', t('여기로는 옮길 수 없습니다.'));
    const oldP = n.parent;
    const oi = oldP.children.indexOf(n);
    oldP.children.splice(oi, 1);
    const idx = Math.max(0, Math.min(np.children.length, index | 0));
    if (oldP === np && idx === oi) { oldP.children.splice(oi, 0, n); return false; }
    model.ops.move(n, oldP, np, idx);
    np.children.splice(idx, 0, n);
    n.parent = np;
    model.dirty = true;
    return true;
  };
  model.save = async () => {
    if (model.format === 'xmind') return saveXmind(model);
    return saveXmlDoc(model, MM_MIMES[model.format]);
  };
}

export function mimeFor(format) {
  return MM_MIMES[format] || 'application/octet-stream';
}
