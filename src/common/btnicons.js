// 편집 버튼 앞에 그림 아이콘을 붙인다. 버튼 글자는 그대로 두고 장식(aria-hidden)으로만 추가.
const ICONS = {
  '열기': '📂', '＋ 새로 만들기': '', '⚙ 설정': '', '파일 열기': '📂', '저장': '💾', '공유': '📤', '라이선스': '📜',
  '닫기': '✖️', '취소': '↩️', '확인': '✅', '적용': '✅', '나중에': '⏰', '설치': '⬇️', '버리기': '🗑️',
  '굵게': '𝐁', '기울임': '𝐼', '서명': '✍️', '메모': '📝', '메모 추가': '📝', '형광펜': '🖍️', '지우기': '🧽',
  '확대': '🔍', '축소': '🔎', '폭맞춤': '↔️', '이전': '◀️', '다음': '▶️', '이전 쪽': '◀️', '다음 쪽': '▶️',
  '쪽 관리': '🗂️', '쪽 보기': '📄', '흐름 보기': '📜', '회전': '🔄', '삭제': '🗑️', '분할': '✂️', '추출': '📤',
  '위로': '⬆️', '아래로': '⬇️', '모두 선택': '☑️', 'PDF 붙이기': '📎', '표': '▦', '한글로 변환': '🔁', '보내기': '📨', '되돌리기': '↩️', '스킬로 저장': '⭐', '키 저장': '🔑', '키 지우기': '🧹',
};
import { keysOfText } from './i18n.js';
const MARK = 'data-ico';
function decorate(btn) {
  if (btn.querySelector(':scope > .btn-ico')) return;
  // 아이콘 표는 한국어 키로 둔다. 영어 화면의 글자는 같은 키를 찾아 쓴다(어느 언어든 같은 아이콘).
  const text = btn.textContent.trim();
  const keys = btn.id === 'update-install' ? ['설치'] : [text, ...keysOfText(text)];
  const ico = ICONS[keys.find((k) => ICONS[k])];
  if (!ico || btn.children.length) return;
  btn.setAttribute(MARK, '');
  const s = document.createElement('span');
  s.className = 'btn-ico';
  s.setAttribute('aria-hidden', 'true');
  s.textContent = ico;
  btn.prepend(s);
}
function scan(root) {
  if (root.nodeType !== 1) return;
  if (root.tagName === 'BUTTON') decorate(root);
  root.querySelectorAll?.('button').forEach(decorate);
}
export function initButtonIcons() {
  scan(document.body);
  new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'childList') { m.addedNodes.forEach(scan); if (m.target.tagName === 'BUTTON') decorate(m.target); }
      else if (m.target.parentElement) scan(m.target.parentElement.closest?.('button') || m.target.parentElement);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
