// 39A 워드 화면 기능(브라우저 전용): 자 막대와 "너비 맞춤" 확대를 커서가 있는 구역의 쪽 크기로 맞춘다.
// 쪽 나누기 그리기는 stage36ui.js(paginate)와 paginate.js, 그룹 뒤집기는 stage38ui.js·shapes.js 가 맡는다.
import { parseXml } from '../mindmap/xmlmini.js';

export function installStage39(ed) {
  const { pkg, body } = ed;
  ed.curPage = () => {
    if (!ed.curSection) return pkg.getPage();
    const s = ed.curSection();
    return pkg.getPage(s && s.end ? parseXml(s.xml).root : null);
  };
  let lastKey = '';
  let raf = 0;
  const keyOf = () => { const p = ed.curPage(); return [p.w, p.left, p.right].join(','); };
  const refresh = () => {
    raf = 0;
    if (ed.disposed || ed.mode !== 'page') return;
    const k = keyOf();
    if (k === lastKey) return;
    lastKey = k;
    ed.renderRuler();
    if (ed.fitWidth) ed.applyZoom();
  };
  const onSel = () => {
    const s = document.getSelection();
    if (!s || !s.rangeCount || !body.contains(s.anchorNode)) return;
    if (!raf) raf = setTimeout(refresh, 60);
  };
  document.addEventListener('selectionchange', onSel);
  // 쪽 설정을 바꾸면(applyPage) 다음 선택 변화 때 다시 맞추도록 기억값을 지운다
  const ap = ed.applyPage;
  ed.applyPage = () => { lastKey = ''; ap(); lastKey = keyOf(); };
  return () => { document.removeEventListener('selectionchange', onSel); if (raf) clearTimeout(raf); };
}
