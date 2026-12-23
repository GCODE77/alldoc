// 43단계 PPT 를 AI 로 고치기(DOM 없음). 모든 슬라이드의 글상자, 도형, 표 칸, 묶음 안 글을 줄바꿈과 필드로 끊긴 조각으로 내주고 바뀐 글자만 고친다.
import { child } from './deck.js';
import { topShapes, shapeKind } from './shapes.js';
import { localName } from '../mindmap/xmlmini.js';
import { parseTxBody, commit, normalize } from './text.js';
import { textHunks } from '../ai/paraedit.js';

export function allTxBodies(el, out = []) {
  const kind = shapeKind(el);
  if (kind === 'sp' || kind === 'cxn') { const tb = child(el, 'txBody'); if (tb) out.push(tb); } else if (kind === 'tbl') {
    const walk = (e) => { for (const c of e.children) { if (c.type !== 'el') continue; if (localName(c.name) === 'txBody') out.push(c); else walk(c); } };
    walk(el);
  } else if (kind === 'grp') for (const c of el.children) if (c.type === 'el' && ['sp', 'grpSp', 'graphicFrame'].includes(localName(c.name))) allTxBodies(c, out);
  return out;
}

export function collectItems(deck) {
  const out = [];
  for (let s = 0; s < deck.count; s++) {
    const part = deck.slide(s).part;
    for (const el of topShapes(part)) for (const tb of allTxBodies(el)) {
      const model = parseTxBody(tb);
      if (!model.editable) continue;
      for (const para of model.paras) {
        let runs = [];
        const flush = (last) => { const text = runs.map((r) => r.text).join(''); if (text.trim()) out.push({ slide: s, part, model, para, runs, text, last }); runs = []; };
        for (const it of para.items) { if (it.k === 'r') runs.push(it); else flush(false); }
        flush(true);
      }
    }
  }
  return out;
}

function editRuns(runs, { at, del, ins }) {
  let pos = 0;
  let put = false;
  for (const r of runs) {
    const a = pos;
    const b = pos + r.text.length;
    pos = b;
    if (!(del ? at < b && at + del > a : at <= b)) continue;
    const from = Math.max(0, at - a);
    const to = del ? Math.min(b - a, at + del - a) : from;
    r.text = r.text.slice(0, from) + (put ? '' : ins) + r.text.slice(to);
    put = true;
    if (!del) return;
  }
}
function newPara(it, text) {
  const last = it.runs[it.runs.length - 1];
  const rPr = last.rPr ? structuredClone(last.rPr) : null;
  if (rPr) { rPr.children = rPr.children.filter((c) => !(c.type === 'el' && /^hlink/.test(localName(c.name)))); if (!rPr.children.length) rPr.selfClosing = true; }
  const p = it.para;
  return { el: null, pPr: p.pPr ? structuredClone(p.pPr) : null, items: [{ k: 'r', id: 'ai', rPr, text }], endRPr: p.endRPr ? structuredClone(p.endRPr) : null };
}

// res: { edits, adds, dels }. 바꾼 뒤 { done, skipped, slides } 를 돌려준다. 문단마다 나타나는 애니메이션이 있는 슬라이드는 문단 수를 바꾸지 않는다.
export function applyItems(items, res, before) {
  let done = 0;
  let skipped = 0;
  const touched = new Set();
  const parts = new Set();
  const byPara = new Map();
  const fixed = (it) => { if (!byPara.has(it.part)) byPara.set(it.part, /<p:pRg\b/.test(it.part.xml())); return byPara.get(it.part); };
  const mark = (it) => { touched.add(it.model); parts.add(it.part); done++; };
  const idx = [...new Set([...res.edits.keys(), ...res.adds.keys(), ...res.dels])].sort((a, b) => b - a);
  for (const i of idx) {
    const it = items[i];
    const adds = res.adds.get(i) || [];
    if (!it || it.text !== before[i]) { skipped += adds.length + (res.edits.has(i) || res.dels.has(i) ? 1 : 0); continue; }
    if (adds.length) {
      if (!it.last || fixed(it)) skipped += adds.length;
      else for (let k = adds.length - 1; k >= 0; k--) { it.model.paras.splice(it.model.paras.indexOf(it.para) + 1, 0, newPara(it, adds[k])); mark(it); }
    }
    if (res.dels.has(i)) {
      if (it.para.items.length !== it.runs.length || it.model.paras.length < 2 || fixed(it)) skipped++;
      else { it.model.paras.splice(it.model.paras.indexOf(it.para), 1); mark(it); }
    } else if (res.edits.has(i)) {
      for (const h of textHunks(it.text, res.edits.get(i))) editRuns(it.runs, h);
      mark(it);
    }
  }
  for (const m of touched) { for (const p of m.paras) if (p.items.length) normalize(p); commit(m); }
  for (const p of parts) p.touch();
  return { done, skipped };
}
