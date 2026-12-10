// 19단계 영어 화면 점검 스크립트. 개발 서버(vite) 화면에서 javascript_tool 로 실행한다(영어로 바꾼 뒤).
//   준비: localStorage.setItem('alldoc-lang','en'); location.reload();  (끝나면 localStorage.removeItem('alldoc-lang'))
// samples/* 의 형식별 샘플을 열고, 문서 내용 영역과 라이선스 원문을 뺀 화면 글자(보이는 글자, aria-label, title, placeholder, 선택 목록)에
// 한글이 남아 있는지 본다. 결과: { lang, scanned, hits: [{screen, where, text}] } (hits 가 비어 있어야 통과)
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const HANGUL = /[가-힣]/;
  // 검사에서 빼는 곳: 문서 내용 영역, 라이선스 원문, 언어 이름(각자의 언어로 적는 목록)
  const CONTENT = [
    '#license-body pre', '#lang-select', '.docx-wrapper', '.docx-view', '#docx-body', '.pdf-page', '.textLayer', '.pdf-textlayer',
    '.src-preview', '.xl-grid', '.xl-cell', '.epub-body', '.epub-chapter', '.hwp-page', '.hwp-pages', '.hwp-flow', '.hwp-text',
    '.mm-scroll', '.dg-scroll', '.wb-scroll', 'svg', 'canvas', 'iframe', 'textarea', '.pptx-slide', '.ppt-text-row', '.ppt-paras',
    '.xl-tab', '.pp-item', '#dx-preview', '#ep-body', '.ep-toc-item', '#ep-pos', '#ep-info',
  ];
  const isContent = (el) => !!(el.closest && el.closest(CONTENT.join(',')));
  const hits = [];
  const seen = new Set();
  const addHit = (h) => {
    const k = h.where + '|' + h.text;
    if (seen.has(k)) return;
    seen.add(k);
    hits.push(h);
  };
  let scanned = 0;
  const scan = (screen) => {
    const root = document.body;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const el = n.parentElement;
      if (!el || ['SCRIPT', 'STYLE'].includes(el.tagName)) continue;
      const s = n.nodeValue;
      if (!s.trim()) continue;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      if (el.closest('[hidden]')) continue;
      scanned++;
      if (HANGUL.test(s) && !isContent(el)) addHit({ screen, where: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''), text: s.trim().slice(0, 80) });
    }
    for (const el of document.querySelectorAll('[aria-label],[title],[placeholder],[alt]')) {
      if (isContent(el)) continue;
      if (el.closest('[hidden]')) continue;
      for (const a of ['aria-label', 'title', 'placeholder', 'alt']) {
        const v = el.getAttribute(a);
        if (v == null) continue;
        scanned++;
        if (HANGUL.test(v)) addHit({ screen, where: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '[' + a + ']', text: v.slice(0, 80) });
      }
    }
    if (document.documentElement.lang !== 'en') addHit({ screen, where: 'html[lang]', text: document.documentElement.lang });
    if (HANGUL.test(document.title)) addHit({ screen, where: 'title', text: document.title });
  };
  const openFile = async (file) => {
    const dt = new DataTransfer();
    dt.items.add(file);
    const inp = document.getElementById('file-input');
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change'));
  };
  const openSample = async (path) => {
    const b = await (await fetch(path)).blob();
    await openFile(new File([b], path.split('/').pop()));
  };
  const closeAll = async () => {
    for (let i = 0; i < 12; i++) {
      const c = document.querySelector('.tab.active .tab-close') || document.querySelector('.tab .tab-close');
      if (!c) break;
      c.click();
      await sleep(150);
      document.getElementById('unsaved-discard')?.click();
      await sleep(150);
    }
  };
  // 화면 안 단추를 하나씩 눌러 보며 다시 검사한다(위험한 저장, 열기, 닫기, 지우기 단추는 제외)
  const SKIP = /^(btn-open|btn-save|btn-open-big|btn-error-open|btn-license-close)$/;
  const clickAround = async (screen, max = 6) => {
    const pane = [...document.querySelectorAll('.tab-pane')].find((p) => !p.hidden);
    if (!pane) return;
    const btns = [...pane.querySelectorAll('button:not([disabled])')].filter((b) => !SKIP.test(b.id) && !/삭제|지우기|Delete|Clear/.test(b.textContent) && !b.closest('[hidden]')).slice(0, max);
    for (const b of btns) {
      try { b.click(); } catch { /* 무시 */ }
      await sleep(250);
      scan(screen + ' > ' + (b.id || b.textContent.trim().slice(0, 12)));
      document.getElementById('confirm-cancel')?.click();
      document.getElementById('unsaved-cancel')?.click();
    }
  };

  if (document.documentElement.lang !== 'en') return { error: '영어 모드가 아닙니다. 먼저 localStorage.setItem("alldoc-lang","en") 후 새로 고치세요.', lang: document.documentElement.lang };

  scan('home');
  // 새로 만들기 시트, 설정 시트, 라이선스 화면, AI 도우미 창
  document.getElementById('btn-new').click();
  await sleep(200);
  scan('new-sheet');
  document.getElementById('new-sheet-close').click();
  document.getElementById('btn-settings').click();
  await sleep(200);
  scan('settings');
  document.getElementById('ai-settings-close')?.click();
  document.getElementById('btn-license').click();
  await sleep(300);
  scan('license');
  document.getElementById('btn-license-close').click();

  const SAMPLES = [
    '/samples/txt/ko_utf8.txt', '/samples/md/basic.md', '/samples/html/simple.html', '/samples/pdf/ko_text.pdf', '/samples/xlsx/simple_table.xlsx',
    '/samples/pptx/text_only.pptx', '/samples/docx/ko_text.docx', '/samples/epub/nav3_ko.epub', '/samples/mindmap/basic_ko.xmind', '/samples/mindmap/freemind_ko.mm',
    '/samples/mindmap/outline_ko.opml', '/samples/diagram/org_uncompressed.drawio', '/samples/diagram/flowchart_ko.mmd', '/samples/whiteboard/basic_shapes.excalidraw',
    '/samples/hwpx/synth_table.hwpx', '/samples/detect_ok/ok.hwp',
  ];
  for (const p of SAMPLES) {
    const name = p.split('/').slice(-2).join('/');
    await openSample(p);
    await sleep(/hwp/.test(p) ? 5000 : /pdf|mmd|epub|docx|pptx|xlsx/.test(p) ? 2500 : 1200);
    scan(name);
    await clickAround(name);
    await closeAll();
  }
  // 오류 화면과 토스트: 형식이 다른 파일, 지원하지 않는 확장자
  for (const p of ['/samples/mismatch/fake_pdf.txt', '/samples/mismatch/fake_xlsx.pdf', '/samples/mismatch/binary_noise.txt']) {
    await openSample(p);
    await sleep(500);
    scan('error:' + p.split('/').pop());
    await closeAll();
  }
  await openFile(new File([new Uint8Array([1, 2, 3])], 'a.unknown'));
  await sleep(400);
  scan('error:unsupported');
  // AI 도우미(가짜 키로 켠다. 보내기 확인창에서 취소하므로 전송은 일어나지 않는다. 끝나면 끄고 키를 지운다)
  document.getElementById('btn-settings').click();
  await sleep(200);
  const en = document.getElementById('ai-enable');
  en.checked = true;
  en.dispatchEvent(new Event('change'));
  document.getElementById('ai-key').value = 'sk-test-fake-key-123456';
  document.getElementById('ai-key-save').click();
  await sleep(200);
  scan('ai-settings');
  document.getElementById('ai-settings-close').click();
  await openSample('/samples/txt/ko_utf8.txt');
  await sleep(800);
  document.getElementById('btn-ai').click();
  await sleep(300);
  scan('ai-panel');
  const prompt = document.getElementById('ai-prompt');
  prompt.value = '/';
  prompt.dispatchEvent(new Event('input'));
  await sleep(200);
  scan('ai-slash');
  prompt.value = 'fix it';
  prompt.dispatchEvent(new Event('input'));
  document.getElementById('ai-send').click();
  await sleep(300);
  scan('ai-confirm');
  document.getElementById('ai-confirm-cancel')?.click();
  await sleep(200);
  scan('ai-after-cancel');
  document.getElementById('ai-panel-close').click();
  await closeAll();
  document.getElementById('btn-settings').click();
  await sleep(200);
  document.getElementById('ai-key-clear').click();
  const en2 = document.getElementById('ai-enable');
  en2.checked = false;
  en2.dispatchEvent(new Event('change'));
  document.getElementById('ai-settings-close').click();
  // 새로 만들기 8종(탭 닫기 확인창 포함)
  for (const id of ['txt', 'md', 'html', 'mm', 'pptx', 'hwpx', 'excalidraw', 'drawio']) {
    document.getElementById('btn-new').click();
    await sleep(150);
    document.querySelector('#new-sheet [data-template="' + id + '"]').click();
    await sleep(id === 'hwpx' ? 4000 : 1500);
    scan('new:' + id);
    document.querySelector('.tab.active .tab-close').click();
    await sleep(200);
    scan('new:' + id + ':close-dialog');
    document.getElementById('unsaved-discard')?.click();
    await sleep(200);
  }
  return { lang: document.documentElement.lang, scanned, hitCount: hits.length, hits };
})();
