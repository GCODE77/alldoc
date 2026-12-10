// 마크다운(.md, .markdown) 뷰어: 편집 글상자 + 안전한 미리보기.
import { mountSourceView } from '../common/srcview.js';
import { renderMarkdown } from './mdsafe.js';
import { t } from '../common/i18n.js';

export function mountMd(container, ctx) {
  return mountSourceView(container, ctx, {
    prefix: 'md',
    mime: 'text/markdown;charset=utf-8',
    label: t('마크다운'),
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
  });
}
