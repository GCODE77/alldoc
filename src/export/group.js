// 23단계: 모든 편집기에 붙는 공통 "내보내기" 리본 그룹. 그 형식에서 실제로 할 수 있는 것만 보인다(가짜 버튼 없음).
// 이 파일은 가볍다(무거운 코드는 ops.js 를 눌렀을 때 내려받는다).
import { t } from '../common/i18n.js';

const SVG_TYPES = new Set(['drawio', 'mermaid', 'excalidraw', 'mm', 'xmind', 'opml']);
const TEXT_TYPES = new Set(['txt', 'md', 'html', 'docx']);
const SCREEN_PRINT = new Set(['pptx', 'epub']);

// 형식별로 보일 내보내기 종류(순서대로)
export function exportKinds(type) {
  if (SVG_TYPES.has(type)) return ['print', 'pdf', 'png', 'svg'];
  if (type === 'md') return ['print', 'pdf', 'html'];
  if (type === 'docx') return ['print', 'pdf', 'html', 'md'];
  if (type === 'html') return ['print', 'pdf', 'md'];
  if (TEXT_TYPES.has(type)) return ['print', 'pdf'];
  if (type === 'xlsx') return ['print', 'pdf', 'csv'];
  if (type === 'csv' || type === 'tsv') return ['print'];
  if (type === 'hwp' || type === 'hwpx') return ['hwpx', 'hwp', 'print'];
  if (type === 'pdf' || SCREEN_PRINT.has(type)) return ['print'];
  return [];
}

const META = {
  hwpx: { label: () => t('HWPX 로 저장'), icon: '📃', title: () => t('한글 HWPX(새 형식) 파일로 내려받습니다') },
  hwp: { label: () => t('HWP 로 저장'), icon: '📃', title: () => t('한글 HWP(구형 형식) 파일로 내려받습니다') },
  print: { label: () => t('인쇄'), icon: '🖨️', title: () => t('인쇄 창을 엽니다(인쇄 창에서 "PDF 로 저장"도 고를 수 있습니다)') },
  pdf: { label: () => t('PDF 내보내기'), icon: '📄', title: () => t('PDF 파일로 내려받습니다') },
  png: { label: () => t('PNG 이미지'), icon: '🖼️', title: () => t('PNG 이미지로 내려받습니다') },
  svg: { label: () => t('SVG 이미지'), icon: '✏️', title: () => t('SVG(벡터 그림) 파일로 내려받습니다') },
  html: { label: () => t('HTML 로 내보내기'), icon: '🌐', title: () => t('HTML 파일로 내려받습니다(스크립트는 들어가지 않습니다)') },
  md: { label: () => t('마크다운으로 내보내기'), icon: 'Ⓜ', title: () => t('마크다운(.md) 파일로 내려받습니다(제목, 문단, 굵게/기울임, 목록, 표)') },
  csv: { label: () => t('CSV 내보내기'), icon: '📊', title: () => t('지금 보는 시트를 CSV 로 내려받습니다(엑셀에서 한글이 깨지지 않는 UTF-8 BOM)') },
};

// env: { deliver(name, bytes, mime, libType), toast(msg, isError), isNative }
export function exportGroups(tab, env) {
  const v = tab && tab.viewer;
  if (!v) return [];
  const items = exportKinds(tab.type).map((kind) => {
    const m = META[kind];
    const needsAs = kind === 'hwp' || kind === 'hwpx';
    const needsSvg = (kind === 'png' || kind === 'svg');
    return {
      label: m.label(),
      icon: m.icon,
      title: m.title(),
      // 그림 내보내기는 뷰어가 그림을 낼 수 있을 때만(미리보기를 아직 안 만든 Mermaid 는 canExportSvg 가 false)
      disabled: () => !!tab.exportBusy || (needsAs && typeof v.exportAs !== 'function') || (needsSvg && (typeof v.exportSvg !== 'function' || (typeof v.canExportSvg === 'function' && !v.canExportSvg()))),
      run: async () => {
        if (tab.exportBusy) return;
        tab.exportBusy = true;
        try {
          const { doExport } = await import('./ops.js');
          await doExport(kind, tab, env);
        } finally {
          tab.exportBusy = false;
        }
      },
    };
  });
  return items.length ? [{ tab: t('파일'), group: t('내보내기'), items }] : [];
}
