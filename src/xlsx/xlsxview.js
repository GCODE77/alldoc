// xlsx 뷰어와 편집기 (2단계). 시트 탭, 가상 스크롤 표, 수식 입력줄, 손가락으로 셀 선택과 편집.
// 읽기와 저장은 ExcelJS(model.js), 수식 계산은 fast-formula-parser + 자체 의존 그래프(calc.js).
import { t } from '../common/i18n.js';
import { loadModel, saveModel, displayText, editText, normalizeInput, refOf, colName, isDateFmt, MAX_ROW, MAX_COL } from './model.js';
import { sanitizeView } from '../common/autosave.js';
import { CalcEngine, keyOf, UNCALC, CIRC } from './calc.js';
import { formatSize } from '../common/fileio.js';
import { createHistory } from '../ribbon/ribboncore.js';

const ZOOM_MIN = 50;
const ZOOM_MAX = 200;

const ROW_H = 44; // 손가락 대상 최소 높이
const HEAD_H = 28;
const HEAD_W = 44;
const DEF_COL_W = 88;
const MIN_COL_W = 64;
const MAX_COL_W = 240;
const EXTRA_ROWS = 10;
const EXTRA_COLS = 2;
const MIN_ROWS = 20;
const MIN_COLS = 8;

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

export async function mountXlsx(container, { name, bytes, setSaveEnabled, startedAt, ribbonChanged }) {
  const changed_ = () => { if (ribbonChanged) ribbonChanged(); };
  const model = await loadModel(bytes);
  const wb = model.wb;
  const engine = new CalcEngine(wb);
  engine.recalcAll(); // 캐시 값이 없는 수식만 계산
  const dirty = new Set();

  // 화면 뼈대
  const root = el('div', { class: 'xl-root', id: 'xl-root' });
  const info = el('div', { class: 'fileinfo', id: 'xl-info' });
  info.textContent = name + ' | ' + t('시트 {n}개 | {size}', { n: wb.sheets.length, size: formatSize(bytes.length) });
  const notice = el('div', { class: 'notice', id: 'xl-notice' });
  notice.textContent = t('차트, 그림은 저장 시 보존되지 않을 수 있습니다. 병합 셀은 보기만 지원합니다.');
  // 아래쪽: 시트 탭 + 추가(+) 와 오른쪽 확대 슬라이더
  const bottom = el('div', { class: 'xl-bottom' });
  const tabs = el('div', { class: 'xl-tabs', id: 'xl-tabs', role: 'tablist', 'aria-label': t('시트') });
  const addSheetBtn = el('button', { type: 'button', id: 'xl-add-sheet', class: 'xl-addsheet', 'aria-label': t('시트 추가'), title: t('시트 추가') }, '+');
  const zoomBox = el('div', { class: 'xl-zoom' });
  const zOut = el('button', { type: 'button', id: 'xl-zout', 'aria-label': t('축소'), class: 'xl-zbtn' }, '−');
  const zSlider = el('input', { type: 'range', id: 'xl-zoom', class: 'xl-zslider', min: String(ZOOM_MIN), max: String(ZOOM_MAX), step: '10', value: '100', 'aria-label': t('확대/축소 비율') });
  const zIn = el('button', { type: 'button', id: 'xl-zin', 'aria-label': t('확대'), class: 'xl-zbtn' }, '+');
  const zLabel = el('span', { class: 'xl-zlabel', id: 'xl-zlabel' }, '100%');
  zoomBox.append(zOut, zSlider, zIn, zLabel);
  const fbar = el('div', { class: 'xl-fbar' });
  // 이름 상자: 셀 주소를 보여 주고, 주소(C5 등)를 쳐서 Enter 를 누르면 그 셀로 간다
  const addr = el('input', { class: 'xl-addr', id: 'xl-addr', type: 'text', 'aria-label': t('이름 상자(셀 주소)'), autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', value: 'A1' });
  const fx = el('span', { class: 'xl-fx', 'aria-hidden': 'true' }, 'fx');
  const input = el('input', { class: 'xl-input', id: 'xl-input', type: 'text', 'aria-label': t('셀 내용'), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done' });
  const btnOk = el('button', { type: 'button', id: 'xl-ok', class: 'accent' }, t('확인'));
  const btnCancel = el('button', { type: 'button', id: 'xl-cancel' }, t('취소'));
  fbar.append(addr, fx, input, btnOk, btnCancel);
  const status = el('div', { class: 'xl-status', id: 'xl-status', role: 'status' });
  const grid = el('div', { class: 'xl-grid', id: 'xl-grid', tabindex: '0', 'aria-label': t('표') });
  const colHead = el('div', { class: 'xl-colhead', id: 'xl-colhead' });
  const corner = el('div', { class: 'xl-corner' });
  colHead.appendChild(corner);
  const body = el('div', { class: 'xl-body', id: 'xl-body' });
  const rowHead = el('div', { class: 'xl-rowhead' });
  const layer = el('div', { class: 'xl-layer', id: 'xl-layer' });
  body.append(rowHead, layer);
  grid.append(colHead, body);
  bottom.append(tabs, addSheetBtn, zoomBox);
  root.append(info, notice, fbar, status, grid, bottom);
  container.appendChild(root);

  // 상태
  let si = 0;
  let sel = { r: 1, c: 1 };
  let editing = false;
  let colX = []; // 현재 시트 열 시작 위치(1부터)
  let rows = 0;
  let cols = 0;
  let totalW = 0;
  let raf = 0;
  let zf = 1; // 확대 비율(0.5~2)
  let rowH = ROW_H;
  const hist = createHistory();

  const sheet = () => wb.sheets[si];

  function setStatus(msg, isErr) {
    status.textContent = msg || '';
    status.classList.toggle('err', !!isErr);
  }

  function layoutSheet() {
    const sh = sheet();
    rows = Math.min(MAX_ROW, Math.max(MIN_ROWS, sh.maxRow + EXTRA_ROWS));
    cols = Math.min(MAX_COL, Math.max(MIN_COLS, sh.maxCol + EXTRA_COLS));
    colX = new Array(cols + 2);
    let x = 0;
    for (let c = 1; c <= cols; c++) {
      colX[c] = x;
      const w = sh.colWidths[c] ? Math.round(sh.colWidths[c] * 7 + 5) : DEF_COL_W;
      x += Math.round(Math.min(MAX_COL_W, Math.max(MIN_COL_W, w)) * zf);
    }
    colX[cols + 1] = x;
    totalW = x;
    const h = rows * rowH;
    body.style.height = h + 'px';
    body.style.width = HEAD_W + totalW + 'px';
    colHead.style.width = HEAD_W + totalW + 'px';
    rowHead.style.height = h + 'px';
    layer.style.width = totalW + 'px';
    layer.style.height = h + 'px';
  }
  const colW = (c) => colX[c + 1] - colX[c];
  function colAt(x) {
    let lo = 1, hi = cols;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (colX[mid] <= x) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
  function mergeAt(r, c) {
    for (const m of sheet().merges) if (r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) return m;
    return null;
  }

  function cellDiv(r, c, w, h, left, top, m, merged) {
    const d = el('div', { class: 'xl-cell', role: 'gridcell' });
    d.dataset.r = String(r);
    d.dataset.c = String(c);
    d.style.cssText = `left:${left}px;top:${top}px;width:${w}px;height:${h}px;line-height:${rowH - 2}px;font-size:${Math.round(15 * zf * 10) / 10}px`;
    if (m) {
      d.textContent = displayText(m);
      const s = m.s;
      if (s) {
        if (s.b) d.style.fontWeight = '700';
        if (s.color) d.style.color = s.color;
        if (s.bg) d.style.background = s.bg;
        if (s.align) d.style.textAlign = s.align === 'centerContinuous' ? 'center' : s.align;
      }
      if (!(s && s.align) && typeof m.v === 'number') d.style.textAlign = 'right';
      if (m.v === CIRC || (typeof m.v === 'string' && /^#(DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!|ERROR!)$/.test(m.v))) d.classList.add('xl-err');
      if (m.v === UNCALC) d.classList.add('xl-uncalc');
      if (m.unsupported) d.classList.add('xl-nocalc');
      if (m.f !== undefined) d.classList.add('xl-formula');
    }
    if (merged) d.classList.add('xl-merged');
    if (r === sel.r && c === sel.c) d.classList.add('xl-sel');
    return d;
  }

  function render() {
    raf = 0;
    const sh = sheet();
    const vw = grid.clientWidth;
    const vh = grid.clientHeight;
    const sx = Math.max(0, grid.scrollLeft - HEAD_W);
    const sy = Math.max(0, grid.scrollTop - HEAD_H);
    const r0 = Math.max(1, Math.floor(sy / rowH) - 1);
    const r1 = Math.min(rows, Math.ceil((sy + vh) / rowH) + 1);
    const c0 = Math.max(1, colAt(sx) - 1);
    const c1 = Math.min(cols, colAt(sx + vw) + 1);
    // 열 머리와 행 머리
    const hf = document.createDocumentFragment();
    for (let c = c0; c <= c1; c++) {
      const h = el('div', { class: 'xl-ch' + (c === sel.c ? ' on' : '') }, colName(c));
      h.style.cssText = `left:${HEAD_W + colX[c]}px;width:${colW(c)}px`;
      hf.appendChild(h);
    }
    colHead.replaceChildren(corner, hf);
    const rf = document.createDocumentFragment();
    for (let r = r0; r <= r1; r++) {
      const h = el('div', { class: 'xl-rh' + (r === sel.r ? ' on' : '') }, String(r));
      h.style.cssText = `top:${(r - 1) * rowH}px;height:${rowH}px;line-height:${rowH}px`;
      rf.appendChild(h);
    }
    rowHead.replaceChildren(rf);
    // 셀
    const f = document.createDocumentFragment();
    const drawn = new Set();
    for (const mg of sh.merges) {
      if (mg.r2 < r0 || mg.r1 > r1 || mg.c2 < c0 || mg.c1 > c1) continue;
      const m = sh.cells.get(keyOf(mg.r1, mg.c1));
      const w = colX[mg.c2 + 1] - colX[mg.c1];
      f.appendChild(cellDiv(mg.r1, mg.c1, w, (mg.r2 - mg.r1 + 1) * rowH, colX[mg.c1], (mg.r1 - 1) * rowH, m, true));
      for (let r = mg.r1; r <= mg.r2; r++) for (let c = mg.c1; c <= mg.c2; c++) drawn.add(r * 16385 + c);
    }
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (drawn.has(r * 16385 + c)) continue;
        f.appendChild(cellDiv(r, c, colW(c), rowH, colX[c], (r - 1) * rowH, sh.cells.get(keyOf(r, c)), false));
      }
    }
    layer.replaceChildren(f);
  }
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(render);
  };
  grid.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);

  // 선택, 편집
  function describe(r, c) {
    const m = sheet().cells.get(keyOf(r, c));
    const mg = mergeAt(r, c);
    if (mg) return t('병합 셀은 보기만 지원합니다.');
    if (m && m.v === CIRC) return t('순환 참조가 있어 계산하지 않았습니다. 수식을 고치면 다시 계산합니다.');
    if (m && m.unsupported) {
      return m.v === UNCALC
        ? t('계산 불가: 지원하지 않는 함수({fns})입니다. 수식은 저장되고 엑셀에서 열 때 계산됩니다.', { fns: m.unsupported.join(', ') })
        : t('지원하지 않는 함수({fns})가 있어 이 셀은 다시 계산하지 않고 저장된 값을 유지합니다.', { fns: m.unsupported.join(', ') });
    }
    return '';
  }
  function select(r, c, { focus = false } = {}) {
    const mg = mergeAt(r, c);
    if (mg) {
      r = mg.r1;
      c = mg.c1;
    }
    sel = { r, c };
    editing = false;
    const m = sheet().cells.get(keyOf(r, c));
    addr.value = refOf(r, c);
    input.value = editText(m);
    input.disabled = !!mg;
    btnOk.disabled = !!mg;
    btnCancel.disabled = !!mg;
    setStatus(describe(r, c));
    if (focus && !mg) {
      input.focus();
      try { input.select(); } catch { /* 일부 환경 */ }
    }
    render();
  }
  grid.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('.xl-cell');
    if (!t) return;
    const r = Number(t.dataset.r), c = Number(t.dataset.c);
    const again = r === sel.r && c === sel.c;
    select(r, c, { focus: again }); // 선택된 셀을 한 번 더 누르면 입력창에서 편집 시작
  });
  input.addEventListener('input', () => {
    editing = true;
  });

  function commit() {
    if (input.disabled) return;
    const sh = sheet();
    const old = sh.cells.get(keyOf(sel.r, sel.c));
    if (!editing && input.value === editText(old)) {
      setStatus(t('바뀐 내용이 없습니다.'));
      return;
    }
    const text = normalizeInput(input.value, old);
    const before = editText(old);
    const at = { si, r: sel.r, c: sel.c };
    const changed = engine.setCell(si, sel.r, sel.c, text);
    for (const ch of changed) dirty.add(ch.si + ':' + ch.key);
    setSaveEnabled(true);
    hist.push({ undo: () => applyText(at, before), redo: () => applyText(at, text) });
    changed_();
    editing = false;
    const m = sheet().cells.get(keyOf(sel.r, sel.c));
    input.value = editText(m);
    let msg = t('{ref} 수정됨. 다시 계산한 셀 {n}개.', { ref: refOf(sel.r, sel.c), n: Math.max(0, changed.length - 1) });
    if (m && m.v === CIRC) msg = t('순환 참조: {ref} 와 이어진 셀은 계산하지 않습니다.', { ref: refOf(sel.r, sel.c) });
    else if (m && m.unsupported) msg = describe(sel.r, sel.c);
    else if (m && m.v === '#ERROR!') msg = t('수식을 해석하지 못했습니다. 괄호나 쉼표를 확인해 주세요.');
    setStatus(msg, m && (m.v === CIRC || m.v === '#ERROR!'));
    input.blur();
    render();
  }
  btnOk.addEventListener('click', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      cancel();
    }
  });
  function cancel() {
    input.value = editText(sheet().cells.get(keyOf(sel.r, sel.c)));
    editing = false;
    input.blur();
    setStatus(t('편집을 취소했습니다.'));
  }
  btnCancel.addEventListener('click', cancel);

  // 실행취소/다시실행: 셀 한 칸 수정 단위. 기록 안의 주소는 그 시트(si)와 칸을 가리킨다.
  function applyText(at, text) {
    const old = wb.sheets[at.si].cells.get(keyOf(at.r, at.c));
    const ch = engine.setCell(at.si, at.r, at.c, normalizeInput(text, old));
    for (const x of ch) dirty.add(x.si + ':' + x.key);
    setSaveEnabled(true);
    if (at.si !== si) switchSheet(at.si);
    select(at.r, at.c);
    changed_();
  }
  function undo() {
    if (!hist.undo()) setStatus(t('되돌릴 내용이 없습니다.'));
    else setStatus(t('실행취소했습니다.'));
    changed_();
  }
  function redo() {
    if (!hist.redo()) setStatus(t('다시 실행할 내용이 없습니다.'));
    else setStatus(t('다시 실행했습니다.'));
    changed_();
  }

  // 이름 상자: 주소를 쳐서 Enter -> 그 셀 선택. 표에 보이는 범위 밖이면 알려 준다.
  function gotoRef(text) {
    const mm = /^\s*([A-Za-z]{1,3})\s*(\d{1,7})\s*$/.exec(text);
    if (!mm) { setStatus(t('셀 주소를 A1 처럼 적어 주세요.'), true); addr.value = refOf(sel.r, sel.c); return; }
    const c = [...mm[1].toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
    const r = Number(mm[2]);
    if (r < 1 || c < 1 || r > rows || c > cols) { setStatus(t('표시 범위 밖입니다(데이터 근처 {ref} 까지).', { ref: refOf(rows, cols) }), true); addr.value = refOf(sel.r, sel.c); return; }
    select(r, c);
    grid.scrollLeft = Math.max(0, HEAD_W + colX[c] - grid.clientWidth / 2 + colW(c) / 2);
    grid.scrollTop = Math.max(0, HEAD_H + (r - 1) * rowH - grid.clientHeight / 2);
    grid.focus();
  }
  addr.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); gotoRef(addr.value); } else if (e.key === 'Escape') { addr.value = refOf(sel.r, sel.c); addr.blur(); }
  });
  addr.addEventListener('focus', () => { try { addr.select(); } catch { /* 일부 환경 */ } });

  // 확대/축소: 열 너비, 행 높이, 글자 크기를 비율만큼 바꾼다(저장되는 파일에는 영향이 없다)
  function setZoomPct(p) {
    const v = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(p / 10) * 10));
    zf = v / 100;
    rowH = Math.max(24, Math.round(ROW_H * zf));
    zSlider.value = String(v);
    zLabel.textContent = v + '%';
    const cx = grid.scrollLeft;
    const cy = grid.scrollTop;
    layoutSheet();
    grid.scrollLeft = cx;
    grid.scrollTop = cy;
    render();
    changed_();
  }
  zSlider.addEventListener('input', () => setZoomPct(Number(zSlider.value)));
  zIn.addEventListener('click', () => setZoomPct(zf * 100 + 10));
  zOut.addEventListener('click', () => setZoomPct(zf * 100 - 10));

  // 시트 추가: ExcelJS 통합문서에 빈 시트를 더하고 화면 모델에도 넣는다(저장하면 파일에 들어간다)
  function addSheet() {
    let n = wb.sheets.length + 1;
    let nm = t('시트{n}', { n });
    while (wb.sheets.some((x) => x.name === nm)) nm = t('시트{n}', { n: ++n });
    const ws = model.ex.addWorksheet(nm);
    wb.sheets.push({ name: nm, cells: new Map(), maxRow: 0, maxCol: 0, merges: [], colWidths: [], ex: ws });
    engine.sheetIndex.set(nm, wb.sheets.length - 1);
    setSaveEnabled(true);
    switchSheet(wb.sheets.length - 1);
    setStatus(t('시트 "{name}" 를 추가했습니다.', { name: nm }));
    changed_();
  }
  addSheetBtn.addEventListener('click', addSheet);

  // 시트 탭
  function buildTabs() {
    tabs.replaceChildren();
    wb.sheets.forEach((sh, i) => {
      const b = el('button', { type: 'button', class: 'xl-tab', role: 'tab', 'aria-selected': String(i === si), 'data-i': String(i) });
      b.textContent = sh.name;
      b.addEventListener('click', () => switchSheet(i));
      tabs.appendChild(b);
    });
  }
  function switchSheet(i) {
    si = i;
    buildTabs();
    layoutSheet();
    grid.scrollTop = 0;
    grid.scrollLeft = 0;
    select(1, 1);
  }
  buildTabs();
  layoutSheet();
  select(1, 1);

  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  return {
    canSave: false,
    dynamicSave: true,
    undo,
    redo,
    canUndo: () => hist.canUndo(),
    canRedo: () => hist.canRedo(),
    // 21단계 리본: 이 뷰어에 실제로 있는 명령만(셀 입력 확정/취소, 시트 추가, 확대/축소)
    ribbon: () => [
      { tab: t('홈'), group: t('셀'), items: [
        { label: t('확인'), icon: '✅', run: () => commit(), title: t('입력창의 내용을 선택한 셀에 넣습니다') },
        { label: t('취소'), icon: '✖', run: () => cancel() },
      ] },
      { tab: t('홈'), group: t('시트'), items: [{ label: t('시트 추가'), icon: '➕', run: () => addSheet() }] },
      { tab: t('보기'), group: t('확대/축소'), items: [
        { label: t('확대'), icon: '🔍', run: () => setZoomPct(zf * 100 + 10), disabled: () => zf >= ZOOM_MAX / 100 },
        { label: t('축소'), icon: '🔎', run: () => setZoomPct(zf * 100 - 10), disabled: () => zf <= ZOOM_MIN / 100 },
        { label: t('100%'), icon: '⊙', run: () => setZoomPct(100) },
      ] },
    ],
    async getSave() {
      const out = await saveModel(model, dirty);
      return { bytes: out, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    },
    // 23단계 내보내기: 지금 시트의 사용 범위를 글 2차원 배열로. 숫자는 원래 값(서식 없이), 날짜 서식 칸은 보이는 날짜, 수식은 계산된 값.
    getSheetRows() {
      const sh = sheet();
      if (sh.maxRow * sh.maxCol > 4_000_000) throw new Error(t('시트가 너무 커서 내보내지 못했습니다.'));
      const rowsOut = [];
      for (let r = 1; r <= sh.maxRow; r++) {
        const row = [];
        for (let c = 1; c <= sh.maxCol; c++) {
          const m = sh.cells.get(keyOf(r, c));
          const v = m ? m.v : undefined;
          if (v === undefined || v === null || v === UNCALC || v === CIRC) row.push('');
          else if (typeof v === 'number') row.push(m.s && isDateFmt(m.s.fmt) ? displayText(m) : String(Number(v.toPrecision(15))));
          else if (typeof v === 'boolean') row.push(v ? 'TRUE' : 'FALSE');
          else row.push(String(v));
        }
        rowsOut.push(row);
      }
      return { name: sh.name, rows: rowsOut };
    },
    // 24단계: 마지막으로 보던 시트와 셀을 기억하고(보관함 사본에 적어 둠) 다시 열 때 그 자리로 돌아간다
    getViewState() {
      return { sheet: si, r: sel.r, c: sel.c };
    },
    setViewState(vs) {
      const v = sanitizeView(vs);
      if (!v) return;
      const s = Math.min(v.sheet, wb.sheets.length - 1);
      if (s !== si) switchSheet(s);
      const r = Math.min(v.r, rows);
      const c = Math.min(v.c, cols);
      select(r, c);
      grid.scrollLeft = Math.max(0, HEAD_W + colX[c] - 120);
      grid.scrollTop = Math.max(0, HEAD_H + (r - 1) * rowH - 120);
    },
    // 시험과 점검용 읽기 전용 정보
    info() {
      return { sheets: wb.sheets.map((s) => s.name), sheet: si, sel: refOf(sel.r, sel.c), dirty: dirty.size, openMs, rows, cols };
    },
    getCellText(sheetName, ref) {
      const s = wb.sheets.find((x) => x.name === sheetName);
      const mm = /^([A-Z]+)(\d+)$/.exec(ref);
      const col = [...mm[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
      return s ? displayText(s.cells.get(keyOf(Number(mm[2]), col))) : undefined;
    },
  };
}
