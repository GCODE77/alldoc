// PDF 글자 찾기 계산(28단계, 자체 설계). DOM 이 없고 pdf.js 도 부르지 않는다(Node 시험 가능).
// pdf.js 의 getTextContent() 항목 [{str, transform:[a,b,c,d,e,f], width, height, hasEOL}] 을 받아
// 쪽 전체 글, 찾은 자리(글 위치), 쪽 크기에 대한 비율 상자(0~1)를 돌려준다. 회전하지 않은 쪽만 상자를 만든다.

import { axisAngle, localRect, displayRect, displaySize, normRot, textFrame, frameRect, frameQuad, quadBox } from './edit34.js';

export const MAX_HITS = 2000;

export function pageText(items) {
  let text = '';
  const spans = [];
  for (const it of items || []) {
    if (!it || typeof it.str !== 'string') continue;
    spans.push({ start: text.length, len: it.str.length, it });
    text += it.str;
    if (it.hasEOL) text += ' ';
  }
  return { text, spans };
}

// 대소문자 구분 없이 겹치지 않게 모두 찾는다
export function findAll(text, query, max = MAX_HITS) {
  const q = String(query || '');
  if (!q.trim()) return [];
  let hay = text.toLowerCase();
  let needle = q.toLowerCase();
  if (hay.length !== text.length) {
    hay = text;
    needle = q;
  }
  const out = [];
  let from = 0;
  while (out.length < max) {
    const i = hay.indexOf(needle, from);
    if (i < 0) break;
    out.push({ start: i, end: i + needle.length });
    from = i + Math.max(1, needle.length);
  }
  return out;
}

const fin = (n) => (Number.isFinite(n) ? n : 0);
const clamp01 = (n) => Math.max(0, Math.min(1, n));

// 글 범위 [start, end) 가 겹치는 항목마다 상자 하나(쪽 너비/높이에 대한 비율). view 는 쪽의 [x0, y0, x1, y1].
// 37C: rot(쪽 회전)을 주거나 글이 90, 180, 270 도로 돌아 있으면 화면(회전 적용) 기준 비율 상자를 만든다.
export function boxesOf(spans, start, end, view, rot = 0) {
  const R = normRot(rot);
  const pw = view[2] - view[0];
  const ph = view[3] - view[1];
  if (!(pw > 0) || !(ph > 0)) return [];
  const out = [];
  for (const sp of spans) {
    const a = Math.max(start, sp.start) - sp.start;
    const b = Math.min(end, sp.start + sp.len) - sp.start;
    if (b <= a || sp.len <= 0) continue;
    const it = sp.it;
    const tr = Array.isArray(it.transform) ? it.transform : [1, 0, 0, 1, 0, 0];
    const ang = tr.every(Number.isFinite) ? axisAngle(tr[0], tr[1], tr[2], tr[3]) : null;
    // 38C: 기울어진, 비스듬한 글은 글 행렬 틀로 화면 경계 상자를 만든다(회전된 쪽과 회전 없는 쪽 모두)
    // 39C: 거울 행렬 글도 상자를 만든다
    const fr = ang == null && tr.every(Number.isFinite) ? textFrame(tr, { mirror: true }) : null;
    if (R || ang || fr) {
      if (ang == null && !fr) continue; // 납작하거나 거울인 행렬은 상자를 만들지 않는다
      const ds = displaySize(view, R);
      const sz = fr ? fr.size : Math.hypot(tr[2], tr[3]) || Math.abs(fin(it.height)) || 10;
      const wd = fin(it.width);
      const u1 = (wd * a) / sp.len, u2 = (wd * b) / sp.len;
      const r = displayRect(view, R, fr ? frameRect(tr, u1, -sz * 0.25, u2, sz * 0.85, { mirror: true }) : localRect(ang, tr[4], tr[5], u1, -sz * 0.25, u2, sz * 0.85));
      const l = clamp01(r.X / ds.width), tp = clamp01(r.Y / ds.height);
      const box = { l, t: tp, w: Math.min(1 - l, Math.max(0.002, r.w / ds.width)), h: Math.min(1 - tp, Math.max(0.002, r.h / ds.height)) };
      // 39C: 기울어진, 비스듬한, 거울 글은 실제 글 틀(돌리고 기울인 상자)도 담는다. l, w 는 화면 너비, t, h 는 화면 높이에 대한 비율, m 은 CSS 행렬.
      if (fr) {
        const qb = quadBox(view, R, frameQuad(tr, u1, -sz * 0.25, u2, sz * 0.85, { mirror: true }));
        if (qb) box.q = { l: qb.X / ds.width, t: qb.Y / ds.height, w: Math.max(0.002, qb.w / ds.width), h: Math.max(0.002, qb.h / ds.height), m: qb.m };
      }
      out.push(box);
      continue;
    }
    const h = Math.abs(fin(it.height)) || Math.abs(fin(tr[3])) || 10;
    const x = fin(tr[4]) + (fin(it.width) * a) / sp.len;
    const w = (fin(it.width) * (b - a)) / sp.len;
    const yTop = fin(tr[5]) + h * 0.85;
    const l = clamp01((x - view[0]) / pw);
    const tp = clamp01((view[3] - yTop) / ph);
    out.push({ l, t: tp, w: Math.min(1 - l, Math.max(0.002, w / pw)), h: Math.min(1 - tp, Math.max(0.002, (h * 1.1) / ph)) });
  }
  return out;
}

// 쪽 번호 입력 해석: 1..n 안의 정수만(공백 허용), 아니면 null
export function parsePageNo(s, n) {
  const m = /^\s*(\d{1,6})\s*$/.exec(String(s == null ? '' : s));
  if (!m) return null;
  const v = Number(m[1]);
  return v >= 1 && v <= n ? v - 1 : null;
}
