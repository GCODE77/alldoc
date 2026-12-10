// 텍스트(.txt) 뷰어(28단계): 편집 글상자 + 찾기/바꾸기 줄 + 줄 바꿈, 글자 크기, 인코딩/줄바꿈 표시 리본.
// 저장은 예전과 같다(원본 인코딩 해석, 줄바꿈 유지, UTF-8 로 저장). 글 바꾸기는 execCommand 로 해서 실행취소 기록이 이어진다.
import { decodeText, encodeText } from './txt.js';
import { findAll, lineCol, lineStart, nextMatch, replaceAll } from './txtedit.js';
import { formatSize } from '../common/fileio.js';
import { askText, showToast } from '../common/ui.js';
import { t } from '../common/i18n.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
const SIZES = [12, 14, 16, 18, 20, 24, 28, 32];

export function mountTxt(container, { name, bytes, setSaveEnabled, ribbonChanged }) {
  const info = decodeText(bytes);
  const line = el('div', { class: 'fileinfo', id: 'txt-info' });
  const eolLabel = info.eol === '\r\n' ? 'CRLF' : 'LF';
  line.textContent = name + ' | ' + t('인코딩 {enc}', { enc: info.encoding.toUpperCase() }) + ' | ' + t('줄바꿈 {eol}', { eol: eolLabel }) + ' | ' + formatSize(bytes.length);
  container.appendChild(line);
  if (info.note) container.appendChild(el('div', { class: 'notice', id: 'txt-note' }, info.note));

  // 찾기/바꾸기 줄(리본의 찾기 단추로 열고 닫는다)
  const fbar = el('div', { class: 'txt-find', id: 'txt-find' });
  fbar.hidden = true;
  const fin = el('input', { type: 'text', id: 'txt-find-input', class: 'txt-in', 'aria-label': t('찾을 글'), placeholder: t('찾을 글'), spellcheck: 'false' });
  const rin = el('input', { type: 'text', id: 'txt-repl-input', class: 'txt-in', 'aria-label': t('바꿀 글'), placeholder: t('바꿀 글'), spellcheck: 'false' });
  const cs = el('input', { type: 'checkbox', id: 'txt-find-case' });
  const csl = el('label', { class: 'txt-cs' });
  csl.append(cs, el('span', {}, t('대소문자 구분')));
  const bPrev = el('button', { type: 'button', id: 'txt-find-prev' }, t('이전'));
  const bNext = el('button', { type: 'button', id: 'txt-find-next' }, t('다음'));
  const bRep = el('button', { type: 'button', id: 'txt-repl-one' }, t('바꾸기'));
  const bAll = el('button', { type: 'button', id: 'txt-repl-all' }, t('모두 바꾸기'));
  const cnt = el('span', { class: 'txt-cnt', id: 'txt-find-count', role: 'status' });
  fbar.append(fin, rin, csl, bPrev, bNext, bRep, bAll, cnt);
  container.appendChild(fbar);

  const area = el('textarea', { id: 'txt-editor', 'aria-label': t('텍스트 편집'), spellcheck: 'false' });
  area.value = info.text;
  container.appendChild(area);
  const status = el('div', { class: 'src-status', id: 'txt-status', role: 'status' });
  container.appendChild(status);

  let base = info.text; // 마지막으로 저장했거나 연 시점의 내용. 같은 내용으로 돌아오면 변경 없음으로 본다
  let wrap = true;
  let fontPx = 16;
  let findOpen = false;
  const refreshSave = () => setSaveEnabled && setSaveEnabled(area.value !== base);
  const notify = (light) => { if (ribbonChanged) ribbonChanged(light); };

  function updateStatus() {
    const lc = lineCol(area.value, area.selectionStart);
    status.textContent = t('{l}줄 {c}칸', { l: lc.line, c: lc.col }) + ' · ' + t('글자 {n}자', { n: [...area.value].length }) + ' · ' + info.encoding.toUpperCase() + ' · ' + eolLabel;
  }
  function updateCount() {
    if (!fin.value) { cnt.textContent = ''; return; }
    cnt.textContent = t('{n}개 찾음', { n: findAll(area.value, fin.value, { matchCase: cs.checked }).length });
  }
  area.addEventListener('input', () => { refreshSave(); updateStatus(); if (findOpen) updateCount(); });
  for (const ev of ['keyup', 'click', 'select']) area.addEventListener(ev, updateStatus);

  // 글상자의 한 범위를 바꾼다(실행취소 기록 유지, 안 되면 값을 직접 바꾼다)
  function replaceRange(from, to, insert) {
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
  }
  const opts = () => ({ matchCase: cs.checked });
  function find(backward) {
    if (!fin.value) { fin.focus(); return -1; }
    const from = backward ? area.selectionStart : area.selectionEnd;
    const p = nextMatch(area.value, fin.value, from, { ...opts(), backward });
    if (p < 0) { cnt.textContent = t('찾지 못했습니다'); return -1; }
    area.focus();
    area.setSelectionRange(p, p + fin.value.length);
    const lh = parseFloat(getComputedStyle(area).lineHeight) || fontPx * 1.5;
    const lc = lineCol(area.value, p);
    if (lc.line * lh < area.scrollTop || lc.line * lh > area.scrollTop + area.clientHeight - lh) area.scrollTop = Math.max(0, (lc.line - 3) * lh);
    updateCount();
    updateStatus();
    return p;
  }
  function replaceOne() {
    if (!fin.value) return;
    const s = area.selectionStart;
    const e = area.selectionEnd;
    const cur = area.value.slice(s, e);
    const same = opts().matchCase ? cur === fin.value : cur.toLowerCase() === fin.value.toLowerCase();
    if (same && e > s) replaceRange(s, e, rin.value);
    find(false);
  }
  function replaceEvery() {
    if (!fin.value) return;
    const r = replaceAll(area.value, fin.value, rin.value, opts());
    if (!r.count) { cnt.textContent = t('찾지 못했습니다'); return; }
    replaceRange(0, area.value.length, r.text);
    cnt.textContent = t('{n}개를 바꿨습니다', { n: r.count });
    showToast(t('{n}개를 바꿨습니다', { n: r.count }));
  }
  bNext.addEventListener('click', () => find(false));
  bPrev.addEventListener('click', () => find(true));
  bRep.addEventListener('click', replaceOne);
  bAll.addEventListener('click', replaceEvery);
  fin.addEventListener('input', updateCount);
  cs.addEventListener('change', updateCount);
  fin.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); find(e.shiftKey); } else if (e.key === 'Escape') setFind(false); });
  rin.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); replaceOne(); } else if (e.key === 'Escape') setFind(false); });
  function setFind(on) {
    findOpen = on;
    fbar.hidden = !on;
    if (on) {
      const sel = area.value.slice(area.selectionStart, area.selectionEnd);
      if (sel && !sel.includes('\n')) fin.value = sel;
      fin.focus();
      fin.select();
      updateCount();
    } else area.focus();
    notify(true);
  }
  // Ctrl+F / Ctrl+H 는 글상자에 있을 때만 가로챈다
  area.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'h')) { e.preventDefault(); setFind(true); }
  });

  function applyView() {
    area.style.fontSize = fontPx + 'px';
    area.setAttribute('wrap', wrap ? 'soft' : 'off');
    area.style.whiteSpace = wrap ? 'pre-wrap' : 'pre';
    area.style.overflowX = wrap ? 'hidden' : 'auto';
    notify(true);
  }
  const step = (d) => {
    const i = SIZES.indexOf(fontPx);
    const at = i < 0 ? SIZES.findIndex((s) => s >= fontPx) : i;
    fontPx = SIZES[Math.max(0, Math.min(SIZES.length - 1, (at < 0 ? SIZES.length - 1 : at) + d))];
    applyView();
  };

  // 실행취소/다시실행: 글상자의 기본 기록을 쓴다
  const editCmd = (cmd) => {
    area.focus();
    try { document.execCommand(cmd); } catch { /* 지원하지 않는 환경 */ }
    refreshSave();
    updateStatus();
  };
  applyView();
  updateStatus();
  return {
    canSave: true,
    undo: () => editCmd('undo'),
    redo: () => editCmd('redo'),
    ribbon: () => [
      { tab: t('홈'), group: t('편집'), items: [
        { label: t('실행취소'), icon: '↶', run: () => editCmd('undo') },
        { label: t('다시실행'), icon: '↷', run: () => editCmd('redo') },
        { label: t('모두 선택'), icon: '▣', run: () => { area.focus(); area.select(); updateStatus(); } },
      ] },
      { tab: t('홈'), group: t('찾기'), items: [
        { label: t('찾기/바꾸기'), icon: '🔍', title: t('찾기와 바꾸기 줄 열고 닫기(Ctrl+F)'), run: () => setFind(!findOpen), active: () => findOpen },
        { label: t('줄 이동'), icon: '↧', run: async () => {
          const n = await askText(t('이동할 줄 번호'), { initial: '1', validate: (x) => (/^\d{1,9}$/.test(x.trim()) && Number(x) >= 1 ? { ok: true } : { ok: false, message: t('1 이상의 숫자를 넣어 주세요.') }) });
          if (n == null) return;
          const p = lineStart(area.value, Number(n));
          area.focus();
          area.setSelectionRange(p, p);
          const lh = parseFloat(getComputedStyle(area).lineHeight) || fontPx * 1.5;
          area.scrollTop = Math.max(0, (Number(n) - 3) * lh);
          updateStatus();
        } },
      ] },
      { tab: t('보기'), group: t('글자'), items: [
        { kind: 'select', label: t('글자 크기'), options: () => SIZES.map((n) => ({ value: n, label: String(n) })), value: () => fontPx, run: (v) => { fontPx = Number(v); applyView(); }, width: 56 },
        { label: t('크게'), icon: 'A▲', small: true, run: () => step(1), title: t('글자 크게') },
        { label: t('작게'), icon: 'A▼', small: true, run: () => step(-1), title: t('글자 작게') },
      ] },
      { tab: t('보기'), group: t('줄 바꿈'), items: [
        { label: t('자동 줄 바꿈'), icon: '↵', title: t('긴 줄을 화면 끝에서 줄 바꿈(파일은 바뀌지 않음)'), run: () => { wrap = !wrap; applyView(); }, active: () => wrap },
      ] },
      { tab: t('보기'), group: t('정보'), items: [
        { label: t('문서 정보'), icon: 'ⓘ', title: t('인코딩 {enc}', { enc: info.encoding.toUpperCase() }) + ' / ' + t('줄바꿈 {eol}', { eol: eolLabel }), run: () => showToast(t('인코딩 {enc}', { enc: info.encoding.toUpperCase() }) + ' · ' + t('줄바꿈 {eol}', { eol: eolLabel }) + ' · ' + t('저장할 때는 UTF-8 로 저장됩니다.')) },
      ] },
    ],
    // 16단계 AI 도우미용 선택 계약: 전체 글 읽기와 바꾸기(바꾼 뒤 변경 여부를 다시 계산한다)
    getText: () => area.value,
    setText(text) {
      area.value = String(text);
      refreshSave();
      updateStatus();
    },
    getSave() {
      base = area.value;
      return { bytes: encodeText(area.value, info.eol), mime: 'text/plain;charset=utf-8' };
    },
  };
}
