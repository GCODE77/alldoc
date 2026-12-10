// pptx 글자 수정 모델: zip 안 slide XML 의 문단(a:p) 글자만 고쳐서 저장한다. 도형, 이미지, 레이아웃은 건드리지 않는다.
// DOM 에 의존하지 않아 Node 시험에서도 그대로 쓴다. 보기(렌더링)는 PptxViewJS 가 맡고, 이 모듈은 수정과 저장만 한다.
import JSZip from 'jszip';
import { t } from '../common/i18n.js';

const unesc = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
// XML 에 쓸 수 없는 제어 문자는 빼고, 줄바꿈은 공백으로 바꾼다(문단 안 줄바꿈 편집은 지원하지 않음)
const esc = (s) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const P_RE = /<a:p(?:\s[^>]*)?>[\s\S]*?<\/a:p>/g;
const R_RE = /<a:r(?:\s[^>]*)?>[\s\S]*?<\/a:r>/g;
const T_RE = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:t\s*\/>/;

function runText(r) {
  const m = T_RE.exec(r);
  return m && m[1] !== undefined ? unesc(m[1]) : '';
}
// 문단의 글자(이어 붙임). 글자가 있는 문단만 편집 대상이다.
export function paragraphText(p) {
  let s = '';
  for (const r of p.match(R_RE) || []) s += runText(r);
  return s;
}

export function extractParagraphs(xml) {
  const out = [];
  for (const p of xml.match(P_RE) || []) {
    const t = paragraphText(p);
    if (t !== '') out.push(t);
  }
  return out;
}

// n 번째(글자 있는 문단 기준) 문단의 글자를 바꾼다. 첫 글자 조각의 서식은 유지하고 나머지 조각은 지운다.
export function replaceParagraph(xml, n, text) {
  let idx = -1;
  let done = false;
  const out = xml.replace(P_RE, (p) => {
    if (paragraphText(p) === '') return p;
    idx++;
    if (idx !== n) return p;
    done = true;
    let first = true;
    return p.replace(R_RE, (r) => {
      if (!first) return ''; // 뒤쪽 조각 삭제
      if (runText(r) === '') return r; // 글자 없는 조각은 건너뛰고 다음 조각 검사
      first = false;
      const newT = '<a:t>' + esc(text) + '</a:t>';
      return r.replace(/<a:t(?:\s[^>]*)?>[\s\S]*?<\/a:t>|<a:t\s*\/>/, newT);
    });
  });
  if (!done) throw new Error('문단 번호 범위 밖: ' + n);
  return out;
}

function relsMap(xml) {
  const m = {};
  (xml.match(/<Relationship\s[^>]*>/g) || []).forEach((tag) => {
    const id = /\bId="([^"]*)"/.exec(tag);
    const tg = /\bTarget="([^"]*)"/.exec(tag);
    if (id && tg) m[id[1]] = tg[1];
  });
  return m;
}

function userError(msg, user) {
  const e = new Error(msg);
  e.userMessage = user;
  return e;
}

export async function openPptx(bytes) {
  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (e) {
    throw userError('pptx zip 읽기 실패: ' + (e && e.message), t('pptx 파일을 읽지 못했습니다. 파일이 손상되었을 수 있습니다.'));
  }
  const pres = zip.file('ppt/presentation.xml');
  const rels = zip.file('ppt/_rels/presentation.xml.rels');
  if (!pres || !rels) throw userError('presentation.xml 없음', t('pptx 구조를 찾지 못했습니다. 파일이 손상되었거나 pptx 가 아닙니다.'));
  const presXml = await pres.async('string');
  const map = relsMap(await rels.async('string'));
  const slides = [];
  for (const tag of presXml.match(/<p:sldId\s[^>]*>/g) || []) {
    const rid = /\br:id="([^"]*)"/.exec(tag);
    let target = rid && map[rid[1]];
    if (!target) continue;
    target = target.startsWith('/') ? target.slice(1) : 'ppt/' + target.replace(/^\.\//, '');
    const f = zip.file(target);
    if (!f) continue;
    const xml = await f.async('string');
    slides.push({ path: target, xml, paras: extractParagraphs(xml), dirty: false });
  }
  if (!slides.length) throw userError('슬라이드 없음', t('pptx 에 슬라이드가 없습니다.'));
  const media = Object.keys(zip.files).filter((n) => /^ppt\/media\/[^/]+$/.test(n)).length;
  // 슬라이드 크기(EMU). 보기 화면의 가로세로 비율에 쓴다. 없으면 16:9 로 본다.
  const sz = /<p:sldSz\s[^>]*>/.exec(presXml);
  const cx = sz && /cx="(\d+)"/.exec(sz[0]);
  const cy = sz && /cy="(\d+)"/.exec(sz[0]);
  const aspect = cx && cy && Number(cx[1]) > 0 && Number(cy[1]) > 0 ? Number(cx[1]) / Number(cy[1]) : 16 / 9;
  return { zip, slides, media, aspect };
}

export function setParagraph(model, slideIdx, paraIdx, text) {
  const s = model.slides[slideIdx];
  s.xml = replaceParagraph(s.xml, paraIdx, text);
  s.paras = extractParagraphs(s.xml);
  s.dirty = true;
}

export async function savePptx(model) {
  for (const s of model.slides) if (s.dirty) model.zip.file(s.path, s.xml);
  return model.zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}
