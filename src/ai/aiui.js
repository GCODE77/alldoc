// 16단계 AI 도우미 화면: 설정 시트(켜기, 키, 모델), AI 도우미 창(아래 시트 / 넓은 화면은 옆 창), 보내기 전 확인, 미리보기(diff), 적용, 되돌리기, 스킬.
// 문서 글은 사용자가 확인을 눌러야만 Anthropic 으로 간다. 키는 화면에 다시 보여 주지 않고 로그에도 남기지 않는다.
import { AiError, MODELS, MAX_TOKENS, MAX_REFS, PROVIDERS, providerOf, createAiStore, createEditSession, diffLines, isTextEditable, runAi, scrub } from './aicore.js';
import { askConfirm, showToast } from '../common/ui.js';
import { t, getLang, getLangSetting, setLangSetting } from '../common/i18n.js';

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

// getRefDocs(): 지금 문서 말고 열린 다른 문서들 [{ id, name, getText }] (@ 로 참고 자료로 붙인다, 32단계)
export function initAi({ getViewer, hasUnsaved, extendSettings = null, getRefDocs = () => [] }) {
  const store = createAiStore(openStorage());
  const btnAi = document.getElementById('btn-ai');
  const btnSettings = document.getElementById('btn-settings');
  let sessionSkip = false; // "이번 세션 동안 묻지 않기": 메모리에만 두고 저장하지 않는다
  const states = new WeakMap(); // 뷰어마다 { edit, pending, busy }
  let panel = null;
  let refIds = []; // @ 로 고른 참고 문서 id

  function stateOf(v) {
    let s = states.get(v);
    if (!s) { s = { edit: createEditSession(v), pending: null, busy: false }; states.set(v, s); }
    return s;
  }

  // ---- 보내기 전 확인 ----
  function askSend(chars, info = {}) {
    if (sessionSkip && !info.skipped) return Promise.resolve(true);
    return new Promise((resolve) => {
      document.getElementById('ai-confirm')?.remove();
      const ov = el('div', { id: 'ai-confirm', class: 'overlay', role: 'alertdialog', 'aria-label': t('AI 전송 확인') });
      const sheet = el('section', { class: 'sheet update-sheet' });
      const pv = providerOf(store.getProvider());
      const msg = el('p', { id: 'ai-confirm-msg' }, t('이 문서 내용(약 {n}자)이 {name}({host})으로 전송됩니다. 보낼까요?', { n: chars.toLocaleString(getLang() === 'ko' ? 'ko-KR' : 'en-US'), name: pv.name, host: pv.host }));
      const extra = [];
      if (info.refs && info.refs.length) extra.push(el('p', { id: 'ai-confirm-refs' }, t('참고 문서도 함께 보냅니다: {names}', { names: info.refs.join(', ') })));
      if (info.hidden) extra.push(el('p', { id: 'ai-confirm-hidden' }, t('전화번호, 이메일 같은 개인정보 {n}개는 가려서 보내고, 결과에서 원래대로 되돌립니다.', { n: info.hidden })));
      if (info.skipped) extra.push(el('p', { id: 'ai-confirm-skipped' }, t('주의: 문서에 개인정보 표시와 같은 모양의 글이 있어 이번에는 개인정보를 가리지 못하고 그대로 보냅니다.')));
      const lab = el('label', { class: 'ai-check' });
      const cb = el('input', { type: 'checkbox', id: 'ai-confirm-skip' });
      lab.append(cb, el('span', {}, t('이번 세션 동안 묻지 않기')));
      const row = el('div', { class: 'update-actions' });
      const ok = el('button', { type: 'button', id: 'ai-confirm-ok', class: 'primary' }, t('보내기'));
      const no = el('button', { type: 'button', id: 'ai-confirm-cancel' }, t('취소'));
      const done = (v) => { if (v && cb.checked) sessionSkip = true; ov.remove(); resolve(v); };
      ok.addEventListener('click', () => done(true));
      no.addEventListener('click', () => done(false));
      ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(false); });
      row.append(ok, no);
      sheet.append(el('h2', {}, t('AI로 보내기 확인')), msg, ...extra, lab, row);
      ov.appendChild(sheet);
      document.body.appendChild(ov);
      no.focus();
    });
  }

  // ---- 설정 시트 ----
  function openSettings() {
    document.getElementById('ai-settings')?.remove();
    const ov = el('div', { id: 'ai-settings', class: 'overlay', role: 'dialog', 'aria-label': t('설정') });
    const sheet = el('section', { class: 'sheet' });
    const head = el('header');
    const close = el('button', { type: 'button', id: 'ai-settings-close' }, t('닫기'));
    head.append(el('h2', {}, t('설정')), close);

    // 화면 언어(19단계): 바꾸면 화면을 다시 불러온다. 언어 이름은 각자의 언어로 적는다(찾기 쉽게).
    const langBox = el('div', { id: 'lang-box' });
    const langLab = el('label', { for: 'lang-select' }, t('언어'));
    const langSel = el('select', { id: 'lang-select' });
    for (const [v, label] of [['auto', t('자동(기기 설정)')], ['ko', '한국어'], ['en', 'English']]) langSel.appendChild(el('option', { value: v }, label));
    langSel.value = getLangSetting();
    langSel.addEventListener('change', async () => {
      if (hasUnsaved && hasUnsaved()) {
        showToast(t('저장하지 않은 문서가 있습니다. 저장하거나 닫은 뒤에 언어를 바꿔 주세요.'), { kind: 'error' });
        langSel.value = getLangSetting();
        return;
      }
      setLangSetting(langSel.value);
      location.reload();
    });
    langBox.append(langLab, langSel);

    const on = el('input', { type: 'checkbox', id: 'ai-enable' });
    on.checked = store.isEnabled();
    const onLab = el('label', { class: 'ai-check' });
    onLab.append(on, el('span', {}, t('AI 도우미 사용')));
    const note = el('p', { class: 'tm' }, t('기본은 꺼져 있습니다. 켜고 공급자와 본인의 API 키를 고르면, 확인을 누를 때마다 현재 문서의 글이 그 공급자로 전송되어 편집 결과를 받아 옵니다. 비용은 본인 키로 청구됩니다. Ollama 는 이 컴퓨터 안에서만 동작합니다.'));
    const provLab = el('label', { for: 'ai-provider' }, t('AI 공급자'));
    const prov = el('select', { id: 'ai-provider' });
    for (const p of PROVIDERS) prov.appendChild(el('option', { value: p.id }, p.id === 'ollama' ? t('Ollama (이 컴퓨터)') : p.name));
    prov.value = store.getProvider();
    const provNote = el('p', { id: 'ai-provider-note', class: 'tm' });
    const keyLab = el('label', { for: 'ai-key' });
    const key = el('input', { type: 'password', id: 'ai-key', autocomplete: 'off', spellcheck: 'false' });
    const keyState = el('p', { id: 'ai-key-state', class: 'tm', role: 'status' });
    const showState = () => {
      const p = providerOf(store.getProvider());
      if (!p.needsKey) { keyState.textContent = t('Ollama 는 키가 필요 없습니다.'); return; }
      keyState.textContent = store.hasStoredKey() ? t('키가 이 기기에 저장되어 있습니다(다시 보여 주지 않습니다).') : t('저장된 키가 없습니다.');
    };
    const saveKey = el('button', { type: 'button', id: 'ai-key-save', class: 'primary' }, t('키 저장'));
    const clearKey = el('button', { type: 'button', id: 'ai-key-clear' }, t('키 지우기'));
    const krow = el('div', { class: 'update-actions' });
    krow.append(saveKey, clearKey);
    const modelLab = el('label', { for: 'ai-model' }, t('모델'));
    const modelBox = el('div', { id: 'ai-model-box' });
    // 공급자에 맞춰 키 칸, 모델 칸(Anthropic 은 목록, 나머지는 직접 적기와 제안)을 다시 그린다
    const renderProvider = () => {
      const p = providerOf(store.getProvider());
      keyLab.textContent = t('{name} API 키', { name: p.name });
      key.placeholder = p.keyHint;
      // CSS 의 display 가 hidden 속성을 이기므로 style 로 숨긴다
      for (const x of [keyLab, key, krow]) { x.hidden = !p.needsKey; x.style.display = p.needsKey ? '' : 'none'; }
      provNote.textContent = p.id === 'ollama'
        ? t('Ollama 를 이 컴퓨터에서 켜고, 이 앱 주소를 OLLAMA_ORIGINS 에 허용해야 합니다. 안드로이드 앱에서는 쓸 수 없습니다.')
        : t('보내는 곳: {host}', { host: p.host });
      showState();
      modelBox.replaceChildren();
      if (p.id === 'anthropic') {
        const sel = el('select', { id: 'ai-model' });
        for (const m of MODELS) sel.appendChild(el('option', { value: m.id }, m.label));
        sel.value = store.getModel();
        sel.addEventListener('change', () => store.setModel(sel.value));
        modelBox.append(sel);
      } else {
        const list = el('datalist', { id: 'ai-model-list' });
        for (const s of p.suggest) list.appendChild(el('option', { value: s }));
        const inp = el('input', { type: 'text', id: 'ai-model', list: 'ai-model-list', spellcheck: 'false', autocomplete: 'off', value: store.getModel(), style: 'width:100%;box-sizing:border-box' });
        const mState = el('p', { id: 'ai-model-state', class: 'tm', role: 'status' }, t('모델 이름은 공급자 누리집에서 확인해 적어 주세요. 제안값은 예시입니다.'));
        inp.addEventListener('change', () => {
          try { store.setModel(inp.value); inp.value = store.getModel(); mState.textContent = t('모델을 저장했습니다: {m}', { m: store.getModel() }); }
          catch (e) { mState.textContent = e instanceof AiError ? e.userMessage : t('모델을 저장하지 못했습니다.'); }
        });
        modelBox.append(inp, list, mState);
      }
    };
    const risk = el('p', { class: 'tm' }, t('주의: 키는 이 기기의 앱 저장소(localStorage)에 암호화 없이 저장됩니다. 이 기기를 쓰는 다른 사람이나 악성 앱이 접근할 수 있으니 공용 기기에서는 쓰지 말고, 사용 한도를 낮게 둔 키를 쓰세요. 안드로이드 앱도 같은 방식입니다.'));

    on.addEventListener('change', () => { store.setEnabled(on.checked); refresh(); });
    saveKey.addEventListener('click', () => {
      try {
        if (!key.value.trim()) { keyState.textContent = t('키를 입력해 주세요.'); return; }
        store.setKey(key.value);
        key.value = '';
        showState();
        refresh();
      } catch (e) {
        keyState.textContent = e instanceof AiError ? e.userMessage : t('키를 저장하지 못했습니다.');
      }
    });
    clearKey.addEventListener('click', () => { store.clearKey(); key.value = ''; showState(); refresh(); });
    prov.addEventListener('change', () => { store.setProvider(prov.value); key.value = ''; renderProvider(); refresh(); });
    close.addEventListener('click', () => ov.remove());
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') ov.remove(); });
    sheet.append(head, langBox, onLab, note, provLab, prov, provNote, keyLab, key, keyState, krow, modelLab, modelBox, risk);
    renderProvider();
    if (extendSettings) extendSettings(sheet);
    ov.appendChild(sheet);
    document.body.appendChild(ov);
    on.focus();
  }

  // ---- AI 도우미 창 ----
  function buildPanel() {
    const p = el('aside', { id: 'ai-panel', class: 'ai-panel', 'aria-label': t('AI 도우미'), hidden: true });
    const head = el('header');
    const close = el('button', { type: 'button', id: 'ai-panel-close' }, t('닫기'));
    // 넓은 화면에서는 왼쪽/오른쪽 옆 창으로 옮길 수 있다(선택을 이 기기에만 기억한다)
    const dock = el('button', { type: 'button', id: 'ai-dock', class: 'ai-dock-btn' });
    const setDock = (left) => {
      document.body.classList.toggle('ai-left', left);
      dock.textContent = left ? t('오른쪽으로 옮기기') : t('왼쪽으로 옮기기');
      try { window.localStorage.setItem('alldoc-ai-dock', left ? 'left' : 'right'); } catch { /* 저장 실패는 무시 */ }
    };
    let dockLeft = false;
    try { dockLeft = window.localStorage.getItem('alldoc-ai-dock') === 'left'; } catch { /* 무시 */ }
    setDock(dockLeft);
    dock.addEventListener('click', () => { dockLeft = !dockLeft; setDock(dockLeft); });
    const headBtns = el('span', { class: 'ai-head-btns' });
    headBtns.append(dock, close);
    head.append(el('h2', {}, t('🤖 AI 도우미')), headBtns);
    const skills = el('div', { id: 'ai-skills', class: 'ai-skills' });
    const slash = el('div', { id: 'ai-slash', class: 'ai-slash', role: 'listbox', hidden: true });
    const prompt = el('textarea', { id: 'ai-prompt', rows: '3', placeholder: t('무엇을 할까요? (/ 스킬 목록, @ 다른 문서 붙이기)'), 'aria-label': t('AI에게 시킬 일') });
    const refs = el('div', { id: 'ai-refs', class: 'ai-skills' });
    const pLab = el('label', { class: 'ai-check', title: t('주민번호, 카드번호, 이메일, 전화번호를 표시로 바꿔 보내고 결과에서 되돌립니다') });
    const pCb = el('input', { type: 'checkbox', id: 'ai-pseudo' });
    pCb.checked = store.isPseudo();
    pCb.addEventListener('change', () => store.setPseudo(pCb.checked));
    pLab.append(pCb, el('span', {}, t('개인정보 가려서 보내기')));
    const row = el('div', { class: 'ai-row' });
    const send = el('button', { type: 'button', id: 'ai-send', class: 'primary' }, t('보내기'));
    const saveSkill = el('button', { type: 'button', id: 'ai-save-skill' }, t('스킬로 저장'));
    row.append(send, saveSkill);
    const status = el('p', { id: 'ai-status', class: 'tm', role: 'status' });
    const result = el('div', { id: 'ai-result', class: 'ai-result' });
    const undoRow = el('div', { id: 'ai-undo-row', class: 'ai-row' });
    p.append(head, skills, prompt, slash, refs, pLab, row, status, result, undoRow);

    close.addEventListener('click', () => { p.hidden = true; document.body.classList.remove('ai-open'); });
    prompt.addEventListener('input', () => renderSlash());
    prompt.addEventListener('keydown', (e) => { if (e.key === 'Escape') slash.hidden = true; });
    send.addEventListener('click', () => doSend());
    saveSkill.addEventListener('click', () => {
      const text = prompt.value.trim();
      if (!text) { setStatus(t('저장할 지시문을 먼저 적어 주세요.')); return; }
      const name = window.prompt(t('스킬 이름을 적어 주세요.'), text.slice(0, 12));
      if (!name) return;
      try { store.addSkill(name, text); renderSkills(); setStatus(t('스킬 "{name}"을 저장했습니다.', { name: name.trim().slice(0, 40) })); }
      catch (e) { setStatus(e instanceof AiError ? e.userMessage : t('스킬을 저장하지 못했습니다.')); }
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
        const d = el('button', { type: 'button', class: 'ai-skill-del', 'aria-label': t('스킬 삭제: {name}', { name: s.name }), 'data-del': s.id }, '✕');
        d.addEventListener('click', async () => {
          if (await askConfirm(t('스킬 "{name}"을 삭제할까요?', { name: s.name }), { okLabel: t('삭제'), title: t('스킬 삭제') })) { store.removeSkill(s.id); renderSkills(); }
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
    const at = /(^|\s)@([^\s@]*)$/.exec(v);
    if (at) { renderAt(prompt, box, at); return; }
    if (!v.startsWith('/')) { box.hidden = true; return; }
    const q = v.slice(1).trim().toLowerCase();
    const list = store.listSkills().filter((s) => s.name.toLowerCase().includes(q));
    box.replaceChildren();
    for (const s of list) {
      const b = el('button', { type: 'button', role: 'option', class: 'ai-slash-item', 'data-skill': s.id }, '/' + s.name);
      b.addEventListener('click', () => { prompt.value = s.instruction; box.hidden = true; prompt.focus(); });
      box.appendChild(b);
    }
    if (!list.length) box.appendChild(el('p', { class: 'tm' }, t('맞는 스킬이 없습니다.')));
    box.hidden = false;
  }

  // @ 다음에 열린 다른 문서 목록을 보여 주고, 고르면 참고 문서로 붙인다
  function renderAt(prompt, box, m) {
    const q = m[2].toLowerCase();
    const list = docsNow().filter((d) => d.name.toLowerCase().includes(q) && !refIds.includes(d.id));
    box.replaceChildren();
    for (const d of list) {
      const b = el('button', { type: 'button', role: 'option', class: 'ai-slash-item', 'data-ref': String(d.id) }, '@' + d.name);
      b.addEventListener('click', () => {
        if (refIds.length >= MAX_REFS) { setStatus(t('참고 문서는 {n}개까지 붙일 수 있습니다.', { n: MAX_REFS })); return; }
        refIds.push(d.id);
        prompt.value = prompt.value.slice(0, prompt.value.length - m[0].length) + m[1];
        box.hidden = true;
        renderRefs();
        prompt.focus();
      });
      box.appendChild(b);
    }
    if (!list.length) box.appendChild(el('p', { class: 'tm' }, t('붙일 수 있는 다른 문서가 없습니다. 글을 꺼낼 수 있는 문서를 다른 탭에 열어 주세요.')));
    box.hidden = false;
  }
  function docsNow() {
    try { return (getRefDocs() || []).filter((d) => d && typeof d.getText === 'function'); } catch { return []; }
  }
  function renderRefs() {
    const box = document.getElementById('ai-refs');
    if (!box) return;
    const docs = docsNow();
    refIds = refIds.filter((id) => docs.some((d) => d.id === id));
    box.replaceChildren();
    for (const id of refIds) {
      const d = docs.find((x) => x.id === id);
      const b = el('button', { type: 'button', class: 'ai-skill-btn', 'data-ref': String(id), title: t('누르면 참고 문서에서 뺍니다') }, '@' + d.name + ' ✕');
      b.addEventListener('click', () => { refIds = refIds.filter((x) => x !== id); renderRefs(); });
      box.appendChild(b);
    }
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
      if (truncated) result.appendChild(el('p', { class: 'ai-error', role: 'alert' }, t('결과가 길이 제한({max} 토큰)에서 잘렸습니다. 문서가 길면 일부만 나눠 시키세요. 잘린 결과는 적용할 수 없습니다.', { max: MAX_TOKENS })));
      const diff = el('div', { id: 'ai-diff', class: 'ai-diff', 'aria-label': t('변경 미리보기') });
      for (const op of diffLines(before, after)) {
        const line = el('div', { class: 'ai-d-' + op.t }, (op.t === 'add' ? '+ ' : op.t === 'del' ? '- ' : '  ') + op.s);
        diff.appendChild(line);
      }
      result.appendChild(diff);
      const row = el('div', { class: 'ai-row' });
      const apply = el('button', { type: 'button', id: 'ai-apply', class: 'primary', disabled: !!truncated }, t('적용'));
      const drop = el('button', { type: 'button', id: 'ai-discard' }, t('버리기'));
      apply.addEventListener('click', async () => {
        if (v.getText() !== before && !(await askConfirm(t('AI에게 보낸 뒤 문서가 바뀌었습니다. 그래도 AI 결과로 바꿀까요?'), { okLabel: t('바꾸기'), title: t('문서가 바뀌었습니다') }))) return;
        st.edit.apply(after);
        st.pending = null;
        setStatus(t('적용했습니다. 되돌리기로 원래대로 돌릴 수 있습니다.'));
        renderResult();
      });
      drop.addEventListener('click', () => { st.pending = null; setStatus(t('결과를 버렸습니다.')); renderResult(); });
      row.append(apply, drop);
      result.appendChild(row);
    }
    if (st.edit.canUndo()) {
      const undo = el('button', { type: 'button', id: 'ai-undo' }, t('되돌리기'));
      undo.addEventListener('click', () => { st.edit.undo(); setStatus(t('원래 글로 되돌렸습니다.')); renderResult(); });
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
        refs: docsNow().filter((d) => refIds.includes(d.id)).map((d) => { let tx = ''; try { tx = String(d.getText() || ''); } catch { /* 못 꺼내면 빈 글 */ } return { name: d.name, text: tx }; }),
        pseudo: store.isPseudo(),
        isOnline: () => navigator.onLine !== false,
      });
      if (r.status === 'ok') {
        st.pending = { before, after: r.text, truncated: r.truncated };
        if (getViewer() === v) setStatus(t('AI가 보낸 결과를 확인하고 적용하거나 버리세요.'));
      } else if (getViewer() === v) {
        setStatus(t('보내지 않았습니다.'));
      }
    } catch (e) {
      const msg = e instanceof AiError ? e.userMessage : t('AI 요청 중 알 수 없는 오류가 났습니다.');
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
    renderRefs();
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
    btnAi.title = ok ? '' : t('글자 문서(txt, 마크다운, HTML)를 연 탭에서만 쓸 수 있습니다.');
    if (panel && !panel.hidden) {
      if (!enabled) { panel.hidden = true; document.body.classList.remove('ai-open'); }
      else {
        const noTab = !ok;
        document.getElementById('ai-send').disabled = noTab || (v && stateOf(v).busy);
        if (noTab) setStatus(t('이 탭의 문서는 AI 도우미를 지원하지 않습니다(txt, 마크다운, HTML만 가능).'));
        renderResult();
      }
    }
  }

  // 사이드바 "AI 질문": 꺼져 있으면 설정을 열고, 켜져 있으면 AI 창을 연다(글자 문서가 아니면 창이 안내한다)
  function ask() {
    if (!store.isEnabled()) { openSettings(); return; }
    openPanel();
    refresh();
  }

  btnSettings.addEventListener('click', openSettings);
  btnAi.addEventListener('click', openPanel);
  window.addEventListener('alldoc:state', refresh);
  refresh();
  return { refresh, store, ask, openPanel, openSettings };
}
