// 마크다운(.md, .markdown) 뷰어: 편집 글상자 + 안전한 미리보기 + 28단계 서식 리본(홈, 삽입, 보기).
// 서식 명령은 mdedit.js 의 순수 함수가 만든 편집 서술자를 글상자에 그대로 적용한다(원본은 건드린 곳만 바뀜).
import { mountSourceView } from '../common/srcview.js';
import { renderMarkdown } from './mdsafe.js';
import { headingLevelAt, insertCodeBlock, insertHr, insertImage, insertLink, insertTable, lineKindAt, outline, setHeading, stats, toggleLinePrefix, wrapInline, MD_IMG_MAX, insertAt, indentLines, changeCaseEdit, replaceAllEdit, insertFootnote } from './mdedit.js';
import { caseMenuItems, dateMenuItems, symbolMenuItems } from '../ribbon/textops.js';
import { pickImageDataUri } from '../common/pickfile.js';
import { askText, showToast } from '../common/ui.js';
import { attachBlockEdit } from './mdwysiwyg.js';
import { t } from '../common/i18n.js';

// 36B: 각주 참조 [n] 을 누르면 각주로, 각주 끝 ↩ 를 누르면 처음 참조한 자리로 옮긴다(앱 주소의 # 은 바꾸지 않고 화면만 움직임)
function linkFootnotes(box) {
  const refs = [...box.querySelectorAll('sup.fn-ref')];
  const items = [...box.querySelectorAll('ol.footnotes > li')];
  if (!refs.length || !items.length) return;
  const go = (target) => {
    if (!target) return;
    target.scrollIntoView({ block: 'center' });
    target.classList.add('fn-flash');
    setTimeout(() => target.classList.remove('fn-flash'), 1200);
  };
  const firstRef = new Map();
  for (const r of refs) {
    const n = Number((/^\[(\d+)\]$/.exec(r.textContent) || [])[1]);
    if (!n || !items[n - 1]) continue;
    if (!firstRef.has(n)) firstRef.set(n, r);
    r.dataset.fn = String(n);
    r.tabIndex = 0;
    r.setAttribute('role', 'link');
    r.title = t('각주 {n}(으)로 이동', { n });
    const open = (e) => { e.preventDefault(); e.stopPropagation(); go(items[n - 1]); };
    r.addEventListener('click', open);
    r.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(e); });
  }
  items.forEach((li, i) => {
    const ref = firstRef.get(i + 1);
    if (!ref) return;
    const back = document.createElement('span');
    back.className = 'fn-back';
    back.textContent = ' ↩';
    back.tabIndex = 0;
    back.setAttribute('role', 'link');
    back.title = t('본문의 각주 {n} 자리로 돌아가기', { n: i + 1 });
    const open = (e) => { e.preventDefault(); e.stopPropagation(); go(ref); };
    back.addEventListener('click', open);
    back.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(e); });
    li.appendChild(back);
  });
}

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
      linkFootnotes(box);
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
        { tab: home, group: t('스타일'), items: [1, 2, 3].map((n) => ({ label: t('제목 {n}', { n }), icon: 'H' + n, run: () => { const [s, e] = sel(); a.applyEdit(setHeading(a.area.value, s, e, n)); }, active: () => onSrc() && headingLevelAt(a.area.value, a.area.selectionStart) === n })) },
        { tab: home, group: t('글자'), items: [
          { label: t('굵게'), icon: 'B', small: true, title: t('굵게(**글**)'), run: inline('**', '**', t('굵은 글')), active: inlineOn('**') },
          { label: t('기울임'), icon: 'I', small: true, title: t('기울임(*글*)'), run: inline('*', '*', t('기울인 글')), active: inlineOn('*') },
          { label: t('취소선'), icon: 'S̶', small: true, title: t('취소선(~~글~~)'), run: inline('~~', '~~', t('취소선 글')), active: inlineOn('~~') },
          { label: t('코드'), icon: '<>', small: true, title: t('글 속 코드(`글`)'), run: inline('`', '`', t('코드')), active: inlineOn('`') },
          { label: t('형광'), icon: '🖍', small: true, title: t('형광 표시(==글==)'), run: inline('==', '==', t('형광 글')), active: inlineOn('==') },
          { label: t('위 첨자'), icon: 'x²', small: true, title: t('위 첨자(^글^, 띄어쓰기는 역슬래시 뒤 공백 또는 <sup>글</sup>)'), run: inline('^', '^', '2'), active: inlineOn('^') },
          { label: t('아래 첨자'), icon: 'x₂', small: true, title: t('아래 첨자(~글~, 띄어쓰기는 역슬래시 뒤 공백 또는 <sub>글</sub>)'), run: inline('~', '~', '2'), active: inlineOn('~') },
          { kind: 'menu', label: t('대/소문자 바꾸기'), icon: 'Aa', small: true, items: caseMenuItems((m) => { const [s, e] = sel(); const ed = changeCaseEdit(a.area.value, s, e, m); if (!ed) { showToast(t('바꿀 글자를 먼저 고르세요.'), { kind: 'error' }); return; } a.applyEdit(ed); }), title: t('고른 영문 글자의 대/소문자를 바꿉니다') },
        ], row: true },
        { tab: home, group: t('문단'), items: [
          { label: t('글머리 목록'), icon: '•≡', small: true, run: line('ul'), active: () => onSrc() && curKind() === 'ul' },
          { label: t('번호 목록'), icon: '1.≡', small: true, run: line('ol'), active: () => onSrc() && curKind() === 'ol' },
          { label: t('체크리스트'), icon: '☑', small: true, run: line('task'), active: () => onSrc() && curKind() === 'task' },
          { label: t('인용'), icon: '❝', small: true, run: line('quote'), active: () => onSrc() && curKind() === 'quote' },
          { label: t('내어쓰기'), icon: '⇤', small: true, run: run((x, s, e) => indentLines(x, s, e, -1)), title: t('줄 앞 공백을 줄입니다(목록 수준 올리기)') },
          { label: t('들여쓰기'), icon: '⇥', small: true, run: run((x, s, e) => indentLines(x, s, e, 1)), title: t('줄 앞에 공백 2칸을 넣습니다(목록 수준 내리기)') },
        ], row: true },
        { tab: home, group: t('블록'), items: [
          { label: t('코드 블록'), icon: '{ }', run: run((x, s, e) => insertCodeBlock(x, s, e)) },
          { label: t('가로줄'), icon: '―', run: run((x, s, e) => insertHr(x, s, e)) },
        ] },
        { tab: home, group: t('편집'), items: [
          { label: t('모두 바꾸기'), icon: '🔍', title: t('찾을 글을 모두 다른 글로 바꿉니다'), run: async () => {
            const find = await askText(t('찾을 글'), { initial: a.area.value.slice(...sel()) });
            if (!find) return;
            const rep = await askText(t('바꿀 글'), { initial: '' });
            if (rep == null) return;
            const ed = replaceAllEdit(a.area.value, find, rep);
            if (!ed) { showToast(t('찾는 글이 없습니다.')); return; }
            a.applyEdit(ed);
            showToast(t('{n}곳을 바꿨습니다.', { n: ed.count }));
          } },
        ] },
        { tab: ins, group: t('기호'), items: [
          { kind: 'menu', label: t('날짜/시간'), icon: '📅', items: dateMenuItems((x) => { const [s, e] = sel(); a.applyEdit(insertAt(a.area.value, s, e, x)); }), title: t('오늘 날짜나 지금 시각을 커서 자리에 넣습니다') },
          { kind: 'menu', label: t('자주 쓰는 기호'), icon: '※', grid: 8, items: symbolMenuItems((x) => { const [s, e] = sel(); a.applyEdit(insertAt(a.area.value, s, e, x)); }) },
        ] },
        { tab: ins, group: t('각주'), items: [
          { label: t('각주'), icon: '¹', title: t('커서 자리에 각주 번호를 넣고 문서 끝에 각주 내용 줄을 만듭니다'), run: () => { const [s, e] = sel(); a.applyEdit(insertFootnote(a.area.value, s, e)); } },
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
