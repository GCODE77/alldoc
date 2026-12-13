// PDF 도구 화면(22단계): 병합, 분할, 쪽 추출, 회전, 역순, 쪽 삭제, 빈 쪽 지우기, 그림 -> PDF.
// 모두 이 기기 안에서 처리한다(네트워크 없음). 파일 이름과 내용은 textContent 로만 화면에 넣는다(HTML 문자열 삽입 금지).
// 계산은 pdftools.js(순수 로직), 이 파일은 화면과 파일 선택만 맡는다.
import { t, N_ } from '../common/i18n.js';
import { formatSize } from '../common/fileio.js';
import {
  TOTAL_LIMIT, baseOf, checkTotal, deletePageSet, deletePages, extractPages, imagesToPdf, isBlankPixels, loadPlain, mergePdfs,
  pageCount, pagesFromText, reversePages, rotatePages, sniffImage, splitByRanges, splitEvery,
} from './pdftools.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export const TOOLS = [
  { id: 'merge', label: N_('병합'), multi: true, hint: N_('PDF 여러 개를 위에서 아래 순서로 이어 붙입니다. 순서는 위로/아래로 단추로 바꿉니다.') },
  { id: 'split', label: N_('분할'), hint: N_('범위(예: 1-3, 5)마다 파일 하나씩, 또는 N쪽마다 나눕니다.') },
  { id: 'extract', label: N_('쪽 추출'), hint: N_('원하는 쪽만 골라 새 PDF 로 만듭니다. 쓴 순서대로 담깁니다(예: 3, 1-2).') },
  { id: 'rotate', label: N_('회전'), hint: N_('고른 쪽(비우면 모든 쪽)을 시계 방향으로 돌립니다.') },
  { id: 'reverse', label: N_('역순'), hint: N_('쪽 순서를 거꾸로 뒤집습니다.') },
  { id: 'delete', label: N_('쪽 삭제'), hint: N_('지울 쪽을 적으면 나머지로 새 PDF 를 만듭니다.') },
  { id: 'blank', label: N_('빈 쪽 지우기'), hint: N_('거의 흰 쪽을 찾아 보여 줍니다. 확인한 쪽만 지웁니다.') },
  { id: 'images', label: N_('그림→PDF'), multi: true, images: true, hint: N_('JPG, PNG 그림을 위에서 아래 순서로 한 쪽씩 PDF 에 넣습니다.') },
];

// ctx: { deliver(name, bytes, mime), store(name, bytes) -> Promise, openAsTab(name, bytes, mime), toast(msg, isError), goHome() }
export function mountPdfTools(host, ctx) {
  let tool = TOOLS[0];
  let files = []; // { name, bytes, pages?, kind? }
  let results = []; // { name, bytes }
  let busy = false;
  let token = 0; // 도구를 바꾸거나 파일을 바꾸면 올라간다. 진행 중이던 느린 작업(빈 쪽 검사)이 결과를 버린다.
  let blankCands = null; // 빈 쪽 후보 { checked:Set, pages:[0-base] }

  const root = el('div', 'pt-root');
  root.id = 'pdftools';
  const head = el('div', 'pt-head');
  const back = el('button', 'pt-back', t('홈으로'));
  back.type = 'button';
  back.id = 'pt-home';
  back.addEventListener('click', () => ctx.goHome());
  const title = el('h2', 'pt-title', t('PDF 도구'));
  head.append(back, title);
  const sub = el('p', 'pt-sub', t('이 기기 안에서만 처리합니다. 파일은 어디로도 전송되지 않으며, 결과는 보관함에도 한 부 남습니다.'));
  const pills = el('div', 'pills pt-tools');
  pills.setAttribute('role', 'tablist');
  pills.setAttribute('aria-label', t('PDF 도구'));
  const hintEl = el('p', 'pt-hint');
  hintEl.id = 'pt-hint';
  const picker = el('div', 'pt-picker');
  const pickBtn = el('button', 'primary', '');
  pickBtn.type = 'button';
  pickBtn.id = 'pt-pick';
  const fileInput = el('input');
  fileInput.type = 'file';
  fileInput.id = 'pt-file';
  fileInput.hidden = true;
  pickBtn.addEventListener('click', () => { fileInput.value = ''; fileInput.click(); });
  fileInput.addEventListener('change', () => { const list = Array.from(fileInput.files || []); fileInput.value = ''; addFiles(list); });
  const limitNote = el('span', 'pt-limit', t('입력 합계 최대 {max}MB', { max: Math.round(TOTAL_LIMIT / 1048576) }));
  picker.append(pickBtn, fileInput, limitNote);
  const list = el('ul', 'pt-files');
  list.id = 'pt-files';
  const opts = el('div', 'pt-opts');
  opts.id = 'pt-opts';
  const runRow = el('div', 'pt-run');
  const runBtn = el('button', 'primary', '');
  runBtn.type = 'button';
  runBtn.id = 'pt-run';
  runBtn.addEventListener('click', () => run());
  const status = el('p', 'pt-status');
  status.id = 'pt-status';
  status.setAttribute('role', 'status');
  runRow.append(runBtn, status);
  const cands = el('div', 'pt-cands');
  cands.id = 'pt-cands';
  const resHead = el('h3', 'pt-reshead', t('결과'));
  resHead.hidden = true;
  const resBox = el('ul', 'pt-results');
  resBox.id = 'pt-results';
  const zipRow = el('div', 'pt-zip');
  root.append(head, sub, pills, hintEl, picker, list, opts, runRow, cands, resHead, resBox, zipRow);
  // 파일 끌어 놓기: 도구 화면 어디든 놓으면 '파일 고르기'와 같게 처리한다(형식 검사는 addFiles 가 한다)
  const hasFiles = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
  root.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = busy ? 'none' : 'copy'; root.classList.add('pt-drop'); });
  root.addEventListener('dragleave', (e) => { if (e.target === root || !root.contains(e.relatedTarget)) root.classList.remove('pt-drop'); });
  root.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    root.classList.remove('pt-drop');
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length) addFiles(dropped);
  });
  host.replaceChildren(root);

  // ---- 옵션 입력(도구마다) ----
  const inputs = {};
  function field(id, labelText, type, extra = {}) {
    const wrap = el('label', 'pt-field');
    wrap.append(el('span', null, labelText));
    const inp = el(type === 'select' ? 'select' : 'input');
    if (type !== 'select') inp.type = type;
    inp.id = id;
    for (const [k, v] of Object.entries(extra)) { if (k === 'options') continue; inp.setAttribute(k, v); }
    if (extra.options) for (const [v, l] of extra.options) { const o = el('option', null, l); o.value = v; inp.appendChild(o); }
    wrap.appendChild(inp);
    return { wrap, inp };
  }

  function renderOpts() {
    opts.replaceChildren();
    for (const k of Object.keys(inputs)) delete inputs[k];
    const add = (f) => { opts.appendChild(f.wrap); return f.inp; };
    if (tool.id === 'split') {
      const mode = add(field('pt-split-mode', t('나누는 방식'), 'select', { options: [['range', t('범위로')], ['every', t('N쪽마다')]] }));
      const range = add(field('pt-range', t('쪽 범위'), 'text', { placeholder: t('예: 1-3, 5'), autocomplete: 'off' }));
      const every = add(field('pt-every', t('쪽 수'), 'number', { min: '1', step: '1', value: '1' }));
      const sync = () => { range.parentElement.hidden = mode.value !== 'range'; every.parentElement.hidden = mode.value !== 'every'; };
      mode.addEventListener('change', sync);
      sync();
      Object.assign(inputs, { mode, range, every });
    } else if (tool.id === 'extract' || tool.id === 'delete') {
      inputs.range = add(field('pt-range', tool.id === 'extract' ? t('꺼낼 쪽') : t('지울 쪽'), 'text', { placeholder: t('예: 1-3, 5'), autocomplete: 'off' }));
    } else if (tool.id === 'rotate') {
      inputs.deg = add(field('pt-deg', t('각도(시계 방향)'), 'select', { options: [['90', '90°'], ['180', '180°'], ['270', '270°']] }));
      inputs.range = add(field('pt-range', t('회전할 쪽(비우면 모두)'), 'text', { placeholder: t('예: 1-3, 5'), autocomplete: 'off' }));
    } else if (tool.id === 'images') {
      inputs.size = add(field('pt-imgsize', t('쪽 크기'), 'select', { options: [['image', t('그림 크기 그대로')], ['a4', t('A4에 맞춤')]] }));
    }
    for (const inp of Object.values(inputs)) inp.addEventListener('input', () => { status.textContent = ''; });
  }

  function renderTools() {
    pills.replaceChildren();
    for (const tl of TOOLS) {
      const b = el('button', 'pill' + (tl.id === tool.id ? ' on' : ''), t(tl.label));
      b.type = 'button';
      b.id = 'pt-tool-' + tl.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(tl.id === tool.id));
      b.addEventListener('click', () => selectTool(tl.id));
      pills.appendChild(b);
    }
  }

  function selectTool(id) {
    if (busy) return;
    tool = TOOLS.find((x) => x.id === id) || TOOLS[0];
    token++;
    files = [];
    blankCands = null;
    status.textContent = '';
    hintEl.textContent = t(tool.hint);
    pickBtn.textContent = tool.images ? t('그림 고르기(JPG, PNG)') : tool.multi ? t('PDF 고르기(여러 개 가능)') : t('PDF 고르기');
    fileInput.accept = tool.images ? '.jpg,.jpeg,.png,image/jpeg,image/png' : '.pdf,application/pdf';
    fileInput.multiple = !!tool.multi;
    runBtn.textContent = { merge: t('병합하기'), split: t('나누기'), extract: t('추출하기'), rotate: t('회전하기'), reverse: t('뒤집기'), delete: t('지우기'), blank: t('빈 쪽 찾기'), images: t('PDF 만들기') }[tool.id];
    renderTools();
    renderOpts();
    renderFiles();
    renderCands();
  }

  // ---- 파일 목록 ----
  function renderFiles() {
    list.replaceChildren();
    files.forEach((f, i) => {
      const li = el('li', 'pt-file');
      li.dataset.i = String(i);
      const nm = el('span', 'pt-fname', f.name);
      nm.title = f.name;
      const meta = el('span', 'pt-fmeta', (f.pages != null ? t('{n}쪽', { n: f.pages }) + ' · ' : '') + formatSize(f.bytes.length));
      li.append(nm, meta);
      const acts = el('span', 'pt-facts');
      const mk = (label, cls, fn, dis) => {
        const b = el('button', 'pt-sm ' + cls, label);
        b.type = 'button';
        b.disabled = !!dis;
        b.addEventListener('click', fn);
        b.setAttribute('aria-label', label + ': ' + f.name);
        acts.appendChild(b);
      };
      if (tool.multi) {
        mk(t('위로'), 'pt-up', () => move(i, -1), i === 0);
        mk(t('아래로'), 'pt-down', () => move(i, 1), i === files.length - 1);
      }
      mk(t('빼기'), 'pt-rm', () => { files.splice(i, 1); token++; blankCands = null; renderFiles(); renderCands(); });
      li.appendChild(acts);
      list.appendChild(li);
    });
    runBtn.disabled = busy || files.length === 0;
  }
  function move(i, d) {
    const j = i + d;
    if (j < 0 || j >= files.length) return;
    [files[i], files[j]] = [files[j], files[i]];
    renderFiles();
  }

  const say = (m, err) => {
    status.textContent = m;
    status.classList.toggle('err', !!err);
  };

  async function addFiles(picked) {
    if (busy || !picked.length) return;
    const chosen = tool.multi ? picked : picked.slice(0, 1);
    const existing = tool.multi ? files.map((f) => f.bytes.length) : [];
    const gate = checkTotal([...existing, ...chosen.map((f) => f.size)]);
    if (!gate.ok) { say(gate.message, true); ctx.toast(gate.message, true); return; }
    busy = true;
    runBtn.disabled = true;
    say(t('파일을 읽는 중입니다...'));
    const added = [];
    const problems = [];
    for (const file of chosen) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (tool.images) {
          if (!sniffImage(bytes)) throw Object.assign(new Error('x'), { userMessage: t('JPG 와 PNG 그림만 쓸 수 있습니다.') });
          added.push({ name: file.name, bytes });
        } else {
          const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
          if (!head.includes('%PDF-')) throw Object.assign(new Error('x'), { userMessage: t('PDF 파일이 아닙니다.') });
          const pages = await pageCount(bytes); // 암호 PDF 는 여기서 안내 문구와 함께 거절된다
          added.push({ name: file.name, bytes, pages });
        }
      } catch (e) {
        problems.push(file.name + ': ' + ((e && e.userMessage) || t('파일을 읽지 못했습니다.')));
      }
    }
    // 읽은 뒤 실제 길이로 합계를 한 번 더 확인한다
    const base = tool.multi ? files : [];
    const real = checkTotal([...base, ...added].map((f) => f.bytes.length));
    if (!real.ok) {
      problems.push(real.message);
    } else {
      files = tool.multi ? [...files, ...added] : added;
      token++;
      blankCands = null;
    }
    busy = false;
    renderFiles();
    renderCands();
    if (problems.length) { say(problems.join('\n'), true); ctx.toast(problems[0], true); }
    else say(t('{n}개 파일을 담았습니다.', { n: added.length }));
  }

  // ---- 실행 ----
  const outName = (kind, extra) => {
    const base = baseOf(files[0] && files[0].name);
    switch (kind) {
      case 'merge': return t('병합_{n}개.pdf', { n: files.length });
      case 'split': return base + t('_{range}쪽.pdf', { range: extra });
      case 'extract': return base + t('_추출_{n}쪽.pdf', { n: extra });
      case 'rotate': return base + t('_회전.pdf');
      case 'reverse': return base + t('_역순.pdf');
      case 'delete': return base + t('_쪽삭제.pdf');
      case 'blank': return base + t('_빈쪽삭제.pdf');
      default: return t('그림_{n}장.pdf', { n: files.length });
    }
  };

  async function run() {
    if (busy || !files.length) return;
    busy = true;
    runBtn.disabled = true;
    say(t('처리하는 중입니다...'));
    const my = token;
    try {
      let out = [];
      const f = files[0];
      if (tool.id === 'merge') out = [{ name: outName('merge'), bytes: await mergePdfs(files.map((x) => x.bytes)) }];
      else if (tool.id === 'split') {
        const parts = inputs.mode.value === 'every' ? await splitEvery(f.bytes, inputs.every.value) : await splitByRanges(f.bytes, inputs.range.value);
        out = parts.map((p) => ({ name: outName('split', p.label), bytes: p.bytes }));
      } else if (tool.id === 'extract') {
        const bytes = await extractPages(f.bytes, inputs.range.value);
        out = [{ name: outName('extract', pagesFromText(inputs.range.value, f.pages).length), bytes }];
      } else if (tool.id === 'rotate') out = [{ name: outName('rotate'), bytes: await rotatePages(f.bytes, inputs.range.value, Number(inputs.deg.value)) }];
      else if (tool.id === 'reverse') out = [{ name: outName('reverse'), bytes: await reversePages(f.bytes) }];
      else if (tool.id === 'delete') out = [{ name: outName('delete'), bytes: await deletePages(f.bytes, inputs.range.value) }];
      else if (tool.id === 'images') out = [{ name: outName('images'), bytes: await imagesToPdf(files.map((x) => x.bytes), { size: inputs.size.value }) }];
      else if (tool.id === 'blank') {
        await findBlank(my);
        return;
      }
      if (my !== token) return;
      await publish(out);
      say(t('{n}개 파일을 만들었습니다.', { n: out.length }));
    } catch (e) {
      if (import.meta.env.DEV && !(e && e.userMessage)) console.warn('[pdftools]', e);
      say((e && e.userMessage) || t('처리하지 못했습니다. 다시 시도해 주세요.'), true);
    } finally {
      busy = false;
      renderFiles();
    }
  }

  // ---- 빈 쪽 ----
  async function findBlank(my) {
    const f = files[0];
    const [pdfjsLib, workerMod] = await Promise.all([import('pdfjs-dist/build/pdf.mjs'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
    const assetBase = new URL(import.meta.env.BASE_URL + 'pdfjs/', document.baseURI).href;
    const task = pdfjsLib.getDocument({
      data: f.bytes.slice(), verbosity: 0, cMapUrl: assetBase + 'cmaps/', cMapPacked: true, standardFontDataUrl: assetBase + 'standard_fonts/', wasmUrl: assetBase + 'wasm/',
    });
    const doc = await task.promise;
    const found = [];
    try {
      const canvas = document.createElement('canvas');
      for (let i = 1; i <= doc.numPages; i++) {
        if (my !== token) return; // 파일을 바꾸거나 도구를 옮겼다
        say(t('빈 쪽을 찾는 중입니다... {i} / {n}쪽', { i, n: doc.numPages }));
        const page = await doc.getPage(i);
        const vp0 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: 300 / Math.max(1, vp0.width) });
        canvas.width = Math.max(1, Math.ceil(vp.width));
        canvas.height = Math.max(1, Math.ceil(vp.height));
        const g = canvas.getContext('2d', { willReadFrequently: true });
        g.fillStyle = '#fff';
        g.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: g, viewport: vp }).promise;
        const img = g.getImageData(0, 0, canvas.width, canvas.height);
        if (isBlankPixels(img.data, canvas.width, canvas.height)) found.push(i - 1);
        page.cleanup();
      }
    } finally {
      task.destroy();
    }
    if (my !== token) return;
    blankCands = { pages: found, checked: new Set(found), total: f.pages };
    renderCands();
    say(found.length ? t('빈 쪽 후보 {n}개를 찾았습니다. 지울 쪽을 확인하세요.', { n: found.length }) : t('빈 쪽을 찾지 못했습니다.'));
  }
  function renderCands() {
    cands.replaceChildren();
    cands.hidden = !blankCands || !blankCands.pages.length;
    if (cands.hidden) return;
    cands.appendChild(el('p', 'pt-hint', t('체크한 쪽을 지웁니다.')));
    const ul = el('ul', 'pt-candlist');
    for (const p of blankCands.pages) {
      const li = el('li');
      const lab = el('label');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = blankCands.checked.has(p);
      cb.dataset.page = String(p);
      cb.addEventListener('change', () => { if (cb.checked) blankCands.checked.add(p); else blankCands.checked.delete(p); delBtn.disabled = blankCands.checked.size === 0; });
      lab.append(cb, el('span', null, t('{n}쪽', { n: p + 1 })));
      li.appendChild(lab);
      ul.appendChild(li);
    }
    const delBtn = el('button', 'primary', t('선택한 쪽 지우기'));
    delBtn.type = 'button';
    delBtn.id = 'pt-blank-del';
    delBtn.disabled = blankCands.checked.size === 0;
    delBtn.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      delBtn.disabled = true;
      try {
        const bytes = await deletePageSet(files[0].bytes, new Set(blankCands.checked));
        await publish([{ name: outName('blank'), bytes }]);
        say(t('{n}쪽을 지운 PDF 를 만들었습니다.', { n: blankCands.checked.size }));
      } catch (e) {
        say((e && e.userMessage) || t('처리하지 못했습니다. 다시 시도해 주세요.'), true);
      } finally {
        busy = false;
        delBtn.disabled = false;
      }
    });
    cands.append(ul, delBtn);
  }

  // ---- 결과 ----
  async function publish(out) {
    results = out;
    renderResults();
    // 보관함 사본(실패해도 다운로드는 가능). 한 번에 하나씩.
    for (const r of out) {
      try { await ctx.store(r.name, r.bytes); } catch { /* 안내는 store 쪽에서 한다 */ }
    }
  }
  function renderResults() {
    resBox.replaceChildren();
    zipRow.replaceChildren();
    resHead.hidden = results.length === 0;
    for (const r of results) {
      const li = el('li', 'pt-result');
      li.append(el('span', 'pt-fname', r.name), el('span', 'pt-fmeta', formatSize(r.bytes.length)));
      const acts = el('span', 'pt-facts');
      const dl = el('button', 'pt-sm primary pt-dl', t('다운로드'));
      dl.type = 'button';
      dl.setAttribute('aria-label', t('다운로드') + ': ' + r.name);
      dl.addEventListener('click', () => { Promise.resolve(ctx.deliver(r.name, r.bytes, 'application/pdf')).catch(() => {}); });
      const op = el('button', 'pt-sm pt-open', t('열기'));
      op.type = 'button';
      op.setAttribute('aria-label', t('열기') + ': ' + r.name);
      op.addEventListener('click', () => { ctx.openAsTab(r.name, r.bytes, 'application/pdf'); });
      acts.append(dl, op);
      li.appendChild(acts);
      resBox.appendChild(li);
    }
    if (results.length > 1) {
      const z = el('button', null, t('모두 ZIP 으로 받기'));
      z.type = 'button';
      z.id = 'pt-zip';
      z.addEventListener('click', async () => {
        try {
          const { default: JSZip } = await import('jszip');
          const zip = new JSZip();
          for (const r of results) zip.file(r.name, r.bytes);
          const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
          await ctx.deliver(baseOf(files[0] && files[0].name) + t('_분할_{n}개.zip', { n: results.length }), bytes, 'application/zip');
        } catch (e) {
          ctx.toast((e && e.message) || t('저장하지 못했습니다'), true);
        }
      });
      zipRow.appendChild(z);
    }
  }

  selectTool('merge');
  return {
    // 시험과 점검용
    state: () => ({ tool: tool.id, files: files.length, results: results.map((r) => r.name) }),
    reset() { files = []; results = []; blankCands = null; token++; renderFiles(); renderCands(); renderResults(); },
  };
}
