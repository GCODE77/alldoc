// HTML 시각 편집용 순수 함수(28단계). DOM 이 없어 Node 시험 가능.
// 시각 편집 결과를 저장할 때는 반드시 finalizeVisualHtml 을 거친다(stripHtml 재통과: 스크립트, on* 속성, 위험 주소, http-equiv 메타 제거).
import { isDangerousUrl, stripHtml } from './htmlsafe.js';
import { N_, t } from '../common/i18n.js';

export function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// 링크 주소 검사: http, https, mailto, #쪽 안, 상대 경로만. 그 밖은 null.
export function safeHref(u) {
  const v = String(u == null ? '' : u).trim();
  if (!v || v.length > 2000 || /[\u0000-\u001f<>"'`]/.test(v)) return null;
  if (isDangerousUrl(v)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return /^(https?:|mailto:)/i.test(v) ? v : null;
  if (/^[#/.]/.test(v)) return v;
  return 'https://' + v;
}

export const SAFE_DATA_IMG = /^data:image\/(png|jpe?g|gif|bmp|webp);base64,[a-z0-9+/=]+$/i;
export function safeImageSrc(u) {
  const v = String(u == null ? '' : u).trim();
  return SAFE_DATA_IMG.test(v) ? v : null;
}

export function tableHtml(rows, cols) {
  rows = Math.max(1, Math.min(50, rows | 0));
  cols = Math.max(1, Math.min(20, cols | 0));
  const cell = (tag, txt) => '<' + tag + ' style="border:1px solid #888;padding:4px 8px">' + txt + '</' + tag + '>';
  let h = '<table style="border-collapse:collapse"><thead><tr>';
  for (let c = 1; c <= cols; c++) h += cell('th', escapeHtml(t('열 {n}', { n: c })));
  h += '</tr></thead><tbody>';
  for (let r = 1; r < rows; r++) {
    h += '<tr>';
    for (let c = 1; c <= cols; c++) h += cell('td', '&nbsp;');
    h += '</tr>';
  }
  return h + '</tbody></table><p><br></p>';
}

// 시각 편집이 끝난 문서(documentElement.outerHTML)를 저장용 글로 만든다. doctype 은 원래 있었을 때만 붙인다.
export function finalizeVisualHtml(outerHtml, hasDoctype) {
  return (hasDoctype ? '<!DOCTYPE html>\n' : '') + stripHtml(outerHtml) + '\n';
}

// 글꼴 크기(execCommand fontSize 1~7)와 표시 이름
export const VISUAL_SIZES = [
  { value: '1', label: '8' }, { value: '2', label: '10' }, { value: '3', label: '12' }, { value: '4', label: '14' },
  { value: '5', label: '18' }, { value: '6', label: '24' }, { value: '7', label: '36' },
];
export const VISUAL_FONTS = ['맑은 고딕', '나눔고딕', '굴림', '돋움', '바탕', '궁서', 'Arial', 'Times New Roman', 'Courier New', 'Verdana', 'Georgia'];
export const VISUAL_BLOCKS = [['p', N_('본문')], ['h1', N_('제목 1')], ['h2', N_('제목 2')], ['h3', N_('제목 3')], ['h4', N_('제목 4')], ['h5', N_('제목 5')], ['h6', N_('제목 6')], ['blockquote', N_('인용')], ['pre', N_('코드 블록')]];
