// 리본 화면: 빠른 막대(저장, 다운로드, 실행취소/다시실행, 자동 저장) + 리본 탭 + 그룹별 큰 버튼.
// 뷰어가 ribbon() 을 내놓으면 그 항목만 보여 주고(가짜 버튼 없음), 없으면 리본을 숨기고 뷰어 자신의 도구 막대를 그대로 둔다.
import { t } from '../common/i18n.js';
import { showToast } from '../common/ui.js';
import { isTextEditable } from '../ai/aicore.js';
import { itemState, pickTab, resolveRibbon, undoState } from './ribboncore.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// ctx: { host(#ribbon), quick(#quickbar), getTab(), download(tab), askAi(), setAutosave(tab, on), autosaveAvailable(), exportGroups(tab)(23단계 공통 내보내기 그룹) }
export function mountRibbon(ctx) {
  const { host, quick } = ctx;

  // ---- 빠른 막대(저장 버튼은 index.html 에 있다) ----
  const bDown = el('button', null, t('다운로드'));
  bDown.type = 'button';
  bDown.id = 'qb-download';
  bDown.title = t('다른 이름으로 내려받기(수정본 이름)');
  const bUndo = el('button', 'qb-icon', '↶');
  bUndo.type = 'button';
  bUndo.id = 'qb-undo';
  bUndo.setAttribute('aria-label', t('실행취소'));
  bUndo.title = t('실행취소');
  const bRedo = el('button', 'qb-icon', '↷');
  bRedo.type = 'button';
  bRedo.id = 'qb-redo';
  bRedo.setAttribute('aria-label', t('다시실행'));
  bRedo.title = t('다시실행');
  const autoLab = el('label', 'qb-auto');
  const auto = el('input');
  auto.type = 'checkbox';
  auto.id = 'qb-autosave';
  autoLab.append(auto, el('span', null, t('자동 저장')));
  autoLab.title = t('켜면 고친 문서를 30초마다 이 기기 보관함의 사본에 저장합니다(프로그램이 갑자기 꺼져도 복구할 수 있습니다). 파일 저장(다운로드)은 저장 버튼으로 합니다.');
  const autoState = el('span', 'qb-state');
  autoState.id = 'qb-autostate';
  autoState.setAttribute('role', 'status');
  quick.append(bDown, bUndo, bRedo, autoLab, autoState);

  const call = async (fn) => {
    try { await fn(); } catch (e) { if (!(e && e.canceled)) showToast((e && e.message) || t('실행하지 못했습니다.'), { kind: 'error' }); }
    refresh();
  };
  bDown.addEventListener('click', () => { const tb = ctx.getTab(); if (tb) call(() => ctx.download(tb)); });
  bUndo.addEventListener('click', () => { const tb = ctx.getTab(); if (tb && tb.viewer && tb.viewer.undo) call(() => tb.viewer.undo()); });
  bRedo.addEventListener('click', () => { const tb = ctx.getTab(); if (tb && tb.viewer && tb.viewer.redo) call(() => tb.viewer.redo()); });
  auto.addEventListener('change', () => { const tb = ctx.getTab(); if (tb) ctx.setAutosave(tb, auto.checked); refresh(); });

  // ---- 리본 ----
  function button(item) {
    const st = itemState(item);
    const b = el('button', 'rb-btn' + (item.small ? ' small' : '') + (st.active ? ' on' : ''));
    b.type = 'button';
    b.disabled = st.disabled;
    if (st.active !== undefined) b.setAttribute('aria-pressed', String(st.active));
    if (item.title) b.title = item.title;
    const ic = el('span', 'rb-ico', item.icon || '•');
    ic.setAttribute('aria-hidden', 'true');
    if (typeof item.color === 'string' && /^rgb\(\d{1,3},\d{1,3},\d{1,3}\)$|^#[0-9a-f]{3,8}$/i.test(item.color)) ic.style.color = item.color;
    b.append(ic, el('span', 'rb-label', item.label));
    b.addEventListener('click', () => call(() => item.run()));
    return b;
  }

  function aiGroup(viewer) {
    if (!isTextEditable(viewer)) return [];
    return [{ tab: t('홈'), group: t('AI'), items: [{ label: t('AI 도우미'), icon: '🤖', run: () => ctx.askAi(), title: t('AI 도우미 창 열기(설정에서 켠 경우)') }] }];
  }

  function refresh() {
    const tab = ctx.getTab();
    const viewer = tab && tab.viewer;
    for (const x of document.querySelectorAll('.tab-pane.has-ribbon')) x.classList.remove('has-ribbon');
    let extra = viewer ? aiGroup(viewer) : [];
    if (tab && typeof ctx.exportGroups === 'function') { try { extra = [...extra, ...ctx.exportGroups(tab)]; } catch { /* 내보내기 그룹 오류가 리본을 막지 않게 */ } }
    const resolved = viewer ? resolveRibbon(viewer, { extra, always: true }) : null;
    host.hidden = !resolved;
    host.replaceChildren();
    if (tab && resolved) tab.pane.classList.add('has-ribbon');
    // 빠른 막대
    const u = undoState(viewer);
    bUndo.hidden = !u.hasUndo;
    bRedo.hidden = !u.hasRedo;
    bUndo.disabled = !u.canUndo;
    bRedo.disabled = !u.canRedo;
    bDown.disabled = !tab || !viewer || typeof viewer.getSave !== 'function';
    const showAuto = !!tab && ctx.autosaveAvailable();
    autoLab.hidden = !showAuto;
    auto.checked = !!(tab && tab.autosave);
    autoState.textContent = tab && tab.autosave && tab.autosavedAt ? t('자동 저장됨 {time}', { time: new Date(tab.autosavedAt).toTimeString().slice(0, 5) }) : '';
    if (!resolved) return;
    const cur = pickTab(resolved, tab.ribbonTab);
    tab.ribbonTab = cur.id;
    const bar = el('div', 'rb-tabs');
    bar.setAttribute('role', 'tablist');
    for (const rt of resolved.tabs) {
      const b = el('button', 'rb-tab' + (rt.id === cur.id ? ' on' : ''), rt.label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(rt.id === cur.id));
      b.addEventListener('click', () => { tab.ribbonTab = rt.id; refresh(); });
      bar.appendChild(b);
    }
    const panel = el('div', 'rb-panel');
    panel.setAttribute('role', 'toolbar');
    panel.setAttribute('aria-label', cur.label);
    for (const g of cur.groups) {
      const gr = el('div', 'rb-group');
      const row = el('div', 'rb-items');
      for (const it of g.items) row.appendChild(button(it));
      gr.appendChild(row);
      if (g.label) gr.appendChild(el('div', 'rb-glabel', g.label));
      panel.appendChild(gr);
    }
    host.append(bar, panel);
  }
  return { refresh };
}
