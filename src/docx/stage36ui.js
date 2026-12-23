// 36A 워드 화면 기능(브라우저 전용): 구역 나누기(다음 쪽, 이어서)와 구역별 다단 표시, 그림 워터마크,
// 도형 회전(손잡이)·새 모양·그룹/그룹 풀기. 저장 형식은 sections.js, pkg36.js, shapes.js 가 맡는다.
import { sectInfo, setSectType, setSectCols, cloneSect } from './sections.js';
import { shapeAttrs, shapeCss, normRot, makeGroup, splitGroup } from './shapes.js';
import { dialog } from './commands.js';
import { parseXml } from '../mindmap/xmlmini.js';
import { t } from '../common/i18n.js';
import { planPages } from './paginate.js';

const TWIPS_PX = 15;

export function installStage36(ed, C, ctx) {
  const { pkg, body, page } = ed;
  const toast = ctx.toast;
  const listeners = [];
  const on = (tg, ty, fn, o) => { tg.addEventListener(ty, fn, o); listeners.push([tg, ty, fn, o]); };
  const raw = (id) => pkg.ctx.raw[Number(id)];
  const keep = (xml) => pkg.ctx.keep(xml);

  // ------------------------------------------------------------ 구역
  const isWrap = (n) => n && n.nodeType === 1 && n.tagName === 'DIV' && n.classList.contains('dx-sect');
  const topBlocks = () => {
    const out = [];
    const walk = (par) => { for (const n of par.children) { if (isWrap(n)) walk(n); else out.push(n); } };
    walk(body);
    return out;
  };
  const isTop = (p) => { if (!p) return false; let e = p.parentElement; while (e && e !== body) { if (!isWrap(e)) return false; e = e.parentElement; } return e === body; };
  const typeLabel = (ty) => (ty === 'continuous' ? t('구역 나누기(이어서)') : ty === 'evenPage' ? t('구역 나누기(짝수 쪽부터)') : ty === 'oddPage' ? t('구역 나누기(홀수 쪽부터)') : ty === 'nextColumn' ? t('구역 나누기(다음 단부터)') : t('구역 나누기(다음 쪽부터)'));

  // 문서의 구역 목록: [{ els, end(구역 끝 문단 또는 null = 마지막 구역), xml }]
  function sections() {
    const out = [];
    let cur = [];
    for (const b of topBlocks()) {
      cur.push(b);
      if (b.tagName === 'P' && b.hasAttribute('data-sx') && raw(b.getAttribute('data-sx')) !== undefined) {
        out.push({ els: cur, end: b, xml: raw(b.getAttribute('data-sx')) });
        cur = [];
      }
    }
    out.push({ els: cur, end: null, xml: pkg.sectXml() });
    return out;
  }
  // 커서가 있는 구역
  function curSection() {
    const list = sections();
    const r = ed.curRange();
    let p = r ? ed.closestP(r.startContainer) : null;
    while (p && !isTop(p)) p = ed.closestP(p.parentElement);
    let blk = p;
    if (!blk && r) { let n = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement; while (n && n.parentElement !== body && !isWrap(n.parentElement)) n = n.parentElement; blk = n; }
    if (blk) for (const s of list) if (s.els.includes(blk)) return s;
    return list[list.length - 1];
  }
  ed.sections = sections;
  ed.curSection = curSection;
  function setSectionXml(s, xml) {
    if (s.end) s.end.setAttribute('data-sx', keep(xml));
    else pkg.setSectXml(xml);
  }

  let lastKey = '';
  const keyOf = () => topBlocks().filter((b) => b.hasAttribute && b.hasAttribute('data-sx')).map((b) => b.getAttribute('data-sx')).join(',') + '|' + pkg.sectXml() + '|' + ed.mode + '|' + body.querySelectorAll('div.dx-sect').length;
  // 구역 경계 표시와 구역별 단(여러 구역이면 구역마다 감싸는 div 로 CSS 단을 준다. 저장할 때 감싼 div 는 풀린다)
  function layout() {
    const s = document.getSelection();
    const keepSel = s && s.rangeCount && body.contains(s.anchorNode) && body.contains(s.focusNode) ? [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset] : null;
    for (const w of [...body.querySelectorAll('div.dx-sect')].reverse()) { while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w); w.remove(); }
    for (const p of body.querySelectorAll('p[dxsl]')) if (!p.hasAttribute('data-sx')) { p.removeAttribute('dxsl'); p.removeAttribute('dxsk'); }
    const list = sections();
    const info = list.map((x) => sectInfo(x.xml));
    list.forEach((x, i) => {
      if (!x.end) return;
      const ty = info[i + 1].type;
      x.end.setAttribute('dxsl', typeLabel(ty));
      x.end.setAttribute('dxsk', ty);
    });
    const wasMulti = page.classList.contains('dx-multisect');
    page.classList.remove('dx-multisect');
    if (ed.mode === 'page') {
      // 39A: 구역이 하나여도 쪽 보기에서는 감싸서 실제 쪽 높이로 나눠 그린다(paginate)
      // 38A: 쪽 보기에서 구역이 둘 이상이면 구역마다 자기 용지 크기·방향·여백으로 따로 그린다.
      // 이어서(continuous)·다음 단부터 구역은 앞 구역과 같은 쪽에 이어 붙인다(쪽 크기는 그 쪽 첫 구역 것)
      body.style.columnCount = ''; body.style.columnGap = ''; body.style.columnRule = '';
      sheets = [];
      let maxW = 0;
      let grp = null;
      list.forEach((x, i) => {
        const pg = pkg.getPage(x.end ? parseXml(x.xml).root : null);
        const newSheet = i === 0 || !['continuous', 'nextColumn'].includes(info[i].type) || !grp;
        if (newSheet) { grp = { pg, type: i === 0 ? 'nextPage' : info[i].type, wraps: [] }; sheets.push(grp); }
        if (!x.els.length) return;
        const w = document.createElement('div');
        w.className = 'dx-sect dx-sheet';
        const css = ['width:' + grp.pg.w / TWIPS_PX + 'px', 'padding-left:' + pg.left / TWIPS_PX + 'px', 'padding-right:' + pg.right / TWIPS_PX + 'px'];
        if (info[i].cols > 1) css.push('column-count:' + info[i].cols, 'column-gap:' + info[i].space / TWIPS_PX + 'px', 'column-rule:1px dashed rgba(0,0,0,.08)');
        w.setAttribute('style', css.join(';'));
        w.dxPg = pg;
        body.insertBefore(w, x.els[0]);
        for (const e of x.els) w.appendChild(e);
        grp.wraps.push(w);
        maxW = Math.max(maxW, grp.pg.w / TWIPS_PX);
      });
      for (const g of sheets) {
        const n = g.wraps.length;
        g.wraps.forEach((w, j) => {
          const first = j === 0;
          const last = j === n - 1;
          w.style.paddingTop = (first ? g.pg.top / TWIPS_PX : 0) + 'px';
          w.style.paddingBottom = (last ? g.pg.bottom / TWIPS_PX : 0) + 'px';
          if (!last) w.style.marginBottom = '0px';
          if (n === 1) w.style.minHeight = g.pg.h / TWIPS_PX + 'px';
          else if (!first || !last) w.style.boxShadow = '-1px 0 0 #c8ccd6, 1px 0 0 #c8ccd6' + (first ? ', 0 -1px 0 #c8ccd6' : '') + (last ? ', 0 1px 0 #c8ccd6' : '');
        });
      }
      page.classList.add('dx-multisect');
      page.style.width = maxW + 'px';
    } else if (list.length === 1) {
      const c = info[0];
      if (c.cols > 1) { body.style.columnCount = String(c.cols); body.style.columnGap = c.space / TWIPS_PX + 'px'; body.style.columnRule = '1px dashed rgba(0,0,0,.08)'; }
      else { body.style.columnCount = ''; body.style.columnGap = ''; body.style.columnRule = ''; }
    } else {
      body.style.columnCount = ''; body.style.columnGap = ''; body.style.columnRule = '';
      list.forEach((x, i) => {
        if (info[i].cols < 2 || !x.els.length) return;
        const w = document.createElement('div');
        w.className = 'dx-sect';
        w.setAttribute('style', 'column-count:' + info[i].cols + ';column-gap:' + info[i].space / TWIPS_PX + 'px;column-rule:1px dashed rgba(0,0,0,.08)');
        body.insertBefore(w, x.els[0]);
        for (const e of x.els) w.appendChild(e);
      });
    }
    if (!page.classList.contains('dx-multisect')) { sheets = []; if (wasMulti) origApply(); }
    if (keepSel) { try { s.setBaseAndExtent(...keepSel); } catch { /* 무시 */ } }
    lastKey = keyOf();
    paginate();
    markBlanks();
    if (ed.mirrorSoon) ed.mirrorSoon();
  }
  ed.afterSect = layout;
  // 39A: 쪽 묶음마다 블록을 실제 쪽 높이로 나눠, 쪽 경계에 걸친 블록을 다음 쪽 글 영역으로 밀고(화면 전용 CSS 규칙),
  // 흰 쪽을 쪽 높이마다 끊어 그린다. 저장 내용은 바뀌지 않는다(dxpi/dxpw 는 data- 가 아니라 저장되지 않음)
  const GAP = 18;
  const pgCss = document.createElement('style');
  ed.host.appendChild(pgCss);
  const px = (v) => Math.round(v * 100) / 100;
  // 40C: 블록의 쪽 나눔 표시. 원문 pPr 과 스타일의 keepNext, pageBreakBefore, 문단 끝(또는 처음)의 쪽 나눔 칩
  const flagCache = new Map();
  function pageFlags(e) {
    if (e.tagName !== 'P') return { keep: false, brk: false, after: false };
    const id = e.getAttribute('data-pp') || '';
    const sid = e.getAttribute('data-sid') || '';
    const key = id + '|' + sid;
    if (!flagCache.has(key)) {
      let ppr = null;
      try { if (id && raw(id)) ppr = parseXml(raw(id)).root; } catch { /* 표시 없이 다룬다 */ }
      const f = (n) => !!(pkg.styles && pkg.styles.pageFlag(n, ppr, sid));
      flagCache.set(key, { keep: f('keepNext'), brk: f('pageBreakBefore') });
    }
    const o = { ...flagCache.get(key), after: false };
    const pbs = e.querySelectorAll('.dx-pb');
    if (pbs.length) {
      const text = (from, to) => { const g = document.createRange(); if (from) g.setStartAfter(from); else g.setStart(e, 0); if (to) g.setEndBefore(to); else g.setEnd(e, e.childNodes.length); return g.toString().replace(/\u200b/g, '').trim() || g.cloneContents().querySelector('img,[data-raw],[data-shp]'); };
      if (!text(pbs[pbs.length - 1], null)) o.after = true; // 뒤에 글이 없다: 다음 블록이 새 쪽
      else if (!text(null, pbs[0])) o.brk = true; // 앞에 글이 없다: 이 문단이 새 쪽
    }
    return o;
  }
  function paginate() {
    for (const e of body.querySelectorAll('[dxpi]')) e.removeAttribute('dxpi');
    for (const e of body.querySelectorAll('[dxpw]')) e.removeAttribute('dxpw');
    pgCss.textContent = '';
    if (ed.mode !== 'page' || !page.classList.contains('dx-multisect')) return;
    const rules = [];
    let bi = 0;
    let wi = 0;
    for (const g of sheets) {
      g.pages = null;
      if (!g.wraps.length) continue;
      // 다단 구역이 든 쪽 묶음은 블록 위치로 쪽을 나눌 수 없어 높이로 어림한다
      if (g.wraps.some((w) => w.style.columnCount)) continue;
      const H = g.pg.h / TWIPS_PX;
      const T = g.pg.top / TWIPS_PX;
      const B = g.pg.bottom / TWIPS_PX;
      const w0 = g.wraps[0];
      const ww = w0.getBoundingClientRect().width;
      if (!(ww > 0)) continue; // 숨은 탭: 잴 수 없다
      const scale = ww / (g.pg.w / TWIPS_PX);
      const els = [];
      for (const w of g.wraps) for (const e of w.children) els.push(e);
      const base = [];
      for (const e of els) {
        const cs = getComputedStyle(e);
        base.push(e.tagName === 'P' ? ['padding-top', parseFloat(cs.paddingTop) || 0] : ['margin-top', parseFloat(cs.marginTop) || 0]);
      }
      const total = els.map(() => 0);
      const flags = els.map(pageFlags);
      const mine = () => els.map((e, i) => {
        if (!(total[i] > 0)) return null;
        if (!e.hasAttribute('dxpi')) e.setAttribute('dxpi', String(bi++));
        return '.dx-body [dxpi="' + e.getAttribute('dxpi') + '"]{' + base[i][0] + ':' + px(base[i][1] + total[i]) + 'px !important}';
      }).filter(Boolean);
      // 밀면 여백 겹침(margin collapse) 때문에 조금 어긋날 수 있어 다시 재고 고친다(최대 3번)
      for (let pass = 0; pass < 3; pass++) {
        pgCss.textContent = rules.concat(mine()).join('\n');
        const top0 = w0.getBoundingClientRect().top;
        const pos = els.map((e, i) => { const r = e.getBoundingClientRect(); 
          // 40C: 문단은 안쪽 여백으로 밀어 상자 위쪽이 그대로다. 이미 민 만큼 더해야 같은 양을 거듭 밀지 않는다(39A 오류 수정)
          const own = e.tagName === 'P' ? total[i] : 0;
          return { top: (r.top - top0) / scale + own, bottom: (r.bottom - top0) / scale, keep: flags[i].keep, brk: flags[i].brk || (i > 0 && flags[i - 1].after) };
        });
        const plan = planPages(pos, { H, T, B, gap: GAP });
        if (!plan.push.some((d) => d > 0.5)) break;
        plan.push.forEach((d, k) => { total[k] += d; });
      }
      rules.push(...mine());
      pgCss.textContent = rules.join('\n');
      const pitch = H + GAP;
      const top0 = w0.getBoundingClientRect().top;
      let end = 0;
      for (const e of els) end = Math.max(end, (e.getBoundingClientRect().bottom - top0) / scale);
      g.pages = Math.max(1, Math.floor(Math.max(0, end + B - 1) / pitch) + 1);
      const height = g.pages * pitch - GAP;
      g.wraps.forEach((w) => {
        const off = (w.getBoundingClientRect().top - top0) / scale;
        const id = String(wi++);
        w.setAttribute('dxpw', id);
        const last = w === g.wraps[g.wraps.length - 1];
        rules.push('.dx-page.dx-multisect .dx-body > [dxpw="' + id + '"]{background:linear-gradient(to bottom,#fff ' + px(H) + 'px,#c3c8d2 ' + px(H) + 'px) 0 ' + px(-off) + 'px / 100% ' + px(pitch) + 'px repeat-y !important' + (g.pages > 1 ? ';box-shadow:none !important' : '') + (last ? ';min-height:' + px(Math.max(0, height - off)) + 'px !important' : '') + '}');
      });
      pgCss.textContent = rules.join('\n');
    }
    pgCss.textContent = rules.join('\n');
  }
  ed.paginate = () => { paginate(); markBlanks(); };
  // 38A: 짝수/홀수 쪽부터 구역 앞에 워드가 넣는 빈 쪽 표시. 39A: 쪽 수는 paginate 가 나눈 실제 쪽 수(다단 묶음만 높이로 어림)
  let sheets = [];
  function markBlanks() {
    let pc = 0;
    for (const g of sheets) {
      if (!g.wraps.length) continue;
      const w0 = g.wraps[0];
      const scale = w0.offsetWidth > 0 ? w0.offsetWidth / (g.pg.w / TWIPS_PX) : 1;
      const usable = Math.max(1, (g.pg.h - g.pg.top - g.pg.bottom) / TWIPS_PX);
      const pads = (g.pg.top + g.pg.bottom) / TWIPS_PX;
      const hgt = g.wraps.reduce((a, w) => a + w.offsetHeight, 0) / (scale || 1);
      const pages = g.pages || Math.max(1, Math.ceil((hgt - pads - 1) / usable));
      let blank = false;
      if (pc > 0 && (g.type === 'evenPage' || g.type === 'oddPage')) {
        const start = pc + 1;
        blank = g.type === 'evenPage' ? start % 2 === 1 : start % 2 === 0;
      }
      if (blank) {
        pc += 1;
        w0.setAttribute('dxblank', t('빈 쪽 {n}쪽: 이 구역은 {kind} 시작하므로 워드가 인쇄할 때 빈 쪽을 넣습니다(쪽 수는 화면 쪽 나눔 기준)', { n: pc, kind: g.type === 'evenPage' ? t('짝수 쪽부터') : t('홀수 쪽부터') }));
      } else w0.removeAttribute('dxblank');
      pc += pages;
    }
    ed.pageCount = sheets.length ? pc : 0; // 39A: 쪽 보기 화면의 쪽 수(빈 쪽 포함), 상태 막대에 쓴다
  }
  ed.markBlanks = markBlanks;
  let bTimer = 0;
  const blanksSoon = () => { if (!sheets.length) return; clearTimeout(bTimer); bTimer = setTimeout(() => { if (!ed.disposed) { paginate(); markBlanks(); } }, 500); };
  on(body, 'input', blanksSoon);
  on(body, 'load', blanksSoon, true); // 그림이 늦게 읽혀 높이가 바뀌면 다시 나눈다
  const origApply = ed.applyPage;
  ed.applyPage = () => { origApply(); layout(); };
  let lTimer = 0;
  const layoutSoon = () => { clearTimeout(lTimer); lTimer = setTimeout(() => { if (!ed.composing && keyOf() !== lastKey) layout(); }, 300); };
  const origChanged = ed.changed;
  ed.changed = () => { origChanged(); layoutSoon(); };
  for (const k of ['undo', 'redo']) { const f = ed[k]; ed[k] = () => { f(); layout(); }; }
  on(body, 'input', layoutSoon);

  C.sectionBreak = (type) => {
    const r = ed.curRange();
    let p = r ? ed.closestP(r.startContainer) : null;
    if (!p || !isTop(p)) { toast(t('구역 나누기는 본문 문단 안(표 밖)에 커서를 두고 넣습니다.'), true); return; }
    ed.focus();
    ed.checkpoint();
    const origSx = p.getAttribute('data-sx');
    const sel = document.getSelection();
    if (r && !r.collapsed) { try { sel.collapseToEnd(); } catch { /* 무시 */ } }
    document.execCommand('insertParagraph');
    const r2 = ed.curRange();
    let p2 = r2 ? ed.closestP(r2.startContainer) : null;
    if (!p2 || p2 === p || !isTop(p2)) {
      p2 = document.createElement('p');
      p2.appendChild(document.createElement('br'));
      p.after(p2);
      try { sel.setBaseAndExtent(p2, 0, p2, 0); } catch { /* 무시 */ }
    }
    for (const a of ['dxsl', 'dxsk']) p2.removeAttribute(a);
    // 뒤 구역(새 문단부터 시작하는 구역)의 sectPr
    let next = null;
    if (origSx) { p2.setAttribute('data-sx', origSx); next = { end: p2, xml: raw(origSx) }; }
    else {
      p2.removeAttribute('data-sx');
      const blocks = topBlocks();
      const nx = blocks.slice(blocks.indexOf(p2) + 1).find((b) => b.tagName === 'P' && b.hasAttribute('data-sx'));
      next = nx ? { end: nx, xml: raw(nx.getAttribute('data-sx')) } : { end: null, xml: pkg.sectXml() };
    }
    // 앞 구역은 뒤 구역의 설정(용지, 여백, 머리글, 단, 시작 방식)을 그대로 이어받고, 뒤 구역은 고른 방식으로 시작한다
    p.setAttribute('data-sx', keep(cloneSect(next.xml)));
    setSectionXml(next, setSectType(next.xml, type));
    ed.changed();
    layout();
    ctx.dirty();
    ctx.sync();
  };
  C.sectionCount = () => sections().length;

  // 다단: 커서가 있는 구역에만
  C.colsNum = () => sectInfo(curSection().xml).cols;
  C.setCols = (n) => {
    const s = curSection();
    ed.checkpoint();
    if (s.end) setSectionXml(s, setSectCols(s.xml, n));
    else pkg.setCols(n);
    ed.changed();
    layout();
    ctx.dirty();
    ctx.sync();
  };
  layout();

  // ------------------------------------------------------------ 그림 워터마크
  const wmImg = document.createElement('div');
  wmImg.className = 'dx-wmimg';
  wmImg.setAttribute('aria-hidden', 'true');
  wmImg.hidden = true;
  page.appendChild(wmImg);
  let wmUrl = null;
  ed.wmPicture = false;
  function showPicture(bytes, ext, washout) {
    if (wmUrl) { try { URL.revokeObjectURL(wmUrl); } catch { /* 무시 */ } wmUrl = null; }
    wmImg.replaceChildren();
    ed.wmPicture = !!bytes;
    wmImg.hidden = !bytes;
    if (!bytes) return;
    wmUrl = URL.createObjectURL(new Blob([bytes], { type: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext }));
    const im = document.createElement('img');
    im.src = wmUrl;
    im.alt = '';
    wmImg.classList.toggle('dx-washout', !!washout);
    wmImg.appendChild(im);
    if (ed.mirrorSoon) ed.mirrorSoon();
  }
  pkg.getWatermarkInfo().then((i) => { if (i && i.kind === 'image' && i.bytes) showPicture(i.bytes, i.ext, i.washout); }).catch(() => { /* 표시만 안 함 */ });
  C.hasPictureWm = () => ed.wmPicture;
  const origSetWm = C.setWatermark;
  C.setWatermark = async (text) => { await origSetWm(text); showPicture(null); };
  C.pictureWatermark = (washout) => new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/png,image/jpeg,image/gif';
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('cancel', () => { inp.remove(); resolve(); });
    inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0];
      inp.remove();
      if (f) await ed.pictureWatermarkFile(f, washout);
      resolve();
    });
    inp.click();
  });
  ed.pictureWatermarkFile = async (file, washout = true) => {
    const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif' })[file.type];
    if (!ext) { toast(t('PNG, JPEG, GIF 그림만 넣을 수 있습니다.'), true); return; }
    if (file.size > 20 * 1024 * 1024) { toast(t('그림이 너무 큽니다(20MB 이하).'), true); return; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const url = URL.createObjectURL(new Blob([bytes], { type: file.type }));
    const dim = await new Promise((res) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => res(null); im.src = url; });
    URL.revokeObjectURL(url);
    if (!dim || !dim.w) { toast(t('그림을 읽지 못했습니다.'), true); return; }
    try { await pkg.setPictureWatermark(bytes, ext, dim.w, dim.h, washout); } catch (e) { toast((e && e.userMessage) || t('워터마크를 바꾸지 못했습니다.'), true); return; }
    ed.wmText = null;
    if (ed.applySect) ed.applySect();
    showPicture(bytes, ext, washout);
    ctx.dirty();
    ctx.sync();
  };

  // ------------------------------------------------------------ 도형: 회전, 그룹
  const attrsOf = (sp) => { const a = {}; for (const x of sp.attributes) if (/^data-/.test(x.name)) a[x.name] = x.value; return a; };
  const restyle = (sp) => sp.setAttribute('style', shapeCss(attrsOf(sp)));
  const isGroup = (sp) => !!sp && sp.getAttribute('data-shp') === 'group';
  const sel = () => (C.hasShape() ? ed.selShape : null);
  // 그룹에는 채우기·윤곽선·글을 바로 쓸 수 없다
  for (const k of ['shapeFill', 'shapeLine', 'shapeText', 'shapeSize']) {
    const f = C[k];
    C[k] = (...args) => { if (isGroup(sel())) { toast(t('그룹을 먼저 풀어 주세요.'), true); return undefined; } return f(...args); };
  }
  C.canRotate = () => !!sel();
  C.shapeRotate = (deg, absolute) => {
    const sp = sel();
    if (!sp) { toast(t('도형을 먼저 눌러 고르세요.'), true); return; }
    ed.checkpoint();
    const r = normRot(absolute ? deg : Number(sp.getAttribute('data-rot') || 0) + deg);
    if (r) sp.setAttribute('data-rot', String(r)); else sp.removeAttribute('data-rot');
    restyle(sp);
    ed.changed();
    placeHandle();
    ctx.sync();
  };
  C.shapeRotateDialog = async () => {
    const sp = sel();
    if (!sp) { C.shapeRotate(0); return; }
    const v = await dialog(t('도형 회전'), [{ id: 'deg', label: t('각도(도, 시계 방향)'), type: 'number', value: sp.getAttribute('data-rot') || '0', min: 0, max: 359, step: 1 }]);
    if (!v) return;
    const d = Math.round(Number(v.deg));
    if (!Number.isFinite(d)) { toast(t('각도 값이 올바르지 않습니다.'), true); return; }
    C.shapeRotate(d, true);
  };

  // 회전 손잡이(본문 밖 page 에 두어 저장되지 않는다)
  const rotH = document.createElement('div');
  rotH.className = 'dx-rot';
  rotH.hidden = true;
  rotH.title = t('끌어서 돌리기(Shift: 15도씩)');
  page.appendChild(rotH);
  function placeHandle() {
    const sp = sel();
    if (!sp || !page.contains(sp)) { rotH.hidden = true; return; }
    const z = ed.zoom || 1;
    const pr = page.getBoundingClientRect();
    const rc = sp.getBoundingClientRect();
    rotH.hidden = false;
    rotH.style.left = Math.round((rc.left + rc.width / 2 - pr.left) / z - 6) + 'px';
    rotH.style.top = Math.round((rc.top - pr.top) / z - 26) + 'px';
  }
  ed.placeRotHandle = placeHandle;
  let rot = null;
  on(rotH, 'pointerdown', (e) => {
    const sp = sel();
    if (!sp) return;
    e.preventDefault();
    e.stopPropagation();
    const rc = sp.getBoundingClientRect();
    rot = { sp, id: e.pointerId, cx: rc.left + rc.width / 2, cy: rc.top + rc.height / 2, moved: false };
    ed.checkpoint();
    try { rotH.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
  });
  on(rotH, 'pointermove', (e) => {
    if (!rot || e.pointerId !== rot.id) return;
    let d = Math.atan2(e.clientX - rot.cx, -(e.clientY - rot.cy)) * 180 / Math.PI;
    if (e.shiftKey) d = Math.round(d / 15) * 15;
    const r = normRot(d);
    if (r) rot.sp.setAttribute('data-rot', String(r)); else rot.sp.removeAttribute('data-rot');
    restyle(rot.sp);
    rot.moved = true;
  });
  const endRot = (e) => { if (!rot || e.pointerId !== rot.id) return; const m = rot.moved; rot = null; if (m) ed.changed(); placeHandle(); ctx.sync(); };
  on(rotH, 'pointerup', endRot);
  on(rotH, 'pointercancel', endRot);

  // 여러 도형 고르기: Shift(또는 Ctrl)를 누른 채 도형을 누른다
  ed.multiShapes = [];
  const clearMulti = () => { for (const s of ed.multiShapes) s.removeAttribute('data-ui-multi'); ed.multiShapes = []; };
  on(body, 'pointerdown', (e) => {
    const sp = e.target.closest && e.target.closest('.dx-shape');
    if (!sp || !body.contains(sp)) { clearMulti(); return; }
    if (!(e.shiftKey || e.ctrlKey || e.metaKey)) { if (!ed.multiShapes.includes(sp)) clearMulti(); return; }
    e.preventDefault();
    e.stopPropagation();
    const cur = sel();
    if (cur && cur !== sp && !ed.multiShapes.includes(cur)) { ed.multiShapes.push(cur); cur.setAttribute('data-ui-multi', '1'); }
    const i = ed.multiShapes.indexOf(sp);
    if (i >= 0) { ed.multiShapes.splice(i, 1); sp.removeAttribute('data-ui-multi'); }
    else { ed.multiShapes.push(sp); sp.setAttribute('data-ui-multi', '1'); }
    ed.selectShape(sp);
    ctx.sync();
  }, true);
  const groupable = () => ed.multiShapes.filter((s) => body.contains(s) && !isGroup(s) && s.getAttribute('data-mode') === 'a');
  C.canGroup = () => groupable().length >= 2;
  C.canUngroup = () => isGroup(sel());
  const newSpan = (a) => {
    const sp = document.createElement('span');
    for (const [k, v] of Object.entries(shapeAttrs(a))) sp.setAttribute(k, v);
    return sp;
  };
  C.groupShapes = () => {
    const list = groupable();
    if (list.length < 2) { toast(t('Shift 를 누른 채 묶을 도형을 두 개 이상 눌러 고르세요.'), true); return; }
    const p0 = ed.closestP(list[0]);
    const z = ed.zoom || 1;
    const base = p0 ? p0.getBoundingClientRect() : null;
    // 다른 문단에 있는 도형은 첫 도형 문단 기준 좌표로 바꾼다(세로 기준이 문단일 때)
    const attrs = list.map((sp) => {
      const a = attrsOf(sp);
      const p = ed.closestP(sp);
      if (p && base && p !== p0) {
        const r = p.getBoundingClientRect();
        if ((a['data-rv'] || 'paragraph') === 'paragraph') a['data-y'] = String(Math.round(Number(a['data-y']) + (r.top - base.top) / z));
        if ((a['data-rh'] || 'column') === 'character') a['data-x'] = String(Math.round(Number(a['data-x']) + (r.left - base.left) / z));
      }
      delete a['data-sh0']; delete a['data-shr']; delete a['data-dpid'];
      return a;
    });
    const rh = new Set(attrs.map((a) => (a['data-rh'] || 'column') + '/' + (a['data-rv'] || 'paragraph')));
    if (rh.size > 1) { toast(t('위치 기준이 서로 다른 도형은 묶을 수 없습니다.'), true); return; }
    ed.checkpoint();
    const g = makeGroup(attrs);
    const gs = newSpan(g.a);
    for (const k of g.kids) { const c = newSpan(k); if (k['data-txt']) c.textContent = k['data-txt']; gs.appendChild(c); }
    list[0].before(gs);
    for (const s of list) s.remove();
    clearMulti();
    ed.changed();
    ed.selectShape(gs);
    ctx.sync();
  };
  C.ungroupShapes = () => {
    const gsp = sel();
    if (!isGroup(gsp)) { toast(t('그룹을 먼저 눌러 고르세요.'), true); return; }
    ed.checkpoint();
    const kids = [...gsp.children].filter((c) => c.hasAttribute('data-shp')).map(attrsOf);
    const parts = splitGroup(attrsOf(gsp), kids);
    const made = parts.map((a) => { const s = newSpan(a); if (a['data-txt']) s.textContent = a['data-txt']; return s; });
    for (const s of made) gsp.before(s);
    gsp.remove();
    ed.selShape = null;
    clearMulti();
    for (const s of made) { s.setAttribute('data-ui-multi', '1'); ed.multiShapes.push(s); }
    ed.changed();
    if (made[0]) ed.selectShape(made[0]);
    ctx.sync();
  };

  // 손잡이 자리: 고르기·끌기·확대가 바뀔 때마다
  const origSel = ed.selectShape;
  ed.selectShape = (sp) => { origSel(sp); placeHandle(); };
  on(body, 'pointerup', () => requestAnimationFrame(placeHandle));
  on(body, 'keyup', () => placeHandle());
  on(ed.scroller, 'scroll', () => { if (!rotH.hidden) placeHandle(); }, { passive: true });

  return () => {
    clearTimeout(lTimer);
    clearTimeout(bTimer);
    if (wmUrl) { try { URL.revokeObjectURL(wmUrl); } catch { /* 무시 */ } }
    for (const [tg, ty, fn, o] of listeners) tg.removeEventListener(ty, fn, o);
  };
}
