// 슬라이드 쇼(27단계): 전체 화면 발표. 화살표/스페이스/PageUp/PageDown/Home/End, 클릭, 좌우 쓸기, B(검은 화면), W(흰 화면), Esc 종료.
// 숨긴 슬라이드는 건너뛴다(숨긴 슬라이드에서 시작하면 그 슬라이드부터 보인다). 쇼가 열려 있는 동안에만 키를 가로챈다.
import { renderSlide, prepareMedia } from './render.js';
import { t } from '../common/i18n.js';
import { animTimeline } from './themeanim.js';
import { shapeId } from './shapes.js';

const EMU_PX = 9525;
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// 보여 줄 슬라이드 번호 목록(숨김 제외, 시작 슬라이드는 숨김이어도 포함)
export function showOrder(count, isHidden, start) {
  const out = [];
  for (let i = 0; i < count; i++) if (!isHidden(i) || i === start) out.push(i);
  return out;
}

export function startShow(deck, start, { onExit } = {}) {
  const order = showOrder(deck.count, (i) => deck.isHidden(i), start);
  let pos = Math.max(0, order.indexOf(start));
  const overlay = h('div', 'ps-show');
  overlay.tabIndex = -1;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', t('슬라이드 쇼'));
  const stage = h('div', 'ps-show-stage');
  const cover = h('div', 'ps-show-cover');
  cover.hidden = true;
  const info = h('div', 'ps-show-info');
  const end = h('div', 'ps-show-end', t('슬라이드 쇼가 끝났습니다. 아무 키나 누르면 돌아갑니다.'));
  end.hidden = true;
  overlay.append(stage, cover, end, info);
  document.body.appendChild(overlay);
  const prevFocus = document.activeElement;
  let closed = false;
  let seq = 0;
  let infoTimer = 0;
  // 35B: 이 슬라이드의 남은 나타내기 단계(클릭마다 하나씩)
  let steps = [];
  let timers = [];
  const clearTimers = () => { for (const x of timers) clearTimeout(x); timers = []; };

  async function draw() {
    const my = ++seq;
    end.hidden = pos < order.length ? true : false;
    cover.hidden = true;
    if (pos >= order.length) { stage.replaceChildren(); end.hidden = false; return; }
    const i = order[pos];
    const s = deck.slide(i);
    await prepareMedia(deck, s.part);
    if (closed || my !== seq) return;
    const node = renderSlide(deck, s.part, { slideNo: i + 1 });
    const w = deck.size.cx / EMU_PX;
    const hh = deck.size.cy / EMU_PX;
    slideW = w;
    slideH = hh;
    const k = Math.min(window.innerWidth / w, window.innerHeight / hh);
    node.style.transformOrigin = '0 0';
    node.style.transform = 'scale(' + k + ')';
    const box = h('div', 'ps-show-slide');
    box.style.width = w * k + 'px';
    box.style.height = hh * k + 'px';
    box.appendChild(node);
    stage.replaceChildren(box);
    // 35B: 나타내기 효과가 있는 개체는 숨겼다가 클릭할 때 차례로 보인다(간단한 미리보기)
    // 36B: 시작 방식(클릭, 함께, 다음)과 길이, 방향, 끝내기 효과를 시간표대로 재생한다
    steps = [];
    clearTimers();
    loops = [];
    let auto = null;
    try {
      const tl = animTimeline(s.part);
      const byId = new Map();
      for (const n of node.querySelectorAll('.pp-shapes > *')) { const id = n._sh && shapeId(n._sh); if (id) byId.set(String(id), n); }
      // 38B: 문단별 효과는 그 문단(.pp-p[data-p])만 숨기고 움직인다
      const nodeOf = (spid, para) => { const n = byId.get(String(spid)); if (!n || para == null) return n; return n.querySelector('.pp-p[data-p="' + Number(para) + '"]') || null; };
      for (const key of tl.firstEntr) { const [id, pa] = String(key).split('#'); const n = nodeOf(id, pa == null ? null : pa); if (n) n.classList.add('ps-anim-hide'); }
      const conv = (step) => step.map((x) => ({ ...x, n: nodeOf(x.spid, x.para) })).filter((x) => x.n);
      for (const step of tl.clicks) { const list = conv(step); if (list.length) steps.push(list); }
      if (tl.auto) auto = conv(tl.auto);
    } catch { steps = []; auto = null; }
    if (auto && auto.length) runStep(auto);
    info.textContent = pos + 1 + ' / ' + order.length;
    info.classList.add('on');
    clearTimeout(infoTimer);
    infoTimer = setTimeout(() => info.classList.remove('on'), 1500);
    // 다음 슬라이드 그림을 미리 읽어 둔다
    const nx = order[pos + 1];
    if (nx != null) prepareMedia(deck, deck.slide(nx).part).catch(() => {});
  }
  let slideW = 0;
  let slideH = 0;
  // 37B: 강조(펄스, 회전, 채우기 색)와 직선 이동 경로. 반복 횟수는 animation-iteration-count 로.
  const EMPH_CLS = ['ps-anim-pulse', 'ps-anim-spin', 'ps-anim-path', 'ps-anim-arc'];
  // 38B: '다음 클릭까지' 반복은 여기에 멈추는 함수를 모아 두었다가 다음 클릭 때 부른다(슬라이드를 바꾸면 새로 그리므로 저절로 멈춤)
  let loops = [];
  const stopLoops = () => { const l = loops; loops = []; for (const f of l) { try { f(); } catch { /* 무시 */ } } };
  function playEmph(x) {
    const n = x.n;
    const inf = x.repeat === 'indefinite' || x.repeat === 'untilClick';
    const rep = inf ? 'infinite' : String(x.repeat || 1);
    const dur = (x.dur || 500) + 'ms';
    if (x.kind === 'clr' || x.kind === 'fontClr') {
      const c = '#' + String(x.color || 'FF0000');
      const times = inf ? Infinity : Number(x.repeat) || 1;
      const font = x.kind === 'fontClr';
      const targets = font ? [n, ...n.querySelectorAll('.pp-r, .pp-bu')] : n.querySelectorAll('path, rect, ellipse, polygon, circle');
      const anims = [];
      for (const f of targets) {
        if (!f.animate) continue;
        const from = font ? getComputedStyle(f).color : getComputedStyle(f).fill;
        if (!from || from === 'none') continue;
        try { anims.push(f.animate(font ? [{ color: from }, { color: c }] : [{ fill: from }, { fill: c }], { duration: x.dur || 500, iterations: times, fill: 'forwards' })); } catch { /* 지원하지 않는 환경 */ }
      }
      if (x.repeat === 'untilClick') loops.push(() => { for (const a of anims) a.cancel(); });
      return;
    }
    n.classList.remove(...EMPH_CLS);
    void n.offsetWidth;
    if (x.kind === 'pulse') { n.classList.add('ps-anim-pulse'); n.style.animationIterationCount = inf ? 'infinite' : String(2 * (x.repeat || 1)); } else if (x.kind === 'spin') { n.classList.add('ps-anim-spin'); n.style.animationIterationCount = rep; } else if (x.kind === 'path') {
      const k = { up: [0, -0.25], down: [0, 0.25], left: [-0.25, 0], right: [0.25, 0], arcUp: [0.25, 0, -0.15], arcDown: [0.25, 0, 0.15] }[x.dir] || [0, 0.25];
      n.style.setProperty('--ps-mx', (k[0] * slideW).toFixed(1) + 'px');
      n.style.setProperty('--ps-my', (k[1] * slideH).toFixed(1) + 'px');
      // 38B: 호 경로는 가운데에서 bend 만큼(3차 곡선 꼭짓점 약 0.75배) 위나 아래로 솟는다
      n.style.setProperty('--ps-mb', ((k[2] || 0) * 0.75 * slideH).toFixed(1) + 'px');
      n.classList.add(k[2] != null ? 'ps-anim-arc' : 'ps-anim-path');
      n.style.animationIterationCount = rep;
    }
    n.style.animationDuration = dur;
    if (x.repeat === 'untilClick') loops.push(() => { n.classList.remove(...EMPH_CLS); n.style.animationIterationCount = ''; });
  }
  const ANIM_CLS = ['ps-anim-appear', 'ps-anim-fade', 'ps-anim-fly', 'ps-anim-fly-top', 'ps-anim-fly-left', 'ps-anim-fly-right', 'ps-anim-fadeOut'];
  function play(x) {
    const n = x.n;
    if (x.cls === 'emph' || x.cls === 'path') { if (x.kind) playEmph(x); return; }
    n.classList.remove(...ANIM_CLS);
    n.style.animationDuration = '';
    void n.offsetWidth; // 같은 움직임을 다시 시작하게
    const dur = x.dur ? x.dur + 'ms' : '';
    if (x.cls === 'entr') {
      n.classList.remove('ps-anim-hide');
      const c = x.kind === 'fade' ? 'ps-anim-fade' : x.kind === 'fly' ? (x.dir && x.dir !== 'bottom' ? 'ps-anim-fly-' + x.dir : 'ps-anim-fly') : 'ps-anim-appear';
      n.classList.add(c);
      if (dur) n.style.animationDuration = dur;
    } else if (x.cls === 'exit') {
      if (x.kind === 'fadeOut') {
        n.classList.add('ps-anim-fadeOut');
        if (dur) n.style.animationDuration = dur;
        timers.push(setTimeout(() => { n.classList.remove('ps-anim-fadeOut'); n.classList.add('ps-anim-hide'); }, x.dur || 500));
      } else n.classList.add('ps-anim-hide');
    }
  }
  function runStep(list) {
    for (const x of list) {
      if (x.at > 0) timers.push(setTimeout(() => { if (!closed) play(x); }, x.at));
      else play(x);
    }
  }
  function revealStep() { runStep(steps.shift()); }
  const next = () => { stopLoops(); if (pos >= order.length) { close(); return; } if (steps.length) { revealStep(); return; } pos++; draw(); };
  const prev = () => { if (pos > 0) { pos = Math.min(pos, order.length) - 1; draw(); } };
  function close() {
    if (closed) return;
    closed = true;
    clearTimers();
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', draw);
    document.removeEventListener('fullscreenchange', onFs);
    clearTimeout(infoTimer);
    if (document.fullscreenElement === overlay) { try { document.exitFullscreen(); } catch { /* 무시 */ } }
    overlay.remove();
    try { if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true }); } catch { /* 무시 */ }
    if (onExit) onExit();
  }
  function onFs() { if (!closed && !document.fullscreenElement && overlay.dataset.fs === '1') close(); }
  function onKey(e) {
    if (closed) return;
    const k = e.key;
    e.stopPropagation();
    if (pos >= order.length) { e.preventDefault(); close(); return; }
    if (k === 'Escape') { e.preventDefault(); close(); return; }
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N'].includes(k)) { e.preventDefault(); next(); } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(k)) { e.preventDefault(); prev(); } else if (k === 'Home') { e.preventDefault(); pos = 0; draw(); } else if (k === 'End') { e.preventDefault(); pos = order.length - 1; draw(); } else if (k === 'b' || k === 'B' || k === '.') { e.preventDefault(); cover.hidden = !(cover.hidden === false && cover.dataset.c === 'b') ? false : true; cover.dataset.c = 'b'; cover.style.background = '#000'; } else if (k === 'w' || k === 'W' || k === ',') { e.preventDefault(); cover.hidden = !(cover.hidden === false && cover.dataset.c === 'w') ? false : true; cover.dataset.c = 'w'; cover.style.background = '#fff'; }
  }
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', draw);
  document.addEventListener('fullscreenchange', onFs);
  overlay.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.ps-show-close')) return; next(); });
  overlay.addEventListener('contextmenu', (e) => { e.preventDefault(); prev(); });
  let tx = null;
  overlay.addEventListener('touchstart', (e) => { tx = e.touches[0].clientX; }, { passive: true });
  overlay.addEventListener('touchend', (e) => {
    if (tx == null) return;
    const dx = e.changedTouches[0].clientX - tx;
    tx = null;
    if (Math.abs(dx) > 50) { e.preventDefault(); if (dx < 0) next(); else prev(); }
  });
  const closeBtn = h('button', 'ps-show-close', '✕');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', t('쇼 끝내기'));
  closeBtn.addEventListener('click', (e) => { e.stopPropagation(); close(); });
  overlay.appendChild(closeBtn);
  try {
    if (overlay.requestFullscreen) overlay.requestFullscreen().then(() => { overlay.dataset.fs = '1'; draw(); }).catch(() => {});
  } catch { /* 전체 화면을 못 쓰면 창 가득 보인다 */ }
  overlay.focus();
  draw();
  return { close, next, prev, get position() { return pos; } };
}
