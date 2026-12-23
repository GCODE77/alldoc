// 슬라이드 편집기 리본 정의(홈, 삽입, 디자인, 슬라이드 쇼, 보기). 실제로 동작하는 명령만 넣는다. 항목 형식은 ribbon/ribboncore.js 설명을 따른다.
import { FONT_SIZES, stepFontSize } from '../docx/fontsizes.js';
import { INSERT_SHAPES } from './dml.js';
import { SLIDE_SIZE_PRESETS, matchSlideSizePreset, presetSize } from './slidesize.js';
import { N_, t } from '../common/i18n.js';
import { THEME_PALETTES, ANIM_KINDS, EXIT_KINDS, EMPH_KINDS, PATH_DIRS } from './themeanim.js';
import { caseMenuItems, dateMenuItems, symbolMenuItems } from '../ribbon/textops.js';

const FONTS = ['맑은 고딕', '나눔고딕', '굴림', '돋움', '바탕', '궁서', 'Arial', 'Calibri', 'Times New Roman', 'Courier New', 'Verdana', 'Georgia'];

export function buildRibbon(E, view) {
  let memo = null;
  let memoAt = 0;
  const st = () => {
    const now = performance.now();
    if (!memo || now - memoAt > 40) { memo = E.state(); memoAt = now; }
    return memo;
  };
  const home = t('홈');
  const ins = t('삽입');
  const des = t('디자인');
  const show = t('슬라이드 쇼');
  const vw = t('보기');
  const noSel = () => !st().has;
  const noShape = () => E.selCount === 0;
  const fontOptions = () => {
    const cur = st().font;
    const list = [...FONTS];
    if (cur && !list.includes(cur)) list.unshift(cur);
    return list.map((n) => ({ value: n, label: n, css: "'" + n.replace(/[^\w\s\-가-힣]/g, '') + "'" }));
  };
  const sizeOptions = () => {
    const cur = st().size;
    const list = [...FONT_SIZES];
    if (cur && !list.includes(cur)) { list.push(cur); list.sort((a, b) => a - b); }
    return list.map((n) => ({ value: n, label: String(n) }));
  };
  const layoutItems = (fn) => () => E.deck.layouts().map((l) => ({ label: l.name, run: () => fn(l.path), active: () => E.currentLayout() === l.path }));
  const sizeItems = () => {
    const cur = matchSlideSizePreset(E.deck.size);
    const portrait = E.deck.size.cy > E.deck.size.cx;
    const label = { '16:9': N_('와이드스크린 (16:9)'), '4:3': N_('표준 (4:3)'), A4: N_('A4 용지'), A3: N_('A3 용지') };
    return Object.keys(SLIDE_SIZE_PRESETS).map((k) => ({ label: t(label[k]), active: () => cur === k, run: () => { const s = presetSize(k, portrait); return E.setSize(s.cx, s.cy); } }));
  };
  const align = (how) => () => E.align2(how);
  const shapeItems = () => INSERT_SHAPES.map((s) => ({ label: t(s.label), run: () => E.insertShape(s.prst) }));
  const noFmt = () => noSel();
  const dashes = [[N_('실선'), ''], [N_('점선'), 'sysDot'], [N_('파선'), 'dash'], [N_('긴 파선'), 'lgDash'], [N_('일점 쇄선'), 'dashDot']];

  return [
    // ------------------------------------------------------------ 홈
    { tab: home, group: t('실행 취소'), items: [
      { label: t('실행취소'), icon: '↶', run: () => E.undo(), disabled: () => !E.canUndo(), small: true },
      { label: t('다시실행'), icon: '↷', run: () => E.redo(), disabled: () => !E.canRedo(), small: true },
    ] },
    { tab: home, group: t('클립보드'), items: [
      { label: t('붙여넣기'), icon: '📋', run: () => E.paste(), title: t('붙여넣기(Ctrl+V). 이 앱에서 복사한 개체나 그림, 글을 붙입니다.') },
      { label: t('잘라내기'), icon: '✂', run: () => E.cut(), disabled: noShape },
      { label: t('복사'), icon: '⧉', run: () => E.copy(), disabled: noShape },
      { label: t('복제'), icon: '⎘', run: () => E.duplicate(), disabled: noShape, title: t('선택한 개체를 복제합니다(Ctrl+D)') },
      { label: t('서식 복사'), icon: '🖌', run: () => E.copyFormat(), active: () => E.painting(), disabled: noSel, title: t('글자와 도형의 서식을 복사해 다음에 누르는 개체에 입힙니다') },
    ] },
    { tab: home, group: t('슬라이드'), items: [
      { label: t('새 슬라이드'), icon: '＋', run: () => E.newSlide(), title: t('현재 슬라이드와 같은 레이아웃으로 새 슬라이드를 아래에 넣습니다') },
      { kind: 'menu', label: t('레이아웃'), icon: '▤', items: layoutItems((p) => E.setLayout(p)), title: t('현재 슬라이드의 레이아웃 바꾸기') },
      { kind: 'menu', label: t('레이아웃으로 새 슬라이드'), icon: '▥', items: layoutItems((p) => E.newSlide(p)) },
      { label: t('슬라이드 복제'), icon: '❐', run: () => E.duplicateSlide() },
      { label: t('슬라이드 삭제'), icon: '🗑', run: () => E.deleteSlide(), disabled: () => E.deck.count <= 1 },
      { label: t('슬라이드 숨기기'), icon: '👁', run: () => E.toggleHidden(), active: () => E.deck.isHidden(E.cur), title: t('쇼에서 이 슬라이드를 건너뜁니다') },
      { label: t('위로'), icon: '▲', run: () => E.moveSlide(E.cur, E.cur - 1), disabled: () => E.cur <= 0, small: true, title: t('슬라이드를 위로 옮기기') },
      { label: t('아래로'), icon: '▼', run: () => E.moveSlide(E.cur, E.cur + 1), disabled: () => E.cur >= E.deck.count - 1, small: true, title: t('슬라이드를 아래로 옮기기') },
    ], row: true },
    { tab: home, group: t('글꼴'), items: [
      { kind: 'select', label: t('글꼴'), options: fontOptions, value: () => st().font, run: (v) => E.fontName(v), width: 130, disabled: noSel },
      { kind: 'select', label: t('글자 크기'), options: sizeOptions, value: () => st().size || '', run: (v) => E.fontSize(Number(v)), width: 56, disabled: noSel },
      { label: t('크게'), icon: 'A▲', run: () => E.sizeStep(1, stepFontSize), small: true, disabled: noSel, title: t('글자 크게') },
      { label: t('작게'), icon: 'A▼', run: () => E.sizeStep(-1, stepFontSize), small: true, disabled: noSel, title: t('글자 작게') },
      { label: t('굵게'), icon: 'B', run: () => E.bold(), active: () => st().bold, small: true, disabled: noSel, title: t('굵게(Ctrl+B)') },
      { label: t('기울임'), icon: 'I', run: () => E.italic(), active: () => st().italic, small: true, disabled: noSel, title: t('기울임(Ctrl+I)') },
      { label: t('밑줄'), icon: 'U', run: () => E.underline(), active: () => st().underline, small: true, disabled: noSel, title: t('밑줄(Ctrl+U)') },
      { label: t('취소선'), icon: 'S̶', run: () => E.strike(), active: () => st().strike, small: true, disabled: noSel },
      { label: t('위 첨자'), icon: 'x²', run: () => E.sup(), active: () => st().sup, small: true, disabled: noSel },
      { label: t('아래 첨자'), icon: 'x₂', run: () => E.sub(), active: () => st().sub, small: true, disabled: noSel },
      { kind: 'color', label: t('글자색'), icon: 'A', defaultColor: '#ff0000', color: () => view.lastFore, run: (c) => { if (c) view.lastFore = c; E.textColor(c || '#000000'); }, noneLabel: t('자동(검정)'), disabled: noSel },
      { kind: 'color', label: t('형광펜'), icon: '🖍', defaultColor: '#ffff00', color: () => view.lastHl, run: (c) => { if (c) view.lastHl = c; E.highlight(c); }, noneLabel: t('형광펜 없음'), disabled: noSel },
      { label: t('서식 지우기'), icon: '⌫', run: () => E.clearFormat(), disabled: noSel, small: true, title: t('글자 굵기, 기울임, 크기 등 지정한 서식을 지웁니다') },
      { kind: 'menu', label: t('대/소문자 바꾸기'), icon: 'Aa', items: caseMenuItems((m) => E.changeCase(m)), small: true, disabled: noSel, title: t('고른 영문 글자의 대/소문자를 바꿉니다') },
    ], row: true },
    { tab: home, group: t('문단'), items: [
      { label: t('글머리 기호'), icon: '•≡', run: () => E.bullet('dot'), active: () => st().list === 'bullet', small: true, disabled: noSel },
      { label: t('번호 목록'), icon: '1.≡', run: () => E.bullet('number'), active: () => st().list === 'number', small: true, disabled: noSel },
      { label: t('내어쓰기'), icon: '⇤', run: () => E.indent(-1), small: true, disabled: noSel, title: t('수준 올리기') },
      { label: t('들여쓰기'), icon: '⇥', run: () => E.indent(1), small: true, disabled: noSel, title: t('수준 내리기') },
      { label: t('왼쪽 맞춤'), icon: '⬅', run: () => E.align('l'), active: () => st().jc === 'l', small: true, disabled: noSel },
      { label: t('가운데 맞춤'), icon: '↔', run: () => E.align('ctr'), active: () => st().jc === 'ctr', small: true, disabled: noSel },
      { label: t('오른쪽 맞춤'), icon: '➡', run: () => E.align('r'), active: () => st().jc === 'r', small: true, disabled: noSel },
      { label: t('양쪽 맞춤'), icon: '☰', run: () => E.align('just'), active: () => st().jc === 'just', small: true, disabled: noSel },
      { kind: 'menu', label: t('줄 간격'), icon: '↕', items: [1, 1.15, 1.5, 2, 3].map((v) => ({ label: String(v), run: () => E.lineSpacing(v) })), disabled: noSel },
    ], row: true },
    { tab: home, group: t('도형 서식'), items: [
      { kind: 'color', label: t('도형 채우기'), icon: '◼', defaultColor: '#4472c4', color: () => E.shapeStyleState().fill, run: (c) => { if (c) view.lastFill = c; E.fillColor(c); }, noneLabel: t('채우기 없음'), disabled: () => noShape() || !E.shapeStyleState().canFill },
      { kind: 'color', label: t('도형 윤곽선'), icon: '▢', defaultColor: '#1f3864', color: () => E.shapeStyleState().line, run: (c) => E.lineColor(c), noneLabel: t('윤곽선 없음'), disabled: noShape },
      { kind: 'menu', label: t('윤곽선 두께'), icon: '═', items: [0.5, 1, 2, 3, 4.5, 6].map((w) => ({ label: w + ' pt', run: () => E.lineWidth(w) })), disabled: noShape },
      { kind: 'menu', label: t('윤곽선 종류'), icon: '┅', items: dashes.map(([l, v]) => ({ label: t(l), run: () => E.lineDash(v) })), disabled: noShape },
    ] },
    { tab: home, group: t('정렬'), items: [
      { kind: 'menu', label: t('맞춤'), icon: '⫴', items: [
        { label: t('왼쪽 맞춤'), run: align('left') }, { label: t('가운데 맞춤'), run: align('center') }, { label: t('오른쪽 맞춤'), run: align('right') },
        { sep: true, label: '-' },
        { label: t('위쪽 맞춤'), run: align('top') }, { label: t('중간 맞춤'), run: align('middle') }, { label: t('아래쪽 맞춤'), run: align('bottom') },
        { sep: true, label: '-' },
        { label: t('가로 간격 동일'), run: align('distH') }, { label: t('세로 간격 동일'), run: align('distV') },
      ], disabled: noShape, title: t('개체 하나는 슬라이드 기준, 여러 개는 선택 범위 기준으로 맞춥니다') },
      { kind: 'menu', label: t('순서'), icon: '⧉', items: [
        { label: t('맨 앞으로'), run: () => E.arrange('front') }, { label: t('앞으로'), run: () => E.arrange('forward') },
        { label: t('뒤로'), run: () => E.arrange('backward') }, { label: t('맨 뒤로'), run: () => E.arrange('back') },
      ], disabled: noShape },
      { kind: 'menu', label: t('회전'), icon: '⟳', items: [
        { label: t('오른쪽으로 90도'), run: () => E.rotate90() }, { label: t('왼쪽으로 90도'), run: () => E.rotateLeft90() }, { label: t('좌우 대칭'), run: () => E.flip('h') }, { label: t('상하 대칭'), run: () => E.flip('v') },
      ], disabled: noShape },
      { label: t('개체 삭제'), icon: '⌦', run: () => E.deleteShapes(), disabled: noShape },
      { label: t('모두 선택'), icon: '⬚', run: () => E.selectAll(), title: t('이 슬라이드의 개체를 모두 고릅니다') },
    ] },

    // ------------------------------------------------------------ 삽입
    { tab: ins, group: t('슬라이드'), items: [
      { label: t('새 슬라이드'), icon: '＋', run: () => E.newSlide() },
    ] },
    { tab: ins, group: t('표'), items: [
      { kind: 'grid', label: t('표'), icon: '▦', rows: 8, cols: 8, run: (r, c) => E.insertTable(r, c), title: t('행과 열 수를 골라 표를 넣습니다') },
    ] },
    { tab: ins, group: t('이미지'), items: [
      { label: t('그림'), icon: '🖼', run: () => E.insertPicture(), title: t('PNG, JPEG, GIF 그림 넣기') },
    ] },
    { tab: ins, group: t('텍스트'), items: [
      { label: t('글상자'), icon: '🅣', run: () => E.insertTextBox() },
    ] },
    { tab: ins, group: t('기호'), items: [
      { kind: 'menu', label: t('날짜/시간'), icon: '📅', items: dateMenuItems((x) => E.insertText(x)), disabled: () => !E.editing(), title: t('글상자 안을 고치는 중에 커서 자리에 날짜나 시각을 넣습니다') },
      { kind: 'menu', label: t('자주 쓰는 기호'), icon: '※', grid: 8, items: symbolMenuItems((x) => E.insertText(x)), disabled: () => !E.editing(), title: t('글상자 안을 고치는 중에 커서 자리에 기호를 넣습니다') },
    ] },
    { tab: ins, group: t('도형'), items: [
      { kind: 'menu', label: t('도형'), icon: '◇', items: shapeItems },
    ] },

    // ------------------------------------------------------------ 디자인
    { tab: des, group: t('슬라이드 크기'), items: [
      { kind: 'menu', label: t('슬라이드 크기'), icon: '▭', items: sizeItems, title: t('크기를 바꾸면 모든 개체가 비율을 유지하며 가운데로 맞춰집니다') },
    ] },
    { tab: des, group: t('배경'), items: [
      { kind: 'color', label: t('배경 색'), icon: '▨', defaultColor: '#ffffff', color: () => view.lastBg, run: (c) => { if (c) view.lastBg = c; E.setBackground(c, false); }, noneLabel: t('배경 지정 지우기') },
      { kind: 'color', label: t('모든 슬라이드 배경'), icon: '▩', defaultColor: '#ffffff', color: () => view.lastBg, run: (c) => { if (c) view.lastBg = c; E.setBackground(c, true); }, noneLabel: t('모든 배경 지정 지우기') },
    ] },

    { tab: des, group: t('테마 색'), items: [
      { kind: 'menu', label: t('테마 색'), icon: '🎨', items: () => THEME_PALETTES.map((p) => ({ label: t(p.label), run: () => E.setThemePalette(p.key) })), title: t('모든 슬라이드의 테마 색 12가지를 미리 정한 색 묶음으로 바꿉니다') },
      { label: t('색 하나씩'), icon: '🖌', run: () => E.pickThemeColors(), title: t('테마 색 12자리를 하나씩 골라 모든 슬라이드에 적용합니다') },
    ] },

    // ------------------------------------------------------------ 애니메이션(35B)
    { tab: t('애니메이션'), group: t('나타내기 효과'), items: [
      ...ANIM_KINDS.map((k) => ({ label: t(k.label), icon: k.key === 'appear' ? '✦' : k.key === 'fade' ? '◐' : '⇡', run: () => E.setAnim(k.key), active: () => E.animKind() === k.key, disabled: () => !E.canAnim(), title: t('고른 개체가 클릭할 때 나타나게 합니다') })),
      { label: t('애니메이션 없음'), icon: '⊘', run: () => E.setAnim(null), disabled: () => !E.canAnim() || !E.animKind(), title: t('고른 개체의 나타내기 효과를 뺍니다') },
    ] },
    { tab: t('애니메이션'), group: t('끝내기 효과'), items: [
      ...EXIT_KINDS.map((k) => ({ label: t(k.label), icon: k.key === 'disappear' ? '✧' : '◑', run: () => E.setExit(k.key), active: () => E.exitKind() === k.key, disabled: () => !E.canAnim(), title: t('고른 개체가 클릭할 때 사라지게 합니다') })),
      { label: t('끝내기 없음'), icon: '⊘', run: () => E.setExit(null), disabled: () => !E.canAnim() || !E.exitKind(), title: t('고른 개체의 끝내기 효과를 뺍니다') },
    ] },
    { tab: t('애니메이션'), group: t('강조 효과'), items: [
      ...EMPH_KINDS.map((k) => ({ label: t(k.label), icon: k.key === 'pulse' ? '◎' : k.key === 'spin' ? '⟳' : k.key === 'fontClr' ? 'A' : '🎨', run: () => E.setEmph(k.key), active: () => E.emphKind() === k.key, disabled: () => !E.canAnim(), title: t('고른 개체를 클릭할 때 강조합니다(색은 애니메이션 창에서 바꿉니다)') })),
      { label: t('강조 없음'), icon: '⊘', run: () => E.setEmph(null), disabled: () => !E.canAnim() || !E.emphKind(), title: t('고른 개체의 강조 효과를 뺍니다') },
    ] },
    { tab: t('애니메이션'), group: t('이동 경로'), items: [
      { kind: 'menu', label: t('이동 경로'), icon: '↝', disabled: () => !E.canAnim(), title: t('고른 개체를 클릭할 때 곧게 또는 호를 그리며 옮깁니다'), items: () => [...PATH_DIRS.map((d) => ({ label: t(d.label), title: d.bend == null ? t('고른 개체를 클릭할 때 위, 아래, 왼쪽, 오른쪽으로 곧게 옮깁니다') : undefined, run: () => E.setPath(d.key), active: () => E.pathDir() === d.key })), { label: t('이동 경로 없음'), run: () => E.setPath(null) }] },
    ] },
    { tab: t('애니메이션'), group: t('고급 애니메이션'), items: [
      { label: t('애니메이션 창'), icon: '☰', run: () => E.toggleAnimPane(), active: () => E.animPaneOpen(), title: t('이 슬라이드의 효과 순서, 시작 방식, 길이, 방향을 고치는 창을 엽니다') },
    ] },
    { tab: t('애니메이션'), group: t('미리 보기'), items: [
      { label: t('현재 슬라이드 쇼'), icon: '▷', run: () => view.startShow(E.cur), title: t('지금 슬라이드부터 쇼를 열어 효과를 확인합니다(클릭할 때마다 하나씩 나타남)') },
    ] },

    // ------------------------------------------------------------ 슬라이드 쇼
    { tab: show, group: t('쇼 시작'), items: [
      { label: t('처음부터'), icon: '▶', run: () => view.startShow(0), title: t('첫 슬라이드부터 쇼 시작(F5)') },
      { label: t('현재 슬라이드부터'), icon: '▷', run: () => view.startShow(E.cur), title: t('지금 슬라이드부터 쇼 시작(Shift+F5)') },
    ] },

    // ------------------------------------------------------------ 보기
    { tab: vw, group: t('확대/축소'), items: [
      { label: t('확대'), icon: '＋', run: () => E.zoomIn() },
      { label: t('축소'), icon: '－', run: () => E.zoomOut() },
      { label: t('창에 맞춤'), icon: '⤢', run: () => E.zoomFit(), active: () => E.zoom === 1 },
    ] },
    { tab: vw, group: t('표시'), items: [
      { label: t('메모 창'), icon: '🗒', run: () => E.toggleNotes(), active: () => E.notesOpen(), title: t('슬라이드 아래에 발표자 메모 창을 엽니다') },
      { label: t('글자 수'), icon: '123', run: () => view.showStats() },
    ] },
  ];
}
