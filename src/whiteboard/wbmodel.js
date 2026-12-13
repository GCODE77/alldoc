// 화이트보드(.excalidraw JSON) 모델 (13단계, 28단계 확장). DOM 에 의존하지 않아 node 시험에서 그대로 쓴다.
// 원칙: 원본 JSON 의 모든 필드를 그대로 들고 있고, 사용자가 건드린 요소만 바꾼다. 지운 요소(isDeleted)와 모르는 요소도 저장 때 그대로 나간다.
// 요소 수 정의: elements 배열에서 isDeleted 가 true 가 아닌 객체 전부(글, 도형, 선, 그림, 모르는 종류 포함, 도형 안 글 포함).
// 28단계: 여러 쪽(첫 쪽은 표준 elements, 둘째 쪽부터는 확장 키 alldocPages 에 저장 — 다른 프로그램은 모르는 키라 무시한다),
//   다시 실행, 여러 요소 이동/스타일/삭제/순서/그룹/잠금/복제, 변경 묶음(batch).
import { t } from '../common/i18n.js';
import { boxOf, unionBox, boxCenterOf, rot, normAngle, MIN_SIZE } from './wbxform.js';
export const WB_MIME = 'application/vnd.excalidraw+json';
export const MAX_BYTES = 16 * 1024 * 1024;
export const MAX_ELEMENTS = 20000;
export const MAX_UNDO = 100;
export const MAX_STROKE_POINTS = 3000;
export const MAX_PAGES = 30;
export const CLIP_TYPE = 'excalidraw/clipboard';
export const MAX_CLIP_BYTES = 5 * 1024 * 1024;
const MAX_PAGE_OPS = 100;

export const SHAPES = new Set(['rectangle', 'ellipse', 'diamond']);
export const DRAWN = new Set(['rectangle', 'ellipse', 'diamond', 'line', 'arrow', 'text', 'freedraw']);
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function fail(msg) {
  const e = new Error(msg);
  e.userMessage = msg;
  return e;
}
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
function rnd() {
  return Math.floor(Math.random() * 2147483646) + 1;
}
export function newId() {
  const A = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
  let s = '';
  for (let i = 0; i < 21; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

// 글 크기 추정(글꼴을 번들하지 않으므로 한글 1em, 영문·숫자 0.58em)
export function measureText(text, fontSize, lineHeight) {
  const fs = Math.max(1, num(fontSize, 20));
  const lh = num(lineHeight, 1.25) > 0 ? num(lineHeight, 1.25) : 1.25;
  const lines = String(text).split('\n');
  let w = 0;
  for (const ln of lines) {
    let lw = 0;
    for (const ch of ln) lw += ch.charCodeAt(0) > 0x2e7f ? fs : fs * 0.58;
    if (lw > w) w = lw;
  }
  return { width: Math.round(w * 100) / 100, height: Math.round(lines.length * fs * lh * 100) / 100 };
}

export function isLive(el) {
  return isObj(el) && el.isDeleted !== true;
}

// 글을 넣을 수 있는 도형: 사각형·타원·마름모, 그리고 닫힌 선(삼각형·육각형·별·평행사변형 등, polygon:true)
export function canBindText(c) {
  if (!isLive(c)) return false;
  if (SHAPES.has(c.type)) return true;
  return c.type === 'line' && c.polygon === true && Array.isArray(c.points) && c.points.length >= 4;
}

// 요소 목록을 새 id 로 복사한다(복제와 붙여넣기 공용). id, 그룹 id 를 모두 새로 발급하고 도형 안 글, 묶인 화살표, 그룹은 복사본끼리 다시 잇는다.
// 목록 밖 요소를 가리키던 연결은 끊는다. 입력은 건드리지 않는다.
export function reissue(set, dx = 0, dy = 0) {
  const idMap = new Map(set.map((e) => [e.id, newId()]));
  const gMap = new Map();
  return set.map((e) => {
    const c = clone(e);
    c.id = idMap.get(e.id);
    c.x = num(c.x) + dx;
    c.y = num(c.y) + dy;
    c.seed = rnd();
    c.version = 1;
    c.versionNonce = rnd();
    c.updated = Date.now();
    c.locked = false;
    c.isDeleted = false;
    c.index = null;
    if (Array.isArray(c.groupIds)) c.groupIds = c.groupIds.map((g) => { if (!gMap.has(g)) gMap.set(g, newId()); return gMap.get(g); });
    if (c.containerId) c.containerId = idMap.get(c.containerId) || null;
    if (Array.isArray(c.boundElements)) c.boundElements = c.boundElements.filter((b) => isObj(b) && idMap.has(b.id)).map((b) => ({ ...b, id: idMap.get(b.id) }));
    if (!c.boundElements || !c.boundElements.length) c.boundElements = null;
    for (const k of ['startBinding', 'endBinding']) {
      if (isObj(c[k])) c[k] = idMap.has(c[k].elementId) ? { ...c[k], elementId: idMap.get(c[k].elementId) } : null;
    }
    return c;
  });
}

// 붙여넣기 글(Excalidraw 클립보드 JSON) 검사. 형식이 맞지 않거나 5MB 를 넘으면 null.
export function parseClipboard(text) {
  if (typeof text !== 'string' || !text || text.length > MAX_CLIP_BYTES) return null;
  let o;
  try {
    o = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(o) || (o.type !== CLIP_TYPE && o.type !== 'excalidraw/clipboard_with_api') || !Array.isArray(o.elements)) return null;
  if (o.elements.length > MAX_ELEMENTS) return null;
  const elements = o.elements.filter((e) => isObj(e) && typeof e.id === 'string' && typeof e.type === 'string' && e.isDeleted !== true);
  if (!elements.length) return null;
  return { elements, files: isObj(o.files) ? o.files : {} };
}

export function openWhiteboard(bytes, name = '') {
  if (!(bytes instanceof Uint8Array)) throw fail(t('파일을 읽지 못했습니다.'));
  if (bytes.length > MAX_BYTES) throw fail(t('화이트보드 파일이 너무 큽니다(최대 16MB).'));
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw fail(t('UTF-8 글자로 된 파일이 아니라 열 수 없습니다.'));
  }
  const bom = text.charCodeAt(0) === 0xfeff;
  if (bom) text = text.slice(1);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw fail(t('화이트보드 파일(JSON)이 손상되어 열 수 없습니다.'));
  }
  if (!isObj(data)) throw fail(t('화이트보드 파일이 아닙니다(최상위가 객체가 아님).'));
  if (data.type !== 'excalidraw') throw fail(t('Excalidraw 파일이 아닙니다(type 이 excalidraw 가 아님).'));
  if (!Array.isArray(data.elements)) throw fail(t('Excalidraw 파일에 elements 목록이 없습니다.'));
  let total = data.elements.length;
  if (Array.isArray(data.alldocPages)) {
    for (const p of data.alldocPages) if (isObj(p) && Array.isArray(p.elements)) total += p.elements.length;
  }
  if (total > MAX_ELEMENTS) throw fail(t('요소가 너무 많아 열 수 없습니다(최대 {max}개).', { max: MAX_ELEMENTS }));
  const indent = /^\{\r?\n(\t| +)"/.exec(text);
  const eol = /\r\n/.test(text.slice(0, 2000)) ? '\r\n' : '\n';
  return new Whiteboard(data, { bom, indent: indent ? (indent[1] === '\t' ? '\t' : indent[1].length) : 0, eol, name });
}

const cleanName = (s, i) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 40) || t('쪽 {n}', { n: i + 1 });

class Whiteboard {
  constructor(data, fmt) {
    this.data = data;
    this.fmt = fmt;
    // 쪽 목록: 0번이 표준 elements, 나머지는 data.alldocPages(이 앱의 확장 키)
    this.pages = [{ name: cleanName(data.alldocFirstPage, 0), elements: data.elements, undoStack: [], redoStack: [], cleanLen: 0 }];
    if (Array.isArray(data.alldocPages)) {
      for (const p of data.alldocPages.slice(0, MAX_PAGES - 1)) {
        if (isObj(p) && Array.isArray(p.elements)) this.pages.push({ name: cleanName(p.name, this.pages.length), elements: p.elements, undoStack: [], redoStack: [], cleanLen: 0 });
      }
    }
    this.firstNameSet = typeof data.alldocFirstPage === 'string';
    this.cur = 0;
    this.structDirty = false;
    this._tx = null;
    this._seq = 0;
    this.pageOps = []; // 쪽 추가/삭제/이름 바꾸기 되돌리기 기록
    this.pageRedo = [];
  }

  // 지금 쪽의 요소 목록과 되돌리기 기록(기존 코드와 시험은 이 이름 그대로 쓴다)
  get elements() {
    return this.pages[this.cur].elements;
  }
  get undoStack() {
    return this.pages[this.cur].undoStack;
  }
  get redoStack() {
    return this.pages[this.cur].redoStack;
  }
  get cleanLen() {
    return this.pages[this.cur].cleanLen;
  }
  set cleanLen(v) {
    this.pages[this.cur].cleanLen = v;
  }
  get files() {
    return isObj(this.data.files) ? this.data.files : {};
  }
  get dirty() {
    return this.structDirty || this.pages.some((p) => p.undoStack.length !== p.cleanLen);
  }
  get canUndo() {
    return this.undoStack.length > 0 || this.pageOps.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0 || this.pageRedo.length > 0;
  }
  live() {
    return this.elements.filter(isLive);
  }
  count() {
    return this.live().length;
  }
  countAll() {
    return this.pages.reduce((n, p) => n + p.elements.filter(isLive).length, 0);
  }
  countByType() {
    const m = {};
    for (const e of this.live()) m[String(e.type)] = (m[String(e.type)] || 0) + 1;
    return m;
  }
  byId(id) {
    return this.elements.find((e) => isObj(e) && e.id === id) || null;
  }
  // 도형 안 글 요소(containerId 가 이 요소인 살아 있는 text)
  boundText(c) {
    if (!isObj(c)) return null;
    return this.elements.find((e) => isLive(e) && e.type === 'text' && e.containerId === c.id) || null;
  }

  // ---- 쪽 ----
  get pageCount() {
    return this.pages.length;
  }
  pageNames() {
    return this.pages.map((p) => p.name);
  }
  setPage(i) {
    if (!Number.isInteger(i) || i < 0 || i >= this.pages.length || i === this.cur) return false;
    this.cur = i;
    return true;
  }
  addPage(name) {
    if (this.pages.length >= MAX_PAGES) throw fail(t('쪽은 최대 {n}개까지 만들 수 있습니다.', { n: MAX_PAGES }));
    this.pages.push({ name: cleanName(name, this.pages.length), elements: [], undoStack: [], redoStack: [], cleanLen: 0 });
    this.structDirty = true;
    this.cur = this.pages.length - 1;
    this._pageOp({ kind: 'add', page: this.pages[this.cur], index: this.cur });
    return this.cur;
  }
  _pageOp(op) {
    op.seq = ++this._seq;
    this.pageOps.push(op);
    if (this.pageOps.length > MAX_PAGE_OPS) this.pageOps.shift();
    this.pageRedo.length = 0;
  }
  renamePage(i, name) {
    const p = this.pages[i];
    if (!p) return false;
    const nm = cleanName(name, i);
    if (nm === p.name) return false;
    this._pageOp({ kind: 'rename', page: p, from: p.name, to: nm, firstSet: this.firstNameSet });
    p.name = nm;
    if (i === 0) this.firstNameSet = true;
    this.structDirty = true;
    return true;
  }
  removePage(i) {
    if (this.pages.length <= 1 || !this.pages[i]) return false;
    this._pageOp({ kind: 'remove', page: this.pages[i], index: i });
    this.pages.splice(i, 1);
    this.structDirty = true;
    if (this.cur > i) this.cur--;
    this.cur = Math.max(0, Math.min(this.cur, this.pages.length - 1));
    // 0번 쪽이 바뀌면 data.elements 도 새 0번 쪽을 가리켜야 한다(저장 때 다시 맞춘다)
    return true;
  }

  // ---- 변경 묶음(되돌리기 단위) ----
  _begin() {
    this._tx = { changed: new Map(), addedFrom: this.elements.length, reorder: null };
  }
  _touch(el) {
    const tx = this._tx;
    const idx = this.elements.indexOf(el);
    if (idx >= 0 && idx < tx.addedFrom && !tx.changed.has(idx)) tx.changed.set(idx, clone(el));
    if (idx >= tx.addedFrom) return; // 새 요소는 그대로 둔다
    el.version = Math.max(0, num(el.version, 0)) + 1;
    el.versionNonce = rnd();
    el.updated = Date.now();
  }
  _commit() {
    const tx = this._tx;
    this._tx = null;
    if (!tx.changed.size && this.elements.length === tx.addedFrom && !tx.reorder) return false;
    const pg = this.pages[this.cur];
    pg.undoStack.push({ changed: [...tx.changed.entries()], addedFrom: tx.addedFrom, reorder: tx.reorder, seq: ++this._seq });
    pg.redoStack.length = 0;
    this.pageRedo.length = 0;
    if (pg.undoStack.length > MAX_UNDO) {
      pg.undoStack.shift();
      pg.cleanLen = pg.cleanLen > 0 ? pg.cleanLen - 1 : -1;
    }
    return true;
  }
  // 기록 한 건을 되돌리면서 그 반대 기록(다시 실행용)을 만들어 돌려준다
  _invert(s) {
    const els = this.elements;
    const inv = { changed: s.changed.map(([idx]) => [idx, els[idx] ? clone(els[idx]) : null]), addedFrom: s.addedFrom, reorder: s.reorder ? els.slice() : null, added: els.slice(s.addedFrom), seq: s.seq };
    if (s.reorder) {
      els.length = 0;
      els.push(...s.reorder);
    }
    els.length = Math.min(els.length, s.addedFrom);
    for (const [idx, before] of s.changed) els[idx] = before;
    return inv;
  }
  undo() {
    const pg = this.pages[this.cur];
    const s = pg.undoStack.pop();
    if (!s) return false;
    const inv = this._invert(s);
    pg.redoStack.push(inv);
    return true;
  }
  redo() {
    const pg = this.pages[this.cur];
    const s = pg.redoStack.pop();
    if (!s) return false;
    const els = this.elements;
    // 다시 하기 전 상태를 되돌리기 기록으로 쌓는다
    const back = { changed: s.changed.map(([idx]) => [idx, els[idx] ? clone(els[idx]) : null]), addedFrom: s.addedFrom, reorder: s.reorder ? els.slice() : null, seq: s.seq };
    for (const [idx, after] of s.changed) if (after) els[idx] = after;
    if (s.reorder) {
      // s.reorder 는 되돌리기 전(= 다시 하면 되는) 순서
      els.length = 0;
      els.push(...s.reorder);
    }
    if (s.added && s.added.length) els.push(...s.added);
    pg.undoStack.push(back);
    return true;
  }
  // 29단계: 요소 편집과 쪽 추가/삭제/이름 바꾸기를 일어난 순서대로 되돌린다. 'edit' | 'page' | false
  undoAny() {
    const pg = this.pages[this.cur];
    const e = pg.undoStack[pg.undoStack.length - 1];
    const p = this.pageOps[this.pageOps.length - 1];
    if (!e && !p) return false;
    if (e && (!p || (e.seq || 0) >= p.seq)) return this.undo() ? 'edit' : false;
    if ((p.kind === 'remove') && this.pages.length >= MAX_PAGES) return false;
    this.pageOps.pop();
    this._applyPageOp(p, true);
    this.pageRedo.push(p);
    this.structDirty = true;
    return 'page';
  }
  redoAny() {
    const pg = this.pages[this.cur];
    const e = pg.redoStack[pg.redoStack.length - 1];
    const p = this.pageRedo[this.pageRedo.length - 1];
    if (!e && !p) return false;
    if (e && (!p || (e.seq || 0) <= p.seq)) return this.redo() ? 'edit' : false;
    if (p.kind === 'add' && this.pages.length >= MAX_PAGES) return false;
    this.pageRedo.pop();
    this._applyPageOp(p, false);
    this.pageOps.push(p);
    this.structDirty = true;
    return 'page';
  }
  _dropPage(page) {
    const i = this.pages.indexOf(page);
    if (i < 0 || this.pages.length <= 1) return;
    this.pages.splice(i, 1);
    if (this.cur === i) this.cur = Math.max(0, i - 1);
    else if (this.cur > i) this.cur--;
  }
  _putPage(page, index) {
    if (this.pages.includes(page)) return;
    const i = Math.max(0, Math.min(this.pages.length, index));
    this.pages.splice(i, 0, page);
    this.cur = i;
  }
  _applyPageOp(op, undo) {
    if (op.kind === 'add') {
      if (undo) this._dropPage(op.page);
      else this._putPage(op.page, op.index);
    } else if (op.kind === 'remove') {
      if (undo) this._putPage(op.page, op.index);
      else this._dropPage(op.page);
    } else if (op.kind === 'rename') {
      op.page.name = undo ? op.from : op.to;
      if (this.pages[0] === op.page) this.firstNameSet = true;
    }
  }
  // 한 번의 변경으로 묶는다(이미 묶음 안이면 그 안에서 그대로 실행)
  _run(fn) {
    if (this._tx) return fn();
    this._begin();
    let r;
    try {
      r = fn();
    } catch (e) {
      this.undoRollback();
      throw e;
    }
    this._commit();
    return r;
  }
  batch(fn) {
    return this._run(fn);
  }
  undoRollback() {
    const tx = this._tx;
    this._tx = null;
    if (!tx) return;
    this.elements.length = Math.min(this.elements.length, tx.addedFrom);
    for (const [idx, before] of tx.changed) this.elements[idx] = before;
    if (tx.reorder) {
      this.elements.length = 0;
      this.elements.push(...tx.reorder);
    }
  }

  // ---- 글 ----
  // 글을 고칠 수 있는 요소: text 요소, 또는 안에 글이 든 도형·선
  textTarget(el) {
    if (!isLive(el)) return null;
    if (el.type === 'text') return el;
    return this.boundText(el);
  }
  canEditText(el) {
    return !!this.textTarget(el) && !(isObj(el) && el.locked === true);
  }
  getText(el) {
    const tt = this.textTarget(el);
    return tt ? String(tt.text ?? '') : '';
  }
  setText(el, value) {
    const tt = this.textTarget(el);
    if (!tt || el.locked === true) return false;
    const s = String(value).replace(/\r\n?/g, '\n').slice(0, 5000);
    if (s === String(tt.text ?? '')) return false;
    return this._run(() => {
      this._touch(tt);
      tt.text = s;
      tt.originalText = s;
      const m = measureText(s, tt.fontSize, tt.lineHeight);
      tt.width = m.width;
      tt.height = m.height;
      return true;
    });
  }

  // ---- 이동 ----
  // 함께 움직이는 요소: 가장 바깥 그룹(groupIds 마지막)에 속한 요소 전부 + 도형 안 글
  moveSet(el) {
    if (!isLive(el)) return [];
    // 선택한 것이 도형 안 글이면 도형을 움직인다
    if (el.type === 'text' && el.containerId) {
      const c = this.byId(el.containerId);
      if (isLive(c)) el = c;
    }
    const set = new Set([el]);
    const g = Array.isArray(el.groupIds) && el.groupIds.length ? el.groupIds[el.groupIds.length - 1] : null;
    if (g != null) for (const e of this.elements) if (isLive(e) && Array.isArray(e.groupIds) && e.groupIds.includes(g)) set.add(e);
    for (const e of this.elements) if (isLive(e) && e.type === 'text' && e.containerId && [...set].some((s) => s.id === e.containerId)) set.add(e);
    return [...set];
  }
  // 여러 요소의 이동 단위 합집합
  moveSetMany(els) {
    const out = new Set();
    for (const e of els || []) for (const x of this.moveSet(e)) out.add(x);
    return [...out];
  }
  // 도형을 dx, dy 만큼 움직인다. 묶인 글과 같은 그룹이 같이 움직이고, 끝점이 이 도형에 묶인 화살표(움직이지 않는 것)는 그 끝점만 따라간다(binding 정보는 그대로).
  move(el, dx, dy) {
    return this.moveMany([el], dx, dy);
  }
  moveMany(els, dx, dy) {
    dx = num(dx);
    dy = num(dy);
    const set = this.moveSetMany(els).filter((e) => e.locked !== true);
    if (!set.length || (!dx && !dy)) return false;
    return this._run(() => {
      const ids = new Set(set.map((e) => e.id));
      for (const e of set) {
        this._touch(e);
        e.x = num(e.x) + dx;
        e.y = num(e.y) + dy;
      }
      for (const a of this.elements) {
        if (!isLive(a) || a.type !== 'arrow' || ids.has(a.id) || !Array.isArray(a.points) || a.points.length < 2) continue;
        const sb = a.startBinding && ids.has(a.startBinding.elementId);
        const eb = a.endBinding && ids.has(a.endBinding.elementId);
        if (!sb && !eb) continue;
        this._touch(a);
        const pts = a.points.map((p) => [num(p[0]), num(p[1])]);
        if (sb && eb) {
          a.x = num(a.x) + dx;
          a.y = num(a.y) + dy;
        } else if (sb) {
          a.x = num(a.x) + dx;
          a.y = num(a.y) + dy;
          for (let i = 1; i < pts.length; i++) pts[i] = [pts[i][0] - dx, pts[i][1] - dy];
          a.points = pts;
        } else {
          const l = pts.length - 1;
          pts[l] = [pts[l][0] + dx, pts[l][1] + dy];
          a.points = pts;
        }
        const xs = a.points.map((p) => num(p[0]));
        const ys = a.points.map((p) => num(p[1]));
        a.width = Math.max(...xs) - Math.min(...xs);
        a.height = Math.max(...ys) - Math.min(...ys);
      }
      return true;
    });
  }

  // ---- 추가 ----
  add(el) {
    return this.addMany([el])[0] || null;
  }
  addMany(list) {
    const ok = (list || []).filter((e) => isObj(e) && typeof e.id === 'string' && typeof e.type === 'string');
    if (!ok.length) return [];
    if (this.countAll() + ok.length > MAX_ELEMENTS) throw fail(t('요소가 너무 많습니다(최대 {max}개).', { max: MAX_ELEMENTS }));
    return this._run(() => {
      for (const e of ok) this.elements.push(e);
      return ok;
    });
  }

  // ---- 펜 ----
  // pts: 장면 좌표 [[x,y],...]. 가까운 점은 줄인다. 만든 요소를 돌려준다(점이 없으면 null).
  addStroke(pts, { color = '#1e1e1e', width = 2, opacity = 100 } = {}) {
    const clean = [];
    for (const p of pts || []) {
      if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      const q = clean[clean.length - 1];
      if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) >= 1.5) clean.push([Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]);
    }
    if (!clean.length) return null;
    let use = clean;
    if (use.length > MAX_STROKE_POINTS) {
      const step = use.length / MAX_STROKE_POINTS;
      use = Array.from({ length: MAX_STROKE_POINTS }, (_, i) => clean[Math.floor(i * step)]);
      use[use.length - 1] = clean[clean.length - 1];
    }
    const [x0, y0] = use[0];
    const points = use.map(([x, y]) => [Math.round((x - x0) * 100) / 100, Math.round((y - y0) * 100) / 100]);
    if (points.length === 1) points.push([0.1, 0.1]);
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    return this._run(() => {
      const el = {
        id: newId(),
        type: 'freedraw',
        x: x0,
        y: y0,
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
        angle: 0,
        strokeColor: COLOR_RE.test(color) ? color : '#1e1e1e',
        backgroundColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth: Math.max(1, Math.min(40, num(width, 2))),
        strokeStyle: 'solid',
        roughness: 0,
        opacity: Math.max(1, Math.min(100, num(opacity, 100))),
        groupIds: [],
        frameId: null,
        index: null,
        roundness: null,
        seed: rnd(),
        version: 1,
        versionNonce: rnd(),
        isDeleted: false,
        boundElements: null,
        updated: Date.now(),
        link: null,
        locked: false,
        points,
        pressures: [],
        simulatePressure: true,
        lastCommittedPoint: null,
      };
      this.elements.push(el);
      return el;
    });
  }

  // ---- 삭제 ----
  // isDeleted:true 로 표시만 한다(배열에서 빼지 않음). 안의 글도 같이 지우고, 이 도형에 묶인 화살표의 binding 은 비운다.
  remove(el) {
    return this.removeMany([el]);
  }
  removeMany(els) {
    const base = [...new Set((els || []).filter((e) => isLive(e) && e.locked !== true))];
    if (!base.length) return false;
    return this._run(() => {
      const targets = [];
      for (const el of base) {
        targets.push(el, ...this.elements.filter((e) => isLive(e) && e.type === 'text' && e.containerId === el.id));
      }
      const ids = new Set(targets.map((e) => e.id));
      for (const e of targets) {
        if (e.isDeleted === true) continue;
        this._touch(e);
        e.isDeleted = true;
      }
      for (const a of this.elements) {
        if (!isLive(a) || a.type !== 'arrow') continue;
        const s = a.startBinding && ids.has(a.startBinding.elementId);
        const e2 = a.endBinding && ids.has(a.endBinding.elementId);
        if (!s && !e2) continue;
        this._touch(a);
        if (s) a.startBinding = null;
        if (e2) a.endBinding = null;
      }
      return true;
    });
  }

  // ---- 스타일 ----
  // patch: { strokeColor, backgroundColor, strokeWidth, strokeStyle, opacity, fontSize, textAlign }. 바뀐 요소가 있으면 true.
  setStyle(els, patch) {
    const p = {};
    const colorOf = (v, allowTransparent) => (v === 'transparent' && allowTransparent ? 'transparent' : COLOR_RE.test(v) ? String(v).toLowerCase() : null);
    if ('strokeColor' in patch) { p.strokeColor = colorOf(patch.strokeColor, false); if (!p.strokeColor) throw fail(t('색은 #RRGGBB 형식이어야 합니다.')); }
    if ('backgroundColor' in patch) { p.backgroundColor = colorOf(patch.backgroundColor, true); if (!p.backgroundColor) throw fail(t('색은 #RRGGBB 형식이어야 합니다.')); }
    if ('strokeWidth' in patch) p.strokeWidth = Math.max(1, Math.min(16, Math.round(num(patch.strokeWidth, 2))));
    if ('strokeStyle' in patch) { if (!['solid', 'dashed', 'dotted'].includes(patch.strokeStyle)) throw fail(t('알 수 없는 선 모양입니다.')); p.strokeStyle = patch.strokeStyle; }
    if ('opacity' in patch) p.opacity = Math.max(5, Math.min(100, Math.round(num(patch.opacity, 100))));
    if ('fontSize' in patch) p.fontSize = Math.max(8, Math.min(120, Math.round(num(patch.fontSize, 20))));
    if ('textAlign' in patch) { if (!['left', 'center', 'right'].includes(patch.textAlign)) throw fail('align'); p.textAlign = patch.textAlign; }
    const targets = this.moveSetMany(els).filter((e) => e.locked !== true);
    if (!targets.length || !Object.keys(p).length) return false;
    return this._run(() => {
      let changed = false;
      for (const e of targets) {
        const isText = e.type === 'text';
        const own = {};
        for (const [k, v] of Object.entries(p)) {
          if (k === 'fontSize' || k === 'textAlign') { if (isText) own[k] = v; continue; }
          if (isText && k !== 'strokeColor' && k !== 'opacity') continue; // 글은 글자색과 투명도만
          if (e.type === 'freedraw' && k === 'strokeStyle') continue;
          own[k] = v;
        }
        // 도형에 글자 크기를 주면 안의 글에 적용(글은 이미 targets 에 들어 있어 따로 처리됨)
        if (!Object.keys(own).length || !Object.entries(own).some(([k, v]) => e[k] !== v)) continue;
        this._touch(e);
        Object.assign(e, own);
        if (isText && 'fontSize' in own) {
          const m = measureText(e.text, e.fontSize, e.lineHeight);
          e.width = m.width;
          e.height = m.height;
        }
        changed = true;
      }
      return changed;
    });
  }

  // 글이 없는 도형(사각형, 타원, 마름모, 닫힌 선)에 글을 넣는다(도형에 묶인 글 요소를 만든다). 만든 글 요소를 돌려준다.
  addBoundText(c, text, fontSize = 18) {
    if (!canBindText(c) || c.locked === true || this.boundText(c)) return null;
    const s = String(text).replace(/\r\n?/g, '\n').slice(0, 5000);
    if (!s) return null;
    return this._run(() => {
      this._touch(c);
      const m = measureText(s, fontSize, 1.25);
      const el = { id: newId(), type: 'text', x: num(c.x), y: num(c.y), width: m.width, height: m.height, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1, strokeStyle: 'solid', roughness: 0, opacity: 100, groupIds: Array.isArray(c.groupIds) ? [...c.groupIds] : [], frameId: null, index: null, roundness: null, seed: rnd(), version: 1, versionNonce: rnd(), isDeleted: false, boundElements: null, updated: Date.now(), link: null, locked: false, fontSize, fontFamily: 2, text: s, textAlign: 'center', verticalAlign: 'middle', containerId: c.id, originalText: s, autoResize: true, lineHeight: 1.25 };
      c.boundElements = [...(Array.isArray(c.boundElements) ? c.boundElements : []), { id: el.id, type: 'text' }];
      this.elements.push(el);
      return el;
    });
  }

  // ---- 순서(앞/뒤) ----
  // how: 'front' | 'back' | 'forward' | 'backward'
  reorder(els, how) {
    const sel = new Set(this.moveSetMany(els).filter((e) => e.locked !== true));
    if (!sel.size) return false;
    const arr = this.elements;
    const prev = arr.slice();
    let next;
    if (how === 'front') next = [...prev.filter((e) => !sel.has(e)), ...prev.filter((e) => sel.has(e))];
    else if (how === 'back') next = [...prev.filter((e) => sel.has(e)), ...prev.filter((e) => !sel.has(e))];
    else if (how === 'forward' || how === 'backward') {
      next = prev.slice();
      const step = how === 'forward' ? 1 : -1;
      const idxs = prev.map((e, i) => (sel.has(e) ? i : -1)).filter((i) => i >= 0);
      if (step > 0) idxs.reverse();
      for (const i of idxs) {
        // 살아 있는 이웃 하나를 건너뛴다
        let j = i + step;
        while (j >= 0 && j < next.length && (!isLive(next[j]) || sel.has(next[j]))) {
          if (sel.has(next[j])) { j = -1; break; }
          j += step;
        }
        if (j < 0 || j >= next.length) continue;
        const [x] = next.splice(next.indexOf(prev[i]), 1);
        const at = next.indexOf(prev[j]);
        next.splice(step > 0 ? at + 1 : at, 0, x);
      }
    } else return false;
    if (next.every((e, i) => e === prev[i])) return false;
    return this._run(() => {
      this._tx.reorder = prev;
      arr.length = 0;
      arr.push(...next);
      for (const e of sel) { e.version = Math.max(0, num(e.version, 0)) + 1; e.versionNonce = rnd(); e.updated = Date.now(); }
      return true;
    });
  }

  // ---- 그룹, 잠금 ----
  group(els) {
    const set = this.moveSetMany(els).filter((e) => e.locked !== true);
    const units = new Set(set.filter((e) => !(e.type === 'text' && e.containerId)).map((e) => (Array.isArray(e.groupIds) && e.groupIds.length ? 'g:' + e.groupIds[e.groupIds.length - 1] : e.id)));
    if (units.size < 2) return false;
    const gid = newId();
    return this._run(() => {
      for (const e of set) {
        this._touch(e);
        e.groupIds = [...(Array.isArray(e.groupIds) ? e.groupIds : []), gid];
      }
      return gid;
    });
  }
  ungroup(els) {
    const gids = new Set();
    for (const e of this.moveSetMany(els)) if (Array.isArray(e.groupIds) && e.groupIds.length) gids.add(e.groupIds[e.groupIds.length - 1]);
    if (!gids.size) return false;
    return this._run(() => {
      for (const e of this.elements) {
        if (!isLive(e) || !Array.isArray(e.groupIds)) continue;
        if (!e.groupIds.some((g) => gids.has(g))) continue;
        this._touch(e);
        e.groupIds = e.groupIds.filter((g) => !gids.has(g));
      }
      return true;
    });
  }
  hasGroup(els) {
    return this.moveSetMany(els).some((e) => Array.isArray(e.groupIds) && e.groupIds.length > 0);
  }
  setLocked(els, on) {
    const set = this.moveSetMany(els).filter((e) => (e.locked === true) !== !!on);
    if (!set.length) return false;
    return this._run(() => {
      for (const e of set) {
        this._touch(e);
        e.locked = !!on;
      }
      return true;
    });
  }

  // ---- 복제 ----
  // 이동 단위 전체를 (dx, dy) 옆에 복제하고 새 요소 목록을 돌려준다. 그룹, 도형 안 글, 서로 묶인 화살표 연결은 새 요소끼리 다시 잇는다.
  duplicate(els, dx = 24, dy = 24) {
    const set = this.moveSetMany(els);
    if (!set.length) return [];
    if (this.countAll() + set.length > MAX_ELEMENTS) throw fail(t('요소가 너무 많습니다(최대 {max}개).', { max: MAX_ELEMENTS }));
    const made = reissue(set, dx, dy);
    return this._run(() => {
      for (const c of made) this.elements.push(c);
      return made;
    });
  }

  // ---- 29단계: 크기 조절, 회전 ----
  // 선택한 요소들의 틀: { box, angle, els }. 요소 하나(그 안 글 포함)면 그 요소의 회전 각도를 따르고, 여러 개(그룹 포함)면 각도 0 의 묶음 상자.
  // 잠긴 요소가 하나라도 있거나 선택이 비면 null.
  selectionFrame(els) {
    const set = this.moveSetMany(els);
    if (!set.length || set.some((e) => e.locked === true)) return null;
    const main = set.filter((e) => !(e.type === 'text' && e.containerId));
    if (!main.length) return null;
    const box = unionBox(main.map(boxOf));
    if (!box) return null;
    const angle = main.length === 1 ? normAngle(num(main[0].angle)) : 0;
    return { box, angle, els: main };
  }
  // 틀을 oldBox 에서 newBox 로 바꾸는 비율로 선택한 요소들을 키우거나 줄인다(표준 필드 x, y, width, height, points 만 바꾼다).
  resizeSelection(els, oldBox, newBox) {
    const fr = this.selectionFrame(els);
    if (!fr || !oldBox || !newBox) return false;
    if (!(newBox.w >= MIN_SIZE || oldBox.w < 1e-9) || !(newBox.h >= MIN_SIZE || oldBox.h < 1e-9)) return false;
    const sx = oldBox.w > 1e-9 ? newBox.w / oldBox.w : 1;
    const sy = oldBox.h > 1e-9 ? newBox.h / oldBox.h : 1;
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return false;
    if (Math.abs(sx - 1) < 1e-9 && Math.abs(sy - 1) < 1e-9 && Math.abs(newBox.x - oldBox.x) < 1e-9 && Math.abs(newBox.y - oldBox.y) < 1e-9) return false;
    const r2 = (v) => Math.round(v * 100) / 100;
    return this._run(() => {
      for (const e of fr.els) {
        this._touch(e);
        e.x = r2(newBox.x + (num(e.x) - oldBox.x) * sx);
        e.y = r2(newBox.y + (num(e.y) - oldBox.y) * sy);
        if (Array.isArray(e.points) && e.points.length) {
          e.points = e.points.map((p) => (Array.isArray(p) ? [r2(num(p[0]) * sx), r2(num(p[1]) * sy)] : p));
          const b = boxOf({ ...e, x: 0, y: 0 });
          e.width = r2(b.w);
          e.height = r2(b.h);
        } else if (e.type === 'text') {
          const fs = Math.max(8, Math.min(120, Math.round(num(e.fontSize, 20) * ((sx + sy) / 2))));
          e.fontSize = fs;
          const m = measureText(e.text, fs, e.lineHeight);
          e.width = m.width;
          e.height = m.height;
        } else {
          e.width = r2(num(e.width) * sx);
          e.height = r2(num(e.height) * sy);
        }
      }
      // 크기를 바꾼 도형에 붙은 화살표 끝을 같은 비율로 옮긴다(도형 위 같은 자리에 붙어 있도록)
      const ids = new Set(fr.els.map((e) => e.id));
      const mapX = (X) => newBox.x + (X - oldBox.x) * sx;
      const mapY = (Y) => newBox.y + (Y - oldBox.y) * sy;
      for (const a of this.elements) {
        if (!isLive(a) || a.type !== 'arrow' || ids.has(a.id) || !Array.isArray(a.points) || a.points.length < 2) continue;
        const sb = a.startBinding && ids.has(a.startBinding.elementId);
        const eb = a.endBinding && ids.has(a.endBinding.elementId);
        if (!sb && !eb) continue;
        this._touch(a);
        const ax = num(a.x);
        const ay = num(a.y);
        const abs = a.points.map((p) => [ax + num(p[0]), ay + num(p[1])]);
        const l = abs.length - 1;
        if (sb) abs[0] = [mapX(abs[0][0]), mapY(abs[0][1])];
        if (eb) abs[l] = [mapX(abs[l][0]), mapY(abs[l][1])];
        a.x = r2(abs[0][0]);
        a.y = r2(abs[0][1]);
        a.points = abs.map((p) => [r2(p[0] - abs[0][0]), r2(p[1] - abs[0][1])]);
        const xs = a.points.map((p) => p[0]);
        const ys = a.points.map((p) => p[1]);
        a.width = r2(Math.max(...xs) - Math.min(...xs));
        a.height = r2(Math.max(...ys) - Math.min(...ys));
      }
      return true;
    });
  }
  // 선택한 요소들을 center(장면 좌표) 둘레로 delta 라디안 돌린다. 요소마다 angle 을 더하고 중심을 같이 돌린다. 도형 안 글은 도형 각도를 따른다.
  rotateSelection(els, delta, center) {
    const fr = this.selectionFrame(els);
    delta = num(delta);
    if (!fr || !center || Math.abs(delta) < 1e-9) return false;
    return this._run(() => {
      for (const e of fr.els) {
        this._touch(e);
        const b = boxOf(e);
        const c = boxCenterOf(b);
        const [rx, ry] = rot(c.x - center.x, c.y - center.y, delta);
        const nx = center.x + rx;
        const ny = center.y + ry;
        e.x = Math.round((num(e.x) + (nx - c.x)) * 100) / 100;
        e.y = Math.round((num(e.y) + (ny - c.y)) * 100) / 100;
        e.angle = Math.round(normAngle(num(e.angle) + delta) * 1e6) / 1e6;
        for (const t2 of this.elements) {
          if (isLive(t2) && t2.type === 'text' && t2.containerId === e.id) {
            this._touch(t2);
            t2.angle = e.angle;
          }
        }
      }
      return true;
    });
  }

  // ---- 29단계: 복사, 붙여넣기 ----
  // 선택한 요소(이동 단위 전체)를 Excalidraw 클립보드 JSON 글로 만든다.
  clipboardJson(els) {
    const set = this.moveSetMany(els);
    if (!set.length) return '';
    const files = {};
    for (const e of set) if (e.type === 'image' && typeof e.fileId === 'string' && isObj(this.files[e.fileId])) files[e.fileId] = this.files[e.fileId];
    return JSON.stringify({ type: CLIP_TYPE, version: 2, source: 'alldoc', elements: set.map((e) => clone(e)), files });
  }
  // parseClipboard 결과를 지금 쪽에 붙인다(새 id, 새 그룹 id). (dx, dy) 만큼 옆에. 만든 요소 목록을 돌려준다.
  pasteClipboard(parsed, dx = 24, dy = 24) {
    if (!parsed || !Array.isArray(parsed.elements) || !parsed.elements.length) return [];
    if (this.countAll() + parsed.elements.length > MAX_ELEMENTS) throw fail(t('요소가 너무 많습니다(최대 {max}개).', { max: MAX_ELEMENTS }));
    const made = reissue(parsed.elements, dx, dy);
    const src = isObj(parsed.files) ? parsed.files : {};
    const okFile = (f) => isObj(f) && typeof f.dataURL === 'string' && f.dataURL.length <= 8 * 1024 * 1024 && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]*$/.test(f.dataURL);
    for (const e of made) {
      if (e.type !== 'image' || typeof e.fileId !== 'string') continue;
      if (isObj(this.files[e.fileId])) continue;
      if (okFile(src[e.fileId])) {
        if (!isObj(this.data.files)) this.data.files = {};
        this.data.files[e.fileId] = clone(src[e.fileId]);
        this.structDirty = true;
      }
    }
    return this._run(() => {
      for (const c of made) this.elements.push(c);
      return made;
    });
  }

  // 지금 쪽 내용의 대략적인 경계(새 요소를 놓을 자리 계산용)
  contentBounds() {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const e of this.elements) {
      if (!isLive(e)) continue;
      let ax = num(e.x);
      let ay = num(e.y);
      let bx = ax + num(e.width);
      let by = ay + num(e.height);
      if (Array.isArray(e.points)) for (const p of e.points) if (Array.isArray(p)) { bx = Math.max(bx, ax + num(p[0])); by = Math.max(by, ay + num(p[1])); ax = Math.min(ax, num(e.x) + num(p[0])); ay = Math.min(ay, num(e.y) + num(p[1])); }
      x0 = Math.min(x0, ax, bx);
      y0 = Math.min(y0, ay, by);
      x1 = Math.max(x1, ax, bx);
      y1 = Math.max(y1, ay, by);
    }
    return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }

  // ---- 저장 ----
  save() {
    // 0번 쪽은 항상 표준 elements, 나머지는 확장 키(쪽이 하나뿐이면 확장 키를 만들지 않는다)
    this.data.elements = this.pages[0].elements;
    if (this.pages.length > 1) {
      this.data.alldocPages = this.pages.slice(1).map((p) => ({ name: p.name, elements: p.elements }));
      this.data.alldocFirstPage = this.pages[0].name;
    } else {
      delete this.data.alldocPages;
      if (this.firstNameSet) this.data.alldocFirstPage = this.pages[0].name;
      else delete this.data.alldocFirstPage;
    }
    const ind = this.fmt.indent;
    let s = JSON.stringify(this.data, null, ind || undefined);
    if (this.fmt.eol === '\r\n' && ind) s = s.replace(/\n/g, '\r\n');
    for (const p of this.pages) p.cleanLen = p.undoStack.length;
    this.structDirty = false;
    return new TextEncoder().encode((this.fmt.bom ? '﻿' : '') + s);
  }
}
