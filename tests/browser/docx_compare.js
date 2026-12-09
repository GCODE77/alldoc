// docx 보기 후보 비교: 같은 샘플을 docx-preview 와 mammoth 로 340px 폭에 그려 수치로 비교한다.
import { renderAsync } from 'docx-preview';
import mammoth from 'mammoth';

const NAMES = ['ko_text', 'table', 'image', 'mixed', 'long'];
const EXPECT = {
  ko_text: { text: ['시험 문서 제목', '첫째 문단입니다', '바탕체', '머리글: 모두문서', '바닥글: 1쪽'], table: 0, img: 0 },
  table: { text: ['사과', '포도', '표 앞 문단'], table: 1, img: 0 },
  image: { text: ['그림 앞 문단'], table: 0, img: 1 },
  mixed: { text: ['굵은', '기울인', '보통 글자'], table: 0, img: 0 },
  long: { text: ['60번째 문단'], table: 0, img: 0 },
};

function measure(box, name) {
  const t = box.textContent;
  const e = EXPECT[name];
  return {
    textFound: e.text.filter((s) => t.includes(s)).length + '/' + e.text.length,
    tables: box.querySelectorAll('table').length,
    imgs: box.querySelectorAll('img').length,
    overflowX: box.scrollWidth > box.clientWidth + 1,
    scrollW: box.scrollWidth,
    height: Math.round(box.scrollHeight),
    minFont: Math.min(...[...box.querySelectorAll('p,span,td,li,h1,h2')].filter((x) => x.textContent.trim()).map((x) => parseFloat(getComputedStyle(x).fontSize)).concat([99])),
  };
}

window.runCompare = async (base) => {
  const out = [];
  const host = document.getElementById('host');
  for (const n of NAMES) {
    const buf = await (await fetch(base + '/docx/' + n + '.docx')).arrayBuffer();
    const a = document.createElement('div');
    a.className = 'pane';
    host.appendChild(a);
    let t0 = performance.now();
    let ra;
    try {
      await renderAsync(buf, a, undefined, { inWrapper: true, ignoreWidth: true, ignoreHeight: true, breakPages: false });
      ra = { ms: Math.round(performance.now() - t0), ...measure(a, n) };
    } catch (e) {
      ra = { err: String(e).slice(0, 80) };
    }
    const b = document.createElement('div');
    b.className = 'pane';
    host.appendChild(b);
    t0 = performance.now();
    let rb;
    try {
      const r = await mammoth.convertToHtml({ arrayBuffer: buf });
      b.innerHTML = r.value;
      rb = { ms: Math.round(performance.now() - t0), msgs: r.messages.length, ...measure(b, n) };
    } catch (e) {
      rb = { err: String(e).slice(0, 80) };
    }
    out.push({ name: n, docxPreview: ra, mammoth: rb });
  }
  window.__cmp = out;
  return out;
};
