// 워드 편집기 명령(브라우저 전용): 글자 서식, 문단 서식, 스타일, 목록, 표, 삽입, 쪽 설정, 찾기. 리본(ribbonspec.js)이 부른다.
// 글자 서식은 execCommand(styleWithCSS)로, 문단 서식은 data-* 속성으로 바꾸고, 저장할 때 write.js 가 원본 XML 에서 바뀐 속성만 고친다.
import { toDom, tableFromDom, cleanHref } from './dom.js';
import { restyleTable, insertRow, deleteRow, insertCol, deleteCol, rectOf, cellsInRect, mergeCells, splitCell, setShade, setBorders, newTable, layout } from './tableops.js';
import { safeFontName } from './fmt.js';
import { stepFontSize, parseFontSize } from './fontsizes.js';
import { PAPER_SIZES_MM, PAPER_NAMES, paperTwips, twipsToCm, cmToTwips, MARGIN_PRESETS, matchPaper, marginsFit } from './paper.js';
import { IMAGE_TYPES } from './pkg.js';
import { t } from '../common/i18n.js';
import { changeCaseInRange } from '../ribbon/textops.js';

const TWIPS_PX = 15;
const hex6 = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null);
const rgbToHex = (s) => {
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/.exec(s || '');
  if (!m) return hex6(s);
  if (m[4] !== undefined && Number(m[4]) === 0) return null;
  return '#' + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('');
};

function elx(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// 간단한 입력 대화상자. fields: [{id,label,type:'text'|'number'|'select'|'checkbox'|'textarea', value, options:[{value,label}], min,max,step,hint}]
export function dialog(title, fields, { okLabel = t('확인'), note = '' } = {}) {
  return new Promise((resolve) => {
    document.getElementById('dx-dialog')?.remove();
    const ov = elx('div', 'overlay');
    ov.id = 'dx-dialog';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-label', title);
    const sheet = elx('section', 'sheet update-sheet dx-dlg');
    sheet.appendChild(elx('h2', null, title));
    if (note) sheet.appendChild(elx('p', 'tm', note));
    const inputs = {};
    for (const f of fields) {
      const id = 'dx-f-' + f.id;
      const row = elx('div', f.type === 'checkbox' ? 'dx-frow chk' : 'dx-frow');
      let inp;
      if (f.type === 'select') {
        inp = elx('select');
        for (const o of f.options) { const op = elx('option', null, o.label); op.value = String(o.value); inp.appendChild(op); }
        inp.value = String(f.value ?? f.options[0].value);
      } else if (f.type === 'textarea') {
        inp = elx('textarea');
        inp.rows = f.rows || 3;
        inp.value = f.value ?? '';
      } else {
        inp = elx('input');
        inp.type = f.type || 'text';
        if (f.type === 'checkbox') inp.checked = !!f.value; else inp.value = f.value ?? '';
        if (f.min !== undefined) inp.min = String(f.min);
        if (f.max !== undefined) inp.max = String(f.max);
        if (f.step !== undefined) inp.step = String(f.step);
        inp.autocomplete = 'off';
        inp.spellcheck = false;
      }
      inp.id = id;
      inputs[f.id] = inp;
      const lab = elx('label', null, f.label);
      lab.htmlFor = id;
      if (f.type === 'checkbox') row.append(inp, lab); else row.append(lab, inp);
      if (f.hint) row.appendChild(elx('div', 'tm', f.hint));
      sheet.appendChild(row);
    }
    const err = elx('p', 'ai-error');
    err.setAttribute('role', 'alert');
    sheet.appendChild(err);
    const act = elx('div', 'update-actions');
    const ok = elx('button', 'primary', okLabel);
    ok.type = 'button';
    const cancel = elx('button', null, t('취소'));
    cancel.type = 'button';
    const done = (v) => { ov.remove(); resolve(v); };
    const collect = () => {
      const out = {};
      for (const f of fields) { const i = inputs[f.id]; out[f.id] = f.type === 'checkbox' ? i.checked : f.type === 'number' ? Number(i.value) : i.value; }
      return out;
    };
    ok.addEventListener('click', () => {
      const v = collect();
      for (const f of fields) if (f.validate) { const m = f.validate(v[f.id], v); if (m) { err.textContent = m; inputs[f.id].focus(); return; } }
      done(v);
    });
    cancel.addEventListener('click', () => done(null));
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { e.preventDefault(); ok.click(); } });
    act.append(ok, cancel);
    sheet.appendChild(act);
    ov.appendChild(sheet);
    document.body.appendChild(ov);
    const first = fields.length ? inputs[fields[0].id] : ok;
    first.focus();
    if (first.select) { try { first.select(); } catch { /* 무시 */ } }
  });
}

// 글자만 있는 정보 창(글자 수, 메모 보기)
export function infoDialog(title, buildBody) {
  return new Promise((resolve) => {
    document.getElementById('dx-dialog')?.remove();
    const ov = elx('div', 'overlay');
    ov.id = 'dx-dialog';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-label', title);
    const sheet = elx('section', 'sheet update-sheet dx-dlg');
    sheet.appendChild(elx('h2', null, title));
    sheet.appendChild(buildBody());
    const act = elx('div', 'update-actions');
    const ok = elx('button', 'primary', t('닫기'));
    ok.type = 'button';
    const done = () => { ov.remove(); resolve(); };
    ok.addEventListener('click', done);
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(); });
    act.appendChild(ok);
    sheet.appendChild(act);
    ov.appendChild(sheet);
    document.body.appendChild(ov);
    ok.focus();
  });
}

export const SPECIAL_CHARS = ['©', '®', '™', '°', '±', '×', '÷', '≠', '≤', '≥', '≈', '∞', '√', '∑', 'π', 'α', 'β', 'γ', 'μ', 'Ω', '←', '↑', '→', '↓', '↔', '⇒', '★', '☆', '●', '○', '■', '□', '▲', '△', '▼', '▽', '◆', '◇', '♠', '♥', '♣', '♦', '♪', '☎', '※', '§', '¶', '†', '‡', '•', '…', '·', '‰', '′', '″', '€', '£', '¥', '₩', '¢', '①', '②', '③', '④', '⑤', 'ⓐ', 'ⓑ', '㉠', '㉡', '㉢', '㈠', '㈡'];

const STYLE_KEYS = [['normal', '본문'], ['h1', '제목 1'], ['h2', '제목 2'], ['h3', '제목 3'], ['title', '표제'], ['subtitle', '부제']];
export const FONT_CHOICES = ['맑은 고딕', '나눔고딕', '굴림', '돋움', '바탕', '궁서', 'Arial', 'Calibri', 'Times New Roman', 'Courier New', 'Verdana', 'Georgia'];

export function createCommands(ed, ctx) {
  const { pkg, body, styles, numbering } = ed;
  const toast = ctx.toast;
  const ignoreErr = (fn) => { try { return fn(); } catch { return undefined; } };

  const exec = (cmd, arg) => { ed.focus(); const ok = ignoreErr(() => document.execCommand(cmd, false, arg)); ed.changed(); return ok; };
  const guard = () => { if (!ed.curRange()) { toast(t('본문을 먼저 눌러 위치를 정해 주세요.'), true); return false; } return true; };
  const inRawChip = () => { const r = ed.curRange(); const e = r && (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement); return !!(e && e.closest('[data-raw]')); };

  const C = {};

  // ---------------------------------------------------------------- 클립보드, 되돌리기
  C.undo = () => { ed.undo(); };
  C.redo = () => { ed.redo(); };
  C.cut = () => { if (!guard()) return; ed.focus(); const ok = ignoreErr(() => document.execCommand('cut')); if (!ok) toast(t('이 환경에서는 Ctrl+X 를 사용해 주세요.'), true); ed.changed(); };
  C.copy = () => { if (!guard()) return; ed.focus(); const ok = ignoreErr(() => document.execCommand('copy')); if (!ok) toast(t('이 환경에서는 Ctrl+C 를 사용해 주세요.'), true); };
  C.paste = async () => {
    if (!guard()) return;
    ed.focus();
    try {
      if (navigator.clipboard && navigator.clipboard.read) {
        const items = await navigator.clipboard.read();
        for (const it of items) {
          if (it.types.includes('text/html')) { const html = await (await it.getType('text/html')).text(); const plain = it.types.includes('text/plain') ? await (await it.getType('text/plain')).text() : ''; ed.insertClipboard(html, plain); return; }
          if (it.types.includes('text/plain')) { ed.insertClipboard('', await (await it.getType('text/plain')).text()); return; }
        }
        return;
      }
      if (navigator.clipboard && navigator.clipboard.readText) { ed.insertClipboard('', await navigator.clipboard.readText()); return; }
    } catch { /* 권한이 없으면 아래 안내 */ }
    toast(t('붙여넣기 권한이 없습니다. Ctrl+V 를 사용해 주세요.'), true);
  };

  // ---------------------------------------------------------------- 글자 서식
  for (const [name, cmd] of [['bold', 'bold'], ['italic', 'italic'], ['underline', 'underline'], ['strike', 'strikeThrough'], ['sup', 'superscript'], ['sub', 'subscript']]) {
    C[name] = () => { if (!guard()) return; exec(cmd); };
  }
  C.fontName = (name) => {
    const n = safeFontName(name);
    if (!n || !guard()) return;
    exec('fontName', n);
  };
  C.fontSize = (pt) => {
    const v = typeof pt === 'number' ? pt : parseFontSize(pt);
    if (!v || !guard()) return;
    ed.pendingSize = v;
    ed.focus();
    ignoreErr(() => document.execCommand('styleWithCSS', false, false));
    ignoreErr(() => document.execCommand('fontSize', false, '7'));
    ignoreErr(() => document.execCommand('styleWithCSS', false, true));
    ed.changed();
  };
  C.sizeStep = (dir) => {
    if (!guard()) return;
    const cur = ed.state().size || 10;
    C.fontSize(stepFontSize(cur, dir));
  };
  C.foreColor = (c) => { if (!guard()) return; exec('foreColor', hex6(c) || '#000000'); };
  C.highlight = (c) => { if (!guard()) return; const h = hex6(c); exec('hiliteColor', h || 'transparent'); };
  C.clearFormat = () => {
    if (!guard()) return;
    ed.focus();
    ignoreErr(() => document.execCommand('removeFormat'));
    for (const p of ed.selectedParas()) {
      for (const k of ['data-jc', 'data-il', 'data-fl', 'data-ls', 'data-bf', 'data-af', 'data-shd', 'data-bb']) p.removeAttribute(k);
      if (p.getAttribute('data-sid')) p.removeAttribute('data-sid');
      ed.restyle(p);
    }
    ed.changed();
  };

  // 서식 복사: 한 번 누르면 현재 글자 서식을 기억하고, 다음에 글자를 선택하면 입힌다
  let painter = null;
  C.painterActive = () => !!painter;
  C.formatPainter = () => {
    if (painter) { painter = null; ctx.sync(); return; }
    if (!guard()) return;
    const st = ed.state();
    const r = ed.curRange();
    const e = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const cs = getComputedStyle(e);
    painter = { bold: st.bold, italic: st.italic, underline: st.underline, strike: st.strike, font: st.font, size: st.size, color: rgbToHex(cs.color), bg: rgbToHex(cs.backgroundColor) };
    toast(t('서식을 복사했습니다. 서식을 입힐 글자를 선택해 주세요.'));
    ctx.sync();
    const once = () => {
      body.removeEventListener('mouseup', once);
      body.removeEventListener('touchend', once);
      setTimeout(() => {
        const p = painter;
        painter = null;
        const r2 = ed.curRange();
        if (p && r2 && !r2.collapsed) {
          ed.focus();
          const cur = ed.state();
          for (const [k, cmd] of [['bold', 'bold'], ['italic', 'italic'], ['underline', 'underline'], ['strike', 'strikeThrough']]) if (cur[k] !== p[k]) ignoreErr(() => document.execCommand(cmd));
          if (p.font) C.fontName(p.font);
          if (p.size) C.fontSize(p.size);
          if (p.color) ignoreErr(() => document.execCommand('foreColor', false, p.color));
          ignoreErr(() => document.execCommand('hiliteColor', false, p.bg || 'transparent'));
          ed.changed();
        }
        ctx.sync();
      }, 0);
    };
    body.addEventListener('mouseup', once);
    body.addEventListener('touchend', once);
  };

  // ---------------------------------------------------------------- 문단 서식
  const eachPara = (fn) => {
    if (!guard()) return;
    const ps = ed.selectedParas();
    if (!ps.length) return;
    for (const p of ps) { fn(p); ed.restyle(p); }
    ed.renumber();
    ed.changed();
  };
  C.align = (jc) => eachPara((p) => p.setAttribute('data-jc', jc));
  const hasList = (p) => { const n = p.getAttribute('data-nid'); return n !== null ? n !== '0' : !!styles.numOf(p.getAttribute('data-sid')); };
  C.indent = (dir) => eachPara((p) => {
    if (hasList(p)) {
      const lv = Math.min(8, Math.max(0, (Number(p.getAttribute('data-lvl')) || 0) + dir));
      p.setAttribute('data-lvl', String(lv));
      if (p.getAttribute('data-nid') === null) { const sn = styles.numOf(p.getAttribute('data-sid')); if (sn) p.setAttribute('data-nid', sn.nid); }
      p.removeAttribute('data-il');
      p.removeAttribute('data-fl');
    } else {
      const cur = Number(p.getAttribute('data-il')) || 0;
      const next = Math.max(0, cur + dir * 720);
      if (next) p.setAttribute('data-il', String(next)); else p.removeAttribute('data-il');
    }
  });
  C.lineSpacing = (v) => eachPara((p) => { if (v) p.setAttribute('data-ls', String(Math.round(v * 240))); else p.removeAttribute('data-ls'); });
  C.spacing = (kind) => eachPara((p) => {
    if (kind === 'before') p.setAttribute('data-bf', '240');
    else if (kind === 'after') p.setAttribute('data-af', '240');
    else { p.removeAttribute('data-bf'); p.removeAttribute('data-af'); }
  });
  C.paraShade = (c) => { const h = hex6(c); eachPara((p) => { if (h) p.setAttribute('data-shd', h.slice(1).toUpperCase()); else p.removeAttribute('data-shd'); }); };
  C.setStyle = (key) => eachPara((p) => {
    const id = styles.ensure(key);
    if (!id) return;
    if (key === 'normal' && id === styles.defaultPara) p.removeAttribute('data-sid'); else p.setAttribute('data-sid', id);
    ed.refreshCss();
  });
  C.styleKeyOf = (sid) => {
    if (!sid) return 'normal';
    for (const [k] of STYLE_KEYS) if (styles.idOf(k) === sid) return k;
    return sid === styles.defaultPara ? 'normal' : '';
  };
  C.styleOptions = () => STYLE_KEYS.map(([v, l]) => ({ value: v, label: t(l) }));

  C.list = (kind) => {
    if (!guard()) return;
    const ps = ed.selectedParas();
    if (!ps.length) return;
    const allSame = ps.every((p) => hasList(p) && numbering.kindOf(p.getAttribute('data-nid') ?? (styles.numOf(p.getAttribute('data-sid')) || {}).nid) === kind);
    if (allSame) {
      for (const p of ps) {
        if (styles.numOf(p.getAttribute('data-sid'))) p.setAttribute('data-nid', '0'); else p.removeAttribute('data-nid');
        p.removeAttribute('data-lvl');
        p.removeAttribute('data-num');
        ed.restyle(p);
      }
    } else {
      let nid = null;
      if (kind === 'number') {
        let prev = ps[0].previousElementSibling;
        while (prev && prev.tagName !== 'P') prev = null;
        if (prev && hasList(prev) && numbering.kindOf(prev.getAttribute('data-nid')) === 'number') nid = prev.getAttribute('data-nid');
      }
      if (!nid) nid = numbering.ensureList(kind);
      for (const p of ps) {
        p.setAttribute('data-nid', nid);
        if (p.getAttribute('data-lvl') === null) p.setAttribute('data-lvl', '0');
        p.removeAttribute('data-il');
        p.removeAttribute('data-fl');
        ed.restyle(p);
      }
    }
    ed.renumber();
    ed.changed();
  };

  // ---------------------------------------------------------------- 삽입
  C.link = async () => {
    if (!guard()) return;
    const r = ed.curRange();
    const startEl = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const cur = startEl && startEl.closest('a');
    const sel = ed.selectionText();
    const v = await dialog(t('링크'), [
      { id: 'url', label: t('주소(http, https, mailto, tel)'), value: cur ? cur.getAttribute('href') : 'https://', validate: (x) => (cleanHref(x.trim()) && x.trim() !== '#' ? '' : t('http://, https://, mailto:, tel: 로 시작하는 주소를 넣어 주세요.')) },
      ...(!sel && !cur ? [{ id: 'text', label: t('표시할 글자'), value: '' }] : []),
    ]);
    if (!v) return;
    const url = cleanHref(v.url.trim());
    ed.focus();
    if (cur && r.collapsed) {
      cur.setAttribute('href', url);
      cur.removeAttribute('data-hr');
      cur.removeAttribute('data-an');
    } else if (sel || !r.collapsed) ignoreErr(() => document.execCommand('createLink', false, url));
    else {
      const a = document.createElement('a');
      a.setAttribute('href', url);
      a.textContent = (v.text || '').trim() || url;
      r.insertNode(a);
      const s = document.getSelection();
      s.collapseToEnd ? s.collapse(a, 1) : null;
    }
    ed.changed();
  };
  C.unlink = () => { if (!guard()) return; exec('unlink'); };

  C.pageBreak = () => {
    if (!guard()) return;
    ed.focus();
    const sp = document.createElement('span');
    sp.className = 'dx-pb';
    sp.setAttribute('data-k', 'pb');
    sp.setAttribute('contenteditable', 'false');
    sp.setAttribute('data-label', t('쪽 나눔'));
    const r = ed.curRange();
    r.collapse(false);
    r.insertNode(sp);
    const s = document.getSelection();
    const after = document.createRange();
    after.setStartAfter(sp);
    after.collapse(true);
    s.removeAllRanges();
    s.addRange(after);
    ed.changed();
  };
  C.hrule = () => {
    if (!guard()) return;
    const p = ed.closestP(ed.curRange().startContainer);
    const np = toDom({ t: 'p', a: { 'data-bb': '1', style: 'border-bottom:1px solid #000' }, c: [{ t: 'br', a: {}, c: [] }] }, document);
    const top = topBlock(p);
    if (top) top.after(np); else body.appendChild(np);
    ed.changed();
  };
  C.specialChar = async () => {
    if (!guard()) return;
    const ch = await new Promise((resolve) => {
      infoDialog(t('특수문자'), () => {
        const g = elx('div', 'dx-chars');
        for (const c of SPECIAL_CHARS) {
          const b = elx('button', 'dx-char', c);
          b.type = 'button';
          b.addEventListener('click', () => { resolve(c); document.getElementById('dx-dialog')?.remove(); });
          g.appendChild(b);
        }
        return g;
      }).then(() => resolve(null));
    });
    if (!ch) return;
    ed.focus();
    ignoreErr(() => document.execCommand('insertText', false, ch));
    ed.changed();
  };

  // 34C: 날짜·특수문자 같은 글을 커서 자리에 넣기, 대/소문자 바꾸기(글자 노드만 제자리에서 바꿔 서식 유지), 모두 선택
  C.insertText = (txt) => {
    if (!txt || !guard()) return;
    ed.focus();
    ignoreErr(() => document.execCommand('insertText', false, String(txt)));
    ed.changed();
  };
  C.changeCase = (mode) => {
    if (!guard()) return;
    const r = ed.curRange();
    if (!r || r.collapsed) { toast(t('바꿀 글자를 먼저 고르세요.'), true); return; }
    if (changeCaseInRange(r, mode)) ed.changed();
  };
  C.selectAll = () => {
    ed.focus();
    const s = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(body);
    s.removeAllRanges();
    s.addRange(r);
  };

  function topBlock(node) {
    let e = node && node.nodeType === 1 ? node : node && node.parentElement;
    while (e && e.parentElement !== body) e = e.parentElement;
    return e || null;
  }
  C.insertTable = (rows, cols) => {
    if (!guard()) return;
    ed.checkpoint();
    const vt = newTable(rows, cols, ed.contentWidthTwips());
    const dom = toDom(vt, document);
    const top = topBlock(ed.curRange().startContainer);
    if (top) top.after(dom); else body.appendChild(dom);
    if (!dom.nextElementSibling) dom.after(toDom({ t: 'p', a: {}, c: [{ t: 'br', a: {}, c: [] }] }, document));
    putCaret(dom.querySelector('td p') || dom.querySelector('td'));
    ed.changed();
  };
  function putCaret(node, atEnd = false) {
    if (!node) return;
    const r = document.createRange();
    r.selectNodeContents(node);
    r.collapse(!atEnd);
    const s = document.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    ed.lastRange = r.cloneRange();
  }

  C.insertImage = () => new Promise((resolve) => {
    if (!guard()) { resolve(); return; }
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/png,image/jpeg,image/gif';
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', async () => { const f = inp.files && inp.files[0]; inp.remove(); if (f) await ed.insertImageFile(f); resolve(); });
    inp.addEventListener('cancel', () => { inp.remove(); resolve(); });
    inp.click();
  });
  ed.insertImageFile = async (file) => {
    const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif' })[file.type];
    if (!ext || !IMAGE_TYPES[ext]) { toast(t('PNG, JPEG, GIF 그림만 넣을 수 있습니다.'), true); return; }
    if (file.size > 20 * 1024 * 1024) { toast(t('그림이 너무 큽니다(20MB 이하).'), true); return; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const id = pkg.registerImage(bytes, ext, file.name);
    const url = URL.createObjectURL(new Blob([bytes], { type: file.type }));
    pkg.urlInfo.set(url, { bytes, ext });
    const dim = await new Promise((res) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => res(null); im.src = url; });
    if (!dim || !dim.w) { toast(t('그림을 읽지 못했습니다.'), true); return; }
    const maxW = Math.floor(ed.contentWidthTwips() / TWIPS_PX);
    const w = Math.min(dim.w, maxW);
    const hh = Math.round((dim.h * w) / dim.w);
    ed.focus();
    const img = document.createElement('img');
    img.setAttribute('src', url);
    img.setAttribute('width', String(w));
    img.setAttribute('height', String(hh));
    img.setAttribute('data-new', id);
    img.setAttribute('alt', file.name.slice(0, 100));
    const r = ed.curRange();
    if (!r) { toast(t('본문을 먼저 눌러 위치를 정해 주세요.'), true); return; }
    r.collapse(false);
    r.insertNode(img);
    putCaret(img.parentNode, true);
    ed.changed();
  };

  // ---------------------------------------------------------------- 표
  C.inTable = () => !!ed.state().inTable;
  function tableCtx() {
    const r = ed.curRange();
    if (!r) return null;
    const cell = ed.closestCell(r.startContainer);
    if (!cell) return null;
    return { cell, table: cell.closest('table') };
  }
  // 표를 가상 노드로 바꿔 연산하고 다시 DOM 으로 바꿔 끼운다. fn(vt, vcell, rectCells) 은 새로 선택할 칸(가상)을 돌려줄 수 있다.
  function tableOp(fn) {
    const tc = tableCtx();
    if (!tc) { toast(t('표 안을 먼저 눌러 주세요.'), true); return; }
    ed.checkpoint();
    const sel = [...tc.table.querySelectorAll('td[data-ui-sel]')];
    for (const c of tc.table.querySelectorAll('td[data-ui-sel]')) c.removeAttribute('data-ui-sel');
    const vt = tableFromDom(tc.table);
    const idx = (td) => { const tr = td.parentElement; return [[...tc.table.rows].indexOf(tr), [...tr.cells].indexOf(td)]; };
    const toV = (td) => { const [ri, ci] = idx(td); return vt.c[ri] && vt.c[ri].c[ci]; };
    const vcell = toV(tc.cell);
    const vsel = sel.length ? sel.map(toV).filter(Boolean) : [vcell];
    const target = fn(vt, vcell, vsel);
    if (target === false) return;
    restyleTable(vt);
    const dom = toDom(vt, document);
    tc.table.replaceWith(dom);
    let place = null;
    if (target && target.t === 'td') {
      const ri = vt.c.findIndex((tr) => tr.c.includes(target));
      if (ri >= 0) place = dom.rows[ri] && dom.rows[ri].cells[vt.c[ri].c.indexOf(target)];
    }
    putCaret((place || dom.querySelector('td')).querySelector('p') || place);
    ed.changed();
  }
  const rowOf = (vt, vcell) => vt.c.findIndex((tr) => tr.c.includes(vcell));
  const colOf = (vt, vcell) => layout(vt).pos.get(vcell).c;
  C.rowAbove = () => tableOp((vt, vc) => { insertRow(vt, rowOf(vt, vc), false); return vc; });
  C.rowBelow = () => tableOp((vt, vc) => { insertRow(vt, rowOf(vt, vc), true); return vc; });
  C.colLeft = () => tableOp((vt, vc) => { insertCol(vt, colOf(vt, vc), false); return vc; });
  C.colRight = () => tableOp((vt, vc) => { insertCol(vt, colOf(vt, vc), true); return vc; });
  C.rowDelete = () => tableOp((vt, vc) => {
    if (vt.c.length <= 1) { dropTable(vt); return false; }
    const r = rowOf(vt, vc);
    deleteRow(vt, r);
    const tr = vt.c[Math.min(r, vt.c.length - 1)];
    return tr.c[0];
  });
  C.colDelete = () => tableOp((vt, vc) => {
    const L = layout(vt);
    if (L.cols <= 1) { dropTable(vt); return false; }
    const c = colOf(vt, vc);
    deleteCol(vt, c);
    return vt.c[0].c[Math.min(c, vt.c[0].c.length - 1)];
  });
  function dropTable() { C.tableDelete(); }
  C.tableDelete = () => {
    const tc = tableCtx();
    if (!tc) return;
    ed.checkpoint();
    const next = tc.table.nextElementSibling || tc.table.previousElementSibling;
    tc.table.remove();
    if (!body.querySelector('p')) body.appendChild(toDom({ t: 'p', a: {}, c: [{ t: 'br', a: {}, c: [] }] }, document));
    putCaret(next && next.tagName === 'P' ? next : body.querySelector('p'));
    ed.changed();
  };
  C.merge = () => tableOp((vt, vc, vsel) => {
    const rect = vsel.length > 1 ? rectOf(vt, vsel[0], vsel[vsel.length - 1]) : null;
    if (!rect) { toast(t('합칠 칸을 두 개 이상 끌어서 선택해 주세요.'), true); return false; }
    // 선택 칸 전체를 감싸는 사각형
    let r2 = rect;
    for (const c of vsel) { const q = rectOf(vt, c, c); r2 = { r1: Math.min(r2.r1, q.r1), c1: Math.min(r2.c1, q.c1), r2: Math.max(r2.r2, q.r2), c2: Math.max(r2.c2, q.c2) }; }
    const L = layout(vt);
    const first = L.grid[r2.r1][r2.c1];
    if (!mergeCells(vt, r2)) { toast(t('합칠 칸을 두 개 이상 끌어서 선택해 주세요.'), true); return false; }
    return first;
  });
  C.split = () => tableOp((vt, vc) => {
    if (!splitCell(vt, vc)) { toast(t('나눌 수 있는 병합된 칸이 아닙니다.'), true); return false; }
    return vc;
  });
  C.cellShade = (c) => tableOp((vt, vc, vsel) => { const h = hex6(c); setShade(vsel, h ? h.slice(1).toUpperCase() : null); return vc; });
  C.borders = (kind) => tableOp((vt, vc, vsel) => {
    let rect = rectOf(vt, vsel[0], vsel[vsel.length - 1]);
    for (const c of vsel) { const q = rectOf(vt, c, c); rect = { r1: Math.min(rect.r1, q.r1), c1: Math.min(rect.c1, q.c1), r2: Math.max(rect.r2, q.r2), c2: Math.max(rect.c2, q.c2) }; }
    if (kind === 'table') { const L = layout(vt); rect = { r1: 0, c1: 0, r2: L.rows - 1, c2: L.cols - 1 }; setBorders(vt, rect, 'all'); vt.a['data-tb'] = '1'; }
    else setBorders(vt, rect, kind);
    return vc;
  });
  void cellsInRect;

  // Tab: 표에서는 다음/이전 칸, 목록에서는 수준 올림/내림
  ed.onTab = (shift) => {
    const r = ed.curRange();
    if (!r) return false;
    const p = ed.closestP(r.startContainer);
    if (p && hasList(p)) { C.indent(shift ? -1 : 1); return true; }
    const cell = ed.closestCell(r.startContainer);
    if (cell) {
      const cells = [...cell.closest('table').querySelectorAll('td')].filter((x) => x.closest('table') === cell.closest('table'));
      const i = cells.indexOf(cell);
      if (!shift && i === cells.length - 1) { C.rowBelow(); return true; }
      const nx = cells[shift ? i - 1 : i + 1];
      if (nx) putCaret(nx.querySelector('p') || nx);
      return true;
    }
    return false;
  };

  // ---------------------------------------------------------------- 쪽 설정
  C.paperOptions = () => PAPER_NAMES.map((n) => ({ name: n, label: n + ' (' + PAPER_SIZES_MM[n].w + ' × ' + PAPER_SIZES_MM[n].h + ' mm)' }));
  // 37A: 쪽 설정은 커서가 있는 구역에. ed.sectTarget() -> { el, commit?, index, count } (화면 쪽 stage37ui.js)
  const sectNow = () => (ed.sectTarget ? ed.sectTarget() : null);
  const pageOf = (s) => pkg.getPage(s && s.el);
  const applyPage = (p, s = sectNow()) => {
    if (s && s.commit) {
      ed.checkpoint();
      pkg.setPage(p, s.el);
      s.commit(s.el);
      ed.changed();
      toast(t('{n}번째 구역의 쪽 설정을 바꿨습니다.', { n: s.index + 1 }));
    } else pkg.setPage(p);
    ed.applyPage();
    ctx.dirty();
    ctx.sync();
  };
  C.setPaper = (name) => {
    const sz = paperTwips(name);
    if (!sz) return;
    const s = sectNow();
    const cur = pageOf(s);
    let w = sz.w;
    let h = sz.h;
    if (cur.landscape) [w, h] = [h, w];
    if (!marginsFit(cur, w, h)) { toast(t('여백이 너무 커서 이 용지에 맞지 않습니다. 여백을 먼저 줄여 주세요.'), true); return; }
    applyPage({ w, h, landscape: cur.landscape }, s);
  };
  C.setOrientation = (landscape) => {
    const s = sectNow();
    const cur = pageOf(s);
    if (cur.landscape === landscape) return;
    const w = Math.min(cur.w, cur.h);
    const h = Math.max(cur.w, cur.h);
    const next = landscape ? { w: h, h: w, landscape: true } : { w, h, landscape: false };
    if (!marginsFit(cur, next.w, next.h)) { toast(t('여백이 너무 커서 이 방향에 맞지 않습니다.'), true); return; }
    applyPage(next, s);
  };
  C.setMargins = (preset) => {
    const s = sectNow();
    const cur = pageOf(s);
    const m = { top: cmToTwips(preset.top), bottom: cmToTwips(preset.bottom), left: cmToTwips(preset.left), right: cmToTwips(preset.right) };
    if (!marginsFit(m, cur.w, cur.h)) { toast(t('여백이 너무 커서 이 용지에 맞지 않습니다.'), true); return; }
    applyPage(m, s);
  };
  C.marginPresets = () => MARGIN_PRESETS;
  C.pageSetup = async () => {
    const s = sectNow();
    const cur = pageOf(s);
    const v = await dialog(s && s.count > 1 ? t('쪽 설정({n}번째 구역)', { n: s.index + 1 }) : t('쪽 설정'), [
      { id: 'paper', label: t('용지'), type: 'select', value: matchPaper(cur.w, cur.h) || 'A4', options: PAPER_NAMES.map((n) => ({ value: n, label: n })) },
      { id: 'orient', label: t('방향'), type: 'select', value: cur.landscape ? 'l' : 'p', options: [{ value: 'p', label: t('세로') }, { value: 'l', label: t('가로') }] },
      ...['top', 'bottom', 'left', 'right'].map((k) => ({ id: k, label: ({ top: t('위 여백(cm)'), bottom: t('아래 여백(cm)'), left: t('왼쪽 여백(cm)'), right: t('오른쪽 여백(cm)') })[k], type: 'number', value: twipsToCm(cur[k]), min: 0, max: 20, step: 0.1 })),
    ]);
    if (!v) return;
    const sz = paperTwips(v.paper) || paperTwips('A4');
    let w = sz.w;
    let h = sz.h;
    const land = v.orient === 'l';
    if (land) [w, h] = [h, w];
    const m = { top: cmToTwips(v.top), bottom: cmToTwips(v.bottom), left: cmToTwips(v.left), right: cmToTwips(v.right) };
    if ([m.top, m.bottom, m.left, m.right].some((x) => !Number.isFinite(x) || x < 0)) { toast(t('여백 값이 올바르지 않습니다.'), true); return; }
    if (!marginsFit(m, w, h)) { toast(t('여백이 너무 커서 용지에 맞지 않습니다.'), true); return; }
    applyPage({ w, h, landscape: land, ...m }, s);
  };
  C.pageInfo = () => { const p = pageOf(sectNow()); return { paper: matchPaper(p.w, p.h) || '', landscape: p.landscape }; };

  C.headerFooter = async () => {
    let hd;
    let ft;
    // 37A: 커서가 있는 구역의 머리글/바닥글. 다른 구역과 같이 쓰는 파트면 이 구역 것만 새 파트로 떼어 고친다
    const s = sectNow();
    const el = s ? s.el : null;
    const shared = (kind) => { const part = pkg.hfPartOf(kind, el); return !!part && !!s && (s.others || []).some((o) => pkg.hfPartOf(kind, o) === part); };
    // 38A: 자기 머리글/바닥글이 없는 구역은 앞 구역에서 이어 쓰는 글을 대화상자에 미리 채운다
    let hdIn = null;
    let ftIn = null;
    const inherited = async (kind) => { for (const o of (s && s.prev) || []) { const x = await pkg.getHeaderFooter(kind, o); if (x.exists) return x.simple ? x : null; } return null; };
    try {
      hd = await pkg.getHeaderFooter('header', el); ft = await pkg.getHeaderFooter('footer', el);
      if (!hd.exists) hdIn = await inherited('header');
      if (!ft.exists) ftIn = await inherited('footer');
    } catch { toast(t('머리글/바닥글을 읽지 못했습니다.'), true); return; }
    if ((hd.exists && !hd.simple) || (ft.exists && !ft.simple)) {
      toast(t('이 문서의 머리글/바닥글에는 필드·그림·표가 있어 이 편집기에서 바꿀 수 없습니다. 원본 그대로 보존됩니다.'), true);
      return;
    }
    const many = !!s && s.count > 1;
    if (!s && pkg.sectCount() > 1) toast(t('구역이 여러 개인 문서입니다. 마지막 구역의 머리글/바닥글만 바꿉니다.'));
    const v = await dialog(many ? t('머리글/바닥글({n}번째 구역)', { n: s.index + 1 }) : t('머리글/바닥글'), [
      { id: 'header', label: hdIn ? t('머리글(줄마다 한 문단, 앞 구역 것을 이어 쓰는 중)') : t('머리글(줄마다 한 문단)'), type: 'textarea', value: (hdIn || hd).lines.join('\n') },
      { id: 'footer', label: ftIn ? t('바닥글(줄마다 한 문단, 앞 구역 것을 이어 쓰는 중)') : t('바닥글(줄마다 한 문단)'), type: 'textarea', value: (ftIn || ft).lines.join('\n') },
      { id: 'page', label: t('바닥글 끝에 쪽 번호 넣기'), type: 'checkbox', value: !!(ftIn || ft).hasPage },
    ], { note: many ? t('커서가 있는 구역의 머리글/바닥글만 바꿉니다. 자기 머리글이 없는 구역은 앞 구역 것을 이어 씁니다. 기본 쪽의 머리글/바닥글만 바꿉니다.') : t('머리글/바닥글의 글자 모양은 기존 것을 따릅니다. 기본 쪽의 머리글/바닥글만 바꿉니다.') });
    if (!v) return;
    try {
      const hl = v.header.split('\n').map((x) => x.replace(/\r/g, ''));
      const fl = v.footer.split('\n').map((x) => x.replace(/\r/g, ''));
      const clean = (a) => (a.length === 1 && a[0] === '' ? [] : a);
      const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
      const before = s && s.commit ? pkg.sectXmlOf(el) : '';
      // 38A: 바꾸기 전 상태를 되돌리기 목록에 찍고(꾸러미 파트 포함), 바꾼 뒤 다시 찍는다
      ed.checkpoint();
      const hb = hd.exists ? hd : hdIn;
      const fb = ft.exists ? ft : ftIn;
      if (hb ? !same(clean(hl), hb.lines) : clean(hl).length) await pkg.setHeaderFooter('header', clean(hl), { detach: shared('header') }, el);
      if (fb ? (!same(clean(fl), fb.lines) || !!v.page !== !!fb.hasPage) : (clean(fl).length || v.page)) await pkg.setHeaderFooter('footer', clean(fl), { pageNumber: v.page, detach: shared('footer') }, el);
      if (s && s.commit && pkg.sectXmlOf(el) !== before) s.commit(el);
      ed.changed();
      ctx.dirty();
      toast(t('머리글/바닥글을 바꿨습니다(저장할 때 반영됩니다).'));
    } catch (e) {
      toast((e && e.userMessage) || t('머리글/바닥글을 바꾸지 못했습니다.'), true);
    }
  };

  // ---------------------------------------------------------------- 검토
  C.wordCount = () => {
    const sel = ed.selectionText();
    const s = ed.computeStats();
    infoDialog(t('글자 수'), () => {
      const d = elx('div', 'dx-stats');
      const row = (k, v) => { const r = elx('div', 'dx-stat'); r.append(elx('span', null, k), elx('strong', null, String(v))); d.appendChild(r); };
      row(t('단어'), s.words);
      row(t('글자(공백 포함)'), s.charsWithSpaces);
      row(t('글자(공백 제외)'), s.charsNoSpaces);
      row(t('문단'), s.paragraphs);
      row(t('대략의 쪽 수'), s.pages);
      if (sel) { const q = ctx.statsOf(sel); row(t('선택한 글자(공백 포함)'), q.charsWithSpaces); row(t('선택한 단어'), q.words); }
      return d;
    });
  };
  C.comments = async () => {
    let list = [];
    try { list = await pkg.listComments(); } catch { /* 읽기 실패는 빈 목록 */ }
    infoDialog(t('메모 보기'), () => {
      const d = elx('div', 'dx-comments');
      if (!list.length) d.appendChild(elx('p', 'tm', t('이 문서에는 메모가 없습니다.')));
      for (const c of list) {
        const it = elx('div', 'dx-comment');
        it.append(elx('strong', null, (c.author || t('작성자 없음')) + (c.date ? ' · ' + c.date.slice(0, 10) : '')), elx('div', null, c.text));
        d.appendChild(it);
      }
      d.appendChild(elx('p', 'tm', t('메모는 보기만 되고, 저장해도 그대로 보존됩니다.')));
      return d;
    });
  };

  // ---------------------------------------------------------------- 보기
  C.zoomIn = () => ed.setZoom(Math.round((ed.zoom + 0.1) * 10) / 10);
  C.zoomOut = () => ed.setZoom(Math.round((ed.zoom - 0.1) * 10) / 10);
  C.zoomReset = () => ed.setZoom(1);
  C.zoomFit = () => ed.setFitWidth();
  C.setZoomPct = (p) => ed.setZoom(p / 100);
  C.toggleRuler = () => ed.setRuler(!ed.rulerOn);
  C.setMode = (m) => ed.setMode(m);

  // ---------------------------------------------------------------- 찾기/바꾸기
  const fq = { text: '', matchCase: false, ranges: [], idx: -1 };
  function textNodes(root) {
    const out = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && n.parentElement.closest('[data-raw]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
    return out;
  }
  function collect(text, matchCase) {
    const ranges = [];
    if (!text) return ranges;
    const needle = matchCase ? text : text.toLowerCase();
    for (const p of body.querySelectorAll('p')) {
      const nodes = textNodes(p).filter((n) => n.parentElement.closest('p') === p);
      if (!nodes.length) continue;
      let full = '';
      const starts = [];
      for (const n of nodes) { starts.push(full.length); full += n.nodeValue; }
      const hay = matchCase ? full : full.toLowerCase();
      let from = 0;
      for (;;) {
        const i = hay.indexOf(needle, from);
        if (i < 0 || ranges.length >= 20000) break;
        from = i + Math.max(1, needle.length);
        const locate = (off, end) => {
          for (let k = nodes.length - 1; k >= 0; k--) if (starts[k] <= off && (off < starts[k] + nodes[k].nodeValue.length || (end && off === starts[k] + nodes[k].nodeValue.length))) return [nodes[k], off - starts[k]];
          return null;
        };
        const a = locate(i, false);
        const b = locate(i + needle.length, true);
        if (!a || !b) continue;
        const r = document.createRange();
        r.setStart(a[0], a[1]);
        r.setEnd(b[0], b[1]);
        ranges.push(r);
      }
    }
    return ranges;
  }
  function show(i) {
    const r = fq.ranges[i];
    if (!r) return;
    fq.idx = i;
    const s = document.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    ed.lastRange = r.cloneRange();
    const e = r.startContainer.parentElement;
    if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center' });
  }
  C.find = (text, matchCase, dir = 1) => {
    if (text !== fq.text || matchCase !== fq.matchCase || !fq.ranges.length) { fq.text = text; fq.matchCase = matchCase; fq.ranges = collect(text, matchCase); fq.idx = -1; }
    if (!fq.ranges.length) return { count: 0, index: 0 };
    let i = fq.idx + dir;
    if (fq.idx < 0 && dir < 0) i = fq.ranges.length - 1;
    i = (i + fq.ranges.length) % fq.ranges.length;
    show(i);
    return { count: fq.ranges.length, index: i + 1 };
  };
  C.findCount = (text, matchCase) => { fq.text = text; fq.matchCase = matchCase; fq.ranges = collect(text, matchCase); fq.idx = -1; return fq.ranges.length; };
  C.replaceOne = (text, rep, matchCase) => {
    const s = document.getSelection();
    const cur = s && s.rangeCount ? s.toString() : '';
    const same = matchCase ? cur === text : cur.toLowerCase() === text.toLowerCase();
    if (!same || !text) return C.find(text, matchCase, 1);
    ed.checkpoint();
    ignoreErr(() => document.execCommand('insertText', false, rep));
    ed.changed();
    fq.ranges = [];
    return C.find(text, matchCase, 1);
  };
  C.replaceAll = (text, rep, matchCase) => {
    const rs = collect(text, matchCase);
    if (!rs.length) return 0;
    ed.checkpoint();
    for (let i = rs.length - 1; i >= 0; i--) {
      const r = rs[i];
      r.deleteContents();
      if (rep) r.insertNode(document.createTextNode(rep));
    }
    body.normalize();
    fq.ranges = [];
    ed.changed();
    return rs.length;
  };
  C.findReset = () => { fq.ranges = []; fq.idx = -1; fq.text = ''; };

  return C;
}
