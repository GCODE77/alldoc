// 워드(.docx) 편집기 화면(26단계). 문서를 쪽 모양으로 보여 주며 직접 고치고, 리본(홈/삽입/레이아웃/검토/보기/표 도구)을 낸다.
// 읽을 수 없는 구조의 문서는 2차 묶음의 글자 수정 뷰어(docxlegacy.js)로 연다. 이 파일은 docx 를 열 때만 동적으로 내려받는다.
import { openPackage, lossList, DOCX_MIME } from './pkg.js';
import { createEditor } from './editor.js';
import { createCommands } from './commands.js';
import { buildRibbon } from './ribbonspec.js';
import { installStage35 } from './stage35ui.js';
import { installStage36 } from './stage36ui.js';
import { installStage37 } from './stage37ui.js';
import { installStage38 } from './stage38ui.js';
import { installStage39 } from './stage39ui.js';
import { textStats } from './wordcount.js';
import { formatSize } from '../common/fileio.js';
import { askConfirm } from '../common/ui.js';
import { t } from '../common/i18n.js';
import { textHunks } from '../ai/paraedit.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

// 고칠 수 있는 글 조각: 한 문단 안에서 이어진 글자 노드 묶음. 줄바꿈, 그림, 원문 칩을 만나면 끊는다.
function segments(body) {
  const out = [];
  for (const p of body.querySelectorAll('p')) {
    if (p.closest('[data-raw]')) continue;
    let nodes = [];
    let whole = true; // 문단이 이 글 조각 하나뿐인지
    const flush = (last) => { const text = nodes.map((n) => n.nodeValue).join(''); if (text.trim()) out.push({ nodes, text, p, last: !!last, whole: !!last && whole }); nodes = []; };
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) { if (c.nodeValue) nodes.push(c); continue; }
        if (c.nodeType !== 1) continue;
        if (/^(BR|IMG)$/.test(c.tagName) || c.hasAttribute('data-raw') || c.hasAttribute('data-k') || c.getAttribute('contenteditable') === 'false') { whole = false; flush(); continue; }
        walk(c);
      }
    };
    walk(p);
    flush(true);
  }
  return out;
}
// 43단계: 문단 뒤에 같은 문단 모양, 마지막 글자 서식으로 새 문단을 넣는다
function addAfter(s, text, front) {
  const np = s.p.cloneNode(false);
  for (const k of ['data-o', 'id']) np.removeAttribute(k);
  let inner = document.createTextNode(text);
  for (let n = s.nodes[s.nodes.length - 1].parentNode; n && n !== s.p; n = n.parentNode) {
    if (!/^(SPAN|FONT|B|I|U|S|STRONG|EM|STRIKE|SUB|SUP)$/.test(n.tagName)) continue;
    const c = n.cloneNode(false);
    c.removeAttribute('id');
    c.appendChild(inner);
    inner = c;
  }
  np.appendChild(inner);
  if (front) s.p.before(np); else s.p.after(np);
}
const isP = (n) => !!n && n.tagName === 'P';
// 글자 노드 묶음에서 at 부터 del 글자를 지우고 ins 를 넣는다. 넣는 글은 바꾸는 첫 글자의 서식을 따른다.
function editNodes(nodes, { at, del, ins }) {
  let pos = 0;
  let put = false;
  const end = at + del;
  for (const n of nodes) {
    const v = n.nodeValue;
    const a = pos;
    const b = pos + v.length;
    pos = b;
    const hit = del ? at < b && end > a : at <= b;
    if (!hit) continue;
    const from = Math.max(0, at - a);
    const to = del ? Math.min(v.length, end - a) : from;
    n.nodeValue = v.slice(0, from) + (put ? '' : ins) + v.slice(to);
    put = true;
    if (!del) return;
  }
}

export async function mountDocx(container, hooks) {
  const { name, bytes, setSaveEnabled, ribbonChanged, toast } = hooks;
  let pkg;
  try {
    pkg = await openPackage(bytes);
  } catch (e) {
    // 지원하지 않는 구조(너무 큰 본문 등)와 손상된 파일은 옛 글자 수정 뷰어로 시도한다. 그것도 못 열면 그쪽이 오류를 알린다.
    const legacy = await import('./docxlegacy.js');
    return legacy.mountDocx(container, hooks);
  }

  const root = el('div', { class: 'dx-root dx-edit', id: 'dx-root' });
  const f = pkg.features;
  const info = el('div', { class: 'fileinfo', id: 'dx-info' }, name + ' | ' + formatSize(bytes.length));
  const chips = [];
  if (f.fields) chips.push(t('필드 {n}', { n: f.fields }));
  if (f.drawings) chips.push(t('그림·도형 {n}', { n: f.drawings }));
  if (f.tracked) chips.push(t('변경 내용 {n}', { n: f.tracked }));
  if (f.equations) chips.push(t('수식 {n}', { n: f.equations }));
  if (f.textboxes) chips.push(t('글상자 {n}', { n: f.textboxes }));
  if (f.notes) chips.push(t('각주·미주 {n}', { n: f.notes }));
  if (f.controls) chips.push(t('콘텐츠 컨트롤 {n}', { n: f.controls }));
  const notes = [];
  if (chips.length) notes.push(t('이 편집기에서 바꿀 수 없는 요소({list})는 표시만 하고, 저장해도 그대로 보존됩니다. 표시 모양은 워드와 다를 수 있습니다.', { list: chips.join(', ') }));
  if (pkg.trackRevisions) notes.push(t('이 문서는 변경 내용 추적이 켜져 있습니다. 여기서 고친 내용은 추적 기록 없이 반영됩니다.'));
  const noticeEls = notes.map((m, i) => el('div', { class: 'notice', id: 'dx-notice' + (i ? i : '') }, m));

  // 찾기/바꾸기 줄
  const findBar = el('div', { class: 'dx-findbar', id: 'dx-findbar', hidden: '' });
  const fIn = el('input', { type: 'text', id: 'dx-find', 'aria-label': t('찾을 글자'), placeholder: t('찾을 글자'), autocomplete: 'off', spellcheck: 'false' });
  const rIn = el('input', { type: 'text', id: 'dx-replace', 'aria-label': t('바꿀 글자'), placeholder: t('바꿀 글자'), autocomplete: 'off', spellcheck: 'false' });
  const mcLab = el('label', { class: 'dx-mc' });
  const mc = el('input', { type: 'checkbox', id: 'dx-matchcase' });
  mcLab.append(mc, el('span', {}, t('대소문자 구분')));
  const bPrev = el('button', { type: 'button', id: 'dx-fprev' }, t('이전'));
  const bNext = el('button', { type: 'button', id: 'dx-fnext' }, t('다음'));
  const bRep = el('button', { type: 'button', id: 'dx-frep' }, t('바꾸기'));
  const bAll = el('button', { type: 'button', id: 'dx-frepall' }, t('모두 바꾸기'));
  const bClose = el('button', { type: 'button', id: 'dx-fclose', 'aria-label': t('닫기') }, '✕');
  const fCount = el('span', { class: 'dx-fcount', id: 'dx-fcount', role: 'status' });
  findBar.append(fIn, rIn, mcLab, bPrev, bNext, bRep, bAll, fCount, bClose);

  const host = el('div', { class: 'dx-host', id: 'dx-host' });
  const status = el('div', { class: 'dx-status', id: 'dx-status', role: 'status' });
  root.append(info, ...noticeEls, findBar, host, status);
  container.appendChild(root);

  const view = { lastFore: '#c00000', lastHl: '#ffff00', lastShade: '#d9d9d9', lastCell: '#ffe699', open: false };
  let ed = null;
  let C = null;
  let disposed = false;
  const sync = () => { if (!disposed && ribbonChanged) ribbonChanged(true); };
  const dirty = () => { if (setSaveEnabled) setSaveEnabled(true); };

  function updateStatus() {
    if (!ed) return;
    const s = ed.stats;
    const bits = [];
    if (s) bits.push(t('단어 {n}', { n: s.words }), t('글자 {n}', { n: s.charsWithSpaces }), t('약 {n}쪽', { n: ed.mode === 'page' && ed.pageCount ? ed.pageCount : s.pages }));
    bits.push(Math.round(ed.zoom * 100) + '%', ed.mode === 'page' ? t('쪽 보기') : t('웹 보기'));
    status.textContent = bits.join(' | ');
  }

  ed = createEditor(host, pkg, {
    onDirty: dirty,
    onState: (light) => { updateStatus(); sync(); void light; },
  });
  C = createCommands(ed, {
    toast: (m, isErr) => (toast ? toast(m, isErr) : undefined),
    sync,
    dirty,
    statsOf: (txt) => textStats([txt]),
  });
  const undo35 = installStage35(ed, C, { toast: (m, isErr) => (toast ? toast(m, isErr) : undefined), sync, dirty });
  const undo36 = installStage36(ed, C, { toast: (m, isErr) => (toast ? toast(m, isErr) : undefined), sync, dirty });
  const undo37 = installStage37(ed, C, { toast: (m, isErr) => (toast ? toast(m, isErr) : undefined), sync, dirty });
  const undo38 = installStage38(ed, C, { toast: (m, isErr) => (toast ? toast(m, isErr) : undefined), sync, dirty });
  const undo39 = installStage39(ed);
  requestAnimationFrame(() => { if (!ed.disposed && ed.paginate) ed.paginate(); });
  // 좁은 화면은 웹 보기로 시작한다(쪽 폭이 화면보다 넓어 가로로 밀리는 것을 막는다)
  if (window.innerWidth < 700) ed.setMode('web');
  ed.fit();
  view.stateChanged = () => { updateStatus(); sync(); };
  view.findOpen = () => !findBar.hidden;
  view.openFind = (withReplace) => {
    findBar.hidden = false;
    rIn.hidden = !withReplace && !rIn.value;
    bRep.hidden = rIn.hidden;
    bAll.hidden = rIn.hidden;
    const sel = ed.selectionText();
    if (sel && sel.length < 100 && !sel.includes('\n')) fIn.value = sel;
    fIn.focus();
    try { fIn.select(); } catch { /* 무시 */ }
    ed.fit();
    sync();
  };
  ed.onFindKey = (rep) => view.openFind(rep);
  const closeFind = () => { findBar.hidden = true; C.findReset(); fCount.textContent = ''; ed.focus(); ed.fit(); sync(); };
  const runFind = (dir) => {
    const q = fIn.value;
    if (!q) { fCount.textContent = ''; return; }
    const r = C.find(q, mc.checked, dir);
    fCount.textContent = r.count ? r.index + ' / ' + r.count : t('찾을 수 없습니다');
  };
  fIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runFind(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') closeFind(); });
  rIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); bRep.click(); } else if (e.key === 'Escape') closeFind(); });
  fIn.addEventListener('input', () => { C.findReset(); const n = fIn.value ? C.findCount(fIn.value, mc.checked) : 0; fCount.textContent = fIn.value ? (n ? t('{n}개 찾음', { n }) : t('찾을 수 없습니다')) : ''; });
  mc.addEventListener('change', () => fIn.dispatchEvent(new Event('input')));
  bPrev.addEventListener('click', () => runFind(-1));
  bNext.addEventListener('click', () => runFind(1));
  bRep.addEventListener('click', () => {
    if (!fIn.value) return;
    const r = C.replaceOne(fIn.value, rIn.value, mc.checked);
    fCount.textContent = r.count ? r.index + ' / ' + r.count : t('찾을 수 없습니다');
  });
  bAll.addEventListener('click', () => {
    if (!fIn.value) return;
    const n = C.replaceAll(fIn.value, rIn.value, mc.checked);
    fCount.textContent = n ? t('{n}개를 바꿨습니다', { n }) : t('찾을 수 없습니다');
  });
  bClose.addEventListener('click', closeFind);

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => ed.fit()) : null;
  if (ro) { ro.observe(document.documentElement); const rb = document.getElementById('ribbon'); if (rb) ro.observe(rb); }
  requestAnimationFrame(() => { ed.fit(); updateStatus(); });
  const openMs = Math.round(performance.now() - (hooks.startedAt || performance.now()));
  let warned = false;

  return {
    canSave: false,
    dynamicSave: true,
    get lossyWarn() { return lossList(pkg).length > 0; },
    async confirmSave() {
      if (warned) return true;
      const loss = lossList(pkg);
      if (!loss.length) return true;
      const items = loss.map((x) => (x.code === 'track' ? t('변경 내용 추적 기록 없이 반영됨') : x.code));
      const ok = await askConfirm(t('저장하면 달라지는 내용이 있습니다: {list}. 원본 파일은 바뀌지 않고 수정본은 새 이름으로 저장됩니다. 저장할까요?', { list: items.join(', ') }), { okLabel: t('저장'), title: t('저장 전 확인') });
      if (ok) warned = true;
      return !!ok;
    },
    undo: () => { ed.undo(); },
    redo: () => { ed.redo(); },
    canUndo: () => ed.canUndo(),
    canRedo: () => ed.canRedo(),
    ribbon: () => buildRibbon(ed, C, view),
    // 41단계: AI 글쓰기의 자료로 쓸 글(읽기 전용). 표는 줄마다 칸을 | 로 잇는다
    readText() {
      const out = [];
      for (const n of ed.body.querySelectorAll('p, tr')) {
        if (n.tagName === 'TR') out.push([...n.cells].map((c) => c.textContent.trim()).join(' | '));
        else if (!n.closest('td, th')) out.push(n.textContent);
      }
      return out.join('\n');
    },
    // 42D: AI 고치기. 글 조각(줄바꿈, 그림, 필드 등으로 끊긴 단위)마다 글을 내주고, 달라진 글자만 바꾼다
    aiParas: () => segments(ed.body).map((s) => s.text),
    aiFront: true,
    aiApply({ edits, adds, dels }, before) {
      ed.checkpoint();
      const segs = segments(ed.body);
      let done = 0;
      let skipped = 0;
      for (const i of [...new Set([...edits.keys(), ...adds.keys(), ...dels])].sort((a, b) => a - b)) {
        const more = adds.get(i) || [];
        if (i === -1) { // 맨 앞: 글이 있는 첫 문단 앞. 표 안이면 넣지 않는다
          const f = segs[0];
          if (!f || f.text !== before[0] || f.p.closest('td, th')) { skipped += more.length; continue; }
          for (const x of more) { addAfter(f, x, true); done++; }
          continue;
        }
        const s = segs[i];
        if (!s || s.text !== before[i]) { skipped += more.length + (edits.has(i) || dels.has(i) ? 1 : 0); continue; }
        // 구역이 끝나는 문단 뒤에 넣으면 다음 구역으로 넘어가므로 넣지 않는다
        if (more.length && (!s.last || s.p.hasAttribute('data-sx'))) skipped += more.length;
        else for (const x of [...more].reverse()) { addAfter(s, x); done++; }
        if (dels.has(i)) {
          if (!s.whole || s.p.hasAttribute('data-sx') || !(isP(s.p.previousElementSibling) || isP(s.p.nextElementSibling)) || (s.p.closest('td, th') && !s.p.nextElementSibling && !isP(s.p.previousElementSibling))) { skipped++; continue; }
          s.p.remove();
          done++;
        } else if (edits.has(i)) {
          for (const k of textHunks(s.text, edits.get(i))) editNodes(s.nodes, k);
          done++;
        }
      }
      if (done) ed.changed();
      return { done, skipped };
    },
    async getSave() {
      ed.checkpoint();
      const out = await pkg.save(ed.getBlocks());
      return { bytes: out, mime: DOCX_MIME };
    },
    getState() {
      return { paras: ed.body.querySelectorAll('p').length, openMs, dirty: ed.canUndo() };
    },
    onShow() { ed.fit(); if (ed.paginate) ed.paginate(); updateStatus(); },
    onHide() { ed.checkpoint(); },
    dispose() {
      disposed = true;
      if (ro) ro.disconnect();
      undo36();
      undo37();
      undo38();
      undo39();
      undo35();
      ed.dispose();
      pkg.dispose();
    },
  };
}
