// 마크다운 미리보기 블록 편집의 화면 쪽(29단계). 순수 계산은 mdblock.js 에 있다.
// 미리보기에서 문단, 제목, 목록 항목, 인용 안 문단을 두 번 누르면 그 블록의 글만 고칠 수 있게 되고(contenteditable),
// 끝내면(바깥 누르기, Enter) 인라인 서식만 마크다운으로 되돌려 원본 글의 그 범위만 바꾼다.
// 되돌릴 수 없는 블록(표, 코드 블록, 글자로만 보이는 그림이 든 문단 등)이나 되돌린 결과가 달라지는 편집은 반영하지 않고 원본 편집으로 안내한다.
import { parseBlocks, blockEdit } from './mdblock.js';
import { t } from '../common/i18n.js';
import { showToast } from '../common/ui.js';

const INLINE_TAGS = new Set(['a', 'strong', 'em', 's', 'del', 'code', 'br', 'img', 'b', 'i']);
const BLOCK_TAGS = new Set(['ul', 'ol', 'blockquote', 'pre', 'table', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'div']);

// 미리보기 안에서 인라인 글을 직접 담는 요소들(문서 순서). 토큰의 inline 순서와 같아야 한다.
export function listHosts(box) {
  const out = [];
  for (const el of box.querySelectorAll('p,h1,h2,h3,h4,h5,h6,th,td,li')) {
    if (el.tagName === 'LI') {
      let has = false;
      for (const c of el.childNodes) {
        if ((c.nodeType === 3 && c.nodeValue.trim()) || (c.nodeType === 1 && INLINE_TAGS.has(c.tagName.toLowerCase()))) { has = true; break; }
      }
      if (!has) continue;
    }
    out.push(el);
  }
  return out;
}

// 고친 DOM 을 mdblock 의 인라인 트리로
export function domToTree(parent) {
  const walk = (nodes) => {
    const out = [];
    for (const n of nodes) {
      if (n.nodeType === 3) { out.push({ t: 'text', s: n.nodeValue.replace(/\u00a0/g, ' ') }); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toLowerCase();
      if (tag === 'br') out.push({ t: 'br' });
      else if (tag === 'strong' || tag === 'b') out.push({ t: 'el', tag: 'strong', kids: walk(n.childNodes) });
      else if (tag === 'em' || tag === 'i') out.push({ t: 'el', tag: 'em', kids: walk(n.childNodes) });
      else if (tag === 's' || tag === 'del' || tag === 'strike') out.push({ t: 'el', tag: 's', kids: walk(n.childNodes) });
      else if (tag === 'code') out.push({ t: 'code', s: n.textContent });
      else if (tag === 'img') out.push({ t: 'img', src: n.getAttribute('src') || '', alt: n.getAttribute('alt') || '' });
      else if (tag === 'a') out.push({ t: 'el', tag: 'a', href: n.getAttribute('href') || '', kids: walk(n.childNodes) });
      else if (tag === 'span' || tag === 'font' || tag === 'u') out.push(...walk(n.childNodes));
      else if (tag === 'div' || tag === 'p') { if (out.length) out.push({ t: 'text', s: '\n' }); out.push(...walk(n.childNodes)); }
      else out.push({ t: 'el', tag, kids: [] }); // 되돌릴 수 없는 요소: mdblock 이 거절한다
    }
    return out;
  };
  return walk(parent.childNodes);
}

// api: mountSourceView 의 api(area, preview, refreshPreview, replaceRange, show, getMode)
export function attachBlockEdit(api) {
  const pv = api.preview;
  let editing = null;

  function hostOf(target, hosts) {
    const set = new Set(hosts);
    for (let x = target && target.nodeType === 3 ? target.parentNode : target; x && x !== pv; x = x.parentNode) if (set.has(x)) return x;
    return null;
  }
  function openSource(b) {
    if (api.getMode() === 'preview') api.show('split');
    const a = api.area;
    if (!a.hidden) {
      a.focus();
      const off = b ? b.srcFrom : 0;
      a.setSelectionRange(off, off);
      const before = a.value.slice(0, off);
      const lh = parseFloat(getComputedStyle(a).lineHeight) || 24;
      a.scrollTop = Math.max(0, (before.split('\n').length - 1) * lh - a.clientHeight / 3);
    }
  }
  function finish(commit) {
    const ed = editing;
    if (!ed || ed.done) return;
    ed.done = true;
    editing = null;
    const tree = domToTree(ed.span);
    if (!commit) { api.refreshPreview(); return; }
    const r = blockEdit(api.area.value, ed.idx, tree);
    if (!r.ok) {
      showToast(t('이 변경은 마크다운으로 안전하게 되돌릴 수 없어 반영하지 않았습니다. 원본 편집에서 고쳐 주세요.'), { kind: 'error' });
      api.refreshPreview();
      return;
    }
    if (!r.changed) { api.refreshPreview(); return; }
    // 숨은 글상자에 execCommand 를 쓰려면 잠깐 보여야 한다(브라우저 실행취소 기록이 이어진다)
    const a = api.area;
    const wasHidden = a.hidden;
    if (wasHidden) a.hidden = false;
    api.replaceRange(r.from, r.to, r.insert, r.from, r.from + r.insert.length);
    if (wasHidden) a.hidden = true;
    api.refreshPreview();
  }
  function start(host, idx) {
    const span = document.createElement('span');
    span.className = 'md-edit-host';
    span.contentEditable = 'true';
    span.setAttribute('role', 'textbox');
    span.setAttribute('aria-label', t('블록 글 고치기(Enter 로 끝내기, Esc 로 취소)'));
    let firstBlock = null;
    for (const c of host.childNodes) if (c.nodeType === 1 && BLOCK_TAGS.has(c.tagName.toLowerCase())) { firstBlock = c; break; }
    const moving = [];
    for (const c of host.childNodes) { if (c === firstBlock) break; moving.push(c); }
    host.insertBefore(span, firstBlock);
    for (const c of moving) span.appendChild(c);
    editing = { host, span, idx, done: false };
    span.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); finish(true); }
    });
    span.addEventListener('paste', (e) => {
      e.preventDefault();
      const txt = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
      if (txt) document.execCommand('insertText', false, txt);
    });
    span.addEventListener('drop', (e) => e.preventDefault());
    span.addEventListener('blur', () => finish(true));
    span.focus();
    const sel = window.getSelection();
    if (sel) { const r = document.createRange(); r.selectNodeContents(span); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
  }
  pv.addEventListener('dblclick', (e) => {
    if (editing) return;
    const hosts = listHosts(pv);
    const host = hostOf(e.target, hosts);
    if (!host) return;
    const pb = parseBlocks(api.area.value);
    if (!pb.ok || pb.inlineCount !== hosts.length) {
      showToast(t('이 문서는 블록 단위로 고칠 수 없어 원본 편집으로 엽니다.'), { kind: 'error' });
      openSource(null);
      return;
    }
    const idx = hosts.indexOf(host);
    const b = pb.blocks[idx];
    if (!b || !b.editable) {
      showToast(t('표, 코드, 그림 등이 든 블록은 보이는 대로 고칠 수 없어 원본 편집으로 엽니다.'), { kind: 'error' });
      openSource(b);
      return;
    }
    window.getSelection()?.removeAllRanges();
    start(host, idx);
  });
  pv.title = t('문단, 제목, 목록 항목을 두 번 누르면 그 자리에서 글을 고칠 수 있습니다.');
}
