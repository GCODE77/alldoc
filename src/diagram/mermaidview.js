// Mermaid(.mmd, .mermaid) 뷰어: 편집 글상자 + 미리보기 + 분할(코드와 그림 동시) + 템플릿 리본(28단계). mermaid 는 미리보기를 처음 열 때만 내려받는다.
import { t } from '../common/i18n.js';
import { mountSourceView } from '../common/srcview.js';
import { askConfirm } from '../common/ui.js';
import { renderMermaid } from './mermaidrender.js';
import { treeToDom, treeToString } from './mermaidsafe.js';
import { mermaidTemplates } from './mermaidtpl.js';

export function mountMermaid(container, ctx) {
  const state = { box: null, tree: null, text: null };
  const v = mountSourceView(container, ctx, {
    prefix: 'mmd',
    mime: 'text/plain;charset=utf-8',
    label: 'Mermaid',
    startMode: 'preview',
    modes: ['preview', 'edit', 'split'],
    renderPreview(text, box) {
      let cancelled = false;
      state.box = box;
      box.classList.add('mmd-preview');
      const msg = document.createElement('p');
      msg.className = 'notice';
      msg.id = 'mmd-status';
      msg.textContent = t('그림을 만드는 중…');
      box.appendChild(msg);
      renderMermaid(text).then(
        (tree) => {
          if (cancelled) return;
          state.tree = tree;
          state.text = text;
          box.replaceChildren(treeToDom(tree));
          box.dataset.state = 'ok';
        },
        (e) => {
          if (cancelled) return;
          state.tree = null;
          msg.textContent = (e && e.userMessage) || t('그림을 만들지 못했습니다.');
          msg.classList.add('err');
          box.dataset.state = 'error';
        },
      );
      return () => {
        cancelled = true;
        if (state.box === box) state.box = null;
      };
    },
    ribbonGroups(a, h) {
      const insertTpl = async (tpl) => {
        const cur = a.area.value;
        if (cur.trim()) {
          const ok = await askConfirm(t('현재 내용을 "{name}" 템플릿으로 바꿉니다. 실행취소로 되돌릴 수 있습니다.', { name: tpl.label }), { okLabel: t('바꾸기'), title: t('템플릿 넣기') });
          if (!ok) return;
        }
        a.show('split');
        a.replaceRange(0, cur.length, tpl.text, 0, tpl.text.length);
      };
      return [
        { tab: t('홈'), group: t('실행 취소'), items: [
          { label: t('실행취소'), icon: '↶', run: h.undo, small: true },
          { label: t('다시실행'), icon: '↷', run: h.redo, small: true },
        ] },
        { tab: t('홈'), group: t('템플릿'), items: [
          { kind: 'menu', label: t('템플릿'), icon: '🧩', title: t('다이어그램 종류별 시작 글'), items: () => mermaidTemplates().map((x) => ({ label: x.label, run: () => insertTpl(x) })) },
        ] },
      ];
    },
  });
  return {
    ...v,
    // 23단계 내보내기: 마지막으로 만든 미리보기 그림(이미 허용 목록을 거친 트리)을 문자열로
    exportSvg: () => (state.tree ? treeToString(state.tree) : null),
    canExportSvg: () => !!state.tree,
    // 숨은 탭에서는 그림을 비우고(글은 남음), 다시 보이면 만들어 둔 트리로 다시 그린다
    onHide() {
      if (state.box && state.tree) state.box.replaceChildren();
    },
    onShow() {
      if (state.box && state.tree && !state.box.firstChild) state.box.appendChild(treeToDom(state.tree));
    },
  };
}
