// 35C 글 고치기: 고친 글 조각을 쪽 내용 흐름(content stream)에서 실제로 지운다.
// 내용 흐름을 풀어(Flate 등) 글 그리기 연산자(Tj, TJ, ', ")를 차례로 따라가며 글 행렬로 시작 위치를 계산하고,
// 글꼴의 ToUnicode(없으면 단순 글꼴의 라틴 문자)로 글을 풀어 pdf.js 글 조각(위치, 글)과 맞춘다.
// 맞는 연산자만 바이트 단위로 바꾸고 나머지 바이트는 그대로 둔다. 안전하게 찾지 못하면 아무것도 바꾸지 않고 이유를 돌려준다
// (호출하는 쪽이 흰 상자로 덮는 방식으로 대신한다). DOM 에 의존하지 않아 Node 시험이 된다.
import { PDFName, PDFArray, PDFDict, PDFRawStream, PDFStream, PDFNumber, PDFRef, decodePDFRawStream } from 'pdf-lib';

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);

// ---------- 낱말 나누기(바이트 위치를 기억) ----------
function lex(b) {
  const toks = [];
  let i = 0;
  const n = b.length;
  while (i < n) {
    const c = b[i];
    if (WS.has(c)) { i++; continue; }
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; }
    const s = i;
    if (c === 40) {
      let depth = 1;
      const out = [];
      i++;
      while (i < n && depth > 0) {
        const d = b[i];
        if (d === 92) {
          const e = b[i + 1];
          i += 2;
          if (e === 110) out.push(10);
          else if (e === 114) out.push(13);
          else if (e === 116) out.push(9);
          else if (e === 98) out.push(8);
          else if (e === 102) out.push(12);
          else if (e === 13) { if (b[i] === 10) i++; }
          else if (e === 10) { /* 줄 이음 */ }
          else if (e >= 48 && e <= 55) {
            let v = e - 48;
            for (let k = 0; k < 2 && b[i] >= 48 && b[i] <= 55; k++) v = v * 8 + (b[i++] - 48);
            out.push(v & 255);
          } else if (e !== undefined) out.push(e);
          continue;
        }
        if (d === 40) depth++;
        else if (d === 41) { depth--; if (depth === 0) { i++; break; } }
        out.push(d);
        i++;
      }
      toks.push({ k: 'str', v: Uint8Array.from(out), s, e: i });
      continue;
    }
    if (c === 60 && b[i + 1] === 60) { toks.push({ k: '<<', s, e: i + 2 }); i += 2; continue; }
    if (c === 62 && b[i + 1] === 62) { toks.push({ k: '>>', s, e: i + 2 }); i += 2; continue; }
    if (c === 60) {
      i++;
      let hex = '';
      while (i < n && b[i] !== 62) { const ch = String.fromCharCode(b[i]); if (/[0-9a-fA-F]/.test(ch)) hex += ch; i++; }
      i++;
      if (hex.length % 2) hex += '0';
      const v = new Uint8Array(hex.length / 2);
      for (let k = 0; k < v.length; k++) v[k] = parseInt(hex.substr(k * 2, 2), 16);
      toks.push({ k: 'str', v, s, e: i });
      continue;
    }
    if (c === 91 || c === 93 || c === 123 || c === 125) { toks.push({ k: String.fromCharCode(c), s, e: i + 1 }); i++; continue; }
    if (c === 62 || c === 41) { i++; continue; } // 짝 없는 닫힘은 건너뜀
    if (c === 47) {
      i++;
      while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
      const raw = String.fromCharCode(...b.subarray(s + 1, i)).replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
      toks.push({ k: 'name', v: raw, s, e: i });
      continue;
    }
    while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
    const word = String.fromCharCode(...b.subarray(s, i));
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) toks.push({ k: 'num', v: parseFloat(word), s, e: i });
    else {
      toks.push({ k: 'op', v: word, s, e: i });
      if (word === 'ID') {
        // 인라인 그림 자료: 공백 하나 뒤부터 공백+EI+공백(또는 끝) 까지 건너뛴다
        let j = i + 1;
        while (j < n) {
          if (b[j] === 69 && b[j + 1] === 73 && WS.has(b[j - 1]) && (j + 2 >= n || WS.has(b[j + 2]))) break;
          j++;
        }
        toks.push({ k: 'op', v: 'EI', s: j, e: Math.min(n, j + 2) });
        i = j + 2;
      }
    }
  }
  return toks;
}

// 낱말 -> 연산 목록 [{op, args, s, e}] (s: 첫 피연산자 시작, e: 연산자 끝)
function parseOps(b) {
  const toks = lex(b);
  const ops = [];
  let stack = [];
  const ctx = [];
  let start = -1;
  for (const tk of toks) {
    if (start < 0) start = tk.s;
    if (tk.k === '[' || tk.k === '<<') { ctx.push({ kind: tk.k, items: [] }); continue; }
    if (tk.k === ']' || tk.k === '>>') {
      const top = ctx.pop();
      const val = top ? { k: top.kind === '[' ? 'arr' : 'dict', v: top.items } : { k: 'bad' };
      if (ctx.length) ctx[ctx.length - 1].items.push(val);
      else stack.push(val);
      continue;
    }
    if (ctx.length) { ctx[ctx.length - 1].items.push(tk); continue; }
    if (tk.k === 'op' && !['true', 'false', 'null'].includes(tk.v)) {
      ops.push({ op: tk.v, args: stack, s: start, e: tk.e });
      stack = [];
      start = -1;
      continue;
    }
    stack.push(tk);
  }
  return ops;
}

// ---------- 행렬 ----------
const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const ID = [1, 0, 0, 1, 0, 0];
// 글 행렬이 0, 90, 180, 270 도 회전(뒤집기, 기울임 없음)이면 그 각도, 아니면 null
const unit = (x, y) => { const h = Math.hypot(x, y) || 1; return [x / h, y / h]; };
// 38C: 두 글 행렬의 진행 방향과 위쪽 방향이 같은지(크기는 보지 않는다)
function sameShape(m, w) {
  if (!m || !w) return false;
  const a = unit(m[0], m[1]), b = unit(w[0], w[1]), c = unit(m[2], m[3]), d = unit(w[2], w[3]);
  return a[0] * b[0] + a[1] * b[1] > 0.999 && c[0] * d[0] + c[1] * d[1] > 0.999;
}
function axisOf(m) {
  const s = Math.hypot(m[0], m[1]);
  if (!(s > 0) || Math.abs(Math.hypot(m[2], m[3]) - s) > s * 0.02) return null;
  const tol = s * 1e-3;
  if (Math.abs(m[1]) < tol && Math.abs(m[2]) < tol) return m[0] > 0 && m[3] > 0 ? 0 : m[0] < 0 && m[3] < 0 ? 180 : null;
  if (Math.abs(m[0]) < tol && Math.abs(m[3]) < tol) return m[1] > 0 && m[2] < 0 ? 90 : m[1] < 0 && m[2] > 0 ? 270 : null;
  return null;
}

// ---------- 글꼴 ----------
function lookup(doc, o) {
  return o instanceof PDFRef ? doc.context.lookup(o) : o;
}
function streamBytes(doc, s) {
  s = lookup(doc, s);
  if (s instanceof PDFRawStream) return decodePDFRawStream(s).decode();
  if (s instanceof PDFStream && typeof s.getUnencodedContents === 'function') return s.getUnencodedContents();
  throw new Error('stream');
}
const nameOf = (doc, d, key) => {
  const v = d ? lookup(doc, d.get(PDFName.of(key))) : null;
  return v instanceof PDFName ? v.decodeText() : null;
};
const numsOf = (doc, a) => {
  a = lookup(doc, a);
  if (!(a instanceof PDFArray)) return null;
  return a.asArray().map((x) => { x = lookup(doc, x); return x instanceof PDFNumber ? x.asNumber() : x instanceof PDFArray ? numsOf(doc, x) : null; });
};

// ToUnicode CMap 읽기 -> { len, map }
export function parseToUnicode(text) {
  const map = new Map();
  const lens = new Set();
  const hex = (h) => h.replace(/[<>\s]/g, '');
  const u16 = (h) => {
    h = hex(h);
    let s = '';
    for (let k = 0; k + 4 <= h.length; k += 4) s += String.fromCharCode(parseInt(h.substr(k, 4), 16));
    if (h.length === 2) s = String.fromCharCode(parseInt(h, 16));
    return s;
  };
  for (const m of text.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g)) {
    for (const r of m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) lens.add(r[1].length / 2);
  }
  for (const m of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const r of m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) { map.set(parseInt(r[1], 16), u16(r[2])); lens.add(r[1].length / 2); }
  }
  for (const m of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const r of m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(\[[^\]]*\]|<[0-9a-fA-F]*>)/g)) {
      const lo = parseInt(r[1], 16), hi = parseInt(r[2], 16);
      lens.add(r[1].length / 2);
      if (hi - lo > 65535) continue;
      if (r[3][0] === '[') {
        const list = [...r[3].matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => u16(x[1]));
        list.forEach((s, k) => { if (lo + k <= hi) map.set(lo + k, s); });
      } else {
        const base = hex(r[3]);
        const head = base.slice(0, -4), last = parseInt(base.slice(-4) || '0', 16);
        for (let c = lo; c <= hi; c++) map.set(c, u16(head) + String.fromCharCode(last + (c - lo)));
      }
    }
  }
  return { len: lens.size === 1 ? [...lens][0] : lens.size === 0 ? null : 0, map };
}

// 글꼴 사전 -> { ok, why, len, decode(code)->글|null, width(code)->천분율|null }
function fontInfo(doc, fdict) {
  fdict = lookup(doc, fdict);
  if (!(fdict instanceof PDFDict)) return { ok: false, why: 'font' };
  const sub = nameOf(doc, fdict, 'Subtype');
  if (sub === 'Type3') return { ok: false, why: 'type3' };
  let tu = null;
  const tuObj = fdict.get(PDFName.of('ToUnicode'));
  if (tuObj) {
    try { tu = parseToUnicode(new TextDecoder('latin1').decode(streamBytes(doc, tuObj))); } catch { tu = null; }
  }
  if (sub === 'Type0') {
    const enc = nameOf(doc, fdict, 'Encoding');
    if (enc !== 'Identity-H' && enc !== 'Identity-V') return { ok: false, why: 'encoding' };
    if (!tu || (tu.len !== null && tu.len !== 2)) return { ok: false, why: 'tounicode' };
    const descs = lookup(doc, fdict.get(PDFName.of('DescendantFonts')));
    const cid = descs instanceof PDFArray ? lookup(doc, descs.get(0)) : null;
    const dwN = cid ? lookup(doc, cid.get(PDFName.of('DW'))) : null;
    const dw = dwN instanceof PDFNumber ? dwN.asNumber() : 1000;
    const W = cid ? numsOf(doc, cid.get(PDFName.of('W'))) : null;
    const wmap = new Map();
    if (W) {
      for (let k = 0; k < W.length;) {
        const a = W[k];
        if (Array.isArray(W[k + 1])) { W[k + 1].forEach((w, j) => wmap.set(a + j, w)); k += 2; }
        else { for (let c = a; c <= W[k + 1]; c++) wmap.set(c, W[k + 2]); k += 3; }
      }
    }
    return { ok: true, len: 2, vertical: enc === 'Identity-V', decode: (c) => (tu.map.has(c) ? tu.map.get(c) : null), width: (c) => (wmap.has(c) ? wmap.get(c) : dw) };
  }
  if (!['Type1', 'TrueType', 'MMType1'].includes(sub)) return { ok: false, why: 'font' };
  const encObj = lookup(doc, fdict.get(PDFName.of('Encoding')));
  const hasDiff = encObj instanceof PDFDict && encObj.get(PDFName.of('Differences'));
  const fc = lookup(doc, fdict.get(PDFName.of('FirstChar')));
  const widths = numsOf(doc, fdict.get(PDFName.of('Widths')));
  const first = fc instanceof PDFNumber ? fc.asNumber() : 0;
  const decode = (c) => {
    if (tu && tu.map.has(c)) return tu.map.get(c);
    if (tu && tu.map.size) return null;
    if (hasDiff) return null; // 글자 이름 바꿈은 풀지 않는다
    if (c >= 32 && c <= 126) return String.fromCharCode(c);
    if (c >= 160) return String.fromCharCode(c);
    return null;
  };
  const width = (c) => (widths && c - first >= 0 && c - first < widths.length && typeof widths[c - first] === 'number' ? widths[c - first] : null);
  return { ok: true, len: 1, decode, width };
}

// ---------- 내용 흐름 따라가기 ----------
const SHOW = new Set(['Tj', 'TJ', "'", '"']);
const RESET = new Set(['ET', 'Td', 'TD', 'Tm', 'T*', "'", '"', 'BT']);

function walk(doc, ops, fonts, si, state, shows) {
  let { gs, stack } = state;
  for (let oi = 0; oi < ops.length; oi++) {
    const { op, args } = ops[oi];
    const N = (k) => (args[k] && args[k].k === 'num' ? args[k].v : 0);
    switch (op) {
      case 'q': stack.push({ ...gs }); break;
      case 'Q': if (stack.length) gs = stack.pop(); break;
      case 'cm': if (args.length >= 6) gs.ctm = mul([N(0), N(1), N(2), N(3), N(4), N(5)], gs.ctm); break;
      case 'BT': gs.Tm = ID.slice(); gs.Tlm = ID.slice(); gs.tmKnown = true; break;
      case 'Tc': gs.Tc = N(0); break;
      case 'Tw': gs.Tw = N(0); break;
      case 'Tz': gs.Th = N(0) / 100; break;
      case 'TL': gs.TL = N(0); break;
      case 'Ts': gs.rise = N(0); break;
      case 'Tr': gs.Tr = N(0); break;
      case 'Tf': gs.font = args[0] && args[0].k === 'name' ? args[0].v : null; gs.size = N(1); break;
      case 'Td': gs.Tlm = mul([1, 0, 0, 1, N(0), N(1)], gs.Tlm); gs.Tm = gs.Tlm.slice(); gs.tmKnown = true; break;
      case 'TD': gs.TL = -N(1); gs.Tlm = mul([1, 0, 0, 1, N(0), N(1)], gs.Tlm); gs.Tm = gs.Tlm.slice(); gs.tmKnown = true; break;
      case 'Tm': gs.Tlm = [N(0), N(1), N(2), N(3), N(4), N(5)]; gs.Tm = gs.Tlm.slice(); gs.tmKnown = true; break;
      case 'T*': gs.Tlm = mul([1, 0, 0, 1, 0, -gs.TL], gs.Tlm); gs.Tm = gs.Tlm.slice(); gs.tmKnown = true; break;
      default: break;
    }
    if (!SHOW.has(op) || !gs.Tm) continue;
    if (op === "'" || op === '"') {
      if (op === '"') { gs.Tw = N(0); gs.Tc = N(1); }
      gs.Tlm = mul([1, 0, 0, 1, 0, -gs.TL], gs.Tlm);
      gs.Tm = gs.Tlm.slice();
      gs.tmKnown = true;
    }
    const fi = gs.font != null ? fonts(gs.font) : { ok: false, why: 'font' };
    const startM = mul(gs.Tm, gs.ctm);
    const pt = { x: gs.rise * startM[2] + startM[4], y: gs.rise * startM[3] + startM[5] };
    const parts = op === 'TJ' ? ((args[0] && args[0].k === 'arr') ? args[0].v : []) : [args[args.length - 1]];
    const sx = { si, oi, op, x: pt.x, y: pt.y, text: '', bad: !fi.ok, why: '', posKnown: gs.tmKnown, adv: null,
      Tr: gs.Tr, size: Math.abs(gs.size * Math.hypot(startM[2], startM[3])), angle: axisOf(startM), m: startM.slice(0, 4),
      tfs: gs.size, th: gs.Th, args, parts, glyphs: [] };
    let text = '';
    let adv = 0; // 글 공간 단위 이동량(Tfs*Th 곱하기 전 x)
    let advKnown = true;
    let posKnown = gs.tmKnown;
    for (let pi = 0; pi < parts.length; pi++) {
      const p = parts[pi];
      if (!p) continue;
      if (p.k === 'num') { adv += (-p.v / 1000) * gs.size * gs.Th; text += -p.v > 300 ? ' ' : ''; continue; }
      if (p.k !== 'str' || !fi.ok) continue;
      const by = p.v;
      for (let k = 0; k + fi.len <= by.length; k += fi.len) {
        const code = fi.len === 2 ? (by[k] << 8) | by[k + 1] : by[k];
        const ch = fi.decode(code);
        if (ch == null) sx.bad = true;
        else text += ch;
        // 36C: 글자마다 시작 위치를 기억한다(여러 조각으로 나뉜 글을 글자 단위로 찾고 일부만 지우기 위해)
        const gm = mul(mul([1, 0, 0, 1, adv, 0], gs.Tm), gs.ctm);
        const w = fi.width(code);
        const gadv = w == null ? null : ((w / 1000) * gs.size + gs.Tc + (fi.len === 1 && code === 32 ? gs.Tw : 0)) * gs.Th;
        sx.glyphs.push({ pi, k, len: fi.len, ch, adv: gadv, x: gs.rise * gm[2] + gm[4], y: gs.rise * gm[3] + gm[5], posKnown: posKnown && advKnown });
        if (gadv == null) advKnown = false;
        else adv += gadv;
      }
    }
    sx.text = text;
    sx.why = fi.ok ? (sx.bad ? 'decode' : '') : fi.why;
    sx.adv = advKnown && !sx.bad ? adv : null;
    shows.push(sx);
    if (advKnown && !sx.bad) gs.Tm = mul([1, 0, 0, 1, adv, 0], gs.Tm);
    else gs.tmKnown = false;
  }
  state.gs = gs;
  state.stack = stack;
}

function nextAfter(ops, oi) {
  for (let k = oi + 1; k < ops.length; k++) {
    const o = ops[k].op;
    if (RESET.has(o)) return 'reset';
    if (SHOW.has(o)) return 'show';
  }
  return 'reset'; // 흐름 끝(다음 흐름은 보통 q/BT 로 시작)
}

function pageStreams(doc, page) {
  const node = page.node;
  const c = node.get(PDFName.of('Contents'));
  if (!c) return { list: [], set: () => {} };
  const resolved = lookup(doc, c);
  if (resolved instanceof PDFArray) {
    const list = resolved.asArray().map((r) => ({ ref: r, obj: lookup(doc, r) }));
    return { list, set: (k, ref) => resolved.set(k, ref) };
  }
  return { list: [{ ref: c, obj: resolved }], set: (_k, ref) => node.set(PDFName.of('Contents'), ref) };
}

const norm = (s) => String(s || '').replace(/\s+/g, '');

// 고칠 글 조각을 찾는다. run: { str, x, y, size }. 반환 { ok, why, hits:[{si, ois:[...] }], streams }
export function locateRun(doc, pageIndex, run) {
  const page = doc.getPages()[pageIndex];
  if (!page) return { ok: false, why: 'page' };
  const target = norm(run.str || run.orig);
  if (!target) return { ok: false, why: 'empty' };
  let streams;
  try { streams = pageStreams(doc, page); } catch { return { ok: false, why: 'stream' }; }
  const res = page.node.Resources ? page.node.Resources() : null;
  const fontRes = res ? lookup(doc, res.get(PDFName.of('Font'))) : null;
  const cache = new Map();
  const fonts = (name) => {
    if (!cache.has(name)) {
      const fd = fontRes instanceof PDFDict ? fontRes.get(PDFName.of(name)) : null;
      let info;
      try { info = fd ? fontInfo(doc, fd) : { ok: false, why: 'font' }; } catch { info = { ok: false, why: 'font' }; }
      cache.set(name, info);
    }
    return cache.get(name);
  };
  const decoded = [];
  const shows = [];
  const state = { gs: { ctm: ID.slice(), Tc: 0, Tw: 0, Th: 1, TL: 0, rise: 0, Tr: 0, font: null, size: 0, Tm: null, Tlm: null, tmKnown: false }, stack: [] };
  for (let si = 0; si < streams.list.length; si++) {
    let bytes;
    try { bytes = streamBytes(doc, streams.list[si].obj); } catch { return { ok: false, why: 'stream' }; }
    const ops = parseOps(bytes);
    decoded.push({ bytes, ops });
    walk(doc, ops, fonts, si, state, shows);
  }
  const tol = Math.max(1, (run.size || 10) * 0.2);
  const want = ((Math.round((run.rot || 0) / 90) * 90) % 360 + 360) % 360;
  const rad = (want * Math.PI) / 180;
  // 38C: run.mat(글 행렬 [a,b,c,d])이 있으면 기울어진, 비스듬한 글: 방향은 그 행렬로, 맞춤은 sameShape 로 본다
  const mat = Array.isArray(run.mat) && run.mat.length >= 4 ? run.mat : null;
  const dir = mat ? unit(mat[0], mat[1]) : [Math.round(Math.cos(rad)), Math.round(Math.sin(rad))];
  // 36C: 글자 단위로 펼친다. 한 조각이 여러 연산자(TJ 배열, 짧게 옮긴 뒤 이어지는 Tj, 흐름 경계)에 걸치거나
  // 한 연산자의 일부만 조각인 경우(pdf.js 가 큰 간격에서 나눔)도 찾는다.
  const glyphs = [];
  shows.forEach((sh, n) => sh.glyphs.forEach((g, gi) => glyphs.push({ ...g, n, gi })));
  const used = new Set();
  const hits = [];
  let nearWhy = '';
  for (let k = 0; k < glyphs.length; k++) {
    const g0 = glyphs[k];
    if (!g0.posKnown || Math.abs(g0.x - run.x) > tol || Math.abs(g0.y - run.y) > tol) continue;
    let acc = '';
    const sel = [];
    let why = '';
    for (let j = k; j < glyphs.length; j++) {
      const gj = glyphs[j];
      if (gj.ch == null) { why = shows[gj.n].why || 'decode'; break; }
      // 같은 줄인지(글 방향에 수직인 거리), 앞으로 너무 멀리 가지 않았는지
      if (gj.posKnown) {
        const dx = gj.x - run.x, dy = gj.y - run.y;
        const along = dx * dir[0] + dy * dir[1];
        const across = -dx * dir[1] + dy * dir[0];
        if (Math.abs(across) > tol || along < -tol) { why = 'text'; break; }
      }
      acc += norm(gj.ch);
      sel.push(gj);
      if (acc === target || !target.startsWith(acc)) break;
    }
    if (acc !== target) { nearWhy = nearWhy || why || 'text'; continue; }
    const seqShows = [...new Set(sel.map((g) => g.n))].map((n) => shows[n]);
    if (seqShows.some((x) => x.Tr >= 4)) { nearWhy = 'clip'; continue; }
    if (mat ? seqShows.some((x) => !sameShape(x.m, mat)) : seqShows.some((x) => x.angle !== want)) { nearWhy = 'rotated'; continue; }
    const keys = sel.map((g) => g.n + ':' + g.gi);
    if (keys.some((key) => used.has(key))) continue; // 같은 글자를 앞 결과가 이미 가졌다
    keys.forEach((key) => used.add(key));
    hits.push({ si: shows[sel[0].n].si, glyphs: sel, seq: seqShows });
  }
  if (!hits.length) return { ok: false, why: nearWhy || 'notfound' };
  // 연산자별로 지울 글자를 모은다. 전부면 연산자를 통째로, 일부면 TJ 배열을 다시 쓴다.
  const plan = new Map(); // shows 번호 -> Set(글자 번호)
  for (const h of hits) for (const g of h.glyphs) {
    if (!plan.has(g.n)) plan.set(g.n, new Set());
    plan.get(g.n).add(g.gi);
  }
  const edits = [];
  for (const [n, set] of plan) {
    const sh = shows[n];
    const whole = set.size === sh.glyphs.length;
    const ops = decoded[sh.si].ops;
    if (whole) {
      // 지운 뒤 다음 글이 밀리지 않는지 확인: 이동량을 알거나 다음 연산이 위치를 새로 잡아야 한다
      if (sh.adv == null && nextAfter(ops, sh.oi) === 'show') return { ok: false, why: 'advance' };
      edits.push({ sh, whole: true });
    } else {
      // 일부만 지울 때는 지울 글자마다 폭을 알아야 같은 만큼 옮길 수 있다
      if ([...set].some((gi) => sh.glyphs[gi].adv == null)) return { ok: false, why: 'advance' };
      edits.push({ sh, whole: false, set });
    }
  }
  return { ok: true, hits, edits, decoded, streams, ops: edits.length, partial: edits.filter((e) => !e.whole).length };
}

const fmt = (v) => { const r = Math.round(v * 1000) / 1000; return Object.is(r, -0) ? '0' : String(r); };

// 찾은 글을 내용 흐름에서 지운다. 성공하면 { removed:true }, 아니면 { removed:false, why } (아무것도 바꾸지 않음)
export function removeRun(doc, pageIndex, run) {
  const loc = locateRun(doc, pageIndex, run);
  if (!loc.ok) return { removed: false, why: loc.why };
  const bySi = new Map();
  for (const ed of loc.edits) {
    if (!bySi.has(ed.sh.si)) bySi.set(ed.sh.si, []);
    bySi.get(ed.sh.si).push(ed);
  }
  const enc = new TextEncoder();
  for (const [si, list] of bySi) {
    const { bytes, ops } = loc.decoded[si];
    list.sort((a, b) => a.sh.oi - b.sh.oi);
    const parts = [];
    let pos = 0;
    for (const { sh: s, whole, set } of list) {
      const o = ops[s.oi];
      let rep = '';
      if (s.op === "'") rep = 'T*';
      else if (s.op === '"') rep = `${fmt(s.args[0] && s.args[0].k === 'num' ? s.args[0].v : 0)} Tw ${fmt(s.args[1] && s.args[1].k === 'num' ? s.args[1].v : 0)} Tc T*`;
      if (whole) {
        // 같은 만큼 글 위치를 옮겨 뒤 글이 제자리에 남게 한다(이동량을 알 때)
        if (s.adv != null && s.tfs && s.th && Math.abs(s.adv) > 1e-6) {
          const n = (-s.adv * 1000) / (s.tfs * s.th);
          rep = (rep ? rep + ' ' : '') + `[${fmt(n)}] TJ`;
        }
      } else {
        rep = (rep ? rep + ' ' : '') + partialTJ(s, set);
      }
      if (!rep) rep = ' ';
      parts.push(bytes.subarray(pos, o.s), enc.encode(rep));
      pos = o.e;
    }
    parts.push(bytes.subarray(pos));
    const total = parts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const p of parts) { out.set(p, off); off += p.length; }
    const ref = doc.context.register(doc.context.flateStream(out));
    loc.streams.set(si, ref);
  }
  return { removed: true, count: loc.hits.length, ops: loc.ops, partial: loc.partial };
}

// 36C: 한 글 그리기 연산자의 일부 글자만 지운다. 남길 글자는 16진 문자열 그대로, 지울 글자는 같은 폭만큼 옮기는 숫자로 바꾼 TJ 배열.
function partialTJ(s, set) {
  const hex = (arr) => '<' + arr.map((v) => v.toString(16).padStart(2, '0')).join('') + '>';
  const out = [];
  const byPart = new Map();
  s.glyphs.forEach((g, gi) => {
    if (!byPart.has(g.pi)) byPart.set(g.pi, []);
    byPart.get(g.pi).push({ g, gi });
  });
  s.parts.forEach((p, pi) => {
    if (!p) return;
    if (p.k === 'num') { out.push(fmt(p.v)); return; }
    if (p.k !== 'str') return;
    let keep = [];
    let used = 0;
    for (const { g, gi } of byPart.get(pi) || []) {
      const b = Array.from(p.v.subarray(g.k, g.k + g.len));
      used = g.k + g.len;
      if (set.has(gi)) {
        if (keep.length) { out.push(hex(keep)); keep = []; }
        out.push(fmt((-g.adv * 1000) / (s.tfs * s.th)));
      } else keep.push(...b);
    }
    if (used < p.v.length) keep.push(...p.v.subarray(used)); // 글자를 이루지 못한 끝 바이트는 그대로
    if (keep.length) out.push(hex(keep));
  });
  return `[${out.join(' ')}] TJ`;
}

// 내용 흐름 바이트를 풀어 돌려준다(시험과 진단용)
export function pageContentBytes(doc, pageIndex) {
  const { list } = pageStreams(doc, doc.getPages()[pageIndex]);
  return list.map((x) => streamBytes(doc, x.obj));
}
