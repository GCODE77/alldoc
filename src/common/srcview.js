// 마크다운, HTML, Mermaid 뷰어가 함께 쓰는 틀(28단계 확장): 정보 줄 + 보기 방식 단추 + 편집 글상자 + 미리보기 + (선택) 시각 편집 + (선택) 개요 패널.
// 보기 방식: preview(미리보기) / edit(원본) / split(분할: 원본과 미리보기를 나란히) / visual(시각 편집, 지정한 뷰어만).
// 저장은 txt 뷰어와 같다(원본 인코딩 해석, 줄바꿈 유지, UTF-8 로 저장). 원본 글은 건드린 곳만 달라진다.
// opts: { prefix, mime, label, renderPreview(text, box) -> cleanup?, modes, startMode, visual, outline(text), statusText(text), ribbonGroups(api) }
//   visual: { mount(box, text, { onDirty }) -> { getText(), isDirty(), exec?(...), dispose() } }
import { decodeText, encodeText } from '../txt/txt.js';
import { formatSize } from './fileio.js';
import { N_, t } from './i18n.js';
import { scanWithDeadline } from './regexguard.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

// 35B 찾기 막대용 순수 함수: 일치 시작 위치 목록(겹치지 않게, 최대 limit 개)
export function findMatches(text, q, caseSensitive = false, limit = 10000) {
  const out = [];
  if (!q) return out;
  const hay = caseSensitive ? String(text) : String(text).toLowerCase();
  const nd = caseSensitive ? String(q) : String(q).toLowerCase();
  // 소문자로 바꿔 길이가 달라지는 글자가 있으면 정확히 비교하지 못하므로 대소문자 구분으로 찾는다
  if (hay.length !== String(text).length || nd.length !== String(q).length) return findMatches(text, q, true, limit);
  let i = hay.indexOf(nd);
  while (i >= 0 && out.length < limit) { out.push(i); i = hay.indexOf(nd, i + nd.length); }
  return out;
}
// 커서 위치에서 다음(dir 1) 또는 이전(dir -1) 일치 번호. 끝에서 처음으로 돈다. 없으면 -1
export function pickMatch(starts, pos, dir) {
  if (!starts.length) return -1;
  if (dir > 0) { const i = starts.findIndex((x) => x >= pos); return i < 0 ? 0 : i; }
  for (let i = starts.length - 1; i >= 0; i--) if (starts[i] < pos) return i;
  return starts.length - 1;
}
// 모두 바꾸기: 첫 일치부터 마지막 일치 끝까지만 바꾸는 편집 범위(바깥 글은 그대로)
export function replaceAllRange(text, q, rep, caseSensitive = false) {
  const st = findMatches(text, q, caseSensitive, Infinity);
  if (!st.length) return null;
  const from = st[0];
  const to = st[st.length - 1] + q.length;
  let ins = '';
  let at = from;
  for (const x of st) { ins += text.slice(at, x) + rep; at = x + q.length; }
  return { from, to, insert: ins, count: st.length };
}

// 36B: 정규식과 낱말 단위까지 되는 찾기. { list: [{ at, len, groups }], error } (error 가 있으면 정규식이 틀린 것)
// 낱말 단위: 앞뒤가 글자·숫자·밑줄이 아닌 곳만(한글 포함). 빈 일치는 건너뛴다.
export function findAll(text, q, { caseSensitive = false, regex = false, word = false } = {}, limit = 10000) {
  const src = String(text);
  if (!q) return { list: [], error: null };
  if (!regex && !word) return { list: findMatches(src, q, caseSensitive, limit).map((at) => ({ at, len: q.length, groups: null })), error: null };
  const { body, flags } = reParts(q, { caseSensitive, regex, word });
  let re;
  try { re = new RegExp(body, flags); } catch (e) { return { list: [], error: String((e && e.message) || e) }; }
  const list = [];
  let m;
  while (list.length < limit && (m = re.exec(src))) {
    if (!m[0].length) { re.lastIndex += 1; continue; }
    list.push({ at: m.index, len: m[0].length, groups: regex ? [...m] : null });
  }
  return { list, error: null };
}
function reParts(q, { caseSensitive = false, regex = false, word = false } = {}) {
  let body = regex ? String(q) : String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (word) body = '(?<![\\p{L}\\p{N}_])(?:' + body + ')(?![\\p{L}\\p{N}_])';
  return { body, flags: 'gu' + (caseSensitive ? '' : 'i') };
}
// 37B: 시간 제한이 있는 찾기. 정규식이면 Worker 에서 찾고 guard.timeoutMs(기본 2초)를 넘으면 멈춘다.
// Promise<{ list, error, timedOut }>. guard: { timeoutMs, createWorker } (시험용)
export function findAllGuarded(text, q, opts = {}, limit = 10000, guard = {}) {
  if (!q || !opts.regex) return Promise.resolve({ ...findAll(text, q, opts, limit), timedOut: false });
  const { body, flags } = reParts(q, opts);
  try { new RegExp(body, flags); } catch (e) { return Promise.resolve({ list: [], error: String((e && e.message) || e), timedOut: false }); }
  return scanWithDeadline({ src: String(text), body, flags, limit, groups: true }, { ...guard, syncScan: () => findAll(text, q, opts, limit) });
}
// 정규식 바꿀 글의 $&, $1~$99, $$ 를 채운다
export function expandReplace(rep, groups) {
  if (!groups) return rep;
  return String(rep).replace(/\$(\$|&|\d{1,2})/g, (all, k) => (k === '$' ? '$' : k === '&' ? groups[0] : (groups[Number(k)] ?? (Number(k) < groups.length ? '' : all))));
}
// 모두 바꾸기(정규식, 낱말 단위 포함). 없으면 null
export function replaceAllFound(text, found, rep) {
  if (!found.length) return null;
  const from = found[0].at;
  const last = found[found.length - 1];
  let ins = '';
  let at = from;
  for (const f of found) { ins += text.slice(at, f.at) + expandReplace(rep, f.groups); at = f.at + f.len; }
  return { from, to: last.at + last.len, insert: ins, count: found.length };
}

const MODE_LABEL = { preview: N_('미리보기'), edit: N_('원본'), split: N_('분할'), visual: N_('시각 편집') };
const MODE_ICON = { preview: '👁', edit: '✏️', split: '◫', visual: '🖋' };

export function mountSourceView(container, { name, bytes, setSaveEnabled, ribbonChanged }, opts) {
  const { prefix, mime, label, renderPreview } = opts;
  const modes = opts.modes || ['preview', 'edit', 'split'];
  const info = decodeText(bytes);
  const line = el('div', { class: 'fileinfo', id: prefix + '-info' });
  const eolLabel = info.eol === '\r\n' ? 'CRLF' : 'LF';
  line.textContent = name + ' | ' + label + ' | ' + t('인코딩 {enc}', { enc: info.encoding.toUpperCase() }) + ' | ' + t('줄바꿈 {eol}', { eol: eolLabel }) + ' | ' + formatSize(bytes.length);
  container.appendChild(line);
  if (info.note) container.appendChild(el('div', { class: 'notice', id: prefix + '-note' }, info.note));

  const seg = el('div', { class: 'segmented', role: 'tablist', 'aria-label': t('보기 방식') });
  const segBtns = {};
  for (const m of modes) {
    const b = el('button', { type: 'button', role: 'tab', id: prefix + '-btn-' + m, class: 'seg-btn' }, t(MODE_LABEL[m]));
    b.addEventListener('click', () => show(m));
    seg.appendChild(b);
    segBtns[m] = b;
  }
  container.appendChild(seg);

  const body = el('div', { class: 'src-body', id: prefix + '-body' });
  const side = el('aside', { class: 'src-outline', id: prefix + '-outline', 'aria-label': t('개요') });
  side.hidden = true;
  const panes = el('div', { class: 'src-panes' });
  const area = el('textarea', { id: prefix + '-editor', class: 'src-editor', 'aria-label': t('{label} 원본 편집', { label }), spellcheck: 'false' });
  area.value = info.text;
  const preview = el('div', { class: 'src-preview', id: prefix + '-preview' });
  const vbox = el('div', { class: 'src-visual', id: prefix + '-visual' });
  vbox.hidden = true;
  panes.append(area, preview, vbox);
  body.append(side, panes);
  container.appendChild(body);
  // 35B 찾기 막대(원본 편집 글상자용). Ctrl+F 로 열고 Esc 로 닫는다.
  const fbar = el('div', { class: 'src-find', id: prefix + '-find', role: 'search' });
  fbar.hidden = true;
  const fIn = el('input', { type: 'search', class: 'src-find-q', id: prefix + '-find-q', 'aria-label': t('찾을 글'), placeholder: t('찾을 글') });
  const rIn = el('input', { type: 'text', class: 'src-find-r', id: prefix + '-find-r', 'aria-label': t('바꿀 글'), placeholder: t('바꿀 글') });
  const caseBox = el('input', { type: 'checkbox', id: prefix + '-find-case' });
  const caseLbl = el('label', { class: 'src-find-case', for: prefix + '-find-case' });
  caseLbl.append(caseBox, document.createTextNode(' ' + t('대/소문자 구분')));
  const optBox = (id, label) => { const b = el('input', { type: 'checkbox', id: prefix + '-find-' + id }); const l = el('label', { class: 'src-find-case', for: prefix + '-find-' + id }); l.append(b, document.createTextNode(' ' + label)); return [b, l]; };
  const [wordBox, wordLbl] = optBox('word', t('낱말 단위'));
  const [reBox, reLbl] = optBox('re', t('정규식'));
  const fCount = el('span', { class: 'src-find-count', id: prefix + '-find-count', 'aria-live': 'polite' });
  const fbtn = (txt, title, fn) => { const b = el('button', { type: 'button', class: 'src-find-btn', title }, txt); b.addEventListener('click', fn); return b; };
  fbar.append(fIn, fbtn('▲', t('이전 찾기(Shift+Enter)'), () => findStep(-1)), fbtn('▼', t('다음 찾기(Enter)'), () => findStep(1)), fCount, caseLbl, wordLbl, reLbl, rIn,
    fbtn(t('바꾸기'), t('지금 고른 일치를 바꾸고 다음으로 갑니다'), () => replaceOne()), fbtn(t('모두 바꾸기'), t('일치하는 글을 모두 바꿉니다'), () => replaceAll()), fbtn('✕', t('찾기 막대 닫기(Esc)'), () => closeFind()));
  container.insertBefore(fbar, body);
  const statusEl = el('div', { class: 'src-status', id: prefix + '-status', role: 'status' });
  if (opts.statusText) container.appendChild(statusEl);

  let base = info.text; // 마지막으로 저장했거나 연 시점의 내용
  let cleanup = null;
  let mode = '';
  let vctl = null;
  let panelOn = false;
  let timer = null;
  let disposed = false;

  const dirtyNow = () => area.value !== base || !!(vctl && vctl.isDirty());
  const refreshSave = () => setSaveEnabled && setSaveEnabled(dirtyNow());
  const notify = (light) => { if (ribbonChanged) ribbonChanged(light); };

  function stopPreview() {
    if (cleanup) { try { cleanup(); } catch { /* 무시 */ } cleanup = null; }
    preview.textContent = '';
  }
  function drawPreview() {
    stopPreview();
    cleanup = renderPreview(area.value, preview) || null;
  }
  function updateSide() {
    side.replaceChildren();
    if (!opts.outline || !panelOn) return;
    const items = opts.outline(area.value);
    if (!items.length) { side.appendChild(el('p', { class: 'src-outline-empty' }, t('제목이 없습니다.'))); return; }
    items.forEach((it, i) => {
      const b = el('button', { type: 'button', class: 'src-outline-item', 'data-level': String(it.level) }, it.text || t('(빈 제목)'));
      b.style.paddingLeft = 8 + (it.level - 1) * 14 + 'px';
      b.addEventListener('click', () => goTo(it, i));
      side.appendChild(b);
    });
  }
  function updateStatus() {
    if (opts.statusText) statusEl.textContent = opts.statusText(area.value);
  }

  function leaveVisual() {
    if (!vctl) return;
    if (vctl.isDirty()) {
      area.value = vctl.getText();
    }
    try { vctl.dispose(); } catch { /* 무시 */ }
    vctl = null;
    vbox.textContent = '';
    vbox.hidden = true;
  }

  function show(next) {
    if (disposed || !modes.includes(next)) return;
    if (next === mode) return;
    if (mode === 'visual') leaveVisual();
    mode = next;
    for (const m of modes) {
      const on = m === next;
      segBtns[m].setAttribute('aria-selected', String(on));
      segBtns[m].classList.toggle('on', on);
    }
    body.dataset.mode = next;
    area.hidden = !(next === 'edit' || next === 'split');
    preview.hidden = !(next === 'preview' || next === 'split');
    vbox.hidden = next !== 'visual';
    if (next === 'preview' || next === 'split') drawPreview();
    else stopPreview(); // 편집 중에는 미리보기를 비워 둔다(HTML 은 iframe 도 제거)
    if (next === 'visual' && opts.visual) {
      vctl = opts.visual.mount(vbox, area.value, { onDirty: () => { refreshSave(); notify(true); } });
    }
    updateSide();
    updateStatus();
    refreshSave();
    notify();
  }

  area.addEventListener('input', () => {
    refreshSave();
    updateStatus();
    if (panelOn) updateSide();
    if (mode === 'split') {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!disposed && mode === 'split') drawPreview(); }, 250);
    }
    notify(true);
  });
  area.addEventListener('keyup', () => notify(true));
  area.addEventListener('click', () => notify(true));

  // 글상자 한 범위를 바꾼다. execCommand 로 바꿔야 브라우저의 실행취소 기록이 이어진다(안 되면 값을 직접 바꾼다).
  function replaceRange(from, to, insert, selStart, selEnd) {
    const before = area.value;
    const expected = before.slice(0, from) + insert + before.slice(to);
    area.focus();
    area.setSelectionRange(from, to);
    let ok = false;
    try { ok = document.execCommand('insertText', false, insert); } catch { ok = false; }
    if (!ok || area.value !== expected) {
      area.value = expected;
      area.dispatchEvent(new Event('input', { bubbles: true }));
    }
    area.setSelectionRange(selStart, selEnd);
  }
  // 서식 명령은 원본이 보이는 보기에서만 글상자를 바꾼다. 미리보기/시각 편집 중이면 원본(분할 우선)으로 옮긴다.
  function applyEdit(ed) {
    if (!ed) return false;
    if (mode === 'preview' || mode === 'visual') show(modes.includes('split') ? 'split' : 'edit');
    replaceRange(ed.from, ed.to, ed.insert, ed.selStart, ed.selEnd);
    return true;
  }
  const sel = () => [area.selectionStart, area.selectionEnd];

  function goTo(it, idx) {
    if (!area.hidden) {
      area.focus();
      area.setSelectionRange(it.offset, it.offset);
      const lh = parseFloat(getComputedStyle(area).lineHeight) || 24;
      area.scrollTop = Math.max(0, it.line * lh - area.clientHeight / 3);
    }
    if (!preview.hidden) {
      const hs = [...preview.querySelectorAll('h1,h2,h3,h4,h5,h6')];
      const h = (hs[idx] && hs[idx].textContent.trim() === it.text) ? hs[idx] : hs.find((x) => x.textContent.trim() === it.text);
      if (h) preview.scrollTop = Math.max(0, h.offsetTop - preview.offsetTop - 8);
    }
  }

  // ---- 35B 찾기 막대
  let lastErr = null;
  let lastTimeout = false;
  let fCache = null; // { key, list }
  let fGen = 0;
  // 37B: 정규식은 Worker 에서 시간 제한을 두고 찾는다(같은 조건이면 앞 결과를 다시 쓴다). 늦게 온 옛 결과는 버린다(null).
  async function found() {
    const opts = { caseSensitive: caseBox.checked, regex: reBox.checked, word: wordBox.checked };
    const key = JSON.stringify([fIn.value, opts]) + '\u0000' + area.value;
    if (fCache && fCache.key === key) { lastErr = fCache.err; lastTimeout = fCache.to; return fCache.list; }
    const gen = ++fGen;
    if (opts.regex && fIn.value) fCount.textContent = t('찾는 중…');
    const r = await findAllGuarded(area.value, fIn.value, opts);
    if (gen !== fGen || disposed) return null;
    lastErr = r.error;
    lastTimeout = !!r.timedOut;
    fCache = { key, list: r.list, err: lastErr, to: lastTimeout };
    return r.list;
  }
  const matches = async () => { const l = await found(); return l && l.map((x) => x.at); };
  function showCount(idx, n) {
    fCount.textContent = !fIn.value ? '' : lastErr ? t('정규식이 올바르지 않습니다.') : lastTimeout ? t('정규식이 너무 오래 걸려 찾기를 멈췄습니다. 식을 더 간단히 바꿔 보세요.') : n ? t('{i}/{n}개', { i: idx + 1, n }) : t('찾는 글이 없습니다.');
    fIn.setAttribute('aria-invalid', lastErr || lastTimeout ? 'true' : 'false');
  }
  function ensureSource() {
    if (mode === 'preview' || mode === 'visual') show(modes.includes('split') ? 'split' : 'edit');
  }
  function selectMatch(at, len) {
    area.setSelectionRange(at, at + len);
    const lh = parseFloat(getComputedStyle(area).lineHeight) || 24;
    const lineNo = area.value.slice(0, at).split('\n').length - 1;
    area.scrollTop = Math.max(0, lineNo * lh - area.clientHeight / 3);
  }
  async function findStep(dir) {
    ensureSource();
    const fl = await found();
    if (!fl) return false;
    const st = fl.map((x) => x.at);
    if (!st.length) { showCount(-1, 0); return false; }
    const [a0, b0] = [area.selectionStart, area.selectionEnd];
    const cur = fl.find((x) => x.at === a0);
    const onMatch = !!cur && b0 - a0 === cur.len;
    const k = pickMatch(st, dir > 0 ? (onMatch ? a0 + 1 : a0) : a0, dir);
    selectMatch(fl[k].at, fl[k].len);
    showCount(k, st.length);
    return true;
  }
  async function replaceOne() {
    ensureSource();
    const q = fIn.value;
    if (!q) return;
    const a0 = area.selectionStart;
    const fl = await found();
    if (!fl) return;
    const cur = fl.find((x) => x.at === a0);
    if (cur && area.selectionEnd - a0 === cur.len) {
      const ins = expandReplace(rIn.value, cur.groups);
      replaceRange(a0, a0 + cur.len, ins, a0 + ins.length, a0 + ins.length);
    }
    await findStep(1);
    fIn.focus();
  }
  async function replaceAll() {
    ensureSource();
    const fl = await found();
    if (!fl) return;
    if (lastTimeout || lastErr) { showCount(-1, 0); return; }
    const r = replaceAllFound(area.value, fl, rIn.value);
    if (!r) { showCount(-1, 0); return; }
    replaceRange(r.from, r.to, r.insert, r.from, r.from + r.insert.length);
    fCount.textContent = t('{n}곳을 바꿨습니다.', { n: r.count });
    fIn.focus();
  }
  function openFind() {
    ensureSource();
    fbar.hidden = false;
    const selTxt = area.value.slice(area.selectionStart, area.selectionEnd);
    if (selTxt && !selTxt.includes('\n') && selTxt.length < 200) fIn.value = selTxt;
    fIn.focus();
    fIn.select();
    notify(true);
    matches().then((st) => { if (st) showCount(st.length ? Math.max(0, pickMatch(st, area.selectionStart, 1)) : -1, st.length); });
  }
  function closeFind() { fbar.hidden = true; if (!area.hidden) area.focus(); notify(true); }
  const recount = () => matches().then((st) => { if (st) showCount(st.length ? 0 : -1, st.length); });
  fIn.addEventListener('input', recount);
  for (const b of [caseBox, wordBox, reBox]) b.addEventListener('change', recount);
  fIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); findStep(e.shiftKey ? -1 : 1).then(() => fIn.focus()); } else if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
  });
  rIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); replaceOne().then(() => rIn.focus()); } else if (e.key === 'Escape') { e.preventDefault(); closeFind(); } });
  container.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'f' || e.key === 'F')) {
      if (!container.contains(document.activeElement)) return;
      e.preventDefault();
      e.stopPropagation();
      openFind();
    }
  });

  // 실행취소/다시실행: 편집 글상자의 기본 기록을 쓴다. 미리보기 중이면 원본으로 돌아가서 한다.
  function editCmd(cmd) {
    if (mode === 'preview') show(modes.includes('split') ? 'split' : 'edit');
    if (mode === 'visual') {
      if (vctl && vctl.exec) vctl.exec(cmd);
      refreshSave();
      return;
    }
    area.focus();
    try { document.execCommand(cmd); } catch { /* 지원하지 않는 환경 */ }
    refreshSave();
    notify(true);
  }

  const api = {
    area,
    preview,
    show,
    getMode: () => mode,
    applyEdit,
    replaceRange,
    sel,
    getVisual: () => vctl,
    togglePanel() { panelOn = !panelOn; side.hidden = !panelOn; body.classList.toggle('with-outline', panelOn); updateSide(); notify(true); },
    isPanelOn: () => panelOn,
    refreshPreview: () => { if (mode === 'preview' || mode === 'split') drawPreview(); },
    refreshSave,
    notify,
    openFind,
    closeFind,
    findStep,
    isFindOpen: () => !fbar.hidden,
  };
  if (opts.setApi) opts.setApi(api);
  show(opts.startMode || 'preview');

  const viewGroup = () => {
    const items = modes.map((m) => ({ label: t(MODE_LABEL[m]), icon: MODE_ICON[m], run: () => show(m), active: () => mode === m }));
    const g = [{ tab: t('홈'), group: t('찾기'), items: [{ label: t('찾기'), icon: '🔎', title: t('원본에서 글을 찾고 바꿉니다(Ctrl+F)'), run: () => (fbar.hidden ? openFind() : closeFind()), active: () => !fbar.hidden }] }, { tab: t('보기'), group: t('보기 방식'), items }];
    if (opts.outline) g.push({ tab: t('보기'), group: t('패널'), items: [{ label: t('개요'), icon: '☰', title: t('제목 목록 패널 열고 닫기'), run: () => api.togglePanel(), active: () => panelOn }] });
    return g;
  };

  return {
    canSave: true,
    undo: () => editCmd('undo'),
    redo: () => editCmd('redo'),
    api,
    // 21단계 리본에 28단계 형식별 그룹(opts.ribbonGroups)을 앞에 두고, 보기 방식과 개요 패널을 보기 탭에 둔다.
    ribbon: () => [...(opts.ribbonGroups ? opts.ribbonGroups(api, { undo: () => editCmd('undo'), redo: () => editCmd('redo') }) : []), ...viewGroup()],
    // 16단계 AI 도우미용 선택 계약: 원본 글 읽기와 바꾸기(미리보기 중이면 다시 그린다)
    getText: () => (mode === 'visual' && vctl && vctl.isDirty() ? vctl.getText() : area.value),
    setText(text) {
      if (mode === 'visual') show('edit');
      area.value = String(text);
      refreshSave();
      updateSide();
      updateStatus();
      if (mode === 'preview' || mode === 'split') drawPreview();
    },
    getSave() {
      if (mode === 'visual' && vctl && vctl.isDirty()) area.value = vctl.getText();
      base = area.value;
      return { bytes: encodeText(area.value, info.eol), mime };
    },
    onHide() { if (mode === 'preview' || mode === 'split') { if (opts.onHide) opts.onHide(); } },
    onShow() { if (opts.onShow) opts.onShow(); },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      if (vctl) { try { vctl.dispose(); } catch { /* 무시 */ } vctl = null; }
      if (cleanup) { try { cleanup(); } catch { /* 무시 */ } cleanup = null; }
    },
  };
}
