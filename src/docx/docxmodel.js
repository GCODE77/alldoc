// docx(워드) 글자 수정 모델 (2차 묶음). word/document.xml 의 문단(w:p) 글자(w:t)를 직접 고친다(PPT, HWPX 와 같은 방식).
// 고치지 않은 zip 항목(스타일, 그림, 머리글 등)은 내용 그대로 다시 담는다. DOM 에 의존하지 않는다(시험은 노드에서 돈다).
// 수정은 바뀐 가운데 부분만 지우고 넣는다(replaceMiddle). 그래서 서식이 섞인 문단도 안 고친 부분의 서식은 그대로이고,
// 새로 넣은 글자는 바로 앞 글자의 서식을 따른다. 글상자 안 문단, 머리글과 바닥글, 각주는 수정 대상이 아니다.
import JSZip from 'jszip';
import { replaceMiddle } from '../hwp/hwptext.js';
import { t } from '../common/i18n.js';

const DOC = 'word/document.xml';

function unesc(s) {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}
function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function userError(msg, user) {
  const e = new Error(msg);
  e.userMessage = user;
  return e;
}

// document.xml 의 바깥쪽 문단(글상자 안 문단 제외)과 그 안의 w:t 위치를 찾는다.
export function scanParagraphs(xml) {
  const re = /<(\/?)w:(p|t|tbl)(?=[\s>/])[^>]*?(\/?)>/g;
  const paras = [];
  let pDepth = 0;
  let tblDepth = 0;
  let cur = null;
  let m;
  while ((m = re.exec(xml))) {
    const closing = m[1] === '/';
    const self = m[3] === '/';
    const name = m[2];
    if (name === 'p') {
      if (self) continue;
      if (!closing) {
        pDepth++;
        if (pDepth === 1) cur = { inTable: tblDepth > 0, nodes: [] };
      } else {
        if (pDepth === 1 && cur) {
          let text = '';
          for (const n of cur.nodes) {
            n.start = text.length;
            text += n.text;
            n.end = text.length;
          }
          cur.text = text;
          paras.push(cur);
          cur = null;
        }
        if (pDepth > 0) pDepth--;
      }
    } else if (name === 'tbl') {
      if (self) continue;
      tblDepth += closing ? -1 : 1;
      if (tblDepth < 0) tblDepth = 0;
    } else if (name === 't' && !closing && !self && pDepth === 1 && cur) {
      const cs = m.index + m[0].length;
      const ce = xml.indexOf('</w:t>', cs);
      if (ce < 0) continue;
      cur.nodes.push({ tagStart: m.index, tag: m[0], cs, ce, text: unesc(xml.slice(cs, ce)) });
      re.lastIndex = ce;
    }
  }
  return paras;
}

export function listParagraphs(xml) {
  return scanParagraphs(xml)
    .filter((p) => p.text !== '')
    .map((p) => ({ text: p.text, inTable: p.inTable }));
}

// n 번째(글자 있는 문단 기준) 문단의 글자를 바꾼다. 바뀐 가운데 부분만 건드린다.
export function replaceParagraphText(xml, n, newText) {
  const paras = scanParagraphs(xml).filter((p) => p.text !== '');
  const p = paras[n];
  if (!p) throw new Error('없는 문단입니다: ' + n);
  if (p.text === newText) return xml;
  const r = replaceMiddle(p.text, newText);
  const lo = r.at;
  const hi = r.at + r.del;
  // 넣을 글자가 들어갈 조각: 지우는 글자가 있으면 그 글자의 조각(바꿔 쓰기), 없으면 바로 앞 글자의 조각(맨 앞이면 첫 조각)
  let target = r.del > 0 ? p.nodes.findIndex((n2) => n2.start <= lo && lo < n2.end) : p.nodes.findIndex((n2) => n2.start < lo && lo <= n2.end);
  if (target < 0) target = 0;
  const edits = []; // 뒤에서부터 적용할 { cs, ce, text, tag, tagStart }
  p.nodes.forEach((nd, i) => {
    let t = nd.text;
    let changed = false;
    // 지우기: 겹치는 부분
    const a = Math.max(lo, nd.start) - nd.start;
    const b = Math.min(hi, nd.end) - nd.start;
    if (hi > lo && a < b) {
      t = t.slice(0, a) + t.slice(b);
      changed = true;
    }
    if (i === target && r.ins) {
      // 지운 뒤의 위치로 환산: 이 조각 안에서 lo 가 차지하는 위치
      const pos = Math.min(Math.max(lo - nd.start, 0), nd.text.length);
      const removedBefore = Math.max(0, Math.min(hi, nd.start + pos) - Math.max(lo, nd.start));
      const ip = pos - removedBefore;
      t = t.slice(0, ip) + r.ins + t.slice(ip);
      changed = true;
    }
    if (changed) edits.push({ nd, text: t });
  });
  let out = xml;
  for (const e of edits.reverse()) {
    const nd = e.nd;
    let tag = nd.tag;
    if (/^\s|\s$/.test(e.text) && !/xml:space=/.test(tag)) tag = tag.replace(/^<w:t/, '<w:t xml:space="preserve"');
    out = out.slice(0, nd.tagStart) + tag + esc(e.text) + out.slice(nd.ce);
  }
  return out;
}

export async function openDocx(bytes) {
  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (e) {
    throw userError('docx zip 읽기 실패: ' + (e && e.message), t('docx 파일을 읽지 못했습니다. 파일이 손상되었을 수 있습니다.'));
  }
  const f = zip.file(DOC);
  if (!f) throw userError('document.xml 없음', t('docx 구조를 찾지 못했습니다. 파일이 손상되었거나 docx 가 아닙니다.'));
  const xml = await f.async('string');
  const media = Object.keys(zip.files).filter((n) => /^word\/media\/[^/]+$/.test(n)).length;
  const encrypted = false;
  return { zip, xml, paras: listParagraphs(xml), media, dirty: false, encrypted };
}

export function setParagraph(model, idx, text) {
  model.xml = replaceParagraphText(model.xml, idx, text);
  model.paras = listParagraphs(model.xml);
  model.dirty = true;
}

export async function saveDocx(model) {
  if (model.dirty) model.zip.file(DOC, model.xml);
  return model.zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
