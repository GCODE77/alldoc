// 41단계 화면: "새 글쓰기"(스킬 고르기 → 빈칸 채우기 → AI 초안 → 고치기 → 한글, 워드, 마크다운 새 문서)와 "복사해서 쓰기" 상자.
// AI 답은 입력칸 글로만 보여 준다(innerHTML 에 넣지 않는다). 문서로 만드는 일은 사용자가 단추를 눌러야 한다.
import { AiError, restorePseudo, buildCopyPrompt } from './aicore.js';
import { LENGTHS, TONES, WRITE_SKILLS, WRITE_SYSTEM, asWriteSkill, buildWriteInstruction, cleanAnswer, parseSkillMd, titleOf } from './skills.js';
import { askConfirm } from '../common/ui.js';
import { t, N_ } from '../common/i18n.js';

// 복사 상자: getPrompt() -> { prompt, map, count, skipped }, onAnswer(글). 고치기와 글쓰기가 함께 쓴다.
// 무료 계정으로도 쓰는 채팅 사이트. 글은 주소에 넣지 않고 클립보드로만 옮긴다.
export const CHAT_SITES = [
  { name: N_('챗GPT'), url: 'https://chatgpt.com/' },
  { name: 'Claude', url: 'https://claude.ai/new' },
  { name: 'Gemini', url: 'https://gemini.google.com/app' },
  { name: N_('뮤즈'), url: 'https://www.meta.ai/' },
];
export function mountCopyBox({ el, host, getPrompt, onAnswer, say, openExternal }) {
  host.replaceChildren();
  let r;
  try { r = getPrompt(); } catch (e) { say(e instanceof AiError ? e.userMessage : t('복사할 글을 만들지 못했습니다.'), true); return; }
  const box = el('div', { class: 'ai-copy' });
  box.appendChild(el('p', {}, t('1. 아래 글을 복사해 쓰는 AI(챗GPT, 피클, 어사이드 등)에 붙여 넣으세요.')));
  const src = el('textarea', { class: 'ai-copy-src', rows: '4', readonly: true, 'aria-label': t('AI에 붙여 넣을 글') });
  src.value = r.prompt;
  const copy = el('button', { type: 'button', class: 'primary ai-copy-btn' }, t('복사'));
  const doCopy = async () => {
    try { await navigator.clipboard.writeText(r.prompt); say(t('복사했습니다. AI 창에 붙여 넣으세요.')); return true; } catch { src.focus(); src.select(); say(t('자동으로 복사하지 못했습니다. 골라 둔 글을 직접 복사해 주세요.'), true); return false; }
  };
  copy.addEventListener('click', doCopy);
  const sites = el('div', { class: 'ai-row ai-sites', role: 'group', 'aria-label': t('복사하고 바로 열기') });
  for (const s of CHAT_SITES) {
    const b = el('button', { type: 'button', 'data-site': s.url }, t('{name} 열기', { name: t(s.name) }));
    b.addEventListener('click', async () => { if (await doCopy()) openExternal(s.url); });
    sites.appendChild(b);
  }
  if (r.count) box.appendChild(el('p', { class: 'tm' }, t('개인정보 {n}개를 가렸습니다. 답을 붙여 넣으면 원래대로 되돌립니다.', { n: r.count })));
  if (r.skipped) box.appendChild(el('p', { class: 'ai-error' }, t('주의: 개인정보 표시와 같은 모양의 글이 있어 이번에는 개인정보를 가리지 못했습니다.')));
  const ans = el('textarea', { class: 'ai-copy-ans', rows: '5', 'aria-label': t('AI의 답'), placeholder: t('AI의 답을 여기에 붙여 넣으세요') });
  const use = el('button', { type: 'button', class: 'primary ai-copy-use' }, t('답 가져오기'));
  const cancel = el('button', { type: 'button' }, t('닫기'));
  const paste = el('button', { type: 'button', class: 'ai-copy-paste' }, t('붙여넣기'));
  paste.addEventListener('click', async () => {
    let x = '';
    try { x = await navigator.clipboard.readText(); } catch { ans.focus(); say(t('클립보드를 읽지 못했습니다. 칸을 누르고 직접 붙여 넣어 주세요.'), true); return; }
    if (x.replace(/\r\n?/g, '\n').trim() === r.prompt.trim()) { say(t('아직 질문이 복사되어 있습니다. AI의 답을 복사한 뒤 다시 눌러 주세요.'), true); return; }
    ans.value = x;
  });
  use.addEventListener('click', () => {
    const x = cleanAnswer(ans.value);
    if (!x) { say(t('AI의 답을 먼저 붙여 넣어 주세요.'), true); return; }
    host.replaceChildren();
    onAnswer(restorePseudo(x, r.map));
  });
  cancel.addEventListener('click', () => host.replaceChildren());
  const row1 = el('div', { class: 'ai-row' });
  row1.append(copy);
  const row2 = el('div', { class: 'ai-row' });
  row2.append(paste, use, cancel);
  box.append(src, row1, el('p', { class: 'tm' }, t('무료 계정이면 됩니다. 누르면 글을 복사하고 사이트를 엽니다. 거기서 붙여 넣으세요.')), sites, el('p', {}, t('2. AI가 쓴 답을 모두 복사해 아래에 붙여 넣으세요.')), ans, row2);
  host.appendChild(box);
  copy.focus();
}

// ctx: { el, store, run(opts), getRefs(), getCurrentDoc(), openDoc(base, ext, bytes, mime), onSkillsChanged() }
export function mountWrite(host, ctx) {
  const { el, store } = ctx;
  let skill = null;
  let values = {}; // 스킬을 바꿔도 같은 이름의 빈칸(주제 등)은 이어 쓴다
  let abort = null;
  let draft = '';

  const pick = el('div', { class: 'ai-write-grid', role: 'group', 'aria-label': t('글쓰기 스킬') });
  const imp = el('button', { type: 'button', id: 'ai-skill-import' }, t('스킬 파일(SKILL.md) 가져오기'));
  const file = el('input', { type: 'file', accept: '.md,text/markdown', id: 'ai-skill-file' });
  file.style.display = 'none';
  const form = el('div', { id: 'ai-write-form' });
  const status = el('p', { id: 'ai-write-status', class: 'tm', role: 'status' });
  const copyHost = el('div');
  const out = el('div', { id: 'ai-write-out' });
  host.append(el('p', { class: 'tm' }, t('무엇을 쓸지 고르고 빈칸을 채우면 AI가 초안을 씁니다.')), pick, imp, file, form, status, copyHost, out);

  const say = (m, bad) => { status.textContent = m || ''; status.classList.toggle('ai-error', !!bad); status.setAttribute('role', bad ? 'alert' : 'status'); };
  const nameOf = (s) => (s.custom ? s.name : t(s.name));

  function renderPick() {
    pick.replaceChildren();
    const mine = store.listSkills().filter((s) => !s.builtin).map(asWriteSkill);
    for (const s of [...WRITE_SKILLS, ...mine]) {
      const b = el('button', { type: 'button', class: 'ai-write-skill', 'data-write': s.id, 'aria-pressed': String(!!skill && skill.id === s.id) });
      b.append(el('span', { 'aria-hidden': 'true' }, s.icon), el('span', {}, nameOf(s)));
      b.addEventListener('click', () => { skill = s; renderPick(); renderForm(); });
      pick.appendChild(b);
    }
  }

  let opts = { length: 'mid', tone: 'formal' };
  let useDoc = false;
  function renderForm() {
    form.replaceChildren();
    copyHost.replaceChildren();
    if (!skill) return;
    form.appendChild(el('h3', {}, nameOf(skill)));
    for (const f of skill.fields) {
      const id = 'ai-w-' + f.k;
      const inp = f.long ? el('textarea', { id, rows: '4', placeholder: t(f.hint) }) : el('input', { id, type: 'text', placeholder: t(f.hint) });
      inp.value = values[f.k] || '';
      inp.addEventListener('input', () => { values[f.k] = inp.value; });
      form.append(el('label', { for: id }, t(f.label)), inp);
    }
    const sel = (id, label, list, key) => {
      const s = el('select', { id });
      for (const x of list) s.appendChild(el('option', { value: x.id }, t(x.label)));
      s.value = opts[key];
      s.addEventListener('change', () => { opts = { ...opts, [key]: s.value }; });
      const w = el('span', { class: 'ai-w-opt' });
      w.append(el('label', { for: id }, label), s);
      return w;
    };
    const row = el('div', { class: 'ai-row' });
    row.append(sel('ai-w-len', t('길이'), LENGTHS, 'length'), sel('ai-w-tone', t('말투'), TONES, 'tone'));
    form.appendChild(row);
    const cur = ctx.getCurrentDoc();
    if (cur) {
      const lab = el('label', { class: 'ai-check' });
      const cb = el('input', { type: 'checkbox', id: 'ai-w-doc' });
      cb.checked = useDoc;
      cb.addEventListener('change', () => { useDoc = cb.checked; });
      lab.append(cb, el('span', {}, t('지금 문서를 자료로 쓰기: {name}', { name: cur.name })));
      form.appendChild(lab);
    } else useDoc = false;
    const btns = el('div', { class: 'ai-row' });
    const go = el('button', { type: 'button', id: 'ai-w-go', class: 'primary' }, t('AI로 쓰기'));
    const cp = el('button', { type: 'button', id: 'ai-w-copy' }, t('복사해서 쓰기'));
    const stop = el('button', { type: 'button', id: 'ai-w-stop' }, t('멈추기'));
    stop.style.display = 'none';
    btns.append(go, cp, stop);
    form.appendChild(btns);

    const collect = async () => {
      const instruction = buildWriteInstruction(skill, values, opts);
      const refs = [];
      const d = useDoc ? ctx.getCurrentDoc() : null;
      if (d) {
        let text;
        try { text = String((await d.getText()) || ''); } catch { throw new AiError('ref', t('지금 문서의 글을 읽지 못했습니다.')); }
        if (!text.trim()) throw new AiError('ref', t('지금 문서에서 꺼낼 글이 없습니다. "지금 문서를 자료로 쓰기"를 끄고 다시 해 주세요.'));
        refs.push({ name: d.name, text });
      }
      return { instruction, refs: [...refs, ...ctx.getRefs()], system: WRITE_SYSTEM };
    };
    go.addEventListener('click', async () => {
      if (abort) return;
      if (!(await okToReplace())) return;
      abort = new AbortController();
      go.disabled = true;
      stop.style.display = '';
      say(t('AI가 글을 쓰고 있습니다. 1분 넘게 걸릴 수 있습니다.'));
      try {
        const r = await ctx.run({ ...(await collect()), signal: abort.signal });
        if (r.status === 'ok') {
          setDraft(cleanAnswer(r.text));
          say(r.truncated ? t('글이 길어 중간에 끊겼습니다. 길이를 줄여 다시 쓰거나 뒷부분을 직접 채워 주세요.') : t('초안을 썼습니다. 사실과 숫자를 확인하고 고친 뒤 문서로 여세요.'), r.truncated);
        } else say(t('보내지 않았거나 멈췄습니다.'));
      } catch (e) {
        say(e instanceof AiError ? e.userMessage : t('AI 요청 중 알 수 없는 오류가 났습니다.'), true);
      } finally {
        abort = null;
        go.disabled = false;
        stop.style.display = 'none';
      }
    });
    stop.addEventListener('click', () => { if (abort) abort.abort(); });
    cp.addEventListener('click', async () => {
      if (!(await okToReplace())) return;
      let q;
      try { q = await collect(); } catch (e) { say(e instanceof AiError ? e.userMessage : t('복사할 글을 만들지 못했습니다.'), true); return; }
      say('');
      mountCopyBox({ el, host: copyHost, say, openExternal: ctx.openExternal, getPrompt: () => buildCopyPrompt({ ...q, pseudo: store.isPseudo() }), onAnswer: (x) => { setDraft(x); say(t('답을 가져왔습니다. 확인하고 고친 뒤 문서로 여세요.')); } });
    });
  }

  // 이미 쓴 초안을 덮어쓰기 전에 묻는다
  async function okToReplace() {
    return !draft.trim() || askConfirm(t('지금 초안을 버리고 새로 쓸까요?'), { okLabel: t('새로 쓰기'), title: t('새 글쓰기') });
  }

  function setDraft(md) {
    draft = md;
    out.replaceChildren();
    if (!md) return;
    const area = el('textarea', { id: 'ai-draft', rows: '14', 'aria-label': t('AI 초안(고칠 수 있음)') });
    area.value = md;
    area.addEventListener('input', () => { draft = area.value; });
    out.append(el('h3', {}, t('초안')), area, el('p', { class: 'tm' }, t('# 는 제목, ## 는 소제목, | 는 표입니다. 문서로 열면 모양이 바뀝니다.')));
    const row = el('div', { class: 'ai-row' });
    for (const [ext, label] of [['hwpx', t('한글로 열기')], ['docx', t('워드로 열기')], ['md', t('마크다운으로 열기')]]) {
      const b = el('button', { type: 'button', class: ext === 'hwpx' ? 'primary' : '', 'data-open': ext }, label);
      b.addEventListener('click', async () => {
        if (!draft.trim()) { say(t('초안이 비어 있습니다.'), true); return; }
        b.disabled = true;
        try {
          const { MD_TARGETS } = await import('../newdoc/mdoffice.js');
          const title = titleOf(draft) || t('새 문서');
          const bytes = await MD_TARGETS[ext].build(draft, { title });
          await ctx.openDoc(title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '') || t('새 문서'), ext, bytes, MD_TARGETS[ext].mime);
          say(t('새 탭으로 열었습니다. 저장하려면 그 탭에서 저장해 주세요.'));
        } catch { say(t('문서를 만들지 못했습니다. 마크다운으로 열어 보세요.'), true); } finally { b.disabled = false; }
      });
      row.appendChild(b);
    }
    const drop = el('button', { type: 'button', id: 'ai-draft-drop' }, t('초안 버리기'));
    drop.addEventListener('click', async () => { if (await askConfirm(t('초안을 버릴까요?'), { okLabel: t('버리기'), title: t('초안 버리기') })) { setDraft(''); say(''); } });
    row.appendChild(drop);
    out.appendChild(row);
    area.scrollIntoView({ block: 'nearest' });
  }

  imp.addEventListener('click', () => { file.value = ''; file.click(); });
  file.addEventListener('change', async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    try {
      if (f.size > 200000) throw new AiError('skill', t('파일이 너무 큽니다. SKILL.md 파일 하나만 골라 주세요.'));
      const s = parseSkillMd(await f.text());
      const ok = await askConfirm(t('스킬 "{name}"을 추가할까요? 지시문 {n}자를 글쓰기에 씁니다. 딸린 스크립트나 다른 파일은 쓰지 않습니다. 믿을 수 있는 곳에서 받은 파일만 추가하세요.', { name: s.name, n: s.instruction.length }), { okLabel: t('추가'), title: t('스킬 가져오기') });
      if (!ok) return;
      const added = store.addSkill(s.name, s.instruction);
      skill = asWriteSkill(added);
      ctx.onSkillsChanged();
      renderPick();
      renderForm();
      say(t('스킬 "{name}"을 추가했습니다.', { name: s.name }));
    } catch (e) { say(e instanceof AiError ? e.userMessage : t('스킬 파일을 읽지 못했습니다.'), true); }
  });

  renderPick();
  return {
    refresh() {
      if (skill && skill.custom && !store.listSkills().some((s) => s.id === skill.id)) skill = null;
      renderPick();
      if (!abort) renderForm();
    },
  };
}
