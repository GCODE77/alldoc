// drawio 뷰어 (12단계): 페이지 선택, 확대·축소·화면에 맞추기, 셀을 눌러 선택 -> 글 고치기(value 만 바뀜).
// 마인드맵 뷰어와 같은 계약: 보이는 탭에서만 그리고(onShow), 숨기면 SVG 를 비운다(onHide, 편집 상태는 모델에 남음).
import { t } from '../common/i18n.js';
import { openDrawio, DRAWIO_MIME } from './drawiomodel.js';
import { layoutPage, buildDrawioSvg } from './drawiosvg.js';
import { formatSize } from '../common/fileio.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
const ZMIN = 0.1;
const ZMAX = 4;

export async function mountDrawio(container, { name, bytes, setSaveEnabled, startedAt }) {
  const model = openDrawio(bytes, name);
  let pageIdx = 0;
  let zoom = 1;
  let sel = null; // 선택한 셀
  let layout = null;
  let svg = null;
  let needsDraw = true;
  let savedScroll = null;
  let fitPending = true;
  let disposed = false;
  const cur = () => model.pages[pageIdx];

  const root = el('div', { class: 'mm-root', id: 'dx-root' });
  const comp = model.pages.some((p) => p.compressed);
  root.appendChild(el('div', { class: 'fileinfo', id: 'dx-info' }, name + ' | drawio | ' + t('도형·선 {n}개', { n: model.count() }) + ' | ' + t('페이지 {n}개', { n: model.pages.length }) + (comp ? ' | ' + t('압축 저장') : '') + ' | ' + formatSize(bytes.length)));
  root.appendChild(el('div', { class: 'notice', id: 'dx-note' }, t('도형 모양은 사각형, 둥근 사각형, 타원, 마름모, 글, 선만 그리고 그 밖의 모양은 회색 상자로 보여 줍니다. 도형이나 선을 누르고 글을 고칠 수 있으며, 저장해도 다른 도형은 그대로입니다.')));

  const bar = el('div', { class: 'mm-bar', id: 'dx-bar' });
  let pageSel = null;
  if (model.pages.length > 1) {
    pageSel = el('select', { id: 'dx-page', 'aria-label': t('페이지 선택') });
    model.pages.forEach((p, i) => {
      const o = el('option', { value: String(i) });
      o.textContent = (i + 1) + '. ' + (p.name || t('페이지')) + ' (' + p.count + ')';
      pageSel.appendChild(o);
    });
    bar.appendChild(pageSel);
  }
  const bOut = el('button', { type: 'button', id: 'dx-zoom-out', 'aria-label': t('축소') }, '−');
  const bIn = el('button', { type: 'button', id: 'dx-zoom-in', 'aria-label': t('확대') }, '+');
  const bFit = el('button', { type: 'button', id: 'dx-fit' }, t('화면에 맞추기'));
  const zl = el('span', { class: 'mm-zl', id: 'dx-zl', role: 'status' }, '100%');
  bar.append(bOut, zl, bIn, bFit);
  const scroll = el('div', { class: 'mm-scroll', id: 'dx-scroll', tabindex: '0', 'aria-label': t('drawio 화면(스크롤로 이동)') });

  const edit = el('div', { class: 'mm-edit', id: 'dx-edit' });
  const selLabel = el('div', { class: 'mm-sel', id: 'dx-sel' }, t('고칠 도형이나 선을 눌러 주세요'));
  const input = el('textarea', { class: 'mm-input', id: 'dx-input', rows: '2', 'aria-label': t('도형 글'), spellcheck: 'false', placeholder: t('도형을 누르면 글이 여기 나옵니다') });
  const row = el('div', { class: 'mm-edit-btns' });
  const bOk = el('button', { type: 'button', id: 'dx-ok', class: 'accent' }, t('글 고치기'));
  row.append(bOk);
  edit.append(selLabel, input, row);
  const status = el('div', { class: 'xl-status', id: 'dx-status', role: 'status' });
  root.append(bar, scroll, edit, status);
  container.appendChild(root);

  const say = (m, err) => {
    status.textContent = m;
    status.classList.toggle('err', !!err);
  };
  function updateButtons() {
    const ok = !!sel && model.canEditText(sel);
    bOk.disabled = !ok;
    input.disabled = !ok;
    selLabel.textContent = !sel ? t('고칠 도형이나 선을 눌러 주세요') : t('선택: {text}', { text: sel.text.replace(/\s+/g, ' ').slice(0, 40) || (sel.edge ? t('(빈 선)') : t('(빈 도형)')) }) + (sel.ro ? t(' (서식 있는 글이라 글자는 고칠 수 없음)') : '');
  }

  function draw({ fit = false, keep = null } = {}) {
    if (disposed) return;
    if (!scroll.clientWidth) {
      needsDraw = true;
      return;
    }
    needsDraw = false;
    layout = layoutPage(cur());
    if (fit || fitPending) {
      fitPending = false;
      const zx = (scroll.clientWidth - 4) / layout.width;
      const zy = (scroll.clientHeight - 4) / layout.height;
      zoom = Math.max(ZMIN, Math.min(1.5, zx, zy));
    }
    const selIdx = sel ? layout.items.findIndex((it) => it.cell === sel) : -1;
    const sx = scroll.scrollLeft;
    const sy = scroll.scrollTop;
    const cx = (sx + scroll.clientWidth / 2) / Math.max(1, svg ? svg.getAttribute('width') : 1);
    const cy = (sy + scroll.clientHeight / 2) / Math.max(1, svg ? svg.getAttribute('height') : 1);
    const prev = svg;
    svg = buildDrawioSvg(layout, { selectedIdx: selIdx, zoom });
    if (prev && prev.parentNode === scroll) scroll.replaceChild(svg, prev);
    else scroll.replaceChildren(svg);
    if (keep === 'center') {
      scroll.scrollLeft = cx * layout.width * zoom - scroll.clientWidth / 2;
      scroll.scrollTop = cy * layout.height * zoom - scroll.clientHeight / 2;
    } else if (keep === 'same') {
      scroll.scrollLeft = sx;
      scroll.scrollTop = sy;
    } else if (fit) {
      scroll.scrollLeft = 0;
      scroll.scrollTop = 0;
    }
    zl.textContent = Math.round(zoom * 100) + '%';
  }
  function select(c) {
    sel = c;
    input.value = c ? c.text : '';
    draw({ keep: 'same' });
    updateButtons();
  }

  const setZoom = (z) => {
    zoom = Math.max(ZMIN, Math.min(ZMAX, z));
    draw({ keep: 'center' });
  };
  bIn.addEventListener('click', () => setZoom(zoom * 1.25));
  bOut.addEventListener('click', () => setZoom(zoom / 1.25));
  bFit.addEventListener('click', () => draw({ fit: true }));
  if (pageSel) {
    pageSel.addEventListener('change', () => {
      pageIdx = Number(pageSel.value) || 0;
      sel = null;
      input.value = '';
      draw({ fit: true });
      updateButtons();
    });
  }
  function onSvgClick(e) {
    const t = e.target.closest && e.target.closest('[data-kind="cell"]');
    if (!t || !layout) return;
    const it = layout.items[Number(t.getAttribute('data-id'))];
    if (it) select(it.cell);
  }
  scroll.addEventListener('click', onSvgClick);
  scroll.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const t = e.target.closest && e.target.closest('[data-kind="cell"]');
      if (t) {
        e.preventDefault();
        onSvgClick(e);
      }
    }
  });

  function commit() {
    if (!sel) return say(t('고칠 도형을 먼저 눌러 주세요.'), true);
    try {
      if (!model.setText(cur(), sel, input.value)) return say(t('바뀐 내용이 없습니다.'));
    } catch (e) {
      return say((e && e.userMessage) || t('이 도형을 고치지 못했습니다.'), true);
    }
    setSaveEnabled(true);
    draw({ keep: 'same' });
    updateButtons();
    say(t('글을 바꿨습니다.'));
    input.blur();
  }
  bOk.addEventListener('click', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') input.blur();
  });

  updateButtons();
  draw({ fit: true });
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  return {
    canSave: false,
    dynamicSave: true,
    async getSave() {
      return { bytes: model.save(), mime: DRAWIO_MIME };
    },
    getState() {
      return { format: 'drawio', count: model.count(), pages: model.pages.length, page: pageIdx, zoom, drawn: !!svg && !needsDraw, openMs, dirty: model.dirty, selected: sel ? sel.text : null };
    },
    onShow() {
      if (needsDraw || !svg) {
        draw({ keep: savedScroll ? 'same' : null });
        if (savedScroll) {
          scroll.scrollLeft = savedScroll.x;
          scroll.scrollTop = savedScroll.y;
          savedScroll = null;
        }
      }
    },
    onHide() {
      savedScroll = { x: scroll.scrollLeft, y: scroll.scrollTop };
      scroll.replaceChildren();
      svg = null;
      needsDraw = true;
    },
    dispose() {
      disposed = true;
    },
  };
}
