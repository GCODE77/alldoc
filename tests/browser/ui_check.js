// 0단계 브라우저 자동 점검 스크립트. 개발 서버(vite) 화면에서 javascript_tool 로 실행한다.
// 화면 폭 360x800 으로 맞춘 뒤 실행하면 U1 U2 U3 도 함께 잰다. 결과는 JSON 으로 돌려준다.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const res = { viewport: [innerWidth, innerHeight], u1_hscroll: [], u2_clipped: [], u3_small: [], txt_roundtrip: [], mismatch: [], toolarge: [], license: {}, formats: [] };

  const interactive = () =>
    [...document.querySelectorAll('button,a[href],select,input:not([type=hidden]),textarea,[role=button]')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
    });
  const label = (e) => e.id || e.tagName.toLowerCase() + ':' + (e.textContent || '').trim().slice(0, 8);
  const measure = (screen) => {
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) res.u1_hscroll.push(screen);
    for (const e of interactive()) {
      const r = e.getBoundingClientRect();
      if (r.right > innerWidth + 0.5 || r.left < -0.5) res.u2_clipped.push(screen + ':' + label(e));
      if (e.tagName !== 'TEXTAREA' && (r.width < 44 - 0.01 || r.height < 44 - 0.01)) res.u3_small.push(screen + ':' + label(e));
    }
  };

  const openFile = async (file) => {
    const dt = new DataTransfer();
    dt.items.add(file);
    const inp = document.getElementById('file-input');
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change'));
    await sleep(400);
  };
  const openSample = async (path, name) => {
    const b = await (await fetch(path)).blob();
    await openFile(new File([b], name || path.split('/').pop()));
  };

  // 저장 가로채기(다운로드 대신 메모리에 보관)
  const saved = [];
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download) {
      saved.push({ name: this.download, href: this.href });
      return;
    }
    return origClick.call(this);
  };

  // 0. 빈 화면
  measure('empty');

  // 1. TXT 열기 수정 저장 재열기
  for (const p of ['/samples/txt/en_ascii.txt', '/samples/txt/ko_utf8.txt', '/samples/txt/ko_long_utf8.txt']) {
    saved.length = 0;
    await openSample(p);
    const ta = document.getElementById('txt-editor');
    if (!ta) {
      res.txt_roundtrip.push({ p, ok: false, why: 'no textarea' });
      continue;
    }
    measure('txt:' + p.split('/').pop());
    const edited = ta.value + '[수정] 한글 abc 123\n';
    ta.value = edited;
    ta.dispatchEvent(new Event('input'));
    document.getElementById('btn-save').click();
    await sleep(200);
    const s = saved[0];
    if (!s) {
      res.txt_roundtrip.push({ p, ok: false, why: 'no save' });
      continue;
    }
    const bytes = new Uint8Array(await (await fetch(s.href)).arrayBuffer());
    const savedText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const nameOk = /_edited_\d{8}_\d{4}\.txt$/.test(s.name) && s.name !== p.split('/').pop();
    await openFile(new File([bytes], s.name));
    const again = document.getElementById('txt-editor').value;
    res.txt_roundtrip.push({ p, ok: savedText === edited && again === edited && nameOk, savedName: s.name });
  }

  // 2. 확장자와 내용이 다른 파일 5개
  for (const p of ['fake_pdf.txt', 'fake_xlsx.pdf', 'fake_pptx.xlsx', 'fake_hwp.hwpx', 'binary_noise.txt']) {
    await openSample('/samples/mismatch/' + p);
    const err = document.getElementById('error-screen');
    const ok = !!err && err.textContent.includes('확장자(') && !document.getElementById('txt-editor') && document.getElementById('btn-save').disabled;
    res.mismatch.push({ p, ok });
    measure('error:' + p);
  }

  // 3. 크기 상한 초과 3건
  for (const n of [52428801, 62914560, 125829120]) {
    await openFile(new File([new Uint8Array(n)], 'big.pdf'));
    const err = document.getElementById('error-screen');
    res.toolarge.push({ n, ok: !!err && err.textContent.includes('너무 큽니다') });
  }

  // 4. 형식별 화면 6종(txt 는 위에서 측정)
  for (const [p, key] of [
    ['/samples/detect_ok/ok.pdf', 'pdf'],
    ['/samples/detect_ok/ok.xlsx', 'xlsx'],
    ['/samples/detect_ok/ok.pptx', 'pptx'],
    ['/samples/detect_ok/ok.hwpx', 'hwpx'],
    ['/samples/detect_ok/ok.hwp', 'hwp'],
  ]) {
    await openSample(p);
    const ph = document.getElementById('placeholder-' + key);
    res.formats.push({ key, ok: !!ph });
    measure(key);
  }

  // 5. 라이선스 화면
  document.getElementById('btn-license').click();
  await sleep(100);
  const body = document.getElementById('license-body').textContent;
  res.license = {
    ofl: body.includes('SIL OPEN FONT LICENSE'),
    trademark: !!document.getElementById('trademark-notice'),
    jszipNote: body.includes('JSZip'),
  };
  measure('license');
  document.getElementById('btn-license-close').click();

  HTMLAnchorElement.prototype.click = origClick;
  const pass = (a) => a.filter((x) => x.ok).length + '/' + a.length;
  return JSON.stringify({ viewport: res.viewport, u1: res.u1_hscroll, u2: res.u2_clipped, u3: res.u3_small, txt: pass(res.txt_roundtrip), mismatch: pass(res.mismatch), toolarge: pass(res.toolarge), formats: pass(res.formats), license: res.license });
})();
