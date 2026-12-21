// 36B: 애니메이션 창(지금 슬라이드의 효과 목록, 순서 바꾸기, 시작 방식, 길이, 방향, 빼기)과 테마 색 하나씩 고르기 대화상자.
// 모든 변경은 편집기 명령(E.*)을 거쳐 실행취소가 된다. 파일 내용(개체 이름)은 textContent 로만 넣는다.
import { t, N_ } from '../common/i18n.js';
import { START_MODES, DURATIONS, FLY_DIRS, PATH_DIRS, REPEATS, REPEAT_LOOPS, kindLabel, CLR_KEYS, THEME_PALETTES } from './themeanim.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function selectOf(label, options, value, onChange) {
  const s = h('select', 'ps-ap-sel');
  s.setAttribute('aria-label', label);
  s.title = label;
  for (const o of options) { const op = h('option', null, o.label); op.value = String(o.value); s.appendChild(op); }
  s.value = String(value);
  s.addEventListener('change', () => onChange(s.value));
  return s;
}
const secLabel = (ms) => (ms / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 }) + t('초');

// E: listEffects(), shapeLabel(spid), selectShape(spid), moveEffect(i, d), setEffectProps(i, props), removeEffect(i), canAnimSlide(), selectedSpid()
export function createAnimPane(E) {
  const box = h('aside', 'ps-animpane');
  box.hidden = true;
  box.setAttribute('aria-label', t('애니메이션 창'));
  const head = h('div', 'ps-ap-head');
  const title = h('strong', null, t('애니메이션 창'));
  const close = h('button', 'ps-ap-close', '✕');
  close.type = 'button';
  close.title = t('애니메이션 창 닫기');
  close.setAttribute('aria-label', close.title);
  close.addEventListener('click', () => E.toggleAnimPane(false));
  head.append(title, close);
  const list = h('ol', 'ps-ap-list');
  const note = h('p', 'ps-ap-note');
  box.append(head, list, note);

  function render() {
    if (box.hidden) return;
    list.replaceChildren();
    note.textContent = '';
    if (!E.canAnimSlide()) { note.textContent = t('이 슬라이드의 애니메이션 구조는 여기서 고칠 수 없습니다.'); return; }
    const fx = E.listEffects();
    if (!fx.length) { note.textContent = t('이 슬라이드에는 효과가 없습니다. 개체를 고른 뒤 애니메이션 탭에서 효과를 넣으세요.'); return; }
    const selId = E.selectedSpid();
    fx.forEach((f, i) => {
      const li = h('li', 'ps-ap-item' + (f.spid === selId ? ' on' : ''));
      const top = h('button', 'ps-ap-name');
      top.type = 'button';
      const tag = f.cls === 'exit' ? t('끝내기') : f.cls === 'entr' ? t('나타내기') : f.cls === 'emph' ? t('강조') : f.cls === 'path' ? t('이동 경로') : t('기타');
      const what = f.kind === 'fly' ? t('날아오기') + ' · ' + t((FLY_DIRS.find((d) => d.key === f.dir) || FLY_DIRS[0]).label)
        : f.kind === 'path' ? t((PATH_DIRS.find((d) => d.key === f.dir) || PATH_DIRS[0]).label) : t(kindLabel(f.kind));
      top.textContent = (i + 1) + '. ' + E.shapeLabel(f.spid) + (f.para != null ? ' · ' + t('문단 {n}', { n: f.para + 1 }) : '') + (f.chars ? ' · ' + t('글자 {a}~{b}', { a: f.chars.st + 1, b: f.chars.end + 1 }) : '') + (f.kind === 'pulse' && f.scale ? ' ' + Math.round(f.scale.x * 100) + '%' : '') + ' · ' + tag + ' ' + what;
      top.title = t('이 효과의 개체를 고릅니다');
      top.addEventListener('click', () => E.selectShape(f.spid));
      const row = h('div', 'ps-ap-row');
      const btn = (txt, label, fn, dis) => { const b = h('button', 'ps-ap-btn', txt); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.disabled = !!dis; b.addEventListener('click', fn); return b; };
      row.append(
        btn('▲', t('위로'), () => E.moveEffect(i, -1), i === 0),
        btn('▼', t('아래로'), () => E.moveEffect(i, 1), i === fx.length - 1),
        selectOf(t('시작'), START_MODES.map((s) => ({ value: s.key, label: t(s.label) })), f.start, (v) => E.setEffectProps(i, { start: v })),
      );
      if (f.dur != null) {
        const opts = DURATIONS.map((d) => ({ value: d, label: secLabel(d) }));
        if (!DURATIONS.includes(f.dur)) opts.unshift({ value: f.dur, label: secLabel(f.dur) });
        row.append(selectOf(t('길이'), opts, f.dur, (v) => E.setEffectProps(i, { dur: Number(v) })));
      }
      if (f.kind === 'fly') row.append(selectOf(t('방향'), FLY_DIRS.map((d) => ({ value: d.key, label: t(d.label) })), f.dir, (v) => E.setEffectProps(i, { dir: v })));
      if (f.kind === 'path') row.append(selectOf(t('방향'), PATH_DIRS.map((d) => ({ value: d.key, label: t(d.label) })), f.dir, (v) => E.setEffectProps(i, { dir: v })));
      if (f.kind === 'clr' || f.kind === 'fontClr') {
        const c = document.createElement('input');
        c.type = 'color';
        c.className = 'ps-ap-color';
        c.value = '#' + String(f.color || 'FF0000').toLowerCase();
        c.title = f.kind === 'fontClr' ? t('바꿀 글꼴 색') : t('바꿀 채우기 색');
        c.setAttribute('aria-label', c.title);
        c.addEventListener('change', () => E.setEffectProps(i, { color: c.value.replace('#', '').toUpperCase() }));
        row.append(c);
      }
      // 37B: 지연(초)과 반복 횟수
      const dl = document.createElement('input');
      dl.type = 'number';
      dl.className = 'ps-ap-delay';
      dl.min = '0';
      dl.max = '60';
      dl.step = '0.25';
      dl.value = String((f.delay || 0) / 1000);
      dl.title = t('지연(초)');
      dl.setAttribute('aria-label', dl.title);
      dl.addEventListener('change', () => {
        const v = Number(dl.value);
        if (!Number.isFinite(v) || v < 0 || v > 60) { dl.value = String((f.delay || 0) / 1000); return; }
        E.setEffectProps(i, { delay: Math.round(v * 1000) });
      });
      const dlLab = h('label', 'ps-ap-lab', t('지연'));
      dlLab.append(dl);
      row.append(dlLab);
      if (f.kind !== 'appear' && f.kind !== 'disappear') {
        const ro = REPEATS.map((n) => ({ value: n, label: t('{n}번', { n }) }));
        if (typeof f.repeat === 'number' && !REPEATS.includes(f.repeat)) ro.unshift({ value: f.repeat, label: t('{n}번', { n: f.repeat }) });
        for (const l of REPEAT_LOOPS) ro.push({ value: l.key, label: t(l.label) });
        row.append(selectOf(t('반복'), ro, f.repeat, (v) => E.setEffectProps(i, { repeat: REPEAT_LOOPS.some((l) => l.key === v) ? v : Number(v) })));
      }
      // 38B: 글 개체의 문단별 효과
      if (f.kind && !f.chars && (f.para != null || (E.canByPara && E.canByPara(f.spid)))) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = f.para != null;
        cb.addEventListener('change', () => E.setByPara(i, cb.checked));
        const lab = h('label', 'ps-ap-chk');
        lab.title = t('글 상자의 문단을 하나씩 차례로 움직입니다');
        lab.append(cb, document.createTextNode(t('문단별')));
        row.append(lab);
      }
      row.append(btn('🗑', t('효과 빼기'), () => E.removeEffect(i)));
      li.append(top, row);
      list.appendChild(li);
    });
  }
  return { el: box, render };
}

const SLOT_LABEL = { dk1: N_('어두운 글자 1'), lt1: N_('밝은 배경 1'), dk2: N_('어두운 글자 2'), lt2: N_('밝은 배경 2'), accent1: N_('강조 1'), accent2: N_('강조 2'), accent3: N_('강조 3'), accent4: N_('강조 4'), accent5: N_('강조 5'), accent6: N_('강조 6'), hlink: N_('하이퍼링크'), folHlink: N_('열어 본 하이퍼링크') };

// 테마 색 12자리를 하나씩 고르는 대화상자. 확인하면 바뀐 자리만 { key: 'RRGGBB' } 로, 취소하면 null.
export function askThemeColors(current) {
  return new Promise((resolve) => {
    document.getElementById('theme-color-dialog')?.remove();
    const ov = h('div', 'overlay');
    ov.id = 'theme-color-dialog';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-label', t('테마 색 하나씩 고르기'));
    const sheet = h('section', 'sheet update-sheet ps-theme-sheet');
    sheet.append(h('h2', null, t('테마 색 하나씩 고르기')), h('p', 'tm', t('바꿀 자리의 색을 누르세요. 확인을 누르면 모든 슬라이드에 적용됩니다.')));
    const grid = h('div', 'ps-theme-grid');
    const inputs = {};
    for (const k of CLR_KEYS) {
      const lab = h('label', 'ps-theme-slot');
      const inp = document.createElement('input');
      inp.type = 'color';
      inp.id = 'theme-slot-' + k;
      const v = /^[0-9A-F]{6}$/i.test(current[k] || '') ? current[k] : '000000';
      inp.value = '#' + v.toLowerCase();
      inputs[k] = inp;
      lab.append(inp, h('span', null, t(SLOT_LABEL[k])));
      grid.appendChild(lab);
    }
    const pre = h('div', 'ps-theme-presets');
    pre.append(h('span', 'tm', t('묶음에서 시작:')));
    for (const p of THEME_PALETTES) {
      const b = h('button', 'ps-ap-btn', t(p.label));
      b.type = 'button';
      b.addEventListener('click', () => CLR_KEYS.forEach((k, i) => { inputs[k].value = '#' + p.colors[i].toLowerCase(); }));
      pre.appendChild(b);
    }
    const row = h('div', 'update-actions');
    const done = (v) => { ov.remove(); resolve(v); };
    const ok = h('button', 'primary', t('확인'));
    ok.type = 'button';
    ok.id = 'theme-color-ok';
    const cancel = h('button', null, t('취소'));
    cancel.type = 'button';
    ok.addEventListener('click', () => {
      const out = {};
      for (const k of CLR_KEYS) { const v = inputs[k].value.replace('#', '').toUpperCase(); if (/^[0-9A-F]{6}$/.test(v) && v !== String(current[k] || '').toUpperCase()) out[k] = v; }
      done(out);
    });
    cancel.addEventListener('click', () => done(null));
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
    row.append(ok, cancel);
    sheet.append(grid, pre, row);
    ov.appendChild(sheet);
    document.body.appendChild(ov);
    ok.focus();
  });
}
