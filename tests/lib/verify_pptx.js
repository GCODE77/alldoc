// pptx 검증 보조: 앱 모델(pptxmodel.js)과 다른 방법(문자열 분할)으로 zip 의 슬라이드 수, 이미지 수, 슬라이드별 글자 문단을 읽는다.
import JSZip from 'jszip';

const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export async function readPptx(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files);
  const slideFiles = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(/(\d+)\.xml$/.exec(a)[1]) - Number(/(\d+)\.xml$/.exec(b)[1]));
  const texts = [];
  for (const f of slideFiles) {
    const xml = await zip.file(f).async('string');
    const paras = [];
    // <a:p 로 시작하는 조각을 나눈다(<a:pPr 등과 구분하기 위해 뒤 문자를 확인)
    for (const seg of xml.split(/<a:p(?=[\s>])/).slice(1)) {
      const body = seg.split('</a:p>')[0];
      let t = '';
      const runs = body.includes('<a:r') ? body.split(/<a:r(?=[\s>])/).slice(1) : [];
      for (const r of runs) {
        const m = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/.exec(r.split('</a:r>')[0]);
        if (m) t += unesc(m[1]);
      }
      if (t !== '') paras.push(t);
    }
    texts.push(paras);
  }
  const media = names.filter((n) => /^ppt\/media\/[^/]+$/.test(n));
  return { slides: slideFiles.length, media: media.length, texts, files: names };
}

export function compareTexts(actual, expected) {
  const mism = [];
  if (actual.length !== expected.length) mism.push('슬라이드 수 ' + actual.length + ' != 기대 ' + expected.length);
  for (let i = 0; i < expected.length; i++) {
    const a = actual[i] || [];
    const e = expected[i];
    if (a.length !== e.length) mism.push('슬라이드 ' + (i + 1) + ' 문단 수 ' + a.length + ' != 기대 ' + e.length);
    for (let j = 0; j < e.length; j++) if (a[j] !== e[j]) mism.push('슬라이드 ' + (i + 1) + ' 문단 ' + (j + 1) + ' ' + JSON.stringify(a[j]) + ' != 기대 ' + JSON.stringify(e[j]));
  }
  return mism;
}
