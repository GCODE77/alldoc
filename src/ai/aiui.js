// 16단계 AI 도우미 화면: 설정 시트(켜기, 키, 모델), AI 도우미 창(아래 시트 / 넓은 화면은 옆 창), 보내기 전 확인, 미리보기(diff), 적용, 되돌리기, 스킬.
// 문서 글은 사용자가 확인을 눌러야만 Anthropic 으로 간다. 키는 화면에 다시 보여 주지 않고 로그에도 남기지 않는다.
import { AiError, MODELS, MAX_TOKENS, MAX_REFS, PROVIDERS, providerOf, buildCopyPrompt, createAiStore, createEditSession, diffLines, isTextEditable, listModels, runAi, scrub } from './aicore.js';
import { mountCopyBox, mountWrite } from './aiwrite.js';
import { CELL_SYSTEM, SHEET_SYSTEM, cellLines, chartLines, fromRef, parseCellAnswer, toRef } from './celledit.js';
import { typeName } from '../xlsx/chart/chartdialog.js';
import { FRONT_SYSTEM, PARA_SYSTEM, SLIDE_SYSTEM, numberParas, parseParaAnswer, slideLines } from './paraedit.js';
import { finishLogin, readCallback, startLogin } from './orlogin.js';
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
export function initAi({ getViewer, hasUnsaved, extendSettings = null, getRefDocs = () => [], getCurrentDoc = () => null, openDoc = async () => {}, openExternal = (u) => { window.open(u, '_blank', 'noopener,noreferrer'); }, appLogin = false, savePlugin = null }) {
  const store = createAiStore(openStorage());
  const btnAi = document.getElementById('btn-ai');
  const btnSettings = document.getElementById('btn-settings');
  let sessionSkip = false; // "이번 세션 동안 묻지 않기": 메모리에만 두고 저장하지 않는다
  const states = new WeakMap(); // 뷰어마다 { edit, pending, busy }
  let panel = null;
  let write = null; // 새 글쓰기 화면(41단계)
  let mode = 'edit'; // 'edit' 고치기 | 'write' 새 글쓰기
  let refIds = []; // @ 로 고른 참고 문서 id

  // 한글, 워드, PPT 는 문단 번호, 엑셀은 칸 주소 방식으로 고친다(42~43단계). 나머지 글자 문서는 전체 글을 주고받는다.
  const isParaDoc = (v) => !!(v && !isTextEditable(v) && ((typeof v.aiParas === 'function' && typeof v.aiApply === 'function') || typeof v.aiCells === 'function'));
  function grab(v) {
    if (typeof v.aiCells === 'function') {
      const snap = v.aiCells();
      const old = (ref) => { const x = snap.cells.get(ref); return x ? x.text : ''; };
      return {
        text: snap.cells.size ? (snap.name ? '(시트 이름: ' + snap.name + ')\n' : '') + cellLines(snap) + chartLines(snap.charts) : '',
        system: CELL_SYSTEM + (snap.names ? SHEET_SYSTEM : ''),
        cells: true,
        parse: (a) => {
          const r = parseCellAnswer(a, snap);
          const ops = [...r.edits].flatMap(([ref, e]) => [...(old(ref) ? [{ t: 'del', s: ref + '  ' + old(ref) }] : []), ...(e.text ? [{ t: 'add', s: ref + '  ' + e.text }] : [])]);
          let n = r.edits.size;
          for (const a of [...new Set([...r.rowDels, ...r.rowAdds.keys()])].sort((x, y) => x - y)) {
            if (r.rowDels.has(a)) { n++; ops.push({ t: 'del', s: t('{n}행 지우기', { n: a + 1 }) + '  ' + [...snap.cells].filter(([k]) => Number(/\d+/.exec(k)[0]) === a + 1).map(([, x]) => x.text).join(' | ') }); }
            for (const x of r.rowAdds.get(a) || []) { n++; ops.push({ t: 'add', s: (a < 0 ? t('맨 위에 새 행') : t('{n}행 아래에 새 행', { n: a + 1 })) + '  ' + x.join(' | ') }); }
          }
          for (const c of [...new Set([...r.colDels, ...r.colAdds.keys()])].sort((x, y) => x - y)) {
            const nm = toRef(0, Math.max(0, c)).slice(0, -1);
            if (r.colDels.has(c)) { n++; ops.push({ t: 'del', s: t('{n}열 지우기', { n: nm }) + '  ' + [...snap.cells].filter(([k]) => fromRef(k).c === c).slice(0, 50).map(([, x]) => x.text).join(' | ') }); }
            for (const x of r.colAdds.get(c) || []) { n++; ops.push({ t: 'add', s: (c < 0 ? t('맨 왼쪽에 새 열') : t('{n}열 오른쪽에 새 열', { n: nm })) + '  ' + x.slice(0, 50).join(' | ') }); }
          }
          const chartName = (c) => t('차트 {n}: {type} {range}', { n: c.n, type: ['col', 'bar', 'line', 'pie'].includes(c.type) ? typeName(c.type) : t('다른 종류'), range: c.ref }) + (c.title ? '  ' + c.title : '');
          for (const i of [...new Set([...r.chartDels, ...r.chartEdits.keys()])].sort((x, y) => x - y)) {
            const was = { ...snap.charts[i], n: i + 1 };
            const e = r.chartEdits.get(i);
            n++;
            ops.push({ t: 'del', s: chartName(was) });
            if (e) ops.push({ t: 'add', s: chartName({ n: i + 1, type: e.type, ref: e.ref || was.ref, title: e.title || was.title }) });
            if (e && was.own) ops.push({ t: 'same', s: t('파일에 있던 차트입니다. 고치면 색과 글꼴 같은 꾸밈이 이 앱의 기본 모양으로 바뀝니다.') });
          }
          for (const c of r.charts) { n++; ops.push({ t: 'add', s: t('새 차트: {type}, {range}', { type: typeName(c.type), range: (c.sheet ? c.sheet + '!' : '') + c.ref }) + (c.title ? '  ' + c.title : '') }); }
          for (const [nm, cells] of r.sheets) { n++; ops.push({ t: 'add', s: t('새 시트: {name}', { name: nm }) }); for (const [ref, e] of cells) ops.push({ t: 'add', s: '  ' + ref + '  ' + e.text }); }
          return { ...r, n, ops };
        },
        apply: (r) => v.aiApplyCells(r.edits, snap, r),
      };
    }
    const paras = v.aiParas();
    const slides = v.aiSlides ? v.aiSlides() : null;
    return {
      text: numberParas(paras, v.aiMarks ? v.aiMarks() : null) + (slides ? slideLines(slides) : ''),
      system: PARA_SYSTEM + (slides ? SLIDE_SYSTEM : v.aiFront ? FRONT_SYSTEM : ''),
      parse: (a) => {
        const r = parseParaAnswer(a, paras, { front: !!v.aiFront, slides });
        let n = r.edits.size + r.dels.size;
        const ops = [];
        for (const i of [...new Set([...r.edits.keys(), ...r.adds.keys(), ...r.dels])].sort((x, y) => x - y)) {
          ops.push(i < 0 ? { t: 'same', s: t('(문서 맨 앞)') } : { t: r.edits.has(i) || r.dels.has(i) ? 'del' : 'same', s: paras[i] });
          if (r.edits.has(i)) ops.push({ t: 'add', s: r.edits.get(i) });
          for (const x of r.adds.get(i) || []) { ops.push({ t: 'add', s: x }); n++; }
        }
        if (slides) {
          for (const [i, x] of r.notes) { n++; const o = slides[i].note.trim(); if (o) ops.push({ t: 'del', s: t('슬라이드 {n} 메모', { n: i + 1 }) + '  ' + o }); ops.push({ t: 'add', s: t('슬라이드 {n} 메모', { n: i + 1 }) + '  ' + x }); }
          for (const [i, list] of r.newSlides) for (const s of list) { n++; ops.push({ t: 'add', s: t('슬라이드 {n} 뒤에 새 슬라이드', { n: i + 1 }) + '  ' + [s.title, ...s.lines].join(' / ') }); }
          for (const i of r.delSlides) { n++; ops.push({ t: 'del', s: t('슬라이드 {n} 지우기', { n: i + 1 }) }); }
        }
        return { ...r, n, ops };
      },
      apply: (r) => v.aiApply(r, paras, slides),
    };
  }
  const canEdit = (v) => isTextEditable(v) || isParaDoc(v);
  // 문단 문서의 답을 미리보기로 바꾼다. 바뀐 문단만 견주어 보인다.
  function setParaPending(v, g, answer, truncated) {
    const res = g.parse(answer);
    const { bad, n } = res;
    if (!n) {
      stateOf(v).pending = null;
      return bad ? { msg: t('AI의 답을 문단 번호로 읽지 못했습니다. 다시 시도하거나 다른 AI로 해 주세요.'), bad: true } : { msg: t('AI가 고칠 곳이 없다고 답했습니다.') };
    }
    stateOf(v).pending = { g, res, truncated };
    return { msg: t('바뀌는 곳 {n}군데입니다. 확인하고 적용하거나 버리세요.', { n }) + (bad ? ' ' + t('알아볼 수 없는 줄 {n}개는 뺐습니다.', { n: bad }) : '') };
  }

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
      const msg = el('p', { id: 'ai-confirm-msg' }, info.writing ? t('적은 내용과 자료(약 {n}자)가 {name}({host})으로 전송됩니다. 보낼까요?', { n: chars.toLocaleString(getLang() === 'ko' ? 'ko-KR' : 'en-US'), name: t(pv.name), host: pv.host }) : t('이 문서 내용(약 {n}자)이 {name}({host})으로 전송됩니다. 보낼까요?', { n: chars.toLocaleString(getLang() === 'ko' ? 'ko-KR' : 'en-US'), name: t(pv.name), host: pv.host }));
      const extra = [];
      if (pv.free) extra.push(el('p', { id: 'ai-confirm-free' }, t('무료 AI 는 보낸 글을 AI 개선에 쓸 수 있습니다. 중요한 문서는 보내지 마세요.')));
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
    for (const p of PROVIDERS) prov.appendChild(el('option', { value: p.id }, t(p.name)));
    prov.value = store.getProvider();
    const provNote = el('p', { id: 'ai-provider-note', class: 'tm' });
    const guide = el('div', { id: 'ai-guide', class: 'ai-guide' });
    const test = el('button', { type: 'button', id: 'ai-test' }, t('연결 확인'));
    const testState = el('p', { id: 'ai-test-state', class: 'tm', role: 'status' });
    let testSeq = 0;
    // 42단계: 무료로 시작 안내와 로그인으로 연결
    const freeBox = el('div', { id: 'ai-free', class: 'ai-guide' });
    const freeGo = el('button', { type: 'button', id: 'ai-free-go', class: 'primary' }, t('무료 AI 고르기'));
    freeGo.addEventListener('click', () => { store.setProvider('orfree'); prov.value = 'orfree'; if (!on.checked) { on.checked = true; store.setEnabled(true); } key.value = ''; renderProvider(); refresh(); loginBtn.focus(); });
    freeBox.append(el('strong', {}, t('돈을 내지 않고 쓰는 방법')), el('p', {}, t('1. 무료 AI: 로그인 한 번이면 이 앱에서 바로 씁니다(하루 50번까지, 2026년 12월 안내 기준).')), freeGo, el('p', {}, t('2. 챗GPT, Claude, Gemini 무료 계정: AI 창의 "복사해서 쓰기"에서 사이트를 바로 열어 씁니다. 키가 필요 없습니다.')));
    if (savePlugin) {
      const pl = el('button', { type: 'button', id: 'ai-plugin' }, t('Claude 플러그인 받기'));
      pl.addEventListener('click', async () => { pl.disabled = true; try { await savePlugin(); } catch { showToast(t('플러그인 파일을 받지 못했습니다. 인터넷 연결을 확인해 주세요.'), { kind: 'error' }); } finally { pl.disabled = false; } });
      freeBox.append(el('p', {}, t('3. Claude 플러그인(PC): Claude 데스크톱 앱에서 말로 시키면 한글, 워드 파일을 만들어 고른 폴더에 저장합니다. 받은 파일을 Claude 앱의 설정, 확장 프로그램 화면에 끌어 놓으세요.')), pl);
    }
    const loginBox = el('div', { id: 'ai-login', class: 'ai-guide' });
    const loginBtn = el('button', { type: 'button', id: 'ai-login-go', class: 'primary' }, t('로그인으로 연결'));
    const loginState = el('p', { id: 'ai-login-state', class: 'tm', role: 'status' });
    const codeRow = el('div', { class: 'ai-row' });
    const code = el('input', { type: 'text', id: 'ai-login-code', autocomplete: 'off', spellcheck: 'false', 'aria-label': t('로그인 뒤 나온 코드'), placeholder: t('로그인 뒤 나온 코드') });
    const codeOk = el('button', { type: 'button', id: 'ai-login-ok' }, t('코드 확인'));
    codeRow.append(code, codeOk);
    codeRow.style.display = 'none';
    loginBox.append(loginBtn, loginState, codeRow);
    loginBtn.addEventListener('click', async () => {
      try {
        const url = await startLogin(openStorage(), { callback: appLogin ? '' : location.origin + location.pathname + '?orlogin=1' });
        openExternal(url);
        codeRow.style.display = appLogin ? '' : 'none';
        loginState.textContent = appLogin ? t('브라우저에서 로그인하고, 나온 코드를 아래에 붙여 넣으세요.') : t('새 탭에서 로그인하고 허용을 누르면 연결됩니다. 새 탭이 안 열리면 팝업 차단을 풀어 주세요.');
      } catch { loginState.textContent = t('로그인을 시작하지 못했습니다.'); }
    });
    codeOk.addEventListener('click', async () => {
      codeOk.disabled = true;
      try {
        store.setKey(await finishLogin(openStorage(), { code: code.value, fetchImpl: (u, i) => window.fetch(u, i) }));
        code.value = '';
        codeRow.style.display = 'none';
        showState();
        refresh();
        loginState.textContent = t('연결됐습니다. 이제 AI 도우미를 쓸 수 있습니다.');
      } catch (e) { loginState.textContent = e instanceof AiError ? e.userMessage : t('키를 저장하지 못했습니다.'); } finally { codeOk.disabled = false; }
    });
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
    const found = {}; // 연결 확인으로 받은 모델 목록(공급자별)
    // 공급자에 맞춰 키 칸, 모델 칸(Anthropic 은 목록, 나머지는 직접 적기와 제안)을 다시 그린다
    const renderProvider = () => {
      const p = providerOf(store.getProvider());
      keyLab.textContent = t('{name} API 키', { name: t(p.name) });
      key.placeholder = p.keyHint;
      // CSS 의 display 가 hidden 속성을 이기므로 style 로 숨긴다
      for (const x of [keyLab, key, krow]) { x.hidden = !p.needsKey; x.style.display = p.needsKey ? '' : 'none'; }
      loginBox.style.display = p.login ? '' : 'none';
      provNote.textContent = t('보내는 곳: {host}', { host: p.host });
      const ol = el('ol');
      for (const s of p.steps) ol.appendChild(el('li', {}, t(s)));
      if (p.login) ol.appendChild(el('li', {}, t('키를 직접 만들었다면 아래 칸에 붙여 넣어도 됩니다.')));
      else if (p.needsKey) ol.appendChild(el('li', {}, t('아래 칸에 키를 붙여 넣고 "키 저장", "연결 확인"을 차례로 누릅니다.')));
      const link = el('a', { href: p.keyUrl, target: '_blank', rel: 'noopener noreferrer', class: 'ai-guide-link' }, p.needsKey ? t('키 만드는 곳 열기') : t('Ollama 받는 곳 열기'));
      guide.replaceChildren(el('strong', {}, t('연결하는 순서')), ol, link);
      testSeq++;
      testState.textContent = '';
      testState.classList.remove('ai-error');
      test.disabled = false;
      showState();
      modelBox.replaceChildren();
      if (p.id === 'anthropic') {
        const sel = el('select', { id: 'ai-model' });
        for (const m of MODELS) sel.appendChild(el('option', { value: m.id }, m.label));
        for (const m of new Set([...(found.anthropic || []), store.getModel()])) if (!MODELS.some((x) => x.id === m)) sel.appendChild(el('option', { value: m }, m));
        sel.value = store.getModel();
        sel.addEventListener('change', () => store.setModel(sel.value));
        modelBox.append(sel);
      } else {
        const list = el('datalist', { id: 'ai-model-list' });
        for (const s of found[p.id] || p.suggest) list.appendChild(el('option', { value: s }));
        const inp = el('input', { type: 'text', id: 'ai-model', list: 'ai-model-list', spellcheck: 'false', autocomplete: 'off', value: store.getModel(), style: 'width:100%;box-sizing:border-box' });
        const mState = el('p', { id: 'ai-model-state', class: 'tm', role: 'status' }, t('"연결 확인"을 누르면 지금 쓸 수 있는 모델 목록을 받아 옵니다. 칸을 지우고 누르면 목록이 보입니다.'));
        inp.addEventListener('change', () => {
          try { store.setModel(inp.value); inp.value = store.getModel(); mState.textContent = t('모델을 저장했습니다: {m}', { m: store.getModel() }); }
          catch (e) { mState.textContent = e instanceof AiError ? e.userMessage : t('모델을 저장하지 못했습니다.'); }
        });
        modelBox.append(inp, list, mState);
      }
    };
    const copyNote = el('p', { id: 'ai-copy-note', class: 'tm' }, t('피클과 어사이드는 다른 앱이 직접 부를 수 있는 공개 연결 주소를 찾지 못했습니다(2026년 12월 22일 확인). 이런 AI 나 구독만 있는 챗GPT, Claude, Gemini 는 AI 도우미 창의 "복사해서 쓰기"로 쓰세요. 키가 필요 없습니다.'));
    const risk = el('p', { class: 'tm' }, t('주의: 키는 이 기기의 앱 저장소(localStorage)에 암호화 없이 저장됩니다. 이 기기를 쓰는 다른 사람이나 악성 앱이 접근할 수 있으니 공용 기기에서는 쓰지 말고, 사용 한도를 낮게 둔 키를 쓰세요. 안드로이드 앱도 같은 방식입니다.'));

    test.addEventListener('click', async () => {
      const id = store.getProvider();
      if (key.value.trim()) { saveKey.click(); if (key.value.trim()) return; } // 저장 전이면 먼저 저장, 틀린 키면 안내만
      const seq = ++testSeq;
      test.disabled = true;
      testState.classList.remove('ai-error');
      testState.textContent = t('연결을 확인하고 있습니다. 문서 글은 보내지 않습니다.');
      let msg = '';
      let bad = false;
      try {
        const list = await listModels({ store, fetchImpl: (u, i) => window.fetch(u, i) });
        found[id] = list;
        if (seq !== testSeq) return;
        renderProvider(); // testSeq 가 바뀌므로 아래에서 바로 상태를 적는다
        const cur = store.getModel();
        if (!list.length) { msg = t('연결됐지만 쓸 수 있는 모델을 찾지 못했습니다.'); bad = true; }
        else if (!list.includes(cur)) { msg = t('연결됐습니다. 다만 지금 모델 "{m}"은 목록에 없습니다. 모델 칸에서 다시 골라 주세요.', { m: cur }); bad = true; }
        else msg = t('연결됐습니다. 쓸 수 있는 모델 {n}개, 지금 모델: {m}', { n: list.length, m: cur });
        if (!store.isEnabled()) msg += ' ' + t('위의 "AI 도우미 사용"도 켜 주세요.');
      } catch (e) {
        if (seq !== testSeq) return;
        bad = true;
        msg = scrub(e instanceof AiError ? e.userMessage : t('연결을 확인하지 못했습니다.'), store.getKey());
      }
      test.disabled = false;
      testState.textContent = msg;
      testState.classList.toggle('ai-error', bad);
    });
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
    sheet.append(head, langBox, onLab, note, freeBox, provLab, prov, provNote, guide, loginBox, keyLab, key, keyState, krow, test, testState, modelLab, modelBox, copyNote, risk);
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
    // 지금 쓰는 AI 바로 바꾸기(41단계)
    const pick = el('div', { class: 'ai-row ai-pick' });
    const pSel = el('select', { id: 'ai-panel-provider', 'aria-label': t('쓸 AI') });
    for (const x of PROVIDERS) pSel.appendChild(el('option', { value: x.id }, t(x.name)));
    pSel.addEventListener('change', () => { store.setProvider(pSel.value); renderPick(); });
    const setBtn = el('button', { type: 'button', id: 'ai-panel-settings' }, t('연결 설정'));
    setBtn.addEventListener('click', openSettings);
    pick.append(pSel, setBtn);
    const pickNote = el('p', { id: 'ai-pick-note', class: 'tm' });
    const tabs = el('div', { class: 'ai-row ai-modes', role: 'tablist' });
    for (const [id, label] of [['edit', t('고치기')], ['write', t('새 글쓰기')]]) {
      const b = el('button', { type: 'button', role: 'tab', 'data-mode': id }, label);
      b.addEventListener('click', () => { mode = id; renderMode(); });
      tabs.appendChild(b);
    }
    const editBox = el('div', { id: 'ai-edit-box' });
    const writeBox = el('div', { id: 'ai-write-box' });
    const copyHost = el('div', { id: 'ai-copy-host' });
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
    const copyBtn = el('button', { type: 'button', id: 'ai-copy' }, t('복사해서 쓰기'));
    copyBtn.addEventListener('click', () => doCopy());
    row.append(send, copyBtn, saveSkill);
    const status = el('p', { id: 'ai-status', class: 'tm', role: 'status' });
    const result = el('div', { id: 'ai-result', class: 'ai-result' });
    const undoRow = el('div', { id: 'ai-undo-row', class: 'ai-row' });
    editBox.append(skills, prompt, slash, row, status, copyHost, result, undoRow);
    p.append(head, pick, pickNote, tabs, refs, pLab, editBox, writeBox);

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
    write = mountWrite(writeBox, {
      el,
      store,
      openExternal,
      getCurrentDoc,
      openDoc,
      getRefs: pickedRefs,
      onSkillsChanged: () => renderSkills(),
      run: (o) => runAi({ store, fetchImpl: (u, i) => window.fetch(u, i), confirm: askSend, text: '', pseudo: store.isPseudo(), isOnline: () => navigator.onLine !== false, ...o }),
    });
    return p;
  }

  function renderPick() {
    const s = document.getElementById('ai-panel-provider');
    if (!s) return;
    s.value = store.getProvider();
    document.getElementById('ai-pick-note').textContent = store.hasKey() ? t('모델: {m}', { m: store.getModel() }) : t('이 AI 는 아직 키가 없습니다. "연결 설정"에서 넣거나 "복사해서 쓰기"를 쓰세요.');
  }
  function renderMode() {
    for (const b of document.querySelectorAll('.ai-modes button')) b.setAttribute('aria-selected', String(b.dataset.mode === mode));
    document.getElementById('ai-edit-box').style.display = mode === 'edit' ? '' : 'none';
    document.getElementById('ai-write-box').style.display = mode === 'write' ? '' : 'none';
    if (mode === 'write') write.refresh();
  }
  // @ 로 고른 참고 문서의 글
  function pickedRefs() {
    return docsNow().filter((d) => refIds.includes(d.id)).map((d) => { let tx = ''; try { tx = String(d.getText() || ''); } catch { /* 못 꺼내면 빈 글 */ } return { name: d.name, text: tx }; });
  }
  // 고치기를 키 없이: 붙여 넣은 답도 같은 미리보기, 적용, 되돌리기를 거친다
  function doCopy() {
    const v = getViewer();
    if (!canEdit(v)) return;
    let paras = null;
    try { if (isParaDoc(v)) paras = grab(v); } catch { setStatus(t('지금 문서의 글을 읽지 못했습니다.'), true); return; }
    const before = paras ? paras.text : v.getText();
    if (!before.trim()) { setStatus(t('문서가 비어 있습니다.'), true); return; }
    setStatus('');
    mountCopyBox({
      el,
      host: document.getElementById('ai-copy-host'),
      say: setStatus,
      openExternal,
      getPrompt: () => buildCopyPrompt({ text: before, instruction: document.getElementById('ai-prompt').value, refs: pickedRefs(), pseudo: store.isPseudo(), ...(paras ? { system: paras.system } : {}) }),
      onAnswer: (x) => {
        if (paras) { const r = setParaPending(v, paras, x, false); if (getViewer() === v) { setStatus(r.msg, r.bad); renderResult(); } return; }
        // 붙여 넣으면서 빠진 끝 줄바꿈은 원문대로 되돌린다
        stateOf(v).pending = { before, after: x + (/\n*$/.exec(before)[0]), truncated: false };
        if (getViewer() === v) { setStatus(t('AI가 보낸 결과를 확인하고 적용하거나 버리세요.')); renderResult(); }
      },
    });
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
    if (!canEdit(v)) return;
    const st = stateOf(v);
    if (st.pending) {
      const { g, res, truncated } = st.pending;
      const { before, after } = st.pending;
      if (truncated) result.appendChild(el('p', { class: 'ai-error', role: 'alert' }, t('결과가 길이 제한({max} 토큰)에서 잘렸습니다. 문서가 길면 일부만 나눠 시키세요. 잘린 결과는 적용할 수 없습니다.', { max: MAX_TOKENS })));
      const diff = el('div', { id: 'ai-diff', class: 'ai-diff', 'aria-label': t('변경 미리보기') });
      const ops = res ? res.ops : diffLines(before, after);
      for (const op of ops) {
        const line = el('div', { class: 'ai-d-' + op.t }, (op.t === 'add' ? '+ ' : op.t === 'del' ? '- ' : '  ') + op.s);
        diff.appendChild(line);
      }
      result.appendChild(diff);
      const row = el('div', { class: 'ai-row' });
      const apply = el('button', { type: 'button', id: 'ai-apply', class: 'primary', disabled: !!truncated }, t('적용'));
      const drop = el('button', { type: 'button', id: 'ai-discard' }, t('버리기'));
      apply.addEventListener('click', async () => {
        if (res) {
          apply.disabled = true;
          let r;
          try { r = await g.apply(res); } catch { r = { done: 0, skipped: res.n }; }
          st.pending = null;
          setStatus((r.done ? t('{n}군데를 고쳤습니다. 편집기의 되돌리기로 원래대로 돌릴 수 있습니다.', { n: r.done }) : t('적용하지 못했습니다. 문서는 그대로입니다.')) + (r.skipped ? ' ' + t('그 사이 바뀌었거나 고칠 수 없는 {n}군데는 건너뛰었습니다.', { n: r.skipped }) : ''), !r.done);
          renderResult();
          return;
        }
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
    if (!canEdit(v)) return;
    const st = stateOf(v);
    if (st.busy) return;
    const instruction = document.getElementById('ai-prompt').value;
    let paras = null;
    try { if (isParaDoc(v)) paras = grab(v); } catch { setStatus(t('지금 문서의 글을 읽지 못했습니다.'), true); return; }
    const before = paras ? paras.text : v.getText();
    st.busy = true;
    const send = document.getElementById('ai-send');
    send.disabled = true;
    setStatus(t('AI의 답을 기다리고 있습니다.'));
    try {
      const r = await runAi({
        store,
        fetchImpl: (u, i) => window.fetch(u, i),
        confirm: askSend,
        text: before,
        instruction,
        refs: pickedRefs(),
        pseudo: store.isPseudo(),
        isOnline: () => navigator.onLine !== false,
        ...(paras ? { system: paras.system, paras: true } : {}),
      });
      if (r.status === 'ok' && paras) {
        const x = setParaPending(v, paras, r.text, r.truncated);
        if (getViewer() === v) setStatus(x.msg, x.bad);
      } else if (r.status === 'ok') {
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

  let copyViewer = null; // 복사 상자를 연 문서(탭을 옮기면 닫는다)
  function openPanel() {
    if (!panel) panel = buildPanel();
    renderPick();
    renderSkills();
    renderRefs();
    panel.hidden = false;
    document.body.classList.add('ai-open');
    if (!canEdit(getViewer())) mode = 'write';
    renderMode();
    renderResult();
    if (mode === 'edit') document.getElementById('ai-prompt').focus();
  }

  let lastNoTab = false;
  let lastViewer = null;
  // 탭이 바뀌면 "지금 문서" 이름만 새로 그린다(상태 알림마다 다시 그리면 적던 칸의 초점이 사라진다)
  function syncCurrentDoc(v) {
    if (v === lastViewer) return;
    lastViewer = v;
    if (mode === 'write') write.refresh();
  }
  // 탭이 바뀌거나 설정이 바뀔 때: 버튼 표시, 창 내용 갱신
  function refresh() {
    const enabled = store.isEnabled();
    btnAi.hidden = !enabled;
    const v = getViewer();
    const ok = canEdit(v);
    btnAi.disabled = false;
    if (panel) {
      renderPick();
      if (copyViewer !== v) { copyViewer = v; document.getElementById('ai-copy-host').replaceChildren(); }
    }
    if (panel && !panel.hidden) {
      if (!enabled) { panel.hidden = true; document.body.classList.remove('ai-open'); }
      else {
        const noTab = !ok;
        document.getElementById('ai-send').disabled = noTab || (v && stateOf(v).busy);
        document.getElementById('ai-copy').disabled = noTab;
        if (noTab) setStatus(t('"고치기"는 한글, 워드, 엑셀, PPT, 텍스트, 마크다운, HTML 문서에서 됩니다. PDF 는 "새 글쓰기"에서 자료로 쓸 수 있습니다.'));
        else if (lastNoTab) setStatus('');
        lastNoTab = noTab;
        syncCurrentDoc(v);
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

  // 홈의 "AI 글쓰기" 카드
  function openWrite() {
    mode = 'write';
    if (!store.isEnabled()) { showToast(t('"AI 도우미 사용"을 먼저 켜 주세요. 키가 없어도 "복사해서 쓰기"로 쓸 수 있습니다.')); openSettings(); return; }
    openPanel();
    refresh();
  }

  // 웹: 로그인하고 돌아온 탭. 주소의 코드를 바로 지우고 키로 바꾼다.
  const back = readCallback(location.search);
  if (back) {
    history.replaceState(history.state, '', location.pathname + location.hash);
    finishLogin(openStorage(), { ...back, needState: true, fetchImpl: (u, i) => window.fetch(u, i) }).then((k) => {
      if (!providerOf(store.getProvider()).login) store.setProvider('orfree');
      store.setKey(k);
      store.setEnabled(true);
      refresh();
      showToast(t('연결됐습니다. 이제 AI 도우미를 쓸 수 있습니다.'));
    }).catch((e) => showToast(e instanceof AiError ? e.userMessage : t('키를 저장하지 못했습니다.'), { kind: 'error' }));
  }
  // 다른 탭에서 연결을 마치면 이 탭의 단추와 설정 화면도 바꾼다
  window.addEventListener('storage', (e) => {
    if (!e.key || !e.key.startsWith('alldoc.ai.')) return;
    refresh();
    if (e.key.startsWith('alldoc.ai.key') && e.newValue && document.getElementById('ai-settings')) openSettings();
  });

  btnSettings.addEventListener('click', openSettings);
  btnAi.addEventListener('click', openPanel);
  window.addEventListener('alldoc:state', refresh);
  refresh();
  return { refresh, store, ask, write: openWrite, openPanel, openSettings };
}
