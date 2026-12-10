// HTML(.html, .htm) 뷰어: 원본 편집 글상자 + 격리된 iframe 미리보기. 파일의 스크립트는 실행하지 않는다.
import { mountSourceView } from '../common/srcview.js';
import { buildSrcdoc, HTML_PREVIEW_LIMIT } from './htmlsafe.js';
import { t } from '../common/i18n.js';

export function mountHtml(container, ctx) {
  return mountSourceView(container, ctx, {
    prefix: 'html',
    mime: 'text/html;charset=utf-8',
    label: 'HTML',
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
  });
}
