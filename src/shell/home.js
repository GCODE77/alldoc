// 홈 화면: 만들기 카드 격자 + 파일 라이브러리 표. 파일 이름은 모두 textContent 로만 넣는다(innerHTML 사용 금지).
import { t, N_ } from '../common/i18n.js';
import { askChoice, askConfirm, askText, showToast } from '../common/ui.js';
import { formatSize } from '../common/fileio.js';
import { GROUPS, flattenFolders, folderPath, formatDate, keepExtension, typeInfo, validateName } from '../library/libcore.js';
import { visibleItems } from './shellstate.js';
import { folderIcon, openMenu, searchIcon, starIcon, toolsIcon, typeBadge } from './icons.js';
import { isDesktop, isNative } from '../common/native.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// 만들기 카드. ai: AI 도우미가 실제로 지원하는 문서(한글, 워드, 엑셀, PPT, txt, md, html)에만 배지를 단다.
export const CARDS = [
  { id: 'docx', kind: 'office', type: 'docx', title: N_('새 워드'), ext: '.docx', ai: true },
  { id: 'xlsx', kind: 'office', type: 'xlsx', title: N_('새 엑셀'), ext: '.xlsx', ai: true },
  { id: 'pptx', kind: 'tpl', type: 'pptx', title: N_('새 PPT'), ext: '.pptx', ai: true },
  { id: 'md', kind: 'tpl', type: 'md', title: N_('마크다운'), ext: '.md', ai: true },
  { id: 'html', kind: 'tpl', type: 'html', title: N_('HTML'), ext: '.html', ai: true },
  { id: 'mm', kind: 'tpl', type: 'mm', title: N_('마인드맵'), ext: '.mm' },
  { id: 'drawio', kind: 'tpl', type: 'drawio', title: N_('다이어그램'), ext: '.drawio' },
  { id: 'excalidraw', kind: 'tpl', type: 'excalidraw', title: N_('화이트보드'), ext: '.excalidraw' },
  { id: 'hwpx', kind: 'tpl', type: 'hwpx', title: N_('한글'), ext: '.hwpx', ai: true },
  { id: 'txt', kind: 'tpl', type: 'txt', title: N_('텍스트'), ext: '.txt', ai: true },
  { id: 'aiwrite', kind: 'aiwrite', icon: 'ai', title: N_('AI 글쓰기'), sub: N_('보고서·공문·회의록') },
  { id: 'pdftools', kind: 'pdftools', icon: 'tools', title: N_('PDF 도구'), sub: N_('병합·분할·정리') },
  { id: 'open', kind: 'open', title: N_('로컬 파일 열기'), ext: '.docx .xlsx .pptx .pdf .hwp .md .html …' },
];

const VIEW_TITLE = { all: N_('내 문서'), recent: N_('최근 사용'), favorites: N_('즐겨찾기') };

// ctx: { lib, shell, libOk(), openItem(meta), createCard(card), download(meta) }
export function mountHome(host, ctx) {
  const { lib, shell } = ctx;

  // ---- 만들기 카드 ----
  const cap = el('h2', 'home-cap', t('새로 만들기'));
  const grid = el('div', 'create-grid');
  grid.id = 'create-grid';
  for (const c of CARDS) {
    const b = el('button', 'ccard');
    b.type = 'button';
    b.dataset.card = c.id;
    const ic = el('span', 'ccard-ico');
    ic.setAttribute('aria-hidden', 'true');
    if (c.type) ic.appendChild(typeBadge(c.type));
    else if (c.icon === 'ai') ic.textContent = '✨';
    else ic.appendChild(c.icon === 'tools' ? toolsIcon() : folderIcon());
    b.appendChild(ic);
    const tx = el('span', 'ccard-text');
    tx.append(el('strong', null, t(c.title)), el('span', 'ccard-ext', c.sub ? t(c.sub) : c.ext));
    b.appendChild(tx);
    if (c.ai) {
      const ai = el('span', 'ai-badge', 'AI');
      ai.title = t('AI 도우미가 이 문서를 고쳐 줍니다(켜 둔 경우)');
      b.appendChild(ai);
    }
    if (c.kind === 'open') b.title = t('파일 열기');
    b.addEventListener('click', () => ctx.createCard(c));
    grid.appendChild(b);
  }

  // ---- 라이브러리 ----
  const libHead = el('div', 'lib-head');
  const libTitle = el('h2', 'lib-title');
  libTitle.id = 'lib-title';
  const count = el('span', 'lib-count');
  count.id = 'lib-count';
  count.setAttribute('role', 'status');
  const bulk = el('button', 'danger-btn', '');
  bulk.type = 'button';
  bulk.id = 'lib-bulk-delete';
  bulk.hidden = true;
  libHead.append(libTitle, count, bulk);

  const tools = el('div', 'lib-tools');
  const pills = el('div', 'pills');
  pills.setAttribute('role', 'tablist');
  pills.setAttribute('aria-label', t('형식 거르기'));
  const searchWrap = el('label', 'lib-search');
  const si = searchIcon();
  const search = el('input');
  search.type = 'search';
  search.id = 'lib-search';
  search.placeholder = t('이름으로 검색');
  search.setAttribute('aria-label', t('이름으로 검색'));
  search.autocomplete = 'off';
  searchWrap.append(si, search);
  tools.append(pills, searchWrap);

  const note = el('p', 'lib-note');
  note.id = 'lib-note';
  const wrap = el('div', 'lib-wrap');
  // 안내: 한 줄씩(개인정보 원칙을 늘 보이게)
  const tips = el('ul', 'home-tips');
  for (const [emo, txt] of [
    ['🗂️', t('여러 문서를 탭으로 함께 열 수 있습니다(최대 6개).')],
    ['🔒', t('문서는 이 기기 안에서만 처리됩니다. AI 도우미는 켜고 확인할 때만 보냅니다.')],
    ['📶', t('한글 파일은 처음 한 번은 인터넷이 필요합니다(약 11MB).')],
  ]) {
    const li = el('li');
    const i = el('span', null, emo);
    i.setAttribute('aria-hidden', 'true');
    li.append(i, el('span', null, txt));
    tips.appendChild(li);
  }
  if (isNative || isDesktop) tips.appendChild(el('li', 'tm', t('새 버전 확인을 위해 하루 한 번 GitHub에 버전만 조회합니다.')));
  host.replaceChildren(cap, grid, libHead, tools, note, wrap, tips);

  search.addEventListener('input', () => {
    shell.query = search.value;
    shell.selected = new Set();
    renderTable();
  });

  function items() {
    return visibleItems(lib.list(), shell);
  }

  function renderPills() {
    pills.replaceChildren();
    for (const [g, label] of GROUPS) {
      const b = el('button', 'pill' + (shell.group === g ? ' on' : ''), t(label));
      b.type = 'button';
      b.dataset.group = g;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(shell.group === g));
      b.addEventListener('click', () => shell.set({ group: g }));
      pills.appendChild(b);
    }
  }

  async function renameItem(m) {
    const name = await askText(t('이름 바꾸기'), { initial: m.name, validate: (v) => validateName(keepExtension(m.name, String(v).trim())) });
    if (name == null) return;
    try { await lib.rename(m.id, name); } catch (e) { showToast((e && e.userMessage) || t('이름을 바꾸지 못했습니다.'), { kind: 'error' }); }
  }
  async function moveItem(m) {
    const folders = lib.folders();
    const opts = [{ value: null, label: t('내 문서') }, ...flattenFolders(folders).map((f) => ({ value: f.id, label: ' '.repeat(f.depth) + f.name }))];
    const v = await askChoice(t('폴더로 이동'), opts, { initial: m.folderId || null, okLabel: t('이동') });
    if (v === undefined) return;
    try { await lib.move(m.id, v); } catch (e) { showToast((e && e.userMessage) || t('옮기지 못했습니다.'), { kind: 'error' }); }
  }
  async function deleteItems(list) {
    if (!list.length) return;
    const msg = list.length === 1
      ? t('"{name}"을(를) 삭제할까요? 이 기기의 보관함에서만 지워지며 되돌릴 수 없습니다.', { name: list[0].name })
      : t('선택한 {n}개 파일을 삭제할까요? 이 기기의 보관함에서만 지워지며 되돌릴 수 없습니다.', { n: list.length });
    if (!(await askConfirm(msg, { okLabel: t('삭제'), title: t('파일 삭제') }))) return;
    try {
      await lib.remove(list.map((x) => x.id));
      shell.selected = new Set();
    } catch (e) {
      showToast((e && e.userMessage) || t('삭제하지 못했습니다.'), { kind: 'error' });
    }
  }
  bulk.addEventListener('click', () => deleteItems(lib.list().filter((x) => shell.selected.has(x.id))));

  function th(label, key) {
    const h = el('th');
    if (!key) { h.textContent = label; return h; }
    const b = el('button', 'th-btn');
    b.type = 'button';
    b.dataset.sort = key;
    b.textContent = label + (shell.sortKey === key ? (shell.dir === 'asc' ? ' ▲' : ' ▼') : '');
    h.setAttribute('aria-sort', shell.sortKey === key ? (shell.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    b.addEventListener('click', () => { shell.toggleSort(key); });
    h.appendChild(b);
    return h;
  }

  function renderTable() {
    const ok = ctx.libOk();
    const list = items();
    const folders = lib.folders();
    libTitle.textContent = shell.view === 'folder' ? folderPath(folders, shell.folderId) : t(VIEW_TITLE[shell.view] || VIEW_TITLE.all);
    count.textContent = t('{n}개 항목', { n: list.length });
    const nSel = shell.selected.size;
    bulk.hidden = nSel === 0;
    bulk.textContent = t('선택 {n}개 삭제', { n: nSel });
    note.hidden = ok;
    note.textContent = ok ? '' : t('이 환경에서는 보관함(기기 저장소)을 쓸 수 없어 목록이 비어 있습니다. 위의 새로 만들기와 파일 열기는 그대로 쓸 수 있습니다.');
    wrap.replaceChildren();
    if (!list.length) {
      const anyItems = lib.list().length > 0;
      wrap.appendChild(el('p', 'lib-empty', anyItems ? t('조건에 맞는 파일이 없습니다.') : t('아직 보관된 파일이 없습니다. 위에서 새로 만들거나 파일을 열면 이 기기에 보관됩니다.')));
      return;
    }
    const table = el('table', 'lib-table');
    table.id = 'lib-table';
    const head = el('thead');
    const hr = el('tr');
    const allCell = el('th', 'col-check');
    const all = el('input');
    all.type = 'checkbox';
    all.id = 'lib-select-all';
    all.setAttribute('aria-label', t('모두 선택'));
    all.checked = list.length > 0 && list.every((x) => shell.selected.has(x.id));
    all.addEventListener('change', () => {
      shell.selected = all.checked ? new Set(list.map((x) => x.id)) : new Set();
      renderTable();
    });
    allCell.appendChild(all);
    const hName = th(t('이름'), 'name');
    const hLoc = th(t('위치'));
    hLoc.className = 'col-loc';
    const hDate = th(t('수정한 날짜'), 'updatedAt');
    hDate.className = 'col-date';
    const hSize = th(t('크기'), 'size');
    hSize.className = 'col-size';
    const hFav = el('th', 'col-fav');
    hFav.setAttribute('aria-label', t('즐겨찾기'));
    const hMore = el('th', 'col-more');
    hMore.setAttribute('aria-label', t('메뉴'));
    hr.append(allCell, hName, hLoc, hDate, hSize, hFav, hMore);
    head.appendChild(hr);
    const body = el('tbody');
    const byId = new Map(folders.map((f) => [f.id, f]));
    for (const m of list) {
      const tr = el('tr');
      tr.dataset.id = m.id;
      const c0 = el('td', 'col-check');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = shell.selected.has(m.id);
      cb.setAttribute('aria-label', t('선택: {name}', { name: m.name }));
      cb.addEventListener('change', () => {
        if (cb.checked) shell.selected.add(m.id);
        else shell.selected.delete(m.id);
        renderTable();
      });
      c0.appendChild(cb);
      const c1 = el('td', 'col-name');
      const open = el('button', 'name-btn');
      open.type = 'button';
      open.title = m.name + ' (' + typeInfo(m.type).label + ')';
      const nm = el('span', 'name-text', m.name);
      open.append(typeBadge(m.type), nm);
      open.addEventListener('click', () => ctx.openItem(m));
      c1.appendChild(open);
      const c2 = el('td', 'col-loc', m.folderId && byId.get(m.folderId) ? byId.get(m.folderId).name : t('내 문서'));
      const c3 = el('td', 'col-date', formatDate(m.updatedAt));
      const c4 = el('td', 'col-size', formatSize(m.size || 0));
      const c5 = el('td', 'col-fav');
      const fav = el('button', 'icon-btn fav' + (m.favorite ? ' on' : ''));
      fav.type = 'button';
      fav.setAttribute('aria-pressed', String(!!m.favorite));
      fav.setAttribute('aria-label', (m.favorite ? t('즐겨찾기 해제: {name}', { name: m.name }) : t('즐겨찾기 추가: {name}', { name: m.name })));
      fav.appendChild(starIcon(!!m.favorite));
      fav.addEventListener('click', () => { lib.setFavorite(m.id, !m.favorite).catch(() => {}); });
      c5.appendChild(fav);
      const c6 = el('td', 'col-more');
      const more = el('button', 'icon-btn');
      more.type = 'button';
      more.textContent = '⋯';
      more.setAttribute('aria-label', t('메뉴: {name}', { name: m.name }));
      more.addEventListener('click', () => openMenu(more, [
        { label: t('열기'), run: () => ctx.openItem(m) },
        { label: t('이름 바꾸기'), run: () => renameItem(m) },
        { label: t('폴더로 이동'), run: () => moveItem(m) },
        { label: t('다운로드'), run: () => ctx.download(m) },
        { label: t('삭제'), run: () => deleteItems([m]), danger: true },
      ]));
      c6.appendChild(more);
      tr.append(c0, c1, c2, c3, c4, c5, c6);
      body.appendChild(tr);
    }
    table.append(head, body);
    wrap.appendChild(table);
  }

  function render() {
    renderPills();
    renderTable();
  }
  lib.onChange(renderTable);
  shell.onChange(() => { if (search.value !== shell.query) search.value = shell.query; render(); });
  render();
  return { render };
}
