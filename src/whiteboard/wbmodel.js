// 화이트보드(.excalidraw JSON) 모델 (13단계). DOM 에 의존하지 않아 node 시험에서 그대로 쓴다.
// 원칙: 원본 JSON 의 모든 필드를 그대로 들고 있고, 사용자가 건드린 요소만 바꾼다. 지운 요소(isDeleted)와 모르는 요소도 저장 때 그대로 나간다.
// 요소 수 정의: elements 배열에서 isDeleted 가 true 가 아닌 객체 전부(글, 도형, 선, 그림, 모르는 종류 포함, 도형 안 글 포함).
import { t } from '../common/i18n.js';
export const WB_MIME = 'application/vnd.excalidraw+json';
export const MAX_BYTES = 16 * 1024 * 1024;
export const MAX_ELEMENTS = 20000;
export const MAX_UNDO = 100;
export const MAX_STROKE_POINTS = 3000;

export const SHAPES = new Set(['rectangle', 'ellipse', 'diamond']);
export const DRAWN = new Set(['rectangle', 'ellipse', 'diamond', 'line', 'arrow', 'text', 'freedraw']);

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
function newId() {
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
  if (data.elements.length > MAX_ELEMENTS) throw fail(t('요소가 너무 많아 열 수 없습니다(최대 {max}개).', { max: MAX_ELEMENTS }));
  const indent = /^\{\r?\n(\t| +)"/.exec(text);
  const eol = /\r\n/.test(text.slice(0, 2000)) ? '\r\n' : '\n';
  return new Whiteboard(data, { bom, indent: indent ? (indent[1] === '\t' ? '\t' : indent[1].length) : 0, eol, name });
}

class Whiteboard {
  constructor(data, fmt) {
    this.data = data;
    this.fmt = fmt;
    this.elements = data.elements;
    this.undoStack = [];
    this.cleanLen = 0;
    this._tx = null;
  }

  get files() {
    return isObj(this.data.files) ? this.data.files : {};
  }
  get dirty() {
    return this.undoStack.length !== this.cleanLen;
  }
  get canUndo() {
    return this.undoStack.length > 0;
  }
  live() {
    return this.elements.filter(isLive);
  }
  count() {
    return this.live().length;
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

  // ---- 변경 묶음(되돌리기 단위) ----
  _begin() {
    this._tx = { changed: new Map(), addedFrom: this.elements.length };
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
    if (!tx.changed.size && this.elements.length === tx.addedFrom) return false;
    this.undoStack.push({ changed: [...tx.changed.entries()], addedFrom: tx.addedFrom });
    if (this.undoStack.length > MAX_UNDO) {
      this.undoStack.shift();
      this.cleanLen = this.cleanLen > 0 ? this.cleanLen - 1 : -1;
    }
    return true;
  }
  undo() {
    const s = this.undoStack.pop();
    if (!s) return false;
    this.elements.length = Math.min(this.elements.length, s.addedFrom);
    for (const [idx, before] of s.changed) this.elements[idx] = before;
    return true;
  }
  _run(fn) {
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
  undoRollback() {
    const tx = this._tx;
    this._tx = null;
    if (!tx) return;
    this.elements.length = Math.min(this.elements.length, tx.addedFrom);
    for (const [idx, before] of tx.changed) this.elements[idx] = before;
  }

  // ---- 글 ----
  // 글을 고칠 수 있는 요소: text 요소, 또는 안에 글이 든 도형·선
  textTarget(el) {
    if (!isLive(el)) return null;
    if (el.type === 'text') return el;
    return this.boundText(el);
  }
  canEditText(el) {
    return !!this.textTarget(el);
  }
  getText(el) {
    const t = this.textTarget(el);
    return t ? String(t.text ?? '') : '';
  }
  setText(el, value) {
    const t = this.textTarget(el);
    if (!t) return false;
    const s = String(value).replace(/\r\n?/g, '\n').slice(0, 5000);
    if (s === String(t.text ?? '')) return false;
    return this._run(() => {
      this._touch(t);
      t.text = s;
      t.originalText = s;
      const m = measureText(s, t.fontSize, t.lineHeight);
      t.width = m.width;
      t.height = m.height;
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
  // 도형을 dx, dy 만큼 움직인다. 묶인 글과 같은 그룹이 같이 움직이고, 끝점이 이 도형에 묶인 화살표(움직이지 않는 것)는 그 끝점만 따라간다(binding 정보는 그대로).
  move(el, dx, dy) {
    dx = num(dx);
    dy = num(dy);
    const set = this.moveSet(el);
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

  // ---- 펜 ----
  // pts: 장면 좌표 [[x,y],...]. 가까운 점은 줄인다. 만든 요소를 돌려준다(점이 없으면 null).
  addStroke(pts, { color = '#1e1e1e', width = 2 } = {}) {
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
        strokeColor: color,
        backgroundColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth: width,
        strokeStyle: 'solid',
        roughness: 0,
        opacity: 100,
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
    if (!isLive(el)) return false;
    return this._run(() => {
      const targets = [el, ...this.elements.filter((e) => isLive(e) && e.type === 'text' && e.containerId === el.id)];
      const ids = new Set(targets.map((e) => e.id));
      for (const e of targets) {
        this._touch(e);
        e.isDeleted = true;
      }
      for (const a of this.elements) {
        if (!isLive(a) || a.type !== 'arrow') continue;
        const s = a.startBinding && ids.has(a.startBinding.elementId);
        const t = a.endBinding && ids.has(a.endBinding.elementId);
        if (!s && !t) continue;
        this._touch(a);
        if (s) a.startBinding = null;
        if (t) a.endBinding = null;
      }
      return true;
    });
  }

  // ---- 저장 ----
  save() {
    const ind = this.fmt.indent;
    let s = JSON.stringify(this.data, null, ind || undefined);
    if (this.fmt.eol === '\r\n' && ind) s = s.replace(/\n/g, '\r\n');
    this.cleanLen = this.undoStack.length;
    return new TextEncoder().encode((this.fmt.bom ? '﻿' : '') + s);
  }
}
