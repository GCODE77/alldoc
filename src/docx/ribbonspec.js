// 워드 편집기 리본 정의(홈, 삽입, 레이아웃, 검토, 보기, 표 도구). 실제로 동작하는 명령만 넣는다.
// 항목 형식은 ribbon/ribboncore.js 의 설명을 따른다.
import { FONT_SIZES } from './fontsizes.js';
import { FONT_CHOICES } from './commands.js';
import { PAPER_NAMES } from './paper.js';
import { t } from '../common/i18n.js';
import { caseMenuItems, dateMenuItems, symbolMenuItems } from '../ribbon/textops.js';

export function buildRibbon(ed, C, view) {
  const st = () => ed.state();
  const home = t('홈');
  const ins = t('삽입');
  const lay = t('레이아웃');
  const rev = t('검토');
  const vw = t('보기');
  const tb = t('표 도구');
  const noSel = () => !st().has;

  const fontOptions = () => {
    const cur = st().font;
    const list = [...FONT_CHOICES];
    if (cur && !list.includes(cur)) list.unshift(cur);
    return list.map((n) => ({ value: n, label: n, css: "'" + n.replace(/[^\w\s\-가-힣]/g, '') + "'" }));
  };
  const sizeOptions = () => {
    const cur = st().size;
    const list = [...FONT_SIZES];
    if (cur && !list.includes(cur)) { list.push(cur); list.sort((a, b) => a - b); }
    return list.map((n) => ({ value: n, label: String(n) }));
  };
  const lineItems = [1, 1.15, 1.5, 2, 2.5, 3].map((v) => ({ label: String(v), run: () => C.lineSpacing(v) }));

  return [
    // ------------------------------------------------------------ 홈
    { tab: home, group: t('실행 취소'), items: [
      { label: t('실행취소'), icon: '↶', run: () => C.undo(), disabled: () => !ed.canUndo(), small: true },
      { label: t('다시실행'), icon: '↷', run: () => C.redo(), disabled: () => !ed.canRedo(), small: true },
    ] },
    { tab: home, group: t('클립보드'), items: [
      { label: t('붙여넣기'), icon: '📋', run: () => C.paste(), title: t('붙여넣기(Ctrl+V). 서식은 안전한 것만 남깁니다.') },
      { label: t('잘라내기'), icon: '✂', run: () => C.cut(), disabled: noSel },
      { label: t('복사'), icon: '⧉', run: () => C.copy(), disabled: noSel },
      { label: t('서식 복사'), icon: '🖌', run: () => C.formatPainter(), active: () => C.painterActive(), disabled: noSel, title: t('글자 서식을 복사해 다른 글자에 입힙니다') },
    ] },
    { tab: home, group: t('글꼴'), items: [
      { kind: 'select', label: t('글꼴'), options: fontOptions, value: () => st().font, run: (v) => C.fontName(v), width: 130, disabled: noSel },
      { kind: 'select', label: t('글자 크기'), options: sizeOptions, value: () => st().size || '', run: (v) => C.fontSize(Number(v)), width: 56, disabled: noSel },
      { label: t('크게'), icon: 'A▲', run: () => C.sizeStep(1), small: true, disabled: noSel, title: t('글자 크게') },
      { label: t('작게'), icon: 'A▼', run: () => C.sizeStep(-1), small: true, disabled: noSel, title: t('글자 작게') },
      { label: t('굵게'), icon: 'B', run: () => C.bold(), active: () => st().bold, small: true, disabled: noSel, title: t('굵게(Ctrl+B)') },
      { label: t('기울임'), icon: 'I', run: () => C.italic(), active: () => st().italic, small: true, disabled: noSel, title: t('기울임(Ctrl+I)') },
      { label: t('밑줄'), icon: 'U', run: () => C.underline(), active: () => st().underline, small: true, disabled: noSel, title: t('밑줄(Ctrl+U)') },
      { label: t('취소선'), icon: 'S̶', run: () => C.strike(), active: () => st().strike, small: true, disabled: noSel },
      { label: t('위 첨자'), icon: 'x²', run: () => C.sup(), active: () => st().sup, small: true, disabled: noSel },
      { label: t('아래 첨자'), icon: 'x₂', run: () => C.sub(), active: () => st().sub, small: true, disabled: noSel },
      { kind: 'color', label: t('글자색'), icon: 'A', defaultColor: '#ff0000', color: () => view.lastFore, run: (c) => { view.lastFore = c || view.lastFore; C.foreColor(c || '#000000'); }, noneLabel: t('자동(검정)'), disabled: noSel },
      { kind: 'color', label: t('형광펜'), icon: '🖍', defaultColor: '#ffff00', color: () => view.lastHl, run: (c) => { if (c) view.lastHl = c; C.highlight(c); }, noneLabel: t('형광펜 없음'), disabled: noSel },
      { label: t('서식 지우기'), icon: '⌫', run: () => C.clearFormat(), disabled: noSel, small: true, title: t('글자와 문단 서식을 지우고 본문으로 되돌립니다') },
      { kind: 'menu', label: t('대/소문자 바꾸기'), icon: 'Aa', items: caseMenuItems((m) => C.changeCase(m)), small: true, disabled: noSel, title: t('고른 영문 글자의 대/소문자를 바꿉니다') },
    ], row: true },
    { tab: home, group: t('문단'), items: [
      { label: t('글머리 기호'), icon: '•≡', run: () => C.list('bullet'), active: () => st().list === 'bullet', small: true, disabled: noSel },
      { label: t('번호 목록'), icon: '1.≡', run: () => C.list('number'), active: () => st().list === 'number', small: true, disabled: noSel },
      { label: t('내어쓰기'), icon: '⇤', run: () => C.indent(-1), small: true, disabled: noSel, title: t('들여쓰기 줄이기') },
      { label: t('들여쓰기'), icon: '⇥', run: () => C.indent(1), small: true, disabled: noSel },
      { label: t('왼쪽 맞춤'), icon: '⬅', run: () => C.align('left'), active: () => st().jc === 'left', small: true, disabled: noSel },
      { label: t('가운데 맞춤'), icon: '↔', run: () => C.align('center'), active: () => st().jc === 'center', small: true, disabled: noSel },
      { label: t('오른쪽 맞춤'), icon: '➡', run: () => C.align('right'), active: () => st().jc === 'right', small: true, disabled: noSel },
      { label: t('양쪽 맞춤'), icon: '☰', run: () => C.align('both'), active: () => st().jc === 'both', small: true, disabled: noSel },
      { kind: 'menu', label: t('줄 간격'), icon: '↕', items: lineItems, disabled: noSel },
      { kind: 'menu', label: t('문단 간격'), icon: '⇕', items: [
        { label: t('앞 간격 12pt 넣기'), run: () => C.spacing('before') },
        { label: t('뒤 간격 12pt 넣기'), run: () => C.spacing('after') },
        { label: t('앞뒤 간격 없애기'), run: () => C.spacing('none') },
      ], disabled: noSel },
      { kind: 'color', label: t('문단 음영'), icon: '▤', defaultColor: '#d9d9d9', color: () => view.lastShade, run: (c) => { if (c) view.lastShade = c; C.paraShade(c); }, noneLabel: t('음영 없음'), disabled: noSel },
    ], row: true },
    { tab: home, group: t('스타일'), items: [
      { label: t('본문'), icon: '¶', run: () => C.setStyle('normal'), active: () => C.styleKeyOf(st().style) === 'normal', disabled: noSel, title: t('본문 스타일') },
      { label: t('제목 1'), icon: 'H1', run: () => C.setStyle('h1'), active: () => C.styleKeyOf(st().style) === 'h1', disabled: noSel },
      { label: t('제목 2'), icon: 'H2', run: () => C.setStyle('h2'), active: () => C.styleKeyOf(st().style) === 'h2', disabled: noSel },
      { label: t('제목 3'), icon: 'H3', run: () => C.setStyle('h3'), active: () => C.styleKeyOf(st().style) === 'h3', disabled: noSel },
      { kind: 'select', label: t('스타일'), options: () => C.styleOptions(), value: () => C.styleKeyOf(st().style), run: (v) => C.setStyle(v), width: 100, disabled: noSel },
    ] },
    { tab: home, group: t('편집'), items: [
      { label: t('찾기/바꾸기'), icon: '🔍', run: () => view.openFind(false), active: () => view.findOpen(), title: t('찾기(Ctrl+F), 바꾸기(Ctrl+H)') },
      { label: t('모두 선택'), icon: '⬚', run: () => C.selectAll(), title: t('문서 전체를 고릅니다(Ctrl+A)') },
    ] },

    // ------------------------------------------------------------ 삽입
    { tab: ins, group: t('표'), items: [
      { kind: 'grid', label: t('표'), icon: '▦', rows: 8, cols: 8, run: (r, c) => C.insertTable(r, c), disabled: noSel, title: t('행과 열 수를 골라 표를 넣습니다') },
    ] },
    { tab: ins, group: t('그림'), items: [
      { label: t('그림'), icon: '🖼', run: () => C.insertImage(), disabled: noSel, title: t('PNG, JPEG, GIF 그림 넣기') },
    ] },
    { tab: ins, group: t('도형'), items: [
      { kind: 'menu', label: t('도형'), icon: '◇', items: [
        { label: t('사각형'), run: () => C.insertShape('rect') },
        { label: t('타원'), run: () => C.insertShape('ellipse') },
        { label: t('화살표'), run: () => C.insertShape('arrow') },
        { label: t('둥근 사각형'), run: () => C.insertShape('roundrect') },
        { label: t('삼각형'), run: () => C.insertShape('triangle') },
        { label: t('별'), run: () => C.insertShape('star') },
        { label: t('선'), run: () => C.insertShape('line') },
      ], disabled: noSel, title: t('도형을 넣습니다. 끌어서 옮기고 오른쪽 아래 모서리로 크기를 바꿉니다') },
      { label: t('글상자'), icon: '▭', run: () => C.insertShape('textbox'), disabled: noSel },
    ] },
    { tab: ins, group: t('링크'), items: [
      { label: t('링크'), icon: '🔗', run: () => C.link(), disabled: noSel, title: t('링크 넣기(Ctrl+K)') },
      { label: t('링크 해제'), icon: '⛓', run: () => C.unlink(), disabled: () => !st().link, small: true },
    ] },
    { tab: ins, group: t('나누기'), items: [
      { label: t('쪽 나누기'), icon: '⤓', run: () => C.pageBreak(), disabled: noSel },
      { label: t('가로줄'), icon: '―', run: () => C.hrule(), disabled: noSel },
    ] },
    { tab: ins, group: t('기호'), items: [
      { label: t('특수문자'), icon: 'Ω', run: () => C.specialChar(), disabled: noSel },
      { kind: 'menu', label: t('날짜/시간'), icon: '📅', items: dateMenuItems((x) => C.insertText(x)), disabled: noSel, title: t('오늘 날짜나 지금 시각을 커서 자리에 넣습니다') },
      { kind: 'menu', label: t('자주 쓰는 기호'), icon: '※', grid: 8, items: symbolMenuItems((x) => C.insertText(x)), disabled: noSel },
    ] },
    { tab: ins, group: t('머리글/바닥글'), items: [
      { label: t('머리글/바닥글'), icon: '▭', run: () => C.headerFooter(), title: t('머리글과 바닥글 글자, 쪽 번호') },
    ] },

    // ------------------------------------------------------------ 레이아웃
    { tab: lay, group: t('쪽 설정'), items: [
      { kind: 'menu', label: t('용지 크기'), icon: '📄', items: () => C.paperOptions().map((o) => ({ label: o.label, run: () => C.setPaper(o.name), active: () => C.pageInfo().paper === o.name })) },
      { kind: 'menu', label: t('용지 방향'), icon: '⟳', items: [
        { label: t('세로'), run: () => C.setOrientation(false), active: () => !C.pageInfo().landscape },
        { label: t('가로'), run: () => C.setOrientation(true), active: () => C.pageInfo().landscape },
      ] },
      { kind: 'menu', label: t('여백'), icon: '▢', items: () => C.marginPresets().map((m) => ({ label: ({ normal: t('보통'), narrow: t('좁게'), moderate: t('약간 좁게'), wide: t('넓게') })[m.id] + ' (' + m.top + ' / ' + m.left + ' cm)', run: () => C.setMargins(m) })) },
      { label: t('쪽 설정'), icon: '⚙', run: () => C.pageSetup(), title: t('용지, 방향, 여백을 숫자로 정하기') },
    ] },
    { tab: lay, group: t('단'), items: [
      { kind: 'menu', label: t('단'), icon: '▥', items: [1, 2, 3].map((n) => ({ label: t('{n}단', { n }), run: () => C.setCols(n), active: () => C.colsNum() === n })), title: t('커서가 있는 구역을 여러 단으로 나눕니다') },
      { kind: 'menu', label: t('나누기'), icon: '⤓', items: [
        { label: t('구역 나누기: 다음 쪽부터'), run: () => C.sectionBreak('nextPage') },
        { label: t('구역 나누기: 이어서'), run: () => C.sectionBreak('continuous') },
        { label: t('구역 나누기: 짝수 쪽부터'), run: () => C.sectionBreak('evenPage') },
        { label: t('구역 나누기: 홀수 쪽부터'), run: () => C.sectionBreak('oddPage') },
      ], disabled: noSel, title: t('커서 자리에서 구역을 나눕니다. 구역마다 단을 따로 정할 수 있습니다') },
    ] },
    { tab: lay, group: t('쪽 배경'), items: [
      { kind: 'menu', label: t('워터마크'), icon: '⌗', items: () => [
        { label: t('초안'), run: () => C.setWatermark(t('초안')), active: () => C.watermarkText() === t('초안') },
        { label: t('대외비'), run: () => C.setWatermark(t('대외비')), active: () => C.watermarkText() === t('대외비') },
        { label: t('사용자 지정...'), run: () => C.customWatermark() },
        { label: t('그림 워터마크(흐리게)...'), run: () => C.pictureWatermark(true) },
        { label: t('그림 워터마크(원래 색)...'), run: () => C.pictureWatermark(false) },
        { sep: true, label: '-' },
        { label: t('워터마크 지우기'), run: () => C.setWatermark(null), disabled: () => !C.watermarkText() && !C.hasPictureWm() },
      ], title: t('쪽 가운데에 비스듬한 회색 글을 넣습니다') },
    ] },

    // ------------------------------------------------------------ 검토
    { tab: rev, group: t('교정'), items: [
      { label: t('글자 수'), icon: '123', run: () => C.wordCount() },
    ] },
    { tab: rev, group: t('메모'), items: [
      { label: t('메모 보기'), icon: '💬', run: () => C.comments(), title: t('문서의 메모를 읽기만 합니다') },
    ] },

    // ------------------------------------------------------------ 보기
    { tab: vw, group: t('문서 보기'), items: [
      { label: t('쪽 보기'), icon: '📃', run: () => { C.setMode('page'); view.stateChanged(); }, active: () => ed.mode === 'page' },
      { label: t('웹 보기'), icon: '🌐', run: () => { C.setMode('web'); view.stateChanged(); }, active: () => ed.mode === 'web' },
      { label: t('눈금자'), icon: '📏', run: () => C.toggleRuler(), active: () => !!ed.rulerOn, disabled: () => ed.mode !== 'page' },
    ] },
    { tab: vw, group: t('창'), items: [
      { label: t('분할 보기'), icon: '⬓', run: () => C.toggleSplit(), active: () => C.splitOn(), title: t('같은 문서를 위아래 두 창으로 봅니다. 누른 창에서 고치고 다른 창에는 바로 보입니다') },
    ] },
    { tab: vw, group: t('확대/축소'), items: [
      { label: t('확대'), icon: '＋', run: () => C.zoomIn() },
      { label: t('축소'), icon: '－', run: () => C.zoomOut() },
      { label: t('100%'), icon: '1:1', run: () => C.zoomReset() },
      { label: t('폭 맞춤'), icon: '↔', run: () => C.zoomFit(), disabled: () => ed.mode !== 'page' },
    ] },

    // ------------------------------------------------------------ 도형 서식(도형을 골랐을 때만)
    { tab: t('도형 서식'), ctx: true, show: () => C.hasShape(), group: t('도형 스타일'), items: [
      { kind: 'color', label: t('채우기'), icon: '◼', defaultColor: '#4472c4', color: () => view.lastShFill || '#4472c4', run: (c) => { if (c) view.lastShFill = c; C.shapeFill(c); }, noneLabel: t('채우기 없음') },
      { kind: 'color', label: t('윤곽선'), icon: '▢', defaultColor: '#2f528f', color: () => view.lastShLine || '#2f528f', run: (c) => { if (c) view.lastShLine = c; C.shapeLine(c); }, noneLabel: t('윤곽선 없음') },
      { label: t('도형 글'), icon: 'T', run: () => C.shapeText(), title: t('도형 안의 글을 고칩니다(두 번 눌러도 됩니다)') },
      { label: t('크기'), icon: '⤡', run: () => C.shapeSize() },
      { label: t('도형 지우기'), icon: '🗑', run: () => C.shapeDelete() },
    ] },
    { tab: t('도형 서식'), ctx: true, show: () => C.hasShape(), group: t('정렬'), items: [
      { kind: 'menu', label: t('회전'), icon: '⟳', items: [
        { label: t('오른쪽으로 90도 회전'), run: () => C.shapeRotate(90) },
        { label: t('왼쪽으로 90도 회전'), run: () => C.shapeRotate(-90) },
        { label: t('회전 각도...'), run: () => C.shapeRotateDialog() },
        { label: t('회전 없애기'), run: () => C.shapeRotate(0, true) },
      ], disabled: () => !C.canRotate(), title: t('도형 위 동그란 손잡이를 끌어도 돌릴 수 있습니다') },
      { kind: 'menu', label: t('뒤집기'), icon: '⇋', items: [
        { label: t('좌우 뒤집기'), run: () => C.flipShape('h') },
        { label: t('상하 뒤집기'), run: () => C.flipShape('v') },
      ], disabled: () => !C.canFlip(), title: t('고른 도형을 좌우 또는 상하로 뒤집습니다(선은 방향이 바뀝니다)') },
      { label: t('그룹'), icon: '⧉', run: () => C.groupShapes(), disabled: () => !C.canGroup(), title: t('Shift 를 누른 채 도형을 여러 개 고른 뒤 하나로 묶습니다') },
      { label: t('그룹 해제'), icon: '⧈', run: () => C.ungroupShapes(), disabled: () => !C.canUngroup() },
    ] },
    // ------------------------------------------------------------ 표 도구(표 안에 있을 때만)
    { tab: tb, ctx: true, show: () => st().inTable, group: t('행/열'), items: [
      { label: t('위에 행 넣기'), icon: '⬒', run: () => C.rowAbove() },
      { label: t('아래에 행 넣기'), icon: '⬓', run: () => C.rowBelow() },
      { label: t('왼쪽에 열 넣기'), icon: '◧', run: () => C.colLeft() },
      { label: t('오른쪽에 열 넣기'), icon: '◨', run: () => C.colRight() },
      { label: t('행 지우기'), icon: '⊟', run: () => C.rowDelete() },
      { label: t('열 지우기'), icon: '⊟', run: () => C.colDelete() },
      { label: t('표 지우기'), icon: '🗑', run: () => C.tableDelete() },
    ] },
    { tab: tb, ctx: true, show: () => st().inTable, group: t('칸'), items: [
      { label: t('칸 합치기'), icon: '⊞', run: () => C.merge(), title: t('끌어서 고른 칸들을 하나로 합칩니다') },
      { label: t('칸 나누기'), icon: '⊡', run: () => C.split(), title: t('합쳐진 칸을 원래대로 나눕니다') },
      { kind: 'color', label: t('칸 배경'), icon: '▧', defaultColor: '#ffe699', color: () => view.lastCell, run: (c) => { if (c) view.lastCell = c; C.cellShade(c); }, noneLabel: t('배경 없음') },
    ] },
    { tab: tb, ctx: true, show: () => st().inTable, group: t('테두리'), items: [
      { kind: 'menu', label: t('테두리'), icon: '▦', items: [
        { label: t('모든 테두리'), run: () => C.borders('all') },
        { label: t('바깥 테두리'), run: () => C.borders('outer') },
        { label: t('위쪽 테두리'), run: () => C.borders('top') },
        { label: t('아래쪽 테두리'), run: () => C.borders('bottom') },
        { label: t('왼쪽 테두리'), run: () => C.borders('left') },
        { label: t('오른쪽 테두리'), run: () => C.borders('right') },
        { sep: true, label: '-' },
        { label: t('테두리 없음'), run: () => C.borders('none') },
      ] },
    ] },
  ];
}

export { PAPER_NAMES };
