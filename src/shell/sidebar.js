// 왼쪽 사이드바: 로고, 최근 사용, 즐겨찾기, AI 질문, 폴더 트리. 폴더 이름 같은 사용자 글은 textContent 로만 넣는다.
import { t } from '../common/i18n.js';
import { askConfirm, askText, showToast } from '../common/ui.js';
import { flattenFolders, recentItems, validateFolderName } from '../library/libcore.js';
import { clockIcon, folderIcon, logoImg, openMenu, plusIcon, sparkIcon, starIcon } from './icons.js';
import { formatSize } from '../common/fileio.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// ctx: { lib, shell, libOk(), goHome(), askAi(), clearLibrary() }
export function mountSidebar(host, ctx) {
  const { lib, shell } = ctx;

  function navButton(icon, label, count, active, onClick, id) {
    const b = el('button', 'sb-item' + (active ? ' active' : ''));
    b.type = 'button';
    if (id) b.id = id;
    const ic = el('span', 'sb-ico');
    ic.setAttribute('aria-hidden', 'true');
    ic.appendChild(icon);
    const lb = el('span', 'sb-label', label);
    b.append(ic, lb);
    if (count != null) b.appendChild(el('span', 'sb-count', String(count)));
    if (active) b.setAttribute('aria-current', 'page');
    b.addEventListener('click', onClick);
    return b;
  }

  async function addFolder(parentId) {
    const sibs = lib.folders().filter((f) => (f.parentId || null) === (parentId || null)).map((f) => f.name);
    const name = await askText(t('새 폴더'), { okLabel: t('만들기'), validate: (v) => validateFolderName(v, sibs) });
    if (name == null) return;
    try {
      const f = await lib.createFolder(name, parentId || null);
      shell.set({ view: 'folder', folderId: f.id });
    } catch (e) {
      showToast((e && e.userMessage) || t('폴더를 만들지 못했습니다.'), { kind: 'error' });
    }
  }
  async function renameFolder(f) {
    const sibs = lib.folders().filter((x) => x.id !== f.id && (x.parentId || null) === (f.parentId || null)).map((x) => x.name);
    const name = await askText(t('폴더 이름 바꾸기'), { initial: f.name, validate: (v) => validateFolderName(v, sibs) });
    if (name == null) return;
    try { await lib.renameFolder(f.id, name); } catch (e) { showToast((e && e.userMessage) || t('이름을 바꾸지 못했습니다.'), { kind: 'error' }); }
  }
  async function deleteFolder(f) {
    if (!(await askConfirm(t('"{name}" 폴더를 삭제할까요? 안의 파일은 지우지 않고 "내 문서"로 옮깁니다.', { name: f.name }), { okLabel: t('삭제'), title: t('폴더 삭제') }))) return;
    try {
      await lib.deleteFolder(f.id);
      if (shell.view === 'folder' && shell.folderId === f.id) shell.set({ view: 'all', folderId: null });
    } catch (e) {
      showToast((e && e.userMessage) || t('폴더를 삭제하지 못했습니다.'), { kind: 'error' });
    }
  }

  function render() {
    const files = lib.list();
    const ok = ctx.libOk();
    host.replaceChildren();
    const brand = el('div', 'sb-brand');
    brand.append(logoImg(), el('span', 'sb-name', t('모두문서')));
    host.appendChild(brand);

    const nav = el('nav', 'sb-nav');
    nav.setAttribute('aria-label', t('보관함'));
    nav.append(
      navButton(clockIcon(), t('최근 사용'), recentItems(files, 1000).length, shell.view === 'recent', () => { shell.set({ view: 'recent' }); ctx.goHome(); }, 'sb-recent'),
      navButton(starIcon(false), t('즐겨찾기'), files.filter((x) => x.favorite).length, shell.view === 'favorites', () => { shell.set({ view: 'favorites' }); ctx.goHome(); }, 'sb-fav'),
      navButton(sparkIcon(), t('AI 질문'), null, false, () => ctx.askAi(), 'sb-ai'),
    );
    host.appendChild(nav);

    const head = el('div', 'sb-head');
    head.appendChild(el('span', 'sb-title', t('폴더')));
    const add = el('button', 'sb-add');
    add.type = 'button';
    add.id = 'sb-add-folder';
    add.setAttribute('aria-label', t('폴더 만들기'));
    add.title = t('폴더 만들기');
    add.appendChild(plusIcon());
    add.disabled = !ok;
    add.addEventListener('click', () => addFolder(shell.view === 'folder' ? shell.folderId : null));
    head.appendChild(add);
    host.appendChild(head);

    const tree = el('div', 'sb-tree');
    tree.setAttribute('role', 'tree');
    tree.appendChild(navButton(folderIcon(), t('내 문서'), files.length, shell.view === 'all', () => { shell.set({ view: 'all', folderId: null }); ctx.goHome(); }, 'sb-root'));
    for (const f of flattenFolders(lib.folders())) {
      const full = lib.folders().find((x) => x.id === f.id);
      const row = el('div', 'sb-frow');
      row.style.paddingInlineStart = f.depth * 14 + 'px';
      const b = navButton(folderIcon(), f.name, files.filter((x) => x.folderId === f.id).length, shell.view === 'folder' && shell.folderId === f.id, () => { shell.set({ view: 'folder', folderId: f.id }); ctx.goHome(); });
      b.classList.add('sb-folder');
      const more = el('button', 'sb-more', '⋯');
      more.type = 'button';
      more.setAttribute('aria-label', t('폴더 메뉴: {name}', { name: f.name }));
      more.addEventListener('click', () => openMenu(more, [
        { label: t('새 하위 폴더'), run: () => addFolder(f.id) },
        { label: t('이름 바꾸기'), run: () => renameFolder(full) },
        { label: t('삭제'), run: () => deleteFolder(full), danger: true },
      ]));
      row.append(b, more);
      tree.appendChild(row);
    }
    host.appendChild(tree);

    const foot = el('div', 'sb-foot');
    if (!ok) {
      foot.appendChild(el('p', 'sb-note', t('이 환경에서는 보관함(기기 저장소)을 쓸 수 없습니다. 파일 열기와 저장은 그대로 됩니다.')));
    } else {
      foot.appendChild(el('p', 'sb-note', t('이 기기에 보관 중: {used} / {max}', { used: formatSize(lib.total()), max: Math.round(lib.cap / 1048576) + 'MB' })));
      const clr = el('button', 'sb-clear', t('보관함 모두 지우기'));
      clr.type = 'button';
      clr.id = 'sb-clear';
      clr.addEventListener('click', () => ctx.clearLibrary());
      foot.appendChild(clr);
    }
    host.appendChild(foot);
  }

  lib.onChange(render);
  shell.onChange(render);
  render();
  return { render };
}
