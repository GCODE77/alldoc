// 빠른 전환(Ctrl+Shift+P) 순수 논리: 퍼지 거르기, 정렬, 방향키 이동, 목록 만들기. DOM 없음.

const norm = (s) => String(s == null ? '' : s).normalize('NFC').toLowerCase();

// 질문 글자들이 대상 글에 순서대로(떨어져도 됨) 들어 있으면 점수(클수록 좋음), 아니면 null. 빈 질문은 0.
// 가산점: 연속으로 붙음, 단어/이름 시작, 앞쪽에서 일치, 짧은 이름.
export function fuzzyScore(query, text) {
  const q = norm(query).replace(/\s+/g, '');
  const s = norm(text);
  if (!q) return 0;
  let score = 0;
  let from = 0;
  let prev = -2;
  for (const ch of q) {
    const i = s.indexOf(ch, from);
    if (i < 0) return null;
    let add = 1;
    if (i === prev + 1) add += 4; // 연속
    if (i === 0 || /[\s._\-/()[\]]/.test(s[i - 1])) add += 3; // 시작 또는 단어 경계
    add += Math.max(0, 3 - Math.floor(i / 8)); // 앞쪽
    score += add;
    prev = i;
    from = i + 1;
  }
  return score - Math.min(5, s.length / 20);
}

// items: [{ label, ... }]. 질문이 비면 그대로(앞 limit 개), 아니면 점수 높은 순(같으면 원래 순서).
export function rankItems(query, items, limit = 50) {
  if (!String(query || '').trim()) return items.slice(0, limit);
  const out = [];
  items.forEach((it, i) => {
    const sc = fuzzyScore(query, it.label);
    if (sc !== null) out.push({ it, sc, i });
  });
  out.sort((a, b) => b.sc - a.sc || a.i - b.i);
  return out.slice(0, limit).map((x) => x.it);
}

// 방향키 이동(처음과 끝에서 순환). n 이 0 이면 -1.
export function moveIndex(i, dir, n) {
  if (n <= 0) return -1;
  const cur = i < 0 ? (dir > 0 ? -1 : 0) : i;
  return (((cur + dir) % n) + n) % n;
}

// 열린 탭(활성은 맨 뒤로 보내지 않고 그대로) + 최근에 연 보관함 파일(이미 탭으로 열린 것은 뺀다, 최근 순)
export function buildSwitcherItems(tabs, activeId, libFiles, { recentLimit = 20 } = {}) {
  const items = tabs.map((tb) => ({ kind: 'tab', id: tb.id, label: tb.name, type: tb.type, dirty: !!tb.dirty, active: tb.id === activeId }));
  const open = new Set(tabs.map((tb) => tb.libId).filter(Boolean));
  const recent = (libFiles || [])
    .filter((f) => !open.has(f.id))
    .sort((a, b) => (b.lastOpened || b.updatedAt || 0) - (a.lastOpened || a.updatedAt || 0))
    .slice(0, recentLimit)
    .map((f) => ({ kind: 'lib', id: f.id, label: f.name, type: f.type }));
  return [...items, ...recent];
}
