// EPUB 뷰어 (10단계): 목차(장 목록) 패널, 이전/다음 장, 장 보기, 문단을 눌러 글자 수정, 저장.
// 모델은 epubmodel.js, 화면용 정화는 epubsafe.js. 형식은 이 파일을 열 때만 내려받는다.
import { openEpub, loadChapter, setParagraph, saveEpub, readImage, resolveHref, EPUB_MIME } from './epubmodel.js';
import { renderChapter, bindParagraphs } from './epubsafe.js';
import { formatSize } from '../common/fileio.js';
import { t, N_ } from '../common/i18n.js';

function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

const FONT_SIZES = [13, 15, 17, 20, 24, 28];
const LINE_HEIGHTS = [1.4, 1.6, 1.8, 2.0, 2.4];
const DEVICES = [['full', N_('전체 너비')], ['phone', N_('휴대폰 (375px)')], ['tablet', N_('태블릿 (768px)')]];

export async function mountEpub(container, { name, bytes, setSaveEnabled, startedAt, ribbonChanged }) {
  const model = await openEpub(bytes);
  const N = model.chapters.length;
  let cur = -1;
  let sel = -1;
  let seq = 0;
  let blobUrls = [];
  let disposed = false;
  let fontSize = 17;
  let lineHeight = 1.8;
  let device = 'full';
  const notify = (light) => { if (ribbonChanged) ribbonChanged(light); };

  const root = el('div', { class: 'ep-root', id: 'ep-root' });
  const info = el('div', { class: 'fileinfo', id: 'ep-info' }, name + ' | ' + (model.title ? model.title + ' | ' : '') + t('장 {n}개', { n: N }) + ' | ' + t('목차 {n}개', { n: model.toc.length }) + ' | ' + formatSize(bytes.length));
  const notice = el('div', { class: 'notice', id: 'ep-notice' }, t('글자만 수정할 수 있습니다. 문단을 누르면 고칠 수 있고, 그림\u00b7서식\u00b7책의 글꼴과 색은 바꾸지 않습니다(책의 CSS 는 적용하지 않고 외부 주소는 불러오지 않습니다).'));
  const nav = el('div', { class: 'ep-nav', id: 'ep-nav' });
  const bToc = el('button', { type: 'button', id: 'ep-toc-btn', class: 'ep-dup', 'aria-expanded': 'false', 'aria-controls': 'ep-toc' }, t('목차'));
  const bPrev = el('button', { type: 'button', id: 'ep-prev', class: 'ep-dup' }, t('이전 장'));
  const pos = el('span', { class: 'ep-pos', id: 'ep-pos', role: 'status' });
  const bNext = el('button', { type: 'button', id: 'ep-next', class: 'ep-dup' }, t('다음 장'));
  nav.append(bToc, bPrev, pos, bNext);
  const tocBox = el('div', { class: 'ep-toc', id: 'ep-toc', hidden: '' });
  const body = el('div', { class: 'ep-body', id: 'ep-body', 'aria-label': t('장 본문') });
  const fbar = el('div', { class: 'ep-edit' });
  const input = el('textarea', { class: 'ep-input', id: 'ep-input', rows: '3', 'aria-label': t('문단 글자'), spellcheck: 'false', enterkeyhint: 'done', placeholder: t('고칠 문단을 눌러 주세요') });
  const btns = el('div', { class: 'ep-edit-btns' });
  const btnOk = el('button', { type: 'button', id: 'ep-ok', class: 'accent' }, t('확인'));
  const btnCancel = el('button', { type: 'button', id: 'ep-cancel' }, t('취소'));
  btns.append(btnOk, btnCancel);
  fbar.append(input, btns);
  const status = el('div', { class: 'xl-status', id: 'ep-status', role: 'status' });
  root.append(info, notice, nav, tocBox, body, fbar, status);
  container.appendChild(root);

  // 목차 패널: 목차가 있으면 목차, 없으면 장 목록
  const entries = model.toc.length ? model.toc : model.chapters.map((c) => ({ title: c.title, depth: 0, chapter: c.index, frag: '' }));
  entries.forEach((e, i) => {
    const b = el('button', { type: 'button', class: 'ep-toc-item', 'data-i': String(i), 'data-ch': String(e.chapter) });
    b.style.paddingLeft = 12 + Math.min(e.depth, 4) * 16 + 'px';
    b.textContent = e.title;
    b.addEventListener('click', () => {
      setToc(false);
      go(e.chapter, e.frag);
    });
    tocBox.appendChild(b);
  });
  function setToc(open) {
    tocBox.hidden = !open;
    bToc.setAttribute('aria-expanded', String(open));
    bToc.classList.toggle('on', open);
    notify(true);
  }
  // 보기 설정(28단계): 글자 크기, 줄 간격, 단말기 크기. 책 내용은 건드리지 않고 화면 모양만 바꾼다.
  function applyView() {
    body.style.fontSize = fontSize + 'px';
    body.style.lineHeight = String(lineHeight);
    body.classList.remove('ep-dev-phone', 'ep-dev-tablet');
    if (device !== 'full') body.classList.add('ep-dev-' + device);
    notify(true);
  }
  const stepSize = (d) => {
    const i = FONT_SIZES.indexOf(fontSize);
    const base = i < 0 ? FONT_SIZES.findIndex((x) => x >= fontSize) : i;
    fontSize = FONT_SIZES[Math.max(0, Math.min(FONT_SIZES.length - 1, (base < 0 ? FONT_SIZES.length - 1 : base) + d))];
    applyView();
  };
  bToc.addEventListener('click', () => setToc(tocBox.hidden));

  function revoke() {
    for (const u of blobUrls) URL.revokeObjectURL(u);
    blobUrls = [];
  }

  function markToc() {
    let found = false;
    for (const b of tocBox.children) {
      const on = !found && Number(b.dataset.ch) === cur;
      if (on) found = true;
      b.setAttribute('aria-current', on ? 'true' : 'false');
    }
  }

  async function go(i, frag) {
    if (i < 0 || i >= N) return;
    const my = ++seq;
    status.textContent = '';
    status.classList.remove('err');
    const st = await loadChapter(model, i);
    if (disposed || my !== seq) return;
    await draw(i, st, frag, 0);
  }

  async function draw(i, st, frag, keepScroll) {
    const my = seq;
    cur = i;
    sel = -1;
    input.value = '';
    revoke();
    body.replaceChildren();
    pos.textContent = (i + 1) + ' / ' + N + ' \u00b7 ' + model.chapters[i].title;
    bPrev.disabled = i === 0;
    bNext.disabled = i === N - 1;
    markToc();
    if (st.tooLarge) {
      body.appendChild(el('p', { class: 'notice' }, st.reason));
      return;
    }
    // 이 장이 쓰는 그림을 먼저 읽어 blob 주소로 만든다(외부 주소는 만들지 않는다)
    const imgPaths = new Set();
    for (const m of st.xml.matchAll(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) imgPaths.add(m[1] ?? m[2]);
    const urls = new Map();
    let imgTotal = 0;
    for (const raw of imgPaths) {
      const r = resolveHref(model.chapters[i].path, raw);
      if (!r || urls.has(r.path)) continue;
      const im = await readImage(model, r.path);
      if (disposed || my !== seq) return;
      if (!im || (imgTotal += im.bytes.length) > 40 * 1024 * 1024) continue;
      const u = URL.createObjectURL(new Blob([im.bytes], { type: im.mime }));
      blobUrls.push(u);
      urls.set(r.path, u);
    }
    const chPaths = new Set(model.chapters.map((c) => c.path));
    const res = renderChapter(st.xml, { chapterPath: model.chapters[i].path, resolveImage: (p) => urls.get(p) || null, hasChapter: (p) => chPaths.has(p) });
    body.appendChild(res.fragment);
    if (!st.readOnly) bindParagraphs(res.domParas, st.paras, res.fragment);
    else status.textContent = st.reason;
    if (!body.firstChild || !body.textContent.trim()) {
      if (!body.querySelector('img')) body.appendChild(el('p', { class: 'fileinfo' }, t('이 장에는 보여 줄 글자가 없습니다.')));
    }
    body.scrollTop = keepScroll || 0;
    if (frag) scrollToFrag(frag);
  }
  function scrollToFrag(frag) {
    for (const e of body.querySelectorAll('[id^="epid-"]')) {
      if (e.id === 'epid-' + String(frag).replace(/[^\w.\-\u00a0-\uffff]/g, '_').slice(0, 120)) {
        body.scrollTop = Math.max(0, e.offsetTop - body.offsetTop - 8);
        return;
      }
    }
  }

  bPrev.addEventListener('click', () => go(cur - 1));
  bNext.addEventListener('click', () => go(cur + 1));

  body.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a');
    if (a) {
      if (a.hasAttribute('data-ep-path')) {
        e.preventDefault();
        const p = a.getAttribute('data-ep-path');
        const idx = model.chapters.findIndex((c) => c.path === p);
        if (idx === cur) scrollToFrag(a.getAttribute('data-ep-frag'));
        else if (idx >= 0) go(idx, a.getAttribute('data-ep-frag'));
      } else if (!a.getAttribute('href') || a.getAttribute('href') === '#') e.preventDefault();
      return;
    }
    const p = e.target.closest && e.target.closest('[data-ep]');
    if (p) choose(Number(p.getAttribute('data-ep')), p);
  });

  async function choose(idx, elem) {
    const st = await loadChapter(model, cur);
    if (!st.paras[idx]) return;
    sel = idx;
    input.value = st.paras[idx].text;
    status.textContent = '';
    status.classList.remove('err');
    for (const x of body.querySelectorAll('.ep-sel')) x.classList.remove('ep-sel');
    if (elem) elem.classList.add('ep-sel');
    input.focus();
  }
  async function commit() {
    if (sel < 0) {
      status.textContent = t('고칠 문단을 먼저 눌러 주세요.');
      return;
    }
    const st = await loadChapter(model, cur);
    if (input.value.replace(/[\r\n]+/g, ' ') === st.paras[sel].text) {
      status.textContent = t('바뀐 내용이 없습니다.');
      return;
    }
    const keep = body.scrollTop;
    try {
      await setParagraph(model, cur, sel, input.value);
    } catch (e) {
      status.textContent = (e && e.userMessage) || t('이 문단을 고치지 못했습니다.');
      status.classList.add('err');
      return;
    }
    setSaveEnabled(true);
    await draw(cur, st, '', keep);
    status.textContent = t('문단을 바꿨습니다.');
    input.blur();
  }
  btnOk.addEventListener('click', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      input.blur();
    }
  });
  btnCancel.addEventListener('click', async () => {
    const st = await loadChapter(model, cur);
    input.value = sel >= 0 && st.paras[sel] ? st.paras[sel].text : '';
    input.blur();
    status.textContent = t('편집을 취소했습니다.');
  });

  applyView();
  await go(0);
  const openMs = Math.round(performance.now() - (startedAt || performance.now()));

  return {
    canSave: false,
    dynamicSave: true,
    async getSave() {
      return { bytes: await saveEpub(model), mime: EPUB_MIME };
    },
    getState() {
      return { chapters: N, toc: model.toc.length, tocKind: model.tocKind, cur, openMs, dirty: model.dirty, fontSize, lineHeight, device, tocOpen: !tocBox.hidden };
    },
    // 28단계 리본: 홈(문단 고치기, 목차), 보기(장 이동, 글자 크기, 줄 간격, 단말기 크기 미리보기)
    ribbon() {
      const home = t('홈');
      const vw = t('보기');
      return [
        { tab: home, group: t('문단'), items: [
          { label: t('문단 고치기'), icon: '✎', title: t('본문의 문단을 누른 뒤 아래 칸에서 글자를 고칩니다'), run: () => input.focus(), disabled: () => sel < 0 },
          { label: t('확인'), icon: '✔', run: commit, disabled: () => sel < 0 },
          { label: t('취소'), icon: '✕', run: () => btnCancel.click(), disabled: () => sel < 0 },
        ] },
        { tab: home, group: t('목차'), items: [
          { label: t('목차 패널'), icon: '☰', title: t('장 목록 열고 닫기'), active: () => !tocBox.hidden, run: () => setToc(tocBox.hidden) },
        ] },
        { tab: home, group: t('장 이동'), items: [
          { label: t('처음 장'), icon: '⏮', small: true, run: () => go(0), disabled: () => cur <= 0 },
          { label: t('이전 장'), icon: '◀', small: true, run: () => go(cur - 1), disabled: () => cur <= 0 },
          { label: t('다음 장'), icon: '▶', small: true, run: () => go(cur + 1), disabled: () => cur >= N - 1 },
          { label: t('마지막 장'), icon: '⏭', small: true, run: () => go(N - 1), disabled: () => cur >= N - 1 },
        ], row: true },
        { tab: vw, group: t('글자'), items: [
          { kind: 'select', label: t('글자 크기'), options: () => FONT_SIZES.map((x) => ({ value: String(x), label: x + 'px' })), value: () => String(fontSize), run: (v) => { fontSize = Number(v); applyView(); }, width: 72 },
          { label: t('크게'), icon: 'A+', small: true, run: () => stepSize(1), disabled: () => fontSize >= FONT_SIZES[FONT_SIZES.length - 1] },
          { label: t('작게'), icon: 'A-', small: true, run: () => stepSize(-1), disabled: () => fontSize <= FONT_SIZES[0] },
          { kind: 'select', label: t('줄 간격'), options: () => LINE_HEIGHTS.map((x) => ({ value: String(x), label: String(x) })), value: () => String(lineHeight), run: (v) => { lineHeight = Number(v); applyView(); }, width: 64 },
        ], row: true },
        { tab: vw, group: t('단말기 크기'), items: [
          { kind: 'menu', label: t('단말기 미리보기'), icon: '📱', title: t('휴대폰이나 태블릿 너비로 본문이 어떻게 보이는지 확인'), items: () => DEVICES.map(([v, l]) => ({ label: t(l), active: () => device === v, run: () => { device = v; applyView(); } })) },
        ] },
        { tab: vw, group: t('패널'), items: [
          { label: t('목차 패널'), icon: '☰', active: () => !tocBox.hidden, run: () => setToc(tocBox.hidden) },
        ] },
      ];
    },
    dispose() {
      disposed = true;
      revoke();
    },
  };
}
