// 마크다운(.md, .markdown) 뷰어: 편집 글상자 + 안전한 미리보기 + 28단계 서식 리본(홈, 삽입, 보기).
// 서식 명령은 mdedit.js 의 순수 함수가 만든 편집 서술자를 글상자에 그대로 적용한다(원본은 건드린 곳만 바뀜).
import { mountSourceView } from '../common/srcview.js';
import { renderMarkdown } from './mdsafe.js';
import { headingLevelAt, insertCodeBlock, insertHr, insertImage, insertLink, insertTable, lineKindAt, outline, setHeading, stats, toggleLinePrefix, wrapInline, MD_IMG_MAX } from './mdedit.js';
import { pickImageDataUri } from '../common/pickfile.js';
import { askText, showToast } from '../common/ui.js';
import { attachBlockEdit } from './mdwysiwyg.js';
import { t } from '../common/i18n.js';

export function mountMd(container, ctx) {
  let api = null;
  const sel = () => api.sel();
  const run = (fn) => () => { const [s, e] = sel(); api.applyEdit(fn(api.area.value, s, e)); };
  const inline = (l, r, ph) => run((x, s, e) => wrapInline(x, s, e, l, r, ph));
  const line = (kind) => run((x, s, e) => toggleLinePrefix(x, s, e, kind));
  const curKind = () => (api ? lineKindAt(api.area.value, api.area.selectionStart) : '');
  const onSrc = () => !!api && api.getMode() !== 'preview';
  const inlineOn = (l, r = l) => () => {
    if (!onSrc()) return false;
    const [s, e] = sel();
    const x = api.area.value;
    return x.slice(s - l.length, s) === l && x.slice(e, e + r.length) === r && (l.length > 1 || (x[s - 2] !== l && x[e + 1] !== l));
  };
  const headingOptions = () => [{ value: '0', label: t('본문') }, ...[1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: t('제목 {n}', { n }) }))];

  const v = mountSourceView(container, ctx, {
    prefix: 'md',
    mime: 'text/markdown;charset=utf-8',
    label: t('마크다운'),
    startMode: 'preview',
    modes: ['preview', 'edit', 'split'],
    setApi: (a) => { api = a; },
    outline,
    statusText: (text) => { const s = stats(text); return t('글자 {c}자 · 낱말 {w}개 · {l}줄', { c: s.chars, w: s.words, l: s.lines }); },
    renderPreview(text, box) {
      const r = renderMarkdown(text);
      box.classList.add('md-body');
      if (r.tooLarge) {
        const p = document.createElement('p');
        p.className = 'notice';
        p.textContent = t('문서가 커서 미리보기를 만들지 않았습니다(2MB 초과). 편집은 할 수 있습니다.');
        box.appendChild(p);
        return null;
      }
      // r.html 은 허용 목록 통과기를 거친 문자열이다
      const tpl = document.createElement('template');
      tpl.innerHTML = r.html;
      box.appendChild(tpl.content);
      return null;
    },
    ribbonGroups(a, h) {
      const home = t('홈');
      const ins = t('삽입');
      return [
        { tab: home, group: t('실행 취소'), items: [
          { label: t('실행취소'), icon: '↶', run: h.undo, small: true },
          { label: t('다시실행'), icon: '↷', run: h.redo, small: true },
        ] },
        { tab: home, group: t('제목'), items: [
          { kind: 'select', label: t('제목 수준'), options: headingOptions, width: 80, value: () => (onSrc() ? String(headingLevelAt(a.area.value, a.area.selectionStart)) : '0'), run: (val) => { const [s, e] = sel(); a.applyEdit(setHeading(a.area.value, s, e, Number(val))); } },
        ] },
        { tab: home, group: t('글자'), items: [
          { label: t('굵게'), icon: 'B', small: true, title: t('굵게(**글**)'), run: inline('**', '**', t('굵은 글')), active: inlineOn('**') },
          { label: t('기울임'), icon: 'I', small: true, title: t('기울임(*글*)'), run: inline('*', '*', t('기울인 글')), active: inlineOn('*') },
          { label: t('취소선'), icon: 'S̶', small: true, title: t('취소선(~~글~~)'), run: inline('~~', '~~', t('취소선 글')), active: inlineOn('~~') },
          { label: t('코드'), icon: '<>', small: true, title: t('글 속 코드(`글`)'), run: inline('`', '`', t('코드')), active: inlineOn('`') },
        ], row: true },
        { tab: home, group: t('문단'), items: [
          { label: t('글머리 목록'), icon: '•≡', small: true, run: line('ul'), active: () => onSrc() && curKind() === 'ul' },
          { label: t('번호 목록'), icon: '1.≡', small: true, run: line('ol'), active: () => onSrc() && curKind() === 'ol' },
          { label: t('체크리스트'), icon: '☑', small: true, run: line('task'), active: () => onSrc() && curKind() === 'task' },
          { label: t('인용'), icon: '❝', small: true, run: line('quote'), active: () => onSrc() && curKind() === 'quote' },
        ], row: true },
        { tab: home, group: t('블록'), items: [
          { label: t('코드 블록'), icon: '{ }', run: run((x, s, e) => insertCodeBlock(x, s, e)) },
          { label: t('가로줄'), icon: '―', run: run((x, s, e) => insertHr(x, s, e)) },
        ] },
        { tab: ins, group: t('링크'), items: [
          { label: t('링크'), icon: '🔗', title: t('선택한 글을 링크로 만듭니다(http, https, mailto 만)'), run: async () => {
            const [s, e] = sel();
            const url = await askText(t('링크 주소'), { initial: 'https://', hint: t('http, https, mailto 주소만 넣을 수 있습니다.'), validate: (x) => (insertLink('', 0, 0, x) ? { ok: true } : { ok: false, message: t('이 주소는 넣을 수 없습니다.') }) });
            if (url == null) return;
            a.applyEdit(insertLink(a.area.value, s, e, url));
          } },
        ] },
        { tab: ins, group: t('그림'), items: [
          { label: t('그림'), icon: '🖼', title: t('그림 파일을 글 안에 data 주소로 넣습니다(3MB 이하)'), run: async () => {
            const [s, e] = sel();
            let pick;
            try { pick = await pickImageDataUri(MD_IMG_MAX); } catch (err) { showToast((err && err.userMessage) || t('그림을 넣지 못했습니다.'), { kind: 'error' }); return; }
            if (!pick) return;
            const ed = insertImage(a.area.value, s, e, pick.dataUri, pick.name.replace(/\.[^.]*$/, ''));
            if (!ed) { showToast(t('이 그림 형식은 넣을 수 없습니다.'), { kind: 'error' }); return; }
            a.applyEdit(ed);
          } },
        ] },
        { tab: ins, group: t('표'), items: [
          { kind: 'grid', label: t('표'), icon: '▦', rows: 8, cols: 6, run: (r, c) => { const [s, e] = sel(); a.applyEdit(insertTable(a.area.value, s, e, r, c)); } },
        ] },
        { tab: ins, group: t('블록'), items: [
          { label: t('코드 블록'), icon: '{ }', run: run((x, s, e) => insertCodeBlock(x, s, e)) },
          { label: t('가로줄'), icon: '―', run: run((x, s, e) => insertHr(x, s, e)) },
        ] },
      ];
    },
  });
  attachBlockEdit(v.api);
  return v;
}
