// 한글(.hwp, .hwpx) 편집 리본 정의(편집, 서식, 입력, 표, 쪽, 보기). rhwp 엔진이 실제로 하는 명령만 넣는다.
// 항목 형식은 ribbon/ribboncore.js 설명을 따른다. H 는 hwpview.js 가 만드는 명령 모음이다.
import { FONT_SIZES } from '../docx/fontsizes.js';
import { N_, t } from '../common/i18n.js';
import { caseMenuItems, dateMenuItems, symbolMenuItems } from '../ribbon/textops.js';

// 용지(세로 기준 HWPUNIT, 1/7200 인치). 가로는 landscape 표시로 돌린다(rhwp 가 폭과 높이를 바꿔 그린다).
export const PAPERS = {
  A4: { w: 59528, h: 84186, label: N_('A4 (210 x 297mm)') },
  A3: { w: 84186, h: 119055, label: N_('A3 (297 x 420mm)') },
  B5: { w: 51591, h: 72851, label: N_('B5 (182 x 257mm)') },
  Letter: { w: 61200, h: 79200, label: N_('Letter (8.5 x 11in)') },
  Legal: { w: 61200, h: 100800, label: N_('Legal (8.5 x 14in)') },
};
// 여백(HWPUNIT). 좌우, 위, 아래. 머리말, 꼬리말 여백은 그대로 둔다.
export const MARGINS = {
  normal: { l: 8504, r: 8504, t: 5668, b: 4252, label: N_('보통 (좌우 30mm)') },
  narrow: { l: 5669, r: 5669, t: 4252, b: 4252, label: N_('좁게 (좌우 20mm)') },
  wide: { l: 11339, r: 11339, t: 7087, b: 5669, label: N_('넓게 (좌우 40mm)') },
};
const FONTS = ['함초롬바탕', '함초롬돋움', '맑은 고딕', '나눔고딕', '굴림', '돋움', '바탕', '궁서', 'Arial', 'Times New Roman'];
const SPACINGS = [100, 130, 160, 180, 200, 250, 300];
const NUM_POS = [
  [N_('없음'), 0], [N_('위 왼쪽'), 1], [N_('위 가운데'), 2], [N_('위 오른쪽'), 3],
  [N_('아래 왼쪽'), 4], [N_('아래 가운데'), 5], [N_('아래 오른쪽'), 6],
];

// 쪽 설정 JSON(문자열 변환 전 객체). base 는 getPageDef 결과.
export function pageDefWith(base, { paper, landscape, margin } = {}) {
  const d = { ...base };
  if (paper && PAPERS[paper]) { d.width = PAPERS[paper].w; d.height = PAPERS[paper].h; }
  if (landscape !== undefined) d.landscape = !!landscape;
  if (margin && MARGINS[margin]) { const m = MARGINS[margin]; d.marginLeft = m.l; d.marginRight = m.r; d.marginTop = m.t; d.marginBottom = m.b; }
  return d;
}
export function matchPaper(def) {
  for (const [k, p] of Object.entries(PAPERS)) if (Math.abs(def.width - p.w) <= 3 && Math.abs(def.height - p.h) <= 3) return k;
  return '';
}

export function buildHwpRibbon(H) {
  const st = () => H.state();
  const edit = t('편집');
  const fmt = t('서식');
  const inp = t('입력');
  const tbl = t('표');
  const pg = t('쪽');
  const vw = t('보기');
  const noSel = () => !st().sel;
  const noBody = () => !st().body;
  const noCell = () => !st().cell;
  const fontOptions = () => {
    const cur = st().font;
    const list = [...FONTS];
    if (cur && !list.includes(cur)) list.unshift(cur);
    return list.map((n) => ({ value: n, label: n }));
  };
  const sizeOptions = () => {
    const cur = st().size;
    const list = [...FONT_SIZES];
    if (cur && !list.includes(cur)) { list.push(cur); list.sort((a, b) => a - b); }
    return list.map((n) => ({ value: n, label: String(n) }));
  };
  const paperItems = () => Object.keys(PAPERS).map((k) => ({ label: t(PAPERS[k].label), active: () => st().paper === k, run: () => H.setPage({ paper: k }) }));
  const marginItems = () => Object.keys(MARGINS).map((k) => ({ label: t(MARGINS[k].label), run: () => H.setPage({ margin: k }) }));
  const numItems = () => [
    ...NUM_POS.map(([l, v]) => ({ label: t(l), run: () => H.pageNumber(v, false) })),
    { sep: true, label: '-' },
    { label: t('아래 가운데, 줄표(- 1 -)'), run: () => H.pageNumber(5, true) },
  ];
  // 모든 쪽(0), 홀수 쪽(2), 짝수 쪽(1) 따로 넣을 수 있다
  const hfItems = (isHeader) => [
    { label: H.hasHf(isHeader, 0) ? t('글 바꾸기: 모든 쪽') : t('넣기: 모든 쪽'), run: () => H.setHeaderFooter(isHeader, 0) },
    { label: H.hasHf(isHeader, 2) ? t('글 바꾸기: 홀수 쪽') : t('넣기: 홀수 쪽'), run: () => H.setHeaderFooter(isHeader, 2) },
    { label: H.hasHf(isHeader, 1) ? t('글 바꾸기: 짝수 쪽') : t('넣기: 짝수 쪽'), run: () => H.setHeaderFooter(isHeader, 1) },
    { label: t('모두 지우기'), run: () => H.removeHeaderFooter(isHeader), disabled: () => !H.hasHf(isHeader) },
  ];
  const memoItems = () => {
    const out = [];
    for (const m of (H.memoList() || []).slice(0, 30)) {
      const txt = String(m.text || '').slice(0, 24) || t('(빈 메모)');
      out.push({ label: t('고치기: {text}', { text: txt }), run: () => H.editMemo(m) });
      out.push({ label: t('지우기: {text}', { text: txt }), run: () => H.removeMemo(m) });
    }
    return out;
  };
  const alignBtn = (label, icon, v) => ({ label: t(label), icon, run: () => H.align(v), active: () => st().align === v, small: true, disabled: noSel });

  return [
    // ------------------------------------------------------------ 편집
    { tab: edit, group: t('실행 취소'), items: [
      { label: t('실행취소'), icon: '↶', run: () => H.undo(), disabled: () => !H.canUndo(), small: true },
      { label: t('다시실행'), icon: '↷', run: () => H.redo(), disabled: () => !H.canRedo(), small: true },
    ] },
    { tab: edit, group: t('클립보드'), items: [
      { label: t('붙이기'), icon: '📋', run: () => H.paste(), disabled: noSel, title: t('클립보드의 글을 입력칸의 커서 자리에 넣고 바로 문서에 반영합니다') },
      { label: t('오려 두기'), icon: '✂', run: () => H.cut(), disabled: noSel, title: t('입력칸에서 고른 글(없으면 문단 전체)을 클립보드에 두고 지웁니다') },
      { label: t('복사하기'), icon: '⧉', run: () => H.copy(), disabled: noSel, title: t('입력칸에서 고른 글(없으면 문단 전체)을 클립보드에 둡니다') },
      { label: t('모양 복사'), icon: '🖌', run: () => H.copyShape(), active: () => H.painting(), disabled: noSel, title: t('서식 복사: 이 문단의 글자·문단 모양을 다음에 누르는 문단에 입힙니다') },
    ] },
    { tab: edit, group: t('찾기'), items: [
      { label: t('찾기·바꾸기'), icon: '🔍', run: () => H.openFind(), active: () => H.findOpen(), title: t('글자를 찾고 바꿉니다(본문과 표 칸)') },
    ] },
    { tab: edit, group: t('문단'), items: [
      { label: t('문단 나누기'), icon: '¶', run: () => H.splitPara(), disabled: noSel, title: t('입력칸의 커서 자리에서 문단을 둘로 나눕니다') },
      { label: t('앞 문단과 합치기'), icon: '⤒', run: () => H.mergePara(), disabled: noSel, title: t('이 문단을 앞 문단에 붙입니다') },
    ] },

    // ------------------------------------------------------------ 서식(고른 문단 전체에 적용)
    { tab: fmt, group: t('글자 모양'), items: [
      { kind: 'select', label: t('글꼴'), options: fontOptions, value: () => st().font, run: (v) => H.charFmt({ fontName: v }), width: 130, disabled: noSel },
      { kind: 'select', label: t('글자 크기'), options: sizeOptions, value: () => st().size || '', run: (v) => H.charFmt({ fontSize: Math.round(Number(v) * 100) }), width: 56, disabled: noSel },
      { label: t('굵게'), icon: 'B', run: () => H.toggleChar('bold'), active: () => st().bold, small: true, disabled: noSel },
      { label: t('기울임'), icon: 'I', run: () => H.toggleChar('italic'), active: () => st().italic, small: true, disabled: noSel },
      { label: t('밑줄'), icon: 'U', run: () => H.toggleChar('underline'), active: () => st().underline, small: true, disabled: noSel },
      { label: t('크게'), icon: 'A▲', run: () => H.sizeStep(1), small: true, disabled: noSel, title: t('글자 크게') },
      { label: t('작게'), icon: 'A▼', run: () => H.sizeStep(-1), small: true, disabled: noSel, title: t('글자 작게') },
      { label: t('취소선'), icon: 'S̶', run: () => H.toggleChar('strikethrough'), active: () => st().strike, small: true, disabled: noSel },
      { label: t('위 첨자'), icon: 'x²', run: () => H.charFmt({ superscript: !st().sup, subscript: false }), active: () => st().sup, small: true, disabled: noSel },
      { label: t('아래 첨자'), icon: 'x₂', run: () => H.charFmt({ subscript: !st().sub, superscript: false }), active: () => st().sub, small: true, disabled: noSel },
      { kind: 'color', label: t('글자 색'), icon: 'A', defaultColor: '#ff0000', color: () => st().color, run: (c) => H.charFmt({ textColor: c || '#000000' }), noneLabel: t('자동(검정)'), disabled: noSel },
      { kind: 'color', label: t('형광펜'), icon: '🖍', defaultColor: '#ffff00', color: () => st().shade, run: (c) => H.charFmt({ shadeColor: c || '#ffffff' }), noneLabel: t('형광펜 없음'), disabled: noSel, title: t('글자 음영 색') },
      { kind: 'menu', label: t('대/소문자 바꾸기'), icon: 'Aa', items: caseMenuItems((m) => H.changeCase(m)), small: true, disabled: noSel, title: t('입력칸에서 고른 영문 글자의 대/소문자를 바꿉니다') },
    ], row: true },
    { tab: fmt, group: t('문단 모양'), items: [
      alignBtn('왼쪽 맞춤', '⬅', 'left'),
      alignBtn('가운데 맞춤', '↔', 'center'),
      alignBtn('오른쪽 맞춤', '➡', 'right'),
      alignBtn('양쪽 맞춤', '☰', 'justify'),
      { kind: 'menu', label: t('줄 간격'), icon: '↕', items: () => SPACINGS.map((v) => ({ label: v + '%', active: () => st().spacing === v, run: () => H.paraFmt({ lineSpacing: v }) })), disabled: noSel },
      { label: t('들여쓰기'), icon: '⇥', run: () => H.indent(1), small: true, disabled: noSel, title: t('문단 왼쪽 여백을 늘립니다') },
      { label: t('내어쓰기'), icon: '⇤', run: () => H.indent(-1), small: true, disabled: noSel, title: t('문단 왼쪽 여백을 줄입니다') },
      { kind: 'menu', label: t('첫 줄'), icon: '↳', items: () => [[N_('첫 줄 들여쓰기'), 1000], [N_('첫 줄 내어쓰기'), -1000], [N_('첫 줄 보통'), 0]].map(([l, v]) => ({ label: t(l), run: () => H.paraFmt({ indent: v }) })), disabled: noSel },
    ], row: true },

    // ------------------------------------------------------------ 입력
    { tab: inp, group: t('표'), items: [
      { kind: 'grid', label: t('표'), icon: '▦', rows: 8, cols: 8, run: (r, c) => H.insertTable(r, c), title: t('고른 본문 문단 아래에 표를 넣습니다'), disabled: noBody },
    ] },
    { tab: inp, group: t('그림'), items: [
      { label: t('그림'), icon: '🖼', run: () => H.insertPicture(), disabled: noSel, title: t('PNG, JPEG, GIF 그림 넣기(본문 문단 끝 또는 고른 표 칸)') },
    ] },
    { tab: inp, group: t('기호'), items: [
      { kind: 'menu', label: t('날짜/시간'), icon: '📅', items: dateMenuItems((x) => H.insertString(x)), disabled: noSel, title: t('입력칸의 커서 자리에 날짜나 시각을 넣습니다') },
      { kind: 'menu', label: t('자주 쓰는 기호'), icon: '※', grid: 8, items: symbolMenuItems((x) => H.insertString(x)), disabled: noSel, title: t('입력칸의 커서 자리에 기호를 넣습니다') },
    ] },
    { tab: inp, group: t('주석'), items: [
      { label: t('각주'), icon: '¹', run: () => H.insertFootnote(), disabled: noBody, title: t('커서 자리에 각주 번호를 넣고 쪽 아래에 내용을 적습니다') },
      { label: t('메모'), icon: '🗨', run: () => H.insertMemo(), disabled: noBody, title: t('고른 글자(없으면 문단 전체)에 메모를 답니다') },
      { kind: 'menu', label: t('메모 목록'), icon: '☰', items: memoItems, disabled: () => !(H.memoList() || []).length, title: t('문서의 메모를 고치거나 지웁니다') },
    ] },
    { tab: inp, group: t('머리말/꼬리말'), items: [
      { kind: 'menu', label: t('머리말'), icon: '⎺', items: () => hfItems(true), title: t('쪽 위에 들어갈 글(모든 쪽, 홀수 쪽, 짝수 쪽)') },
      { kind: 'menu', label: t('꼬리말'), icon: '⎽', items: () => hfItems(false), title: t('쪽 아래에 들어갈 글(모든 쪽, 홀수 쪽, 짝수 쪽)') },
    ] },
    { tab: inp, group: t('쪽'), items: [
      { label: t('쪽 나누기'), icon: '⏎', run: () => H.pageBreak(), disabled: noBody, title: t('고른 문단 끝에서 쪽을 나눕니다') },
      { kind: 'menu', label: t('쪽 번호'), icon: '#', items: numItems, title: t('쪽 번호 위치(문서 전체)') },
    ] },

    // ------------------------------------------------------------ 표(표 칸을 골랐을 때만)
    { tab: tbl, group: t('행과 열'), ctx: true, show: () => !!st().cell, items: [
      { label: t('위에 행 넣기'), icon: '⤒', run: () => H.tableOp('rowAbove') },
      { label: t('아래에 행 넣기'), icon: '⤓', run: () => H.tableOp('rowBelow') },
      { label: t('왼쪽에 열 넣기'), icon: '⇤', run: () => H.tableOp('colLeft') },
      { label: t('오른쪽에 열 넣기'), icon: '⇥', run: () => H.tableOp('colRight') },
      { label: t('행 지우기'), icon: '⊖', run: () => H.tableOp('delRow'), disabled: () => !st().canDelRow },
      { label: t('열 지우기'), icon: '⊘', run: () => H.tableOp('delCol'), disabled: () => !st().canDelCol },
    ] },
    { tab: tbl, group: t('칸'), ctx: true, show: () => !!st().cell, items: [
      { kind: 'menu', label: t('칸 합치기'), icon: '⊞', items: () => [{ label: t('오른쪽 칸과 합치기'), run: () => H.tableOp('mergeRight') }, { label: t('아래 칸과 합치기'), run: () => H.tableOp('mergeDown') }] },
      { label: t('칸 나누기'), icon: '⊟', run: () => H.tableOp('split'), disabled: () => !st().merged, title: t('합쳐진 칸을 다시 나눕니다') },
    ] },

    // ------------------------------------------------------------ 쪽
    { tab: pg, group: t('용지'), items: [
      { kind: 'menu', label: t('용지 종류'), icon: '▭', items: paperItems },
      { label: t('세로'), icon: '▯', run: () => H.setPage({ landscape: false }), active: () => !st().landscape, small: true },
      { label: t('가로'), icon: '▭', run: () => H.setPage({ landscape: true }), active: () => !!st().landscape, small: true },
      { kind: 'menu', label: t('쪽 여백'), icon: '▣', items: marginItems },
    ], row: true },

    // ------------------------------------------------------------ 보기
    { tab: vw, group: t('보기 방식'), items: [
      { label: t('쪽 윤곽'), icon: '▤', run: () => H.setView('page'), active: () => H.view() === 'page', title: t('쪽 모양 그대로 보기') },
      { label: t('흐름 보기'), icon: '≡', run: () => H.setView('flow'), active: () => H.view() === 'flow', title: t('화면 폭에 맞춰 글을 다시 흘려 보기') },
    ] },
    { tab: vw, group: t('확대/축소'), items: [
      { label: t('확대'), icon: '＋', run: () => H.zoom(1), small: true, disabled: () => H.view() !== 'page' },
      { label: t('축소'), icon: '－', run: () => H.zoom(-1), small: true, disabled: () => H.view() !== 'page' },
      { label: t('폭 맞춤'), icon: '↔', run: () => H.zoom(0), disabled: () => H.view() !== 'page' },
    ] },
    { tab: vw, group: t('쪽 이동'), items: [
      { label: t('이전 쪽'), icon: '◀', run: () => H.go(-1), small: true, disabled: () => H.page() <= 0 },
      { label: t('다음 쪽'), icon: '▶', run: () => H.go(1), small: true, disabled: () => H.page() >= H.pages() - 1 },
    ] },
  ];
}
