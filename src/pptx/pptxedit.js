// 파워포인트(.pptx) 편집기 뷰어(27단계). 이 파일은 pptx 를 열 때만 동적으로 내려받는다.
// 읽을 수 없는 구조(슬라이드 300장 초과, 부품 너무 큼, 깨진 XML)는 4단계의 글자 수정 뷰어(pptxview.js)로 연다.
import { openDeck, PPTX_MIME } from './deck.js';
import { createEditor } from './editor.js';
import { buildRibbon } from './ribbonspec.js';
import { startShow } from './show.js';
import { formatSize } from '../common/fileio.js';
import { askConfirm } from '../common/ui.js';
import { t } from '../common/i18n.js';

const el = (tag, attrs = {}, text) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};

// 저장하면 사라지는 내용(애니메이션 등). 원본에 있던 p:timing 이 지금 없는 슬라이드가 있으면 알린다.
export function lossList(deck) {
  const out = [];
  let anim = 0;
  for (const s of deck.slides()) {
    const o = s.part.origXml;
    if (!o || !/<p:timing\b/.test(o)) continue;
    const x = s.part.xml();
    if (/<p:timing\b/.test(x)) continue;
    // 36B: 효과를 사용자가 모두 뺀 것(대상 개체가 아직 모두 있음)은 잃는 것이 아니다. 대상 개체가 지워진 경우만 알린다.
    const tm = o.slice(o.search(/<p:timing\b/));
    const ids = new Set([...x.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]));
    if ([...tm.matchAll(/\bspid="(\d+)"/g)].some((m) => !ids.has(m[1]))) anim++;
  }
  if (anim) out.push({ code: 'anim', n: anim });
  return out;
}

export async function mountPptx(container, hooks) {
  const { name, bytes, setSaveEnabled, ribbonChanged, toast } = hooks;
  let deck;
  try {
    deck = await openDeck(bytes);
  } catch (e) {
    const legacy = await import('./pptxview.js');
    return legacy.mountPptx(container, hooks);
  }
  const root = el('div', { class: 'pe-root', id: 'pe-root' });
  const f = deck.features();
  const info = el('div', { class: 'fileinfo', id: 'pe-info' }, name + ' | ' + t('슬라이드 {n}장', { n: deck.count }) + ' | ' + formatSize(bytes.length));
  const chips = [];
  if (f.charts) chips.push(t('차트 {n}', { n: f.charts }));
  if (f.diagrams) chips.push(t('다이어그램 {n}', { n: f.diagrams }));
  if (f.media) chips.push(t('소리·동영상 {n}', { n: f.media }));
  if (f.ole) chips.push(t('삽입 개체 {n}', { n: f.ole }));
  if (f.anim) chips.push(t('애니메이션 {n}', { n: f.anim }));
  if (f.trans) chips.push(t('화면 전환 {n}', { n: f.trans }));
  const notice = chips.length ? el('div', { class: 'notice', id: 'pe-notice' }, t('이 편집기에서 보이거나 바꿀 수 없는 요소({list})는 자리 표시로만 보이고, 저장해도 그대로 보존됩니다. 표시 모양은 파워포인트와 다를 수 있습니다.', { list: chips.join(', ') })) : null;
  const body = el('div', { class: 'pe-body' });
  const status = el('div', { class: 'dx-status pe-status', id: 'pe-status', role: 'status' });
  root.append(info);
  if (notice) root.appendChild(notice);
  root.append(body, status);
  container.appendChild(root);

  const view = { lastFore: '#c00000', lastHl: '#ffff00', lastBg: '#ffffff', lastFill: '#4472c4' };
  let E = null;
  let disposed = false;
  let showing = null;
  function updateStatus() {
    if (!E || disposed) return;
    const bits = [t('슬라이드 {n} / {total}', { n: E.cur + 1, total: E.deck.count }), Math.round(E.scale() * 100) + '%'];
    if (E.deck.isHidden(E.cur)) bits.push(t('숨김'));
    status.textContent = bits.join(' | ');
  }
  E = createEditor(body, deck, {
    setSaveEnabled,
    toast: (m, isErr) => (toast ? toast(m, isErr) : undefined),
    ribbonChanged: (light) => { updateStatus(); if (ribbonChanged) ribbonChanged(light); },
  });
  view.startShow = (i) => {
    E.endEdit();
    if (showing) return;
    showing = startShow(deck, i, { onExit: () => { showing = null; E.focus(); } });
  };
  view.showStats = () => {
    const s = E.stats();
    if (toast) toast(t('슬라이드 {slides}장, 단어 {words}개, 글자 {chars}자', { slides: s.slides, words: s.words, chars: s.chars }));
  };
  root.addEventListener('keydown', (e) => {
    if (e.key === 'F5') { e.preventDefault(); view.startShow(e.shiftKey ? E.cur : 0); }
  }, true);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => E.fit()) : null;
  if (ro) { ro.observe(document.documentElement); const rb = document.getElementById('ribbon'); if (rb) ro.observe(rb); }
  E.fit();
  await E.start();
  requestAnimationFrame(() => E.fit());
  updateStatus();
  const openMs = Math.round(performance.now() - (hooks.startedAt || performance.now()));
  let warned = false;

  return {
    canSave: false,
    dynamicSave: true,
    get lossyWarn() { return lossList(deck).length > 0; },
    async confirmSave() {
      E.endEdit();
      if (warned) return true;
      const loss = lossList(deck);
      if (!loss.length) return true;
      const items = loss.map((x) => (x.code === 'anim' ? t('삭제한 개체에 연결된 애니메이션 {n}개 슬라이드', { n: x.n }) : x.code));
      const ok = await askConfirm(t('저장하면 달라지는 내용이 있습니다: {list}. 원본 파일은 바뀌지 않고 수정본은 새 이름으로 저장됩니다. 저장할까요?', { list: items.join(', ') }), { okLabel: t('저장'), title: t('저장 전 확인') });
      if (ok) warned = true;
      return !!ok;
    },
    undo: () => E.undo(),
    redo: () => E.redo(),
    canUndo: () => E.canUndo(),
    canRedo: () => E.canRedo(),
    ribbon: () => buildRibbon(E, view),
    aiParas: () => E.aiItems().map((x) => x.text),
    aiMarks: () => E.aiItems().map((x) => t('슬라이드 {n}', { n: x.slide + 1 })),
    aiSlides: () => E.aiSlides(),
    aiApply: (res, before, slides) => E.aiApply(res, before, slides),
    // AI 글쓰기의 자료로 쓸 글(읽기 전용)
    readText() { let s = -1; return E.aiItems().map((x) => { const head = x.slide !== s ? '\n' + t('슬라이드 {n}', { n: x.slide + 1 }) + '\n' : ''; s = x.slide; return head + x.text; }).join('\n').trim(); },
    async getSave({ auto = false } = {}) {
      if (auto) await E.flushEdit(); else E.endEdit();
      const out = await deck.save();
      // 저장한 파일을 다시 읽어 슬라이드 수가 같은지 확인한 뒤에만 내보낸다
      const chk = await openDeck(out);
      if (chk.count !== deck.count) throw new Error(t('저장한 파일을 다시 읽어 확인하지 못했습니다. 저장하지 않았습니다.'));
      chk.dispose();
      E.markSaved();
      return { bytes: out, mime: PPTX_MIME };
    },
    getState() { return { slides: deck.count, cur: E.cur, openMs, dirty: E.isDirty() }; },
    onShow() { E.fit(); updateStatus(); },
    onHide() { E.endEdit(); },
    dispose() {
      disposed = true;
      if (ro) ro.disconnect();
      if (showing) showing.close();
      E.dispose();
      deck.dispose();
    },
  };
}
