// 리본 화면: 빠른 막대(저장, 다운로드, 실행취소/다시실행, 자동 저장) + 리본 탭 + 그룹별 큰 버튼.
// 뷰어가 ribbon() 을 내놓으면 그 항목만 보여 주고(가짜 버튼 없음), 없으면 리본을 숨기고 뷰어 자신의 도구 막대를 그대로 둔다.
// 26단계: 선택(select)/색(color)/메뉴(menu)/격자(grid) 항목, 줄(row) 그룹, 상황별 탭, sync()(다시 그리지 않고 상태만 갱신), slimRibbon(빠른 막대만).
import { t } from '../common/i18n.js';
import { showToast } from '../common/ui.js';
import { isTextEditable } from '../ai/aicore.js';
import { evalFlag, itemState, pickTab, resolveRibbon, ribbonSig, undoState } from './ribboncore.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const val = (v, d) => { try { return typeof v === 'function' ? v() : v; } catch { return d; } };

export const PALETTE = [
  '#000000', '#434343', '#666666', '#999999', '#cccccc', '#ffffff',
  '#c00000', '#ff0000', '#ffc000', '#ffff00', '#92d050', '#00b050',
  '#00b0f0', '#0070c0', '#002060', '#7030a0', '#f4b183', '#bdd7ee',
  '#c5e0b3', '#ffe699', '#d9d2e9', '#f8cbad', '#d0cece', '#deeaf6',
];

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
  const bExport = el('button', null, t('내보내기'));
  bExport.type = 'button';
  bExport.id = 'qb-export';
  bExport.hidden = true;
  quick.append(bDown, bUndo, bRedo, bExport, autoLab, autoState);

  const call = async (fn) => {
    try { await fn(); } catch (e) { if (!(e && e.canceled)) showToast((e && e.message) || t('실행하지 못했습니다.'), { kind: 'error' }); }
    refresh();
  };
  bDown.addEventListener('click', () => { const tb = ctx.getTab(); if (tb) call(() => ctx.download(tb)); });
  bUndo.addEventListener('click', () => { const tb = ctx.getTab(); if (tb && tb.viewer && tb.viewer.undo) call(() => tb.viewer.undo()); });
  bRedo.addEventListener('click', () => { const tb = ctx.getTab(); if (tb && tb.viewer && tb.viewer.redo) call(() => tb.viewer.redo()); });
  auto.addEventListener('change', () => { const tb = ctx.getTab(); if (tb) ctx.setAutosave(tb, auto.checked); refresh(); });

  // ---- 팝업(글꼴 목록, 색, 메뉴, 표 크기) ----
  let popup = null;
  function closePopup() { if (popup) { popup.remove(); popup = null; } }
  document.addEventListener('mousedown', (e) => { if (popup && !popup.contains(e.target) && !(e.target.closest && e.target.closest('[data-rb-anchor]'))) closePopup(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePopup(); });
  window.addEventListener('resize', closePopup);
  function openPopup(anchor, build) {
    const was = popup && popup.dataset.for === anchor.dataset.rbAnchor;
    closePopup();
    if (was) return;
    const p = el('div', 'rb-popup');
    p.dataset.for = anchor.dataset.rbAnchor;
    p.setAttribute('role', 'menu');
    p.addEventListener('mousedown', (e) => { if (!(e.target.closest && e.target.closest('input'))) e.preventDefault(); });
    build(p, closePopup);
    document.body.appendChild(p);
    const r = anchor.getBoundingClientRect();
    const pw = p.offsetWidth;
    const left = Math.max(4, Math.min(r.left, window.innerWidth - pw - 4));
    let top = r.bottom + 2;
    if (top + p.offsetHeight > window.innerHeight - 4) top = Math.max(4, r.top - p.offsetHeight - 2);
    p.style.left = left + 'px';
    p.style.top = top + 'px';
    popup = p;
  }
  let anchorSeq = 0;
  const markAnchor = (b) => { b.dataset.rbAnchor = String(++anchorSeq); return b; };

  // ---- 리본 ----
  let updaters = [];
  const noFocusSteal = (b) => b.addEventListener('mousedown', (e) => e.preventDefault());

  function makeButton(item) {
    const b = el('button', 'rb-btn' + (item.small ? ' small' : ''));
    b.type = 'button';
    noFocusSteal(b);
    if (item.title) b.title = item.title;
    const ic = el('span', 'rb-ico', item.icon || '•');
    ic.setAttribute('aria-hidden', 'true');
    const lab = el('span', 'rb-label', item.label);
    b.append(ic, lab);
    return { b, ic };
  }
  const safeColor = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : '');

  function widget(item) {
    const kind = item.kind || 'button';
    if (kind === 'button') {
      const { b, ic } = makeButton(item);
      if (typeof item.color === 'string' && /^rgb\(\d{1,3},\d{1,3},\d{1,3}\)$|^#[0-9a-f]{3,8}$/i.test(item.color)) ic.style.color = item.color;
      b.addEventListener('click', () => call(() => item.run()));
      const up = () => {
        const st = itemState(item);
        b.disabled = st.disabled;
        b.classList.toggle('on', !!st.active);
        if (st.active !== undefined) b.setAttribute('aria-pressed', String(st.active)); else b.removeAttribute('aria-pressed');
      };
      up();
      updaters.push(up);
      return b;
    }
    if (kind === 'color') {
      const wrap = el('span', 'rb-split');
      const { b, ic } = makeButton(item);
      const bar = el('span', 'rb-colorbar');
      ic.appendChild(bar);
      const arrow = el('button', 'rb-arrow', '▾');
      arrow.type = 'button';
      arrow.setAttribute('aria-label', item.label);
      noFocusSteal(arrow);
      markAnchor(arrow);
      const apply = (c) => call(() => item.run(c));
      b.addEventListener('click', () => { const c = safeColor(val(item.color, '')); apply(c || item.defaultColor || '#ff0000'); });
      arrow.addEventListener('click', () => openPopup(arrow, (p, close) => {
        const grid = el('div', 'rb-swatches');
        for (const c of PALETTE) {
          const s = el('button', 'rb-swatch');
          s.type = 'button';
          s.style.background = c;
          s.setAttribute('aria-label', c);
          s.title = c;
          s.addEventListener('click', () => { close(); apply(c); });
          grid.appendChild(s);
        }
        p.appendChild(grid);
        const none = el('button', 'rb-menuitem', item.noneLabel || t('색 없음'));
        none.type = 'button';
        none.addEventListener('click', () => { close(); apply(null); });
        p.appendChild(none);
      }));
      wrap.append(b, arrow);
      const up = () => { bar.style.background = safeColor(val(item.color, '')) || item.defaultColor || 'transparent'; b.disabled = evalFlag(item.disabled) === true; arrow.disabled = b.disabled; };
      up();
      updaters.push(up);
      return wrap;
    }
    if (kind === 'select') {
      const b = el('button', 'rb-select');
      b.type = 'button';
      noFocusSteal(b);
      markAnchor(b);
      if (item.width) b.style.minWidth = Math.min(300, Number(item.width)) + 'px';
      if (item.title || item.label) b.title = item.title || item.label;
      b.setAttribute('aria-label', item.label);
      const txt = el('span', 'rb-select-text');
      b.append(txt, el('span', 'rb-select-arrow', '▾'));
      b.addEventListener('click', () => {
        const opts = val(item.options, []) || [];
        const cur = String(val(item.value, ''));
        openPopup(b, (p, close) => {
          p.classList.add('rb-list');
          for (const o of opts) {
            const ob = el('button', 'rb-menuitem' + (String(o.value) === cur ? ' on' : ''), o.label);
            ob.type = 'button';
            if (o.css && /^[\w\s,'"\-가-힣]{1,80}$/.test(o.css)) ob.style.fontFamily = o.css;
            ob.addEventListener('click', () => { close(); call(() => item.run(o.value)); });
            p.appendChild(ob);
          }
          const on = p.querySelector('.on');
          if (on) setTimeout(() => on.scrollIntoView({ block: 'nearest' }), 0);
        });
      });
      const up = () => {
        const cur = String(val(item.value, ''));
        const opts = val(item.options, []) || [];
        const o = opts.find((x) => String(x.value) === cur);
        txt.textContent = o ? o.label : cur || item.placeholder || '';
        b.disabled = evalFlag(item.disabled) === true;
      };
      up();
      updaters.push(up);
      return b;
    }
    if (kind === 'menu') {
      const { b } = makeButton(item);
      markAnchor(b);
      b.append(el('span', 'rb-caret', '▾'));
      b.addEventListener('click', () => openPopup(b, (p, close) => {
        const items = val(item.items, []) || [];
        // 34C: grid(열 수)가 있으면 특수문자처럼 칸으로 늘어놓는다(옛 메뉴는 그대로 세로 목록)
        const gcols = Number(item.grid) | 0;
        if (gcols > 0) { p.classList.add('rb-chargrid'); p.style.gridTemplateColumns = 'repeat(' + Math.min(12, gcols) + ', 36px)'; }
        for (const it of items) {
          if (!it || !it.label) continue;
          if (it.sep) { p.appendChild(el('div', 'rb-sep')); continue; }
          const ob = el('button', 'rb-menuitem' + (evalFlag(it.active) ? ' on' : ''), it.label);
          ob.type = 'button';
          ob.disabled = evalFlag(it.disabled) === true;
          if (it.css && /^[\w\s,'"\-가-힣]{1,80}$/.test(it.css)) ob.style.cssText = '';
          ob.addEventListener('click', () => { close(); call(() => it.run()); });
          p.appendChild(ob);
        }
      }));
      const up = () => { b.disabled = evalFlag(item.disabled) === true; };
      up();
      updaters.push(up);
      return b;
    }
    // grid: 행·열 고르기
    const { b } = makeButton(item);
    markAnchor(b);
    b.append(el('span', 'rb-caret', '▾'));
    b.addEventListener('click', () => openPopup(b, (p, close) => {
      p.classList.add('rb-gridpop');
      const info = el('div', 'rb-gridinfo', '0 × 0');
      const g = el('div', 'rb-grid');
      g.style.gridTemplateColumns = 'repeat(' + item.cols + ', 22px)';
      const cells = [];
      for (let r = 1; r <= item.rows; r++) {
        for (let c = 1; c <= item.cols; c++) {
          const cb = el('button', 'rb-gcell');
          cb.type = 'button';
          cb.setAttribute('aria-label', r + ' × ' + c);
          cb.dataset.r = String(r);
          cb.dataset.c = String(c);
          const paint = () => { info.textContent = r + ' × ' + c; for (const x of cells) x.classList.toggle('on', Number(x.dataset.r) <= r && Number(x.dataset.c) <= c); };
          cb.addEventListener('mouseenter', paint);
          cb.addEventListener('focus', paint);
          cb.addEventListener('click', () => { close(); call(() => item.run(r, c)); });
          cells.push(cb);
          g.appendChild(cb);
        }
      }
      p.append(info, g);
    }));
    const up = () => { b.disabled = evalFlag(item.disabled) === true; };
    up();
    updaters.push(up);
    return b;
  }

  function aiGroup(viewer) {
    if (!isTextEditable(viewer)) return [];
    return [{ tab: t('홈'), group: t('AI'), items: [{ label: t('AI 도우미'), icon: '🤖', run: () => ctx.askAi(), title: t('AI 도우미 창 열기(설정에서 켠 경우)') }] }];
  }

  let lastSig = '';
  let lastTabId = null;
  function compute() {
    const tab = ctx.getTab();
    const viewer = tab && tab.viewer;
    const slim = !!(viewer && viewer.slimRibbon);
    let extra = viewer ? aiGroup(viewer) : [];
    let exportItems = [];
    if (tab && typeof ctx.exportGroups === 'function') {
      try { const eg = ctx.exportGroups(tab); extra = [...extra, ...eg]; for (const g of eg) exportItems.push(...g.items); } catch { /* 내보내기 그룹 오류가 리본을 막지 않게 */ }
    }
    const resolved = viewer && !slim ? resolveRibbon(viewer, { extra, always: true }) : null;
    return { tab, viewer, slim, resolved, exportItems };
  }

  function updateQuick(c) {
    const { tab, viewer, slim, exportItems } = c;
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
    bExport.hidden = !(slim && exportItems.length);
    bExport.onclick = () => openPopup(markAnchor(bExport), (p, close) => {
      for (const it of exportItems) {
        if (!it || !it.label || typeof it.run !== 'function') continue;
        const ob = el('button', 'rb-menuitem', (it.icon ? it.icon + ' ' : '') + it.label);
        ob.type = 'button';
        ob.addEventListener('click', () => { close(); call(() => it.run()); });
        p.appendChild(ob);
      }
    });
  }

  function refresh() {
    closePopup();
    const c = compute();
    const { tab, resolved } = c;
    for (const x of document.querySelectorAll('.tab-pane.has-ribbon')) x.classList.remove('has-ribbon');
    host.hidden = !resolved;
    host.replaceChildren();
    updaters = [];
    if (tab && resolved) tab.pane.classList.add('has-ribbon');
    updateQuick(c);
    lastSig = ribbonSig(resolved);
    if (!resolved) return;
    const cur = pickTab(resolved, tab.ribbonTab);
    tab.ribbonTab = cur.id;
    lastTabId = cur.id;
    const bar = el('div', 'rb-tabs');
    bar.setAttribute('role', 'tablist');
    for (const rt of resolved.tabs) {
      const b = el('button', 'rb-tab' + (rt.id === cur.id ? ' on' : '') + (rt.ctx ? ' ctx' : ''), rt.label);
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
      const row = el('div', 'rb-items' + (g.row ? ' rows' : ''));
      for (const it of g.items) row.appendChild(widget(it));
      gr.appendChild(row);
      if (g.label) gr.appendChild(el('div', 'rb-glabel', g.label));
      panel.appendChild(gr);
    }
    host.append(bar, panel);
  }

  // 구조가 같으면 다시 그리지 않고 단추 상태(눌림, 사용 가능, 현재 값)만 고친다. 입력 칸이나 열린 목록이 깨지지 않는다.
  function sync() {
    const c = compute();
    const sig = ribbonSig(c.resolved);
    if (sig !== lastSig || (c.resolved && c.tab && pickTab(c.resolved, c.tab.ribbonTab).id !== lastTabId)) { refresh(); return; }
    updateQuick(c);
    for (const u of updaters) { try { u(); } catch { /* 상태 갱신 오류는 무시 */ } }
  }
  return { refresh, sync };
}
