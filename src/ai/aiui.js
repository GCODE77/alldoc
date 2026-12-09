// 16단계 AI 도우미 화면: 설정 시트(켜기, 키, 모델), AI 도우미 창(아래 시트 / 넓은 화면은 옆 창), 보내기 전 확인, 미리보기(diff), 적용, 되돌리기, 스킬.
// 문서 글은 사용자가 확인을 눌러야만 Anthropic 으로 간다. 키는 화면에 다시 보여 주지 않고 로그에도 남기지 않는다.
import { AiError, MODELS, MAX_TOKENS, createAiStore, createEditSession, diffLines, isTextEditable, runAi, scrub } from './aicore.js';
import { askConfirm } from '../common/ui.js';

function el(tag, props = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, String(v));
  }
  if (text != null) e.textContent = text;
  return e;
}

function openStorage() {
  try { return window.localStorage; } catch { /* 저장소 사용 불가(사생활 보호 모드 등) */ }
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

export function initAi({ getViewer }) {
  const store = createAiStore(openStorage());
  const btnAi = document.getElementById('btn-ai');
  const btnSettings = document.getElementById('btn-settings');
  let sessionSkip = false; // "이번 세션 동안 묻지 않기": 메모리에만 두고 저장하지 않는다
  const states = new WeakMap(); // 뷰어마다 { edit, pending, busy }
  let panel = null;

  function stateOf(v) {
    let s = states.get(v);
    if (!s) { s = { edit: createEditSession(v), pending: null, busy: false }; states.set(v, s); }
    return s;
  }

  // ---- 보내기 전 확인 ----
  function askSend(chars) {
    if (sessionSkip) return Promise.resolve(true);
    return new Promise((resolve) => {
      document.getElementById('ai-confirm')?.remove();
      const ov = el('div', { id: 'ai-confirm', class: 'overlay', role: 'alertdialog', 'aria-label': 'AI 전송 확인' });
      const sheet = el('section', { class: 'sheet update-sheet' });
      const msg = el('p', { id: 'ai-confirm-msg' }, '이 문서 내용(약 ' + chars.toLocaleString('ko-KR') + '자)이 Anthropic으로 전송됩니다. 보낼까요?');
      const lab = el('label', { class: 'ai-check' });
      const cb = el('input', { type: 'checkbox', id: 'ai-confirm-skip' });
      lab.append(cb, el('span', {}, '이번 세션 동안 묻지 않기'));
      const row = el('div', { class: 'update-actions' });
      const ok = el('button', { type: 'button', id: 'ai-confirm-ok', class: 'primary' }, '보내기');
      const no = el('button', { type: 'button', id: 'ai-confirm-cancel' }, '취소');
      const done = (v) => { if (v && cb.checked) sessionSkip = true; ov.remove(); resolve(v); };
      ok.addEventListener('click', () => done(true));
      no.addEventListener('click', () => done(false));
      ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(false); });
      row.append(ok, no);
      sheet.append(el('h2', {}, 'AI로 보내기 확인'), msg, lab, row);
      ov.appendChild(sheet);
      document.body.appendChild(ov);
      no.focus();
    });
  }

  // ---- 설정 시트 ----
  function openSettings() {
    document.getElementById('ai-settings')?.remove();
    const ov = el('div', { id: 'ai-settings', class: 'overlay', role: 'dialog', 'aria-label': '설정' });
    const sheet = el('section', { class: 'sheet' });
    const head = el('header');
    const close = el('button', { type: 'button', id: 'ai-settings-close' }, '닫기');
    head.append(el('h2', {}, '설정'), close);

    const on = el('input', { type: 'checkbox', id: 'ai-enable' });
    on.checked = store.isEnabled();
    const onLab = el('label', { class: 'ai-check' });
    onLab.append(on, el('span', {}, 'AI 도우미 사용'));
    const note = el('p', { class: 'tm' }, '기본은 꺼져 있습니다. 켜고 본인의 Anthropic API 키를 넣으면, 확인을 누를 때마다 현재 문서의 글이 Anthropic(api.anthropic.com)으로 전송되어 편집 결과를 받아 옵니다. 비용은 본인 키로 청구됩니다.');
    const keyLab = el('label', { for: 'ai-key' }, 'Anthropic API 키');
    const key = el('input', { type: 'password', id: 'ai-key', autocomplete: 'off', spellcheck: 'false', placeholder: 'sk-ant-...' });
    const keyState = el('p', { id: 'ai-key-state', class: 'tm', role: 'status' });
    const showState = () => { keyState.textContent = store.hasKey() ? '키가 이 기기에 저장되어 있습니다(다시 보여 주지 않습니다).' : '저장된 키가 없습니다.'; };
    showState();
    const saveKey = el('button', { type: 'button', id: 'ai-key-save', class: 'primary' }, '키 저장');
    const clearKey = el('button', { type: 'button', id: 'ai-key-clear' }, '키 지우기');
    const krow = el('div', { class: 'update-actions' });
    krow.append(saveKey, clearKey);
    const modelLab = el('label', { for: 'ai-model' }, '모델');
    const model = el('select', { id: 'ai-model' });
    for (const m of MODELS) model.appendChild(el('option', { value: m.id }, m.label));
    model.value = store.getModel();
    const risk = el('p', { class: 'tm' }, '주의: 키는 이 기기의 앱 저장소(localStorage)에 암호화 없이 저장됩니다. 이 기기를 쓰는 다른 사람이나 악성 앱이 접근할 수 있으니 공용 기기에서는 쓰지 말고, 사용 한도를 낮게 둔 키를 쓰세요. 안드로이드 앱도 같은 방식입니다.');

    on.addEventListener('change', () => { store.setEnabled(on.checked); refresh(); });
    saveKey.addEventListener('click', () => {
      try {
        if (!key.value.trim()) { keyState.textContent = '키를 입력해 주세요.'; return; }
        store.setKey(key.value);
        key.value = '';
        showState();
        refresh();
      } catch (e) {
        keyState.textContent = e instanceof AiError ? e.userMessage : '키를 저장하지 못했습니다.';
      }
    });
    clearKey.addEventListener('click', () => { store.clearKey(); key.value = ''; showState(); refresh(); });
    model.addEventListener('change', () => store.setModel(model.value));
    close.addEventListener('click', () => ov.remove());
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') ov.remove(); });
    sheet.append(head, onLab, note, keyLab, key, keyState, krow, modelLab, model, risk);
    ov.appendChild(sheet);
    document.body.appendChild(ov);
    on.focus();
  }

  // ---- AI 도우미 창 ----
  function buildPanel() {
    const p = el('aside', { id: 'ai-panel', class: 'ai-panel', 'aria-label': 'AI 도우미', hidden: true });
    const head = el('header');
    const close = el('button', { type: 'button', id: 'ai-panel-close' }, '닫기');
    head.append(el('h2', {}, '🤖 AI 도우미'), close);
    const skills = el('div', { id: 'ai-skills', class: 'ai-skills' });
    const slash = el('div', { id: 'ai-slash', class: 'ai-slash', role: 'listbox', hidden: true });
    const prompt = el('textarea', { id: 'ai-prompt', rows: '3', placeholder: '무엇을 할까요? (/ 를 입력하면 스킬 목록)', 'aria-label': 'AI에게 시킬 일' });
    const row = el('div', { class: 'ai-row' });
    const send = el('button', { type: 'button', id: 'ai-send', class: 'primary' }, '보내기');
    const saveSkill = el('button', { type: 'button', id: 'ai-save-skill' }, '스킬로 저장');
    row.append(send, saveSkill);
    const status = el('p', { id: 'ai-status', class: 'tm', role: 'status' });
    const result = el('div', { id: 'ai-result', class: 'ai-result' });
    const undoRow = el('div', { id: 'ai-undo-row', class: 'ai-row' });
    p.append(head, skills, prompt, slash, row, status, result, undoRow);

    close.addEventListener('click', () => { p.hidden = true; document.body.classList.remove('ai-open'); });
    prompt.addEventListener('input', () => renderSlash());
    prompt.addEventListener('keydown', (e) => { if (e.key === 'Escape') slash.hidden = true; });
    send.addEventListener('click', () => doSend());
    saveSkill.addEventListener('click', () => {
      const text = prompt.value.trim();
      if (!text) { setStatus('저장할 지시문을 먼저 적어 주세요.'); return; }
      const name = window.prompt('스킬 이름을 적어 주세요.', text.slice(0, 12));
      if (!name) return;
      try { store.addSkill(name, text); renderSkills(); setStatus('스킬 "' + name.trim().slice(0, 40) + '"을 저장했습니다.'); }
      catch (e) { setStatus(e instanceof AiError ? e.userMessage : '스킬을 저장하지 못했습니다.'); }
    });
    document.body.appendChild(p);
    return p;
  }

  function setStatus(msg, isError) {
    const s = document.getElementById('ai-status');
    if (!s) return;
    s.textContent = msg || '';
    s.classList.toggle('ai-error', !!isError);
    s.setAttribute('role', isError ? 'alert' : 'status');
  }

  function renderSkills() {
    const box = document.getElementById('ai-skills');
    box.replaceChildren();
    for (const s of store.listSkills()) {
      const wrap = el('span', { class: 'ai-skill' });
      const b = el('button', { type: 'button', class: 'ai-skill-btn', 'data-skill': s.id, title: s.instruction }, s.name);
      b.addEventListener('click', () => { document.getElementById('ai-prompt').value = s.instruction; document.getElementById('ai-slash').hidden = true; });
      wrap.appendChild(b);
      if (!s.builtin) {
        const d = el('button', { type: 'button', class: 'ai-skill-del', 'aria-label': '스킬 삭제: ' + s.name, 'data-del': s.id }, '✕');
        d.addEventListener('click', async () => {
          if (await askConfirm('스킬 "' + s.name + '"을 삭제할까요?', { okLabel: '삭제', title: '스킬 삭제' })) { store.removeSkill(s.id); renderSkills(); }
        });
        wrap.appendChild(d);
      }
      box.appendChild(wrap);
    }
  }

  // 지시 칸에 "/" 로 시작해 적으면 스킬 목록을 보여 준다
  function renderSlash() {
    const prompt = document.getElementById('ai-prompt');
    const box = document.getElementById('ai-slash');
    const v = prompt.value;
    if (!v.startsWith('/')) { box.hidden = true; return; }
    const q = v.slice(1).trim().toLowerCase();
    const list = store.listSkills().filter((s) => s.name.toLowerCase().includes(q));
    box.replaceChildren();
    for (const s of list) {
      const b = el('button', { type: 'button', role: 'option', class: 'ai-slash-item', 'data-skill': s.id }, '/' + s.name);
      b.addEventListener('click', () => { prompt.value = s.instruction; box.hidden = true; prompt.focus(); });
      box.appendChild(b);
    }
    if (!list.length) box.appendChild(el('p', { class: 'tm' }, '맞는 스킬이 없습니다.'));
    box.hidden = false;
  }

  function renderResult() {
    const result = document.getElementById('ai-result');
    const undoRow = document.getElementById('ai-undo-row');
    result.replaceChildren();
    undoRow.replaceChildren();
    const v = getViewer();
    if (!isTextEditable(v)) return;
    const st = stateOf(v);
    if (st.pending) {
      const { before, after, truncated } = st.pending;
      if (truncated) result.appendChild(el('p', { class: 'ai-error', role: 'alert' }, '결과가 길이 제한(' + MAX_TOKENS + ' 토큰)에서 잘렸습니다. 문서가 길면 일부만 나눠 시키세요. 잘린 결과는 적용할 수 없습니다.'));
      const diff = el('div', { id: 'ai-diff', class: 'ai-diff', 'aria-label': '변경 미리보기' });
      for (const op of diffLines(before, after)) {
        const line = el('div', { class: 'ai-d-' + op.t }, (op.t === 'add' ? '+ ' : op.t === 'del' ? '- ' : '  ') + op.s);
        diff.appendChild(line);
      }
      result.appendChild(diff);
      const row = el('div', { class: 'ai-row' });
      const apply = el('button', { type: 'button', id: 'ai-apply', class: 'primary', disabled: !!truncated }, '적용');
      const drop = el('button', { type: 'button', id: 'ai-discard' }, '버리기');
      apply.addEventListener('click', async () => {
        if (v.getText() !== before && !(await askConfirm('AI에게 보낸 뒤 문서가 바뀌었습니다. 그래도 AI 결과로 바꿀까요?', { okLabel: '바꾸기', title: '문서가 바뀌었습니다' }))) return;
        st.edit.apply(after);
        st.pending = null;
        setStatus('적용했습니다. 되돌리기로 원래대로 돌릴 수 있습니다.');
        renderResult();
      });
      drop.addEventListener('click', () => { st.pending = null; setStatus('결과를 버렸습니다.'); renderResult(); });
      row.append(apply, drop);
      result.appendChild(row);
    }
    if (st.edit.canUndo()) {
      const undo = el('button', { type: 'button', id: 'ai-undo' }, '되돌리기');
      undo.addEventListener('click', () => { st.edit.undo(); setStatus('원래 글로 되돌렸습니다.'); renderResult(); });
      undoRow.appendChild(undo);
    }
  }

  async function doSend() {
    const v = getViewer();
    if (!isTextEditable(v)) return;
    const st = stateOf(v);
    if (st.busy) return;
    const instruction = document.getElementById('ai-prompt').value;
    const before = v.getText();
    st.busy = true;
    const send = document.getElementById('ai-send');
    send.disabled = true;
    setStatus('');
    try {
      const r = await runAi({
        store,
        fetchImpl: (u, i) => window.fetch(u, i),
        confirm: askSend,
        text: before,
        instruction,
        isOnline: () => navigator.onLine !== false,
      });
      if (r.status === 'ok') {
        st.pending = { before, after: r.text, truncated: r.truncated };
        if (getViewer() === v) setStatus('AI가 보낸 결과를 확인하고 적용하거나 버리세요.');
      } else if (getViewer() === v) {
        setStatus('보내지 않았습니다.');
      }
    } catch (e) {
      const msg = e instanceof AiError ? e.userMessage : 'AI 요청 중 알 수 없는 오류가 났습니다.';
      if (getViewer() === v) setStatus(scrub(msg, store.getKey()), true);
    } finally {
      st.busy = false;
      const s2 = document.getElementById('ai-send');
      if (s2) s2.disabled = false;
      if (getViewer() === v) renderResult();
    }
  }

  function openPanel() {
    if (!panel) panel = buildPanel();
    renderSkills();
    panel.hidden = false;
    document.body.classList.add('ai-open');
    renderResult();
    document.getElementById('ai-prompt').focus();
  }

  // 탭이 바뀌거나 설정이 바뀔 때: 버튼 표시, 창 내용 갱신
  function refresh() {
    const enabled = store.isEnabled();
    btnAi.hidden = !enabled;
    const v = getViewer();
    const ok = isTextEditable(v);
    btnAi.disabled = !ok;
    btnAi.title = ok ? '' : '글자 문서(txt, 마크다운, HTML)를 연 탭에서만 쓸 수 있습니다.';
    if (panel && !panel.hidden) {
      if (!enabled) { panel.hidden = true; document.body.classList.remove('ai-open'); }
      else {
        const noTab = !ok;
        document.getElementById('ai-send').disabled = noTab || (v && stateOf(v).busy);
        if (noTab) setStatus('이 탭의 문서는 AI 도우미를 지원하지 않습니다(txt, 마크다운, HTML만 가능).');
        renderResult();
      }
    }
  }

  btnSettings.addEventListener('click', openSettings);
  btnAi.addEventListener('click', openPanel);
  window.addEventListener('alldoc:state', refresh);
  refresh();
  return { refresh, store };
}
