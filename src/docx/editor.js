// 워드 편집기 핵심(브라우저 전용): 문서를 contenteditable 로 그리고, 선택·되돌리기·붙여넣기 정화·번호 다시 계산·쪽 보기를 맡는다.
// 서식 명령은 commands.js, 리본 정의는 ribbonspec.js. 문서 내용은 toDom(dom.js)으로만 DOM 이 된다(innerHTML 로 넣지 않음).
import { toDom, blocksOf, cleanHref } from './dom.js';
import { pFromAttrs } from './fmt.js';
import { paraStyleCss } from './read.js';
import { h } from './vnode.js';
import { textStats } from './wordcount.js';
import { t } from '../common/i18n.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

export const TWIPS_PX = 15; // 1px = 15 twips(96dpi)

const BASE_CSS = `
.dx-body p{margin:0;position:relative}
.dx-body .dx-shape{cursor:move;user-select:none;-webkit-user-select:none;touch-action:none}
.dx-body .dx-shape[data-ui-sel]{outline:2px solid #1f5fd1;outline-offset:1px}
.dx-body .dx-shape[data-ui-sel]::after{content:'';position:absolute;right:0;bottom:0;width:10px;height:10px;background:#1f5fd1;cursor:nwse-resize}
.dx-body a{color:#0563c1;text-decoration:underline}
.dx-body p[data-num]::before{content:attr(data-num);display:inline-block;margin-right:.5em}
.dx-body .dx-raw{background:rgba(31,95,209,.08);border-radius:3px;padding:0 2px;user-select:all}
.dx-body .dx-raw.dx-zero{display:inline-block;width:0;height:0;padding:0;overflow:hidden;background:none}
.dx-body .dx-raw.dx-img{display:inline-block;padding:0;background:none;line-height:0}
.dx-body .dx-raw img,.dx-body img{max-width:100%;height:auto}
.dx-body .dx-pb{display:block;border-top:1px dashed #889;margin:6px 0;height:0;user-select:all}
.dx-body .dx-pb::before{content:attr(data-label);font-size:11px;color:#889;background:#fff;position:relative;top:-9px;padding:0 6px}
.dx-body .dx-rawblock{background:rgba(31,95,209,.06);border-radius:3px;padding:2px 4px}
.dx-body .dx-hidden{display:none}
.dx-body table td[data-ui-sel]{outline:2px solid #1f5fd1;outline-offset:-2px;background-image:linear-gradient(rgba(31,95,209,.15),rgba(31,95,209,.15))}
`;

export function createEditor(host, pkg, opts) {
  const { onDirty, onState } = opts;
  const env = pkg.env;
  const numbering = pkg.numbering;
  const styles = pkg.styles;

  const scroller = el('div', 'dx-scroll');
  const zoomBox = el('div', 'dx-zoom');
  const ruler = el('div', 'dx-ruler');
  ruler.hidden = true;
  const page = el('div', 'dx-page');
  const body = el('div', 'dx-body');
  body.contentEditable = 'true';
  body.spellcheck = false;
  body.setAttribute('role', 'textbox');
  body.setAttribute('aria-multiline', 'true');
  body.setAttribute('aria-label', t('문서 본문'));
  body.id = 'dx-body';
  const styleEl = el('style');
  page.appendChild(body);
  zoomBox.append(ruler, page);
  scroller.appendChild(zoomBox);
  host.append(styleEl, scroller);

  for (const b of pkg.blocks) body.appendChild(toDom(b, document));
  if (!body.firstChild) body.appendChild(toDom(h('p', {}, [h('br')]), document));
  function refreshCss() { styleEl.textContent = styles.css() + '\n' + BASE_CSS; }
  refreshCss();

  const ed = {
    host, scroller, body, page, pkg, env, styles, numbering,
    zoom: 1, mode: 'page', fitWidth: false, composing: false, lastRange: null, pendingSize: null, disposed: false,
  };

  // ---------------------------------------------------------------- 쪽 보기
  const contentWidthTwips = () => { const p = pkg.getPage(); return Math.max(2000, p.w - p.left - p.right); };
  ed.contentWidthTwips = contentWidthTwips;
  function applyPage() {
    const p = pkg.getPage();
    page.classList.toggle('dx-web', ed.mode === 'web');
    if (ed.mode === 'page') {
      page.style.width = p.w / TWIPS_PX + 'px';
      page.style.minHeight = p.h / TWIPS_PX + 'px';
      page.style.padding = [p.top, p.right, p.bottom, p.left].map((x) => x / TWIPS_PX + 'px').join(' ');
    } else {
      page.style.width = '';
      page.style.minHeight = '';
      page.style.padding = '';
    }
    renderRuler();
    applyZoom();
  }
  function applyZoom() {
    let z = ed.zoom;
    if (ed.fitWidth && ed.mode === 'page') {
      const pw = pkg.getPage().w / TWIPS_PX + 24;
      z = Math.max(0.3, Math.min(2, (scroller.clientWidth || pw) / pw));
      ed.zoom = z;
    }
    zoomBox.style.zoom = String(z);
    onState && onState();
  }
  function renderRuler() {
    ruler.replaceChildren();
    if (ed.mode !== 'page') return;
    const p = pkg.getPage();
    const wpx = p.w / TWIPS_PX;
    ruler.style.width = wpx + 'px';
    const mL = el('div', 'dx-rl-margin');
    mL.style.width = p.left / TWIPS_PX + 'px';
    const mR = el('div', 'dx-rl-margin dx-rl-right');
    mR.style.width = p.right / TWIPS_PX + 'px';
    ruler.append(mL, mR);
    const cmPx = 96 / 2.54;
    const n = Math.floor(wpx / cmPx);
    for (let i = 1; i <= n && i <= 60; i++) {
      const tick = el('span', 'dx-rl-tick', String(i));
      tick.style.left = i * cmPx + 'px';
      ruler.appendChild(tick);
    }
  }
  ed.applyPage = applyPage;
  ed.setZoom = (z) => { ed.fitWidth = false; ed.zoom = Math.min(4, Math.max(0.25, z)); applyZoom(); };
  ed.setFitWidth = () => { ed.fitWidth = true; applyZoom(); };
  ed.setMode = (m) => { ed.mode = m === 'web' ? 'web' : 'page'; applyPage(); };
  ed.setRuler = (on) => { ruler.hidden = !on; ed.rulerOn = !!on; onState && onState(); };

  // 가로·세로 크기: 보이는 창에 맞춘다
  ed.fit = () => {
    if (ed.disposed || !host.isConnected || host.offsetParent === null) return;
    const top = scroller.getBoundingClientRect().top;
    const hh = Math.max(240, window.innerHeight - top - 56);
    scroller.style.height = hh + 'px';
    if (ed.fitWidth) applyZoom();
  };

  // ---------------------------------------------------------------- 선택
  const inBody = (n) => !!n && body.contains(n);
  function curRange() {
    const s = document.getSelection();
    if (s && s.rangeCount && inBody(s.anchorNode) && inBody(s.focusNode)) return s.getRangeAt(0);
    return ed.lastRange && inBody(ed.lastRange.startContainer) ? ed.lastRange : null;
  }
  ed.curRange = curRange;
  ed.focus = () => {
    body.focus({ preventScroll: true });
    const r = ed.lastRange;
    if (r && inBody(r.startContainer)) {
      const s = document.getSelection();
      const cur = s.rangeCount && inBody(s.anchorNode);
      if (!cur) { s.removeAllRanges(); s.addRange(r); }
    }
    try { document.execCommand('styleWithCSS', false, true); document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* 무시 */ }
  };
  const pathOf = (node) => {
    const path = [];
    let n = node;
    while (n && n !== body) {
      const par = n.parentNode;
      if (!par) return null;
      path.unshift(Array.prototype.indexOf.call(par.childNodes, n));
      n = par;
    }
    return n === body ? path : null;
  };
  const nodeAt = (path) => { let n = body; for (const i of path) { n = n.childNodes[i]; if (!n) return null; } return n; };
  function saveSel() {
    const s = document.getSelection();
    if (!s || !s.rangeCount || !inBody(s.anchorNode) || !inBody(s.focusNode)) return null;
    const a = pathOf(s.anchorNode);
    const f = pathOf(s.focusNode);
    return a && f ? { a, ao: s.anchorOffset, f, fo: s.focusOffset } : null;
  }
  function restoreSel(sv) {
    if (!sv) return;
    const a = nodeAt(sv.a);
    const f = nodeAt(sv.f);
    if (!a || !f) return;
    try {
      const s = document.getSelection();
      const max = (n, o) => Math.min(o, n.nodeType === 3 ? n.nodeValue.length : n.childNodes.length);
      s.setBaseAndExtent(a, max(a, sv.ao), f, max(f, sv.fo));
    } catch { /* 선택을 못 되살리면 그대로 둔다 */ }
  }

  // 선택한 문단들(본문 안, 원문 칩 제외)
  ed.selectedParas = () => {
    const r = curRange();
    if (!r) return [];
    const startP = closestP(r.startContainer);
    const endP = closestP(r.endContainer);
    if (startP && startP === endP) return [startP];
    const all = body.querySelectorAll('p');
    const out = [];
    for (const p of all) if (r.intersectsNode(p)) out.push(p);
    return out;
  };
  function closestP(n) {
    let e = n && n.nodeType === 1 ? n : n && n.parentElement;
    while (e && e !== body) { if (e.tagName === 'P') return e; e = e.parentElement; }
    return null;
  }
  ed.closestP = closestP;
  ed.closestCell = (n) => { let e = n && n.nodeType === 1 ? n : n && n.parentElement; while (e && e !== body) { if (e.tagName === 'TD') return e; e = e.parentElement; } return null; };

  // ---------------------------------------------------------------- 되돌리기(자체 스냅숏)
  const hist = { stack: [], idx: -1, bytes: 0 };
  function pushSnap(force) {
    const html = body.innerHTML;
    // 38A: 꾸러미 상태(머리글/바닥글 파트, 마지막 구역, 관계 파일)도 함께 찍는다
    const pk = pkg.snapState ? pkg.snapState() : null;
    if (!force && hist.idx >= 0 && hist.stack[hist.idx].html === html && hist.stack[hist.idx].pk === pk) { hist.stack[hist.idx].sel = saveSel() || hist.stack[hist.idx].sel; return false; }
    for (const e of hist.stack.splice(hist.idx + 1)) hist.bytes -= e.html.length;
    hist.stack.push({ html, sel: saveSel(), pk });
    hist.bytes += html.length;
    while (hist.stack.length > 100 || (hist.bytes > 60e6 && hist.stack.length > 2)) { hist.bytes -= hist.stack.shift().html.length; }
    hist.idx = hist.stack.length - 1;
    return true;
  }
  let snapTimer = null;
  ed.checkpoint = () => { clearTimeout(snapTimer); snapTimer = null; return pushSnap(false); };
  ed.canUndo = () => hist.idx > 0 || (hist.idx === 0 && body.innerHTML !== hist.stack[0].html);
  ed.canRedo = () => hist.idx < hist.stack.length - 1;
  function restoreTo(i) {
    const e = hist.stack[i];
    if (!e) return;
    hist.idx = i;
    body.innerHTML = e.html; // 우리가 만든 DOM 을 직렬화해 둔 것(스크립트가 들어갈 수 없는 태그 목록만 썼다)
    if (e.pk && pkg.restoreState && pkg.restoreState(e.pk)) applyPage();
    renumber();
    restoreSel(e.sel);
    onDirty && onDirty();
    onState && onState();
  }
  ed.undo = () => {
    ed.checkpoint();
    if (hist.idx > 0) restoreTo(hist.idx - 1);
  };
  ed.redo = () => {
    ed.checkpoint();
    if (hist.idx < hist.stack.length - 1) restoreTo(hist.idx + 1);
  };
  const scheduleSnap = () => { clearTimeout(snapTimer); snapTimer = setTimeout(() => { snapTimer = null; if (!ed.composing) pushSnap(false); onState && onState(); }, 400); };

  // ---------------------------------------------------------------- 변경 알림
  let renumTimer = null;
  let statTimer = null;
  ed.changed = () => {
    fixFontTags();
    ed.checkpoint();
    onDirty && onDirty();
    scheduleRenumber();
    scheduleStats();
    onState && onState();
  };
  function scheduleRenumber() { clearTimeout(renumTimer); renumTimer = setTimeout(renumber, 250); }
  function scheduleStats() { clearTimeout(statTimer); statTimer = setTimeout(() => { ed.stats = computeStats(); onState && onState(); }, 600); }

  // execCommand('fontSize', 7) 이 만든 <font size=7> 을 pt 크기 span 으로 바꾼다
  function fixFontTags() {
    const fonts = body.querySelectorAll('font[size]');
    for (const f of fonts) {
      const sp = document.createElement('span');
      const sz = f.getAttribute('size');
      const pt = sz === '7' && ed.pendingSize ? ed.pendingSize : null;
      if (pt) sp.setAttribute('style', 'font-size:' + pt + 'pt');
      while (f.firstChild) sp.appendChild(f.firstChild);
      f.replaceWith(sp);
    }
  }

  // ---------------------------------------------------------------- 문단 스타일, 번호
  ed.restyle = (p) => {
    const a = {};
    for (const at of p.attributes) a[at.name] = at.value;
    const css = paraStyleCss(pFromAttrs(a), env);
    if (css) p.setAttribute('style', css); else p.removeAttribute('style');
  };
  function effNum(p) {
    let nid = p.getAttribute('data-nid');
    let ilvl = p.getAttribute('data-lvl');
    if (nid === null) {
      const sn = styles.numOf(p.getAttribute('data-sid'));
      if (sn) { nid = sn.nid; if (ilvl === null) ilvl = sn.ilvl; }
    }
    return nid === null ? null : { nid, ilvl: ilvl || '0' };
  }
  function renumber() {
    if (ed.disposed) return;
    const ps = body.querySelectorAll('p');
    const entries = [];
    for (const p of ps) entries.push(effNum(p));
    const marks = numbering.markers(entries);
    ps.forEach((p, i) => {
      const m = marks[i];
      const cur = p.getAttribute('data-num');
      if (m) { if (cur !== m) p.setAttribute('data-num', m); } else if (cur !== null) p.removeAttribute('data-num');
    });
  }
  ed.renumber = renumber;
  ed.refreshCss = refreshCss;

  // ---------------------------------------------------------------- 상태(리본 단추 표시용)
  ed.state = () => {
    const r = curRange();
    const st = { has: !!r, bold: false, italic: false, underline: false, strike: false, sup: false, sub: false, font: '', size: 0, jc: 'left', style: '', list: null, inTable: false, canUndo: ed.canUndo(), canRedo: ed.canRedo(), link: false };
    if (!r) return st;
    const node = r.startContainer;
    const elm = node.nodeType === 1 ? node : node.parentElement;
    const q = (c) => { try { return document.queryCommandState(c); } catch { return false; } };
    st.bold = q('bold');
    st.italic = q('italic');
    st.underline = q('underline');
    st.strike = q('strikeThrough');
    st.sup = q('superscript');
    st.sub = q('subscript');
    if (elm) {
      const cs = getComputedStyle(elm);
      st.font = (cs.fontFamily || '').split(',')[0].replace(/["']/g, '').trim();
      st.size = Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2;
      st.link = !!elm.closest('a');
    }
    const p = closestP(node);
    if (p) {
      const tx = getComputedStyle(p).textAlign;
      st.jc = tx === 'center' ? 'center' : tx === 'right' || tx === 'end' ? 'right' : tx === 'justify' ? 'both' : 'left';
      st.style = p.getAttribute('data-sid') || '';
      const en = effNum(p);
      st.list = en && en.nid !== '0' ? numbering.kindOf(en.nid) : null;
    }
    st.inTable = !!ed.closestCell(node);
    return st;
  };

  // 글자 수 통계(문단 목록)
  function computeStats() {
    const texts = [];
    for (const p of body.querySelectorAll('p')) texts.push(p.textContent);
    const s = textStats(texts);
    const ph = pkg.getPage();
    const usable = Math.max(1, (ph.h - ph.top - ph.bottom) / TWIPS_PX);
    const z = ed.zoom || 1;
    s.pages = Math.max(1, Math.ceil(body.scrollHeight / z / usable));
    return s;
  }
  ed.computeStats = computeStats;
  ed.selectionText = () => { const s = document.getSelection(); return s && inBody(s.anchorNode) ? s.toString() : ''; };

  // ---------------------------------------------------------------- 블록 목록(저장용)
  ed.getBlocks = () => { body.normalize(); return blocksOf(body); };

  // ---------------------------------------------------------------- 붙여넣기 정화
  const BLOCK_DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'svg', 'math', 'form', 'input', 'button', 'textarea', 'select', 'video', 'audio', 'canvas', 'noscript', 'template', 'head', 'title', 'base', 'frame', 'frameset', 'applet']);
  const INLINE_OK = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'sup', 'sub', 'span', 'a', 'font', 'code', 'mark', 'ins', 'abbr', 'small', 'big', 'cite']);
  const BLOCK_P = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'li', 'section', 'article', 'header', 'footer', 'address', 'figure', 'figcaption', 'dd', 'dt']);
  function keepStyle(src) {
    const out = [];
    const st = src.getAttribute && src.getAttribute('style');
    if (!st) return '';
    for (const part of st.split(';')) {
      const i = part.indexOf(':');
      if (i < 0) continue;
      const k = part.slice(0, i).trim().toLowerCase();
      const v = part.slice(i + 1).trim().toLowerCase();
      if (/[{}<>\\]|url\(|expression|javascript|@/.test(v)) continue;
      if (k === 'font-weight' && /^(bold|bolder|normal|[1-9]00)$/.test(v)) out.push('font-weight:' + v);
      else if (k === 'font-style' && /^(italic|normal|oblique)$/.test(v)) out.push('font-style:' + (v === 'oblique' ? 'italic' : v));
      else if ((k === 'text-decoration' || k === 'text-decoration-line') && /^(underline|line-through|none|underline line-through|line-through underline)$/.test(v)) out.push('text-decoration:' + v);
      else if (k === 'color' && /^(#[0-9a-f]{3,6}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|[a-z]{3,20})$/.test(v)) out.push('color:' + v);
      else if (k === 'background-color' && /^(#[0-9a-f]{6}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/.test(v)) out.push('background-color:' + v);
      else if (k === 'font-family') { const f = v.split(',')[0].replace(/["']/g, '').trim(); if (/^[\w\s\-가-힣]{1,40}$/.test(f)) out.push("font-family:'" + f + "'"); }
      else if (k === 'font-size' && /^[\d.]{1,5}(pt|px)$/.test(v)) out.push('font-size:' + v);
      else if (k === 'vertical-align' && /^(sub|super)$/.test(v)) out.push('vertical-align:' + v);
    }
    return out.join(';');
  }
  ed.sanitizePaste = (htmlText) => {
    const d = new DOMParser().parseFromString(htmlText, 'text/html'); // 스크립트가 실행되지 않는 문서
    const out = document.createElement('div');
    let olCount = 0;
    const known = new Set([...pkg.urlInfo.keys()]);
    function walk(src, dst, inPre) {
      for (const n of src.childNodes) {
        if (n.nodeType === 3) { dst.appendChild(document.createTextNode(inPre ? n.nodeValue : n.nodeValue.replace(/\s+/g, ' '))); continue; }
        if (n.nodeType !== 1) continue;
        const tag = n.tagName.toLowerCase();
        if (BLOCK_DROP.has(tag)) continue;
        if (tag === 'br') { dst.appendChild(document.createElement('br')); continue; }
        if (tag === 'img') {
          const s = n.getAttribute('src') || '';
          if (/^data:image\/(png|jpeg|gif);base64,[A-Za-z0-9+/=]+$/.test(s) || known.has(s)) {
            const im = document.createElement('img');
            im.setAttribute('src', s);
            const w = n.getAttribute('width');
            const hh = n.getAttribute('height');
            if (/^\d{1,4}$/.test(w || '')) im.setAttribute('width', w);
            if (/^\d{1,4}$/.test(hh || '')) im.setAttribute('height', hh);
            dst.appendChild(im);
          }
          continue;
        }
        if (tag === 'table') {
          const tb = document.createElement('table');
          for (const tr of n.querySelectorAll(':scope > tr, :scope > tbody > tr, :scope > thead > tr, :scope > tfoot > tr')) {
            const r2 = document.createElement('tr');
            for (const td of tr.children) {
              if (!/^(td|th)$/i.test(td.tagName)) continue;
              const c2 = document.createElement('td');
              const cs = td.getAttribute('colspan');
              const rs = td.getAttribute('rowspan');
              if (/^\d{1,2}$/.test(cs || '') && cs !== '1') c2.setAttribute('colspan', cs);
              if (/^\d{1,2}$/.test(rs || '') && rs !== '1') c2.setAttribute('rowspan', rs);
              c2.setAttribute('style', 'border:1px solid #000');
              const inner = document.createElement('div');
              walk(td, inner, false);
              const p2 = document.createElement('p');
              while (inner.firstChild) p2.appendChild(inner.firstChild);
              c2.appendChild(p2);
              r2.appendChild(c2);
            }
            tb.appendChild(r2);
          }
          dst.appendChild(tb);
          continue;
        }
        if (tag === 'ul' || tag === 'ol') {
          const isOl = tag === 'ol';
          if (isOl) olCount = 0;
          for (const li of n.children) {
            if (li.tagName.toLowerCase() !== 'li') continue;
            const p = document.createElement('p');
            p.appendChild(document.createTextNode(isOl ? ++olCount + '. ' : '• '));
            walk(li, p, false);
            dst.appendChild(p);
          }
          continue;
        }
        if (/^h[1-6]$/.test(tag) || BLOCK_P.has(tag)) {
          const p = document.createElement('p');
          const st = keepStyle(n);
          if (/^h[1-6]$/.test(tag)) { const b = document.createElement('b'); walk(n, b, false); p.appendChild(b); }
          else walk(n, p, tag === 'pre');
          const ta = (n.getAttribute('style') || '').match(/text-align\s*:\s*(left|center|right|justify)/i);
          if (ta) p.setAttribute('data-jc', ta[1].toLowerCase() === 'justify' ? 'both' : ta[1].toLowerCase());
          if (st && tag !== 'li') { const sp = document.createElement('span'); sp.setAttribute('style', st); while (p.firstChild) sp.appendChild(p.firstChild); p.appendChild(sp); }
          // 안에 블록이 또 있으면 평평하게(문단 안의 문단 방지)
          dst.appendChild(p);
          continue;
        }
        if (tag === 'a') {
          const href = cleanHref(n.getAttribute('href') || '');
          if (href && href !== '#') {
            const a = document.createElement('a');
            a.setAttribute('href', href);
            walk(n, a, inPre);
            dst.appendChild(a);
          } else walk(n, dst, inPre);
          continue;
        }
        if (INLINE_OK.has(tag)) {
          const keepTag = ['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'sup', 'sub'].includes(tag) ? tag : 'span';
          const w = document.createElement(keepTag);
          const st = keepStyle(n);
          if (st) w.setAttribute('style', st);
          if (tag === 'font') {
            const face = n.getAttribute('face');
            if (face && /^[\w\s\-가-힣]{1,40}$/.test(face)) w.setAttribute('style', (w.getAttribute('style') ? w.getAttribute('style') + ';' : '') + "font-family:'" + face + "'");
          }
          walk(n, w, inPre);
          dst.appendChild(w);
          continue;
        }
        walk(n, dst, inPre); // 모르는 태그는 벗기고 안의 것만
      }
    }
    walk(d.body, out, false);
    return out;
  };

  function insertClipboard(htmlText, plain) {
    ed.focus();
    ed.checkpoint();
    if (htmlText) {
      const out = ed.sanitizePaste(htmlText);
      if (out.childNodes.length) {
        // 블록이 하나뿐이면 안쪽만 넣어 문단이 쪼개지지 않게 한다
        const onlyP = out.children.length === 1 && out.firstElementChild.tagName === 'P' && out.childNodes.length === 1;
        document.execCommand('insertHTML', false, onlyP ? out.firstElementChild.innerHTML : out.innerHTML);
        adoptImages();
        ed.changed();
        return;
      }
    }
    if (plain) {
      const lines = plain.replace(/\r\n?/g, '\n').split('\n');
      lines.forEach((ln, i) => {
        if (i > 0) document.execCommand('insertParagraph');
        if (ln) document.execCommand('insertText', false, ln);
      });
      ed.changed();
    }
  }
  ed.insertClipboard = insertClipboard;

  // 붙여 넣은 그림(data: 또는 이 문서의 그림 주소)을 저장할 수 있는 새 그림으로 바꾼다
  async function adoptImages() {
    const imgs = [...body.querySelectorAll('img')].filter((i) => !i.hasAttribute('data-new') && !i.closest('[data-raw]'));
    for (const im of imgs) {
      try {
        const src = im.getAttribute('src') || '';
        let bytes;
        let ext;
        if (src.startsWith('data:')) {
          const m = /^data:image\/(png|jpeg|gif);base64,(.+)$/.exec(src);
          if (!m) { im.remove(); continue; }
          const bin = atob(m[2]);
          bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          ext = m[1] === 'jpeg' ? 'jpg' : m[1];
        } else if (pkg.urlInfo.has(src)) {
          const inf = pkg.urlInfo.get(src);
          bytes = inf.bytes;
          ext = inf.ext;
        } else { im.remove(); continue; }
        const id = pkg.registerImage(bytes, ext, 'image.' + ext);
        const url = URL.createObjectURL(new Blob([bytes], { type: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext }));
        pkg.urlInfo.set(url, { bytes, ext });
        im.setAttribute('src', url);
        im.setAttribute('data-new', id);
        if (!im.getAttribute('width')) await new Promise((res) => { const t0 = new Image(); t0.onload = () => { const w = Math.min(t0.naturalWidth, Math.floor(contentWidthTwips() / TWIPS_PX)); im.setAttribute('width', String(w)); im.setAttribute('height', String(Math.round((t0.naturalHeight * w) / t0.naturalWidth))); res(); }; t0.onerror = res; t0.src = url; });
      } catch { im.remove(); }
    }
    if (imgs.length) { ed.checkpoint(); onDirty && onDirty(); }
  }
  ed.adoptImages = adoptImages;

  // ---------------------------------------------------------------- 이벤트
  const listeners = [];
  const on = (target, type, fn, o) => { target.addEventListener(type, fn, o); listeners.push([target, type, fn, o]); };

  on(body, 'input', () => { if (ed.composing) return; fixFontTags(); onDirty && onDirty(); scheduleSnap(); scheduleRenumber(); scheduleStats(); });
  on(body, 'compositionstart', () => { ed.composing = true; });
  on(body, 'compositionend', () => { ed.composing = false; fixFontTags(); onDirty && onDirty(); scheduleSnap(); scheduleRenumber(); scheduleStats(); });
  on(body, 'beforeinput', (e) => {
    if (e.inputType === 'historyUndo') { e.preventDefault(); ed.undo(); }
    else if (e.inputType === 'historyRedo') { e.preventDefault(); ed.redo(); }
    else if (e.inputType === 'insertFromDrop' || e.inputType === 'insertFromYank') e.preventDefault();
  });
  on(body, 'paste', (e) => {
    e.preventDefault();
    const cd = e.clipboardData;
    if (!cd) return;
    const html = cd.getData('text/html');
    const plain = cd.getData('text/plain');
    const file = [...(cd.files || [])].find((f) => /^image\/(png|jpeg|gif)$/.test(f.type));
    if (file && !html && ed.insertImageFile) { ed.insertImageFile(file); return; }
    insertClipboard(html, plain);
  });
  on(body, 'drop', (e) => e.preventDefault());
  on(body, 'dragover', (e) => e.preventDefault());
  on(body, 'click', (e) => {
    const a = e.target.closest && e.target.closest('a');
    if (a) {
      e.preventDefault();
      const href = a.getAttribute('href') || '';
      if ((e.ctrlKey || e.metaKey) && /^(https?:|mailto:|tel:)/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
    }
  });
  on(body, 'focus', () => { try { document.execCommand('styleWithCSS', false, true); document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* 무시 */ } });
  on(body, 'keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) ed.redo(); else ed.undo(); return; }
      if (k === 'y') { e.preventDefault(); ed.redo(); return; }
      if (k === 'k' && ed.onLinkKey) { e.preventDefault(); ed.onLinkKey(); return; }
      if (k === 'f' && ed.onFindKey) { e.preventDefault(); ed.onFindKey(false); return; }
      if (k === 'h' && ed.onFindKey) { e.preventDefault(); ed.onFindKey(true); return; }
    }
    if (e.key === 'Tab' && !mod && !e.altKey && ed.onTab) { if (ed.onTab(e.shiftKey)) e.preventDefault(); }
  });
  // 선택이 바뀔 때: 마지막 선택 기억, 표 칸 선택 표시, 리본 상태 갱신
  let selRaf = 0;
  on(document, 'selectionchange', () => {
    const s = document.getSelection();
    if (!s || !s.rangeCount || !inBody(s.anchorNode)) return;
    ed.lastRange = s.getRangeAt(0).cloneRange();
    if (selRaf) return;
    selRaf = requestAnimationFrame(() => { selRaf = 0; if (ed.disposed) return; markCells(); onState && onState(true); });
  });
  function markCells() {
    for (const c of body.querySelectorAll('td[data-ui-sel]')) c.removeAttribute('data-ui-sel');
    const s = document.getSelection();
    if (!s || !s.rangeCount || s.isCollapsed || !inBody(s.anchorNode)) return;
    const a = ed.closestCell(s.anchorNode);
    const f = ed.closestCell(s.focusNode);
    if (!a || !f || a === f) return;
    const tb = a.closest('table');
    let f2 = f;
    while (f2 && f2.closest('table') !== tb) f2 = f2.parentElement && f2.parentElement.closest('td');
    if (!f2 || f2 === a) return;
    for (const c of ed.cellsBetween(a, f2)) c.setAttribute('data-ui-sel', '1');
  }
  // 두 칸 사이의 직사각형 안의 칸들(DOM 의 colspan/rowspan 으로 격자를 계산)
  ed.cellsBetween = (a, b) => {
    const tb = a.closest('table');
    const rows = [...tb.rows];
    const map = []; // [r][c] = td
    const pos = new Map();
    rows.forEach((tr, r) => {
      map[r] = map[r] || [];
      let c = 0;
      for (const td of tr.cells) {
        while (map[r][c]) c++;
        const cs = Number(td.getAttribute('colspan')) || 1;
        const rs = Number(td.getAttribute('rowspan')) || 1;
        pos.set(td, { r, c, cs, rs });
        for (let i = 0; i < rs; i++) { map[r + i] = map[r + i] || []; for (let j = 0; j < cs; j++) map[r + i][c + j] = td; }
        c += cs;
      }
    });
    const pa = pos.get(a);
    const pb = pos.get(b);
    if (!pa || !pb) return [a];
    let r1 = Math.min(pa.r, pb.r), c1 = Math.min(pa.c, pb.c);
    let r2 = Math.max(pa.r + pa.rs - 1, pb.r + pb.rs - 1), c2 = Math.max(pa.c + pa.cs - 1, pb.c + pb.cs - 1);
    let ch = true;
    while (ch) {
      ch = false;
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
        const td = map[r] && map[r][c];
        if (!td) continue;
        const p = pos.get(td);
        if (p.r < r1) { r1 = p.r; ch = true; }
        if (p.c < c1) { c1 = p.c; ch = true; }
        if (p.r + p.rs - 1 > r2) { r2 = p.r + p.rs - 1; ch = true; }
        if (p.c + p.cs - 1 > c2) { c2 = p.c + p.cs - 1; ch = true; }
      }
    }
    const out = [];
    const seen = new Set();
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) { const td = map[r] && map[r][c]; if (td && !seen.has(td)) { seen.add(td); out.push(td); } }
    return out;
  };

  const onResize = () => { ed.fit(); };
  window.addEventListener('resize', onResize);

  ed.dispose = () => {
    ed.disposed = true;
    clearTimeout(snapTimer);
    clearTimeout(renumTimer);
    clearTimeout(statTimer);
    for (const [tg, ty, fn, o] of listeners) tg.removeEventListener(ty, fn, o);
    window.removeEventListener('resize', onResize);
  };

  // 첫 상태
  renumber();
  pushSnap(true);
  ed.stats = null;
  applyPage();
  scheduleStats();
  return ed;
}
