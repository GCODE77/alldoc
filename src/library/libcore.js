// 파일 라이브러리 순수 논리(화면·IndexedDB 와 무관, Node 시험 가능): 형식 분류, 이름 검사, 거르기·정렬, 폴더 트리, 용량 한도.
import { t, N_ } from '../common/i18n.js';
import { extOf, EXT_MAP } from '../common/detect.js';

export const LIB_CAP_BYTES = 500 * 1024 * 1024;
export const NAME_MAX = 120;
export const FOLDER_MAX_DEPTH = 3;

// 형식 -> 묶음, 표시 이름, 색, 아이콘 글자. 색은 우리 앱의 고유 색(다른 제품 상표색을 베끼지 않는다).
export const TYPE_INFO = {
  docx: { group: 'doc', label: N_('워드'), color: '#2b6cb0', glyph: 'W' },
  txt: { group: 'doc', label: N_('텍스트'), color: '#5b6475', glyph: 'T' },
  epub: { group: 'doc', label: N_('전자책'), color: '#8a5a2b', glyph: 'E' },
  xlsx: { group: 'sheet', label: N_('엑셀'), color: '#2f855a', glyph: 'X' },
  csv: { group: 'sheet', label: N_('CSV 표'), color: '#38a169', glyph: 'CSV' },
  tsv: { group: 'sheet', label: N_('TSV 표'), color: '#38a169', glyph: 'TSV' },
  pptx: { group: 'slide', label: N_('PPT'), color: '#dd6b20', glyph: 'P' },
  pdf: { group: 'pdf', label: N_('PDF'), color: '#c53030', glyph: 'PDF' },
  hwpx: { group: 'hwp', label: N_('한글'), color: '#0e7490', glyph: '한' },
  hwp: { group: 'hwp', label: N_('한글'), color: '#0e7490', glyph: '한' },
  md: { group: 'md', label: N_('마크다운'), color: '#2d3748', glyph: '#' },
  html: { group: 'html', label: N_('HTML'), color: '#6b46c1', glyph: '<>' },
  mm: { group: 'mindmap', label: N_('마인드맵'), color: '#b83280', glyph: 'M' },
  xmind: { group: 'mindmap', label: N_('마인드맵'), color: '#b83280', glyph: 'M' },
  opml: { group: 'mindmap', label: N_('마인드맵'), color: '#b83280', glyph: 'M' },
  drawio: { group: 'diagram', label: N_('다이어그램'), color: '#2c7a7b', glyph: 'D' },
  mermaid: { group: 'diagram', label: N_('다이어그램'), color: '#2c7a7b', glyph: 'D' },
  excalidraw: { group: 'whiteboard', label: N_('화이트보드'), color: '#975a16', glyph: 'B' },
  xls: { group: 'sheet', label: N_('구형 엑셀'), color: '#38a169', glyph: 'XLS' },
  json: { group: 'doc', label: N_('JSON'), color: '#4a5568', glyph: '{}' },
  drawiosvg: { group: 'diagram', label: N_('다이어그램'), color: '#2c7a7b', glyph: 'D' },
  drawiopng: { group: 'diagram', label: N_('다이어그램'), color: '#2c7a7b', glyph: 'D' },
  vsdx: { group: 'diagram', label: N_('비지오'), color: '#2c7a7b', glyph: 'V' },
  twd: { group: 'mindmap', label: N_('씽크와이즈'), color: '#b83280', glyph: 'T' },
  whiteboard: { group: 'whiteboard', label: N_('화이트보드'), color: '#975a16', glyph: 'B' },
  // 23단계 내보내기 결과(편집기로는 열지 않고 내려받기만 한다)
  png: { group: 'other', label: N_('그림'), color: '#718096', glyph: 'IMG' },
  svg: { group: 'other', label: N_('그림'), color: '#718096', glyph: 'SVG' },
};
const FALLBACK = { group: 'other', label: N_('기타'), color: '#718096', glyph: '?' };
export function typeInfo(type) {
  const i = TYPE_INFO[type] || FALLBACK;
  return { ...i, label: t(i.label) };
}

// 필터 알약 순서
export const GROUPS = [
  ['all', N_('전체')], ['doc', N_('문서')], ['sheet', N_('스프레드시트')], ['slide', N_('프레젠테이션')], ['pdf', N_('PDF')],
  ['md', N_('Markdown')], ['html', N_('HTML')], ['mindmap', N_('마인드맵')], ['hwp', N_('한글')], ['diagram', N_('다이어그램')], ['whiteboard', N_('화이트보드')],
];

export function typeOfName(name) {
  return EXT_MAP[extOf(name)] || null;
}

// 파일 이름 검사: 비어 있지 않음, 길이, 경로 문자·제어 문자 금지. 앞뒤 공백은 지운다.
export function validateName(name) {
  const s = String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!s) return { ok: false, name: '', message: t('이름을 입력해 주세요.') };
  if (s.length > NAME_MAX) return { ok: false, name: s, message: t('이름은 {max}자까지 쓸 수 있습니다.', { max: NAME_MAX }) };
  if (/[\\/:*?"<>|]/.test(s)) return { ok: false, name: s, message: t('이름에 쓸 수 없는 글자가 있습니다: \\ / : * ? " < > |') };
  if (s === '.' || s === '..') return { ok: false, name: s, message: t('쓸 수 없는 이름입니다.') };
  return { ok: true, name: s, message: '' };
}
// 이름 바꾸기에서 확장자를 지우면 형식을 알 수 없으니 원래 확장자를 유지한다
export function keepExtension(oldName, newName) {
  const oe = extOf(oldName);
  if (!oe || extOf(newName) === oe) return newName;
  if (/\.excalidraw\.json$/i.test(oldName)) return newName;
  return newName + '.' + oe;
}

// 같은 폴더 안에서 겹치지 않는 이름: "a.md" -> "a (2).md"
export function uniqueName(name, taken) {
  const set = new Set(taken);
  if (!set.has(name)) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; ; i++) {
    const c = base + ' (' + i + ')' + ext;
    if (!set.has(c)) return c;
  }
}

export function totalBytes(items) {
  return items.reduce((s, x) => s + (x.size || 0), 0);
}
// 새로 넣거나(addBytes) 같은 id 를 바꿔 쓸 때(replaceId) 한도를 넘는가
export function wouldExceed(items, addBytes, replaceId = null, cap = LIB_CAP_BYTES) {
  const base = items.reduce((s, x) => s + (x.id === replaceId ? 0 : (x.size || 0)), 0);
  return base + Math.max(0, addBytes || 0) > cap;
}

const norm = (s) => String(s || '').toLocaleLowerCase();
// 거르기와 정렬. opts: { group, query, folderId(undefined=전체), favoritesOnly, sortKey: name|updatedAt|size|lastOpened, dir: asc|desc }
export function filterSort(items, opts = {}) {
  const { group = 'all', query = '', folderId, favoritesOnly = false, sortKey = 'updatedAt', dir = 'desc' } = opts;
  const q = norm(query).trim();
  let out = items.filter((x) => {
    if (favoritesOnly && !x.favorite) return false;
    if (folderId !== undefined && (x.folderId || null) !== folderId) return false;
    if (group !== 'all' && typeInfo(x.type).group !== group) return false;
    if (q && !norm(x.name).includes(q)) return false;
    return true;
  });
  const sign = dir === 'asc' ? 1 : -1;
  const val = (x) => (sortKey === 'name' ? norm(x.name) : x[sortKey] || 0);
  out = out.slice().sort((a, b) => {
    const va = val(a), vb = val(b);
    const c = va < vb ? -1 : va > vb ? 1 : 0;
    return c !== 0 ? c * sign : (a.id < b.id ? -1 : 1);
  });
  return out;
}
export function recentItems(items, n = 50) {
  return items.filter((x) => x.lastOpened).sort((a, b) => b.lastOpened - a.lastOpened).slice(0, n);
}
export function countByGroup(items) {
  const m = { all: items.length };
  for (const x of items) {
    const g = typeInfo(x.type).group;
    m[g] = (m[g] || 0) + 1;
  }
  return m;
}

// 폴더 트리. folders: [{id,name,parentId}] -> [{id,name,depth}] 평탄 목록(깊이 우선, 이름순)
export function flattenFolders(folders) {
  const by = new Map();
  for (const f of folders) {
    const k = f.parentId || null;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(f);
  }
  const out = [];
  const seen = new Set();
  const walk = (pid, depth) => {
    const list = (by.get(pid) || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    for (const f of list) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      out.push({ id: f.id, name: f.name, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
export function folderDepth(folders, id) {
  const by = new Map(folders.map((f) => [f.id, f]));
  let d = 0;
  let cur = by.get(id);
  while (cur && d < 50) { d++; cur = by.get(cur.parentId); }
  return d;
}
export function folderPath(folders, id) {
  if (!id) return t('내 문서');
  const by = new Map(folders.map((f) => [f.id, f]));
  const parts = [];
  let cur = by.get(id);
  let guard = 0;
  while (cur && guard++ < 50) { parts.unshift(cur.name); cur = by.get(cur.parentId); }
  return [t('내 문서'), ...parts].join(' / ');
}
// 폴더와 그 아래 모든 폴더 id
export function descendantIds(folders, id) {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) if (f.parentId && out.has(f.parentId) && !out.has(f.id)) { out.add(f.id); grew = true; }
  }
  return out;
}
export function validateFolderName(name, siblings) {
  const r = validateName(name);
  if (!r.ok) return r;
  if (siblings.some((s) => s.toLocaleLowerCase() === r.name.toLocaleLowerCase())) return { ok: false, name: r.name, message: t('같은 이름의 폴더가 이미 있습니다.') };
  return r;
}

export function formatDate(ts, now = Date.now()) {
  if (!ts) return '';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  const n = new Date(now);
  const day = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) return t('오늘') + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  return day;
}
