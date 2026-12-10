// Mermaid 그리기 (12단계). mermaid 는 처음 그릴 때만 내려받는다(지연 로드, 서비스 워커 사전 캐시 제외).
// 설정은 고정: securityLevel strict, 글 50000자, 선 500개, htmlLabels 끔(foreignObject 회피), 시작 때 자동 실행 없음. 'unsafe-eval' 은 쓰지 않는다.
// 결과 SVG 문자열은 그대로 쓰지 않고 mermaidsafe.sanitizeSvg 로 허용 목록 트리로 바꾼 뒤에만 화면에 넣는다.
import { t } from '../common/i18n.js';
import { stripDirectives, sanitizeSvg, MERMAID_MAX_TEXT, MERMAID_MAX_EDGES, MERMAID_RENDER_TIMEOUT_MS } from './mermaidsafe.js';

let loading = null;
let seq = 0;

export const MERMAID_CONFIG = Object.freeze({
  startOnLoad: false,
  securityLevel: 'strict',
  maxTextSize: MERMAID_MAX_TEXT,
  maxEdges: MERMAID_MAX_EDGES,
  htmlLabels: false,
  flowchart: { htmlLabels: false },
  suppressErrorRendering: true,
  logLevel: 'fatal',
  theme: 'default',
});

function getMermaid() {
  if (!loading) {
    loading = import('mermaid').then((m) => {
      const mm = m.default || m;
      mm.initialize({ ...MERMAID_CONFIG, flowchart: { ...MERMAID_CONFIG.flowchart } });
      return mm;
    });
    loading.catch(() => { loading = null; });
  }
  return loading;
}

export class MermaidUserError extends Error {
  constructor(user) {
    super(user);
    this.userMessage = user;
  }
}

// 글 -> 정화된 SVG 트리. 실패하면 MermaidUserError(userMessage 를 화면에 보여 준다).
export async function renderMermaid(text) {
  const src = stripDirectives(text);
  if (!src.trim()) throw new MermaidUserError(t('내용이 비어 있습니다. 편집에서 다이어그램 글을 적어 주세요.'));
  if (src.length > MERMAID_MAX_TEXT) throw new MermaidUserError(t('글이 너무 깁니다({max}자 초과). 미리보기를 만들지 않았고 편집은 할 수 있습니다.', { max: MERMAID_MAX_TEXT }));
  let mm;
  try {
    mm = await getMermaid();
  } catch {
    throw new MermaidUserError(t('다이어그램 엔진을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요(처음 한 번만 받습니다).'));
  }
  const id = 'mmd-' + ++seq;
  let timer;
  try {
    const res = await Promise.race([
      mm.render(id, src),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new MermaidUserError(t('그림을 만드는 데 너무 오래 걸려 멈췄습니다. 글을 줄여 주세요.'))), MERMAID_RENDER_TIMEOUT_MS); }),
    ]);
    return sanitizeSvg(res.svg);
  } catch (e) {
    if (e instanceof MermaidUserError) throw e;
    const msg = String((e && (e.message || e.str)) || e || '').split('\n').filter(Boolean).slice(0, 3).join(' ').slice(0, 240);
    throw new MermaidUserError((msg ? t('문법 오류로 그림을 만들지 못했습니다: {msg}', { msg }) : t('문법 오류로 그림을 만들지 못했습니다.')));
  } finally {
    clearTimeout(timer);
    for (const x of [id, 'd' + id, 'i' + id]) document.getElementById(x)?.remove(); // mermaid 가 남긴 임시 요소
  }
}
