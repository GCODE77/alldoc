// HTML(.html, .htm) 뷰어: 원본(코드) 편집 + 격리된 iframe 미리보기 + 28단계 시각 편집(서식 리본).
// 파일의 스크립트는 절대 실행하지 않는다. 시각 편집 iframe 은 sandbox="allow-same-origin"(스크립트 권한 없음)이고
// 문서는 먼저 stripHtml 을 거치며 CSP 메타가 맨 앞에 있다. 편집이 있었을 때만 DOM 을 직렬화해 stripHtml 을 한 번 더 통과시켜 저장한다.
import { mountSourceView } from '../common/srcview.js';
import { buildSrcdoc, HTML_PREVIEW_LIMIT } from './htmlsafe.js';
import { VISUAL_BLOCKS, VISUAL_FONTS, VISUAL_SIZES, finalizeVisualHtml, safeHref, safeImageSrc, tableHtml, escapeHtml } from './htmledit.js';
import { pickImageDataUri } from '../common/pickfile.js';
import { askText, showToast } from '../common/ui.js';
import { t } from '../common/i18n.js';
import { caseMenuItems, changeCaseInRange, dateMenuItems, symbolMenuItems } from '../ribbon/textops.js';

export function mountHtml(container, ctx) {
  let api = null;
  const state = { doc: null, frame: null };
  const dirtyHook = { fn: null };

  const exec = (cmd, val) => {
    const d = state.doc;
    if (!d) return false;
    try { d.defaultView.focus(); } catch { /* 무시 */ }
    let ok = false;
    try { ok = d.execCommand(cmd, false, val); } catch { ok = false; }
    if (dirtyHook.fn && !/^(undo|redo)$/.test(cmd)) dirtyHook.fn();
    return ok;
  };
  const q = (cmd) => { try { return !!state.doc && state.doc.queryCommandState(cmd); } catch { return false; } };
  const qv = (cmd) => { try { return state.doc ? String(state.doc.queryCommandValue(cmd) || '') : ''; } catch { return ''; } };
  const vis = () => !!api && api.getMode() === 'visual' && !!state.doc;
  const off = () => !vis();
  const toggle = (cmd) => ({ run: () => exec(cmd), active: () => vis() && q(cmd), disabled: off });

  // 34C: 고른 글자의 대/소문자를 글자 노드 제자리에서 바꾼다(서식 유지)
  const changeCaseVisual = (mode) => {
    const d = state.doc;
    const sl = d && d.getSelection();
    if (!sl || !sl.rangeCount || sl.isCollapsed) { showToast(t('바꿀 글자를 먼저 고르세요.'), { kind: 'error' }); return; }
    if (changeCaseInRange(sl.getRangeAt(0), mode) && dirtyHook.fn) dirtyHook.fn();
  };
  const blockOptions = () => VISUAL_BLOCKS.map(([v, l]) => ({ value: v, label: t(l) }));
  const curBlock = () => {
    const v = qv('formatBlock').toLowerCase().replace(/[<>]/g, '');
    return VISUAL_BLOCKS.some(([x]) => x === v) ? v : 'p';
  };
  const fontOptions = () => {
    const cur = qv('fontName').replace(/["']/g, '');
    const list = [...VISUAL_FONTS];
    if (cur && !list.includes(cur)) list.unshift(cur);
    return list.map((n) => ({ value: n, label: n, css: "'" + n.replace(/[^\w\s\-가-힣]/g, '') + "'" }));
  };

  const v = mountSourceView(container, ctx, {
    prefix: 'html',
    mime: 'text/html;charset=utf-8',
    label: 'HTML',
    startMode: 'preview',
    modes: ['preview', 'edit', 'split', 'visual'],
    setApi: (a) => { api = a; },
    visual: {
      mount(box, text, { onDirty }) {
        let dirty = false;
        let disposed = false;
        const hasDoctype = /^\s*<!doctype\s/i.test(text);
        box.appendChild(Object.assign(document.createElement('p'), { className: 'notice', textContent: t('시각 편집으로 저장하면 스크립트, 외부 연결, 원본의 일부 서식 선언이 빠질 수 있습니다. 고치지 않고 저장하면 원본 글이 그대로입니다.') }));
        if (text.length > HTML_PREVIEW_LIMIT) {
          box.appendChild(Object.assign(document.createElement('p'), { className: 'notice', textContent: t('문서가 커서 시각 편집을 열지 않았습니다(5MB 초과). 원본 편집을 쓰세요.') }));
          return { getText: () => text, isDirty: () => false, dispose() {} };
        }
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-same-origin'); // 스크립트, 폼, 팝업, 상위 이동 금지(같은 출처는 부모가 글을 편집하려고만 허용)
        frame.setAttribute('referrerpolicy', 'no-referrer');
        frame.setAttribute('title', t('HTML 시각 편집'));
        frame.className = 'html-frame';
        state.frame = frame;
        const mark = () => { if (!dirty) { dirty = true; } onDirty(); };
        dirtyHook.fn = mark;
        frame.addEventListener('load', () => {
          if (disposed) return;
          const d = frame.contentDocument;
          if (!d) return;
          d.designMode = 'on';
          state.doc = d;
          d.addEventListener('input', mark);
          d.addEventListener('selectionchange', () => { if (api) api.notify(true); });
          d.addEventListener('keyup', () => { if (api) api.notify(true); });
          d.addEventListener('click', (e) => { const a = e.target && e.target.closest && e.target.closest('a'); if (a) e.preventDefault(); if (api) api.notify(true); });
          try { d.execCommand('styleWithCSS', false, true); } catch { /* 무시 */ }
          if (api) api.notify();
        });
        frame.srcdoc = buildSrcdoc(text);
        box.appendChild(frame);
        return {
          getText() {
            const d = state.doc;
            if (!d || !dirty) return text;
            return finalizeVisualHtml(d.documentElement.outerHTML, hasDoctype);
          },
          isDirty: () => dirty,
          exec(cmd) { exec(cmd); },
          dispose() {
            disposed = true;
            if (state.doc === (frame.contentDocument || null)) state.doc = null;
            state.doc = null;
            dirtyHook.fn = null;
            frame.remove();
          },
        };
      },
    },
    renderPreview(text, box) {
      const note = document.createElement('p');
      note.className = 'notice';
      note.textContent = t('안전을 위해 스크립트, 외부 이미지, 외부 연결은 실행하거나 불러오지 않습니다.');
      box.appendChild(note);
      if (text.length > HTML_PREVIEW_LIMIT) {
        const p = document.createElement('p');
        p.className = 'notice';
        p.textContent = t('문서가 커서 미리보기를 만들지 않았습니다(5MB 초과). 편집은 할 수 있습니다.');
        box.appendChild(p);
        return null;
      }
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', ''); // 모든 권한 금지: 스크립트, 폼, 팝업, 상위 이동, 같은 출처
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.setAttribute('title', t('HTML 미리보기'));
      frame.className = 'html-frame';
      frame.srcdoc = buildSrcdoc(text);
      box.appendChild(frame);
      return () => frame.remove();
    },
    ribbonGroups(a, h) {
      const home = t('홈');
      const ins = t('삽입');
      const noSel = () => !vis();
      return [
        { tab: home, group: t('실행 취소'), items: [
          { label: t('실행취소'), icon: '↶', run: h.undo, small: true },
          { label: t('다시실행'), icon: '↷', run: h.redo, small: true },
        ] },
        { tab: home, group: t('글꼴'), items: [
          { kind: 'select', label: t('글꼴'), options: fontOptions, value: () => qv('fontName').replace(/["']/g, ''), run: (x) => exec('fontName', x), width: 130, disabled: noSel },
          { kind: 'select', label: t('글자 크기'), options: () => VISUAL_SIZES, value: () => qv('fontSize'), run: (x) => exec('fontSize', x), width: 56, disabled: noSel },
          { label: t('굵게'), icon: 'B', small: true, title: t('굵게(Ctrl+B)'), ...toggle('bold') },
          { label: t('기울임'), icon: 'I', small: true, title: t('기울임(Ctrl+I)'), ...toggle('italic') },
          { label: t('밑줄'), icon: 'U', small: true, title: t('밑줄(Ctrl+U)'), ...toggle('underline') },
          { label: t('취소선'), icon: 'S̶', small: true, ...toggle('strikeThrough') },
          { label: t('위 첨자'), icon: 'x²', small: true, ...toggle('superscript') },
          { label: t('아래 첨자'), icon: 'x₂', small: true, ...toggle('subscript') },
          { kind: 'color', label: t('글자색'), icon: 'A', defaultColor: '#ff0000', color: () => '', run: (c) => exec('foreColor', c || '#000000'), noneLabel: t('자동(검정)'), disabled: noSel },
          { kind: 'color', label: t('형광펜'), icon: '🖍', defaultColor: '#ffff00', color: () => '', run: (c) => exec('hiliteColor', c || 'transparent'), noneLabel: t('형광펜 없음'), disabled: noSel },
          { label: t('서식 지우기'), icon: '⌫', small: true, run: () => exec('removeFormat'), disabled: noSel },
          { kind: 'menu', label: t('대/소문자 바꾸기'), icon: 'Aa', small: true, items: caseMenuItems(changeCaseVisual), disabled: noSel, title: t('고른 영문 글자의 대/소문자를 바꿉니다') },
        ], row: true },
        { tab: home, group: t('스타일'), items: [
          { label: t('본문'), icon: '¶', run: () => exec('formatBlock', 'p'), active: () => vis() && curBlock() === 'p', disabled: noSel },
          ...[1, 2, 3].map((n) => ({ label: t('제목 {n}', { n }), icon: 'H' + n, run: () => exec('formatBlock', 'h' + n), active: () => vis() && curBlock() === 'h' + n, disabled: noSel })),
        ] },
        { tab: home, group: t('편집'), items: [
          { label: t('모두 선택'), icon: '⬚', run: () => { const d = state.doc; if (!d) return; try { d.defaultView.focus(); d.execCommand('selectAll'); } catch { /* 무시 */ } }, disabled: noSel, title: t('문서 전체를 고릅니다(Ctrl+A)') },
        ] },
        { tab: home, group: t('문단'), items: [
          { kind: 'select', label: t('문단 모양'), options: blockOptions, value: curBlock, run: (x) => exec('formatBlock', x), width: 100, disabled: noSel },
          { label: t('왼쪽 맞춤'), icon: '⬅', small: true, ...toggle('justifyLeft') },
          { label: t('가운데 맞춤'), icon: '↔', small: true, ...toggle('justifyCenter') },
          { label: t('오른쪽 맞춤'), icon: '➡', small: true, ...toggle('justifyRight') },
          { label: t('양쪽 맞춤'), icon: '☰', small: true, ...toggle('justifyFull') },
          { label: t('글머리 기호'), icon: '•≡', small: true, ...toggle('insertUnorderedList') },
          { label: t('번호 목록'), icon: '1.≡', small: true, ...toggle('insertOrderedList') },
          { label: t('내어쓰기'), icon: '⇤', small: true, run: () => exec('outdent'), disabled: noSel },
          { label: t('들여쓰기'), icon: '⇥', small: true, run: () => exec('indent'), disabled: noSel },
        ], row: true },
        { tab: ins, group: t('링크'), items: [
          { label: t('링크'), icon: '🔗', title: t('선택한 글을 링크로 만듭니다(http, https, mailto 만)'), disabled: noSel, run: async () => {
            const url = await askText(t('링크 주소'), { initial: 'https://', hint: t('http, https, mailto 주소만 넣을 수 있습니다.'), validate: (x) => (safeHref(x) ? { ok: true } : { ok: false, message: t('이 주소는 넣을 수 없습니다.') }) });
            if (url == null) return;
            const href = safeHref(url);
            if (!href || !state.doc) return;
            const sel = state.doc.getSelection();
            if (sel && !sel.isCollapsed) exec('createLink', href);
            else exec('insertHTML', '<a href="' + escapeHtml(href) + '">' + escapeHtml(href) + '</a>');
          } },
          { label: t('링크 해제'), icon: '⛓', disabled: noSel, run: () => exec('unlink') },
        ] },
        { tab: ins, group: t('그림'), items: [
          { label: t('그림'), icon: '🖼', title: t('그림 파일을 문서 안에 넣습니다(3MB 이하)'), disabled: noSel, run: async () => {
            let pick;
            try { pick = await pickImageDataUri(3 * 1024 * 1024); } catch (err) { showToast((err && err.userMessage) || t('그림을 넣지 못했습니다.'), { kind: 'error' }); return; }
            const src = pick && safeImageSrc(pick.dataUri);
            if (pick && !src) { showToast(t('이 그림 형식은 넣을 수 없습니다.'), { kind: 'error' }); return; }
            if (src) exec('insertImage', src);
          } },
        ] },
        { tab: ins, group: t('표'), items: [
          { kind: 'grid', label: t('표'), icon: '▦', rows: 8, cols: 6, disabled: noSel, run: (r, c) => exec('insertHTML', tableHtml(r, c)) },
        ] },
        { tab: ins, group: t('기호'), items: [
          { kind: 'menu', label: t('날짜/시간'), icon: '📅', items: dateMenuItems((x) => exec('insertText', x)), disabled: noSel, title: t('오늘 날짜나 지금 시각을 커서 자리에 넣습니다') },
          { kind: 'menu', label: t('자주 쓰는 기호'), icon: '※', grid: 8, items: symbolMenuItems((x) => exec('insertText', x)), disabled: noSel },
        ] },
        { tab: ins, group: t('구분'), items: [
          { label: t('가로줄'), icon: '―', disabled: noSel, run: () => exec('insertHorizontalRule') },
        ] },
      ];
    },
  });
  return v;
}
