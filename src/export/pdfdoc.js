// 23단계: 글자 문서(트리)를 쪽 나눈 PDF 로 만든다(pdf-lib + 나눔고딕 포함. 한글이 그대로 나온다. 글자는 선택·검색할 수 있는 진짜 글자다).
// DOM 에 의존하지 않아 Node 에서 시험한다. 그림(data:image png/jpeg)은 쪽 너비에 맞춰 넣고, 그 밖의 형식은 건너뛴다.
import { PDFDocument, PDFNumber, PDFOperator, rgb, pushGraphicsState, popGraphicsState, setTextRenderingMode, TextRenderingMode, setLineWidth, setStrokingRgbColor } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { textOf } from './core.js';

const A4 = { w: 595.28, h: 841.89 };
const MARGIN = 54;
const MAX_PAGES = 500; // 너무 긴 문서는 여기서 멈춘다(메모리 보호). 잘렸으면 결과 truncated 가 true.

// 제어 문자와 보이지 않는 글자(제로폭, 줄 구분 U+2028/2029, BOM)를 지운다. 소스에 그대로 쓰면 줄이 끊기므로 글자 코드로 만든다. 탭은 공백으로.
const CTRL = new RegExp('[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f' + String.fromCharCode(0x200b) + '-' + String.fromCharCode(0x200f, 0x2028, 0x2029, 0xfeff) + ']', 'g');
export function cleanForPdf(s) {
  return String(s).replace(CTRL, '').replace(/\t/g, '    ');
}

const isCjk = (ch) => { const c = ch.codePointAt(0); return (c >= 0x1100 && c <= 0x11ff) || (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xffef) || (c >= 0x3000 && c <= 0x303f); };

// 문자열을 줄바꿈 가능한 조각으로: 한글·한자는 글자마다, 그 밖에는 단어 + 뒤 공백
export function splitTokens(text) {
  const out = [];
  let buf = '';
  const push = () => { if (buf) { out.push(buf); buf = ''; } };
  for (const ch of text) {
    if (isCjk(ch)) { push(); out.push(ch); } else if (ch === ' ') { buf += ch; push(); } else buf += ch;
  }
  push();
  return out;
}

const HEADING = { h1: 22, h2: 18, h3: 15, h4: 13, h5: 12, h6: 11 };
const BLOCK = new Set(['line', 'p', 'div', 'section', 'article', 'main', 'header', 'footer', 'nav', 'aside', 'figure', 'center', 'dl', 'dd', 'dt', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'pre', 'blockquote', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body', 'html']);

// nodes(트리) -> { bytes, pages, truncated }
export async function treeToPdf(nodes, { fontBytes, title = '', baseSize = 11 } = {}) {
  if (!fontBytes) throw new Error('font required');
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  // 서브셋을 쓰지 않는다: pdf-lib 서브셋은 나눔고딕에서 일부 글자 모양을 빠뜨린다(pdf/save.js 주석 참고)
  const font = await doc.embedFont(fontBytes, { subset: false });
  if (title) doc.setTitle(cleanForPdf(title).slice(0, 200));
  doc.setProducer('AllDoc');
  doc.setCreator('AllDoc');

  const W = A4.w;
  const H = A4.h;
  const L = MARGIN;
  const R = W - MARGIN;
  let page = null;
  let y = 0;
  let pages = 0;
  let truncated = false;
  const newPage = () => {
    if (pages >= MAX_PAGES) { truncated = true; return false; }
    page = doc.addPage([W, H]);
    pages++;
    y = H - MARGIN;
    return true;
  };
  const widthOf = (txt, size) => { try { return font.widthOfTextAtSize(txt, size); } catch { return size * txt.length; } };
  const draw = (txt, x, yy, size, color = rgb(0.1, 0.1, 0.12), bold = false) => {
    if (!txt) return;
    try {
      if (bold) {
        // 굵은 글꼴이 없어서 글자 테두리를 얇게 그려 굵게 보이게 한다(글자를 두 번 쓰면 복사·검색이 겹쳐 나온다)
        page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.FillAndOutline), setLineWidth(size * 0.035), setStrokingRgbColor(0.1, 0.1, 0.12));
        page.drawText(txt, { x, y: yy, size, font, color });
        page.pushOperators(popGraphicsState());
      } else page.drawText(txt, { x, y: yy, size, font, color });
    } catch { /* 글꼴에 없는 글자 등: 그 조각만 건너뛴다 */ }
  };

  // 인라인 노드를 조각 목록으로 편다: { text, bold, link, mono } | { br } | { img }
  function flatten(list, st = {}, out = []) {
    for (const n of list) {
      if (typeof n === 'string') { out.push({ text: cleanForPdf(n).replace(/[\r\n\f\v]+/g, ' '), ...st }); continue; }
      switch (n.tag) {
        case 'br': out.push({ br: true }); break;
        case 'img': if (n.attrs.src) out.push({ img: n.attrs.src, alt: n.attrs.alt || '' }); else if (n.attrs.alt) out.push({ text: '[' + cleanForPdf(n.attrs.alt) + ']', ...st }); break;
        case 'strong': case 'b': flatten(n.children, { ...st, bold: true }, out); break;
        case 'a': flatten(n.children, { ...st, link: !!n.attrs.href }, out); break;
        case 'code': case 'kbd': case 'samp': flatten(n.children, { ...st, mono: true }, out); break;
        case 'ul': case 'ol': case 'table': case 'pre': case 'blockquote': case 'p': case 'div': case 'li': case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
          out.push({ text: ' ', ...st }); flatten(n.children, st, out); out.push({ text: ' ', ...st }); break;
        default: flatten(n.children, st, out);
      }
    }
    return out;
  }

  // 조각을 폭 maxW 안에서 줄로 나눈다. 반환: [{ items:[{t,bold,link}], w }] (그림은 따로 { img })
  function wrap(pieces, size, maxW, { pre = false } = {}) {
    const lines = [];
    let cur = { items: [], w: 0 };
    const endLine = () => { lines.push(cur); cur = { items: [], w: 0 }; };
    for (const p of pieces) {
      if (p.br) { endLine(); continue; }
      if (p.img) { if (cur.items.length) endLine(); lines.push({ img: p.img, alt: p.alt, items: [], w: 0 }); continue; }
      const toks = pre ? splitPre(p.text) : splitTokens(p.text);
      for (const tk of toks) {
        if (tk === '\n') { endLine(); continue; }
        const w = widthOf(tk, size);
        if (!pre && cur.items.length === 0 && /^ +$/.test(tk)) continue; // 줄 맨 앞 공백은 건너뜀
        if (cur.w + w > maxW && cur.items.length) {
          endLine();
          if (/^ +$/.test(tk)) continue;
        }
        // 한 조각이 줄보다 길면 글자 단위로 자른다
        if (w > maxW) {
          let part = '';
          for (const ch of tk) {
            if (widthOf(part + ch, size) > maxW && part) {
              cur.items.push({ t: part, bold: p.bold, link: p.link });
              cur.w += widthOf(part, size);
              endLine();
              part = '';
            }
            part += ch;
          }
          if (part) { cur.items.push({ t: part, bold: p.bold, link: p.link }); cur.w += widthOf(part, size); }
          continue;
        }
        cur.items.push({ t: tk, bold: p.bold, link: p.link });
        cur.w += w;
      }
    }
    if (cur.items.length) lines.push(cur);
    return lines;
  }
  function splitPre(text) {
    const out = [];
    const parts = text.split('\n');
    parts.forEach((ln, i) => { for (const tk of splitTokens(ln)) out.push(tk); if (i < parts.length - 1) out.push('\n'); });
    return out;
  }

  async function drawImage(src, x, maxW) {
    const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/i.exec(src);
    if (!m) return false;
    try {
      const bin = Buffer_from(m[2]);
      const img = /png/i.test(m[1]) ? await doc.embedPng(bin) : await doc.embedJpg(bin);
      let w = img.width;
      let h = img.height;
      const k = Math.min(1, maxW / w, (H - MARGIN * 2) / h);
      w *= k; h *= k;
      if (y - h < MARGIN && !(y === H - MARGIN)) { if (!newPage()) return true; }
      page.drawImage(img, { x, y: y - h, width: w, height: h });
      y -= h + 6;
      return true;
    } catch { return false; }
  }
  function Buffer_from(b64) {
    const s = b64.replace(/\s+/g, '');
    if (typeof atob === 'function') { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
    return Uint8Array.from(globalThis.Buffer.from(s, 'base64'));
  }

  // 한 단락(인라인 조각들)을 x 부터 maxW 폭으로 그린다. opts: { size, lh, bar(왼쪽 인용 줄), bg(코드 배경), marker, color }
  async function paragraph(pieces, x, maxW, { size = baseSize, bold = false, pre = false, bar = false, bg = false, marker = null, gap = 6 } = {}) {
    const lines = wrap(bold ? pieces.map((p) => ({ ...p, bold: true })) : pieces, size, maxW, { pre });
    const lh = size * (pre ? 1.35 : 1.55);
    let first = true;
    for (const ln of lines) {
      if (ln.img) { if (!(await drawImage(ln.img, x, maxW)) && ln.alt) { /* 그림을 못 넣으면 대체 글 */ if (y - lh < MARGIN && !newPage()) return; draw('[' + ln.alt + ']', x, y - size, size); y -= lh; } continue; }
      if (y - lh < MARGIN || !page) { if (!newPage()) return; }
      if (bg) page.drawRectangle({ x: x - 4, y: y - lh + 2, width: maxW + 8, height: lh, color: rgb(0.95, 0.96, 0.97) });
      if (bar) page.drawRectangle({ x: x - 10, y: y - lh + 1, width: 2.5, height: lh, color: rgb(0.62, 0.68, 0.76) });
      if (first && marker) draw(marker, x - widthOf(marker, size) - 5, y - size, size);
      first = false;
      let cx = x;
      for (const it of ln.items) {
        const col = it.link ? rgb(0.1, 0.25, 0.7) : rgb(0.1, 0.1, 0.12);
        draw(it.t, cx, y - size, size, col, it.bold);
        const w = widthOf(it.t, size);
        if (it.link && it.t.trim()) page.drawLine({ start: { x: cx, y: y - size - 1.5 }, end: { x: cx + w, y: y - size - 1.5 }, thickness: 0.5, color: col });
        cx += w;
      }
      y -= lh;
    }
    if (lines.length) y -= gap;
  }

  async function table(node, x, maxW) {
    const rows = [];
    const walk = (n) => { for (const c of n.children) { if (typeof c === 'string') continue; if (c.tag === 'tr') rows.push(c.children.filter((k) => typeof k !== 'string' && (k.tag === 'td' || k.tag === 'th'))); else if (['thead', 'tbody', 'tfoot'].includes(c.tag)) walk(c); } };
    walk(node);
    if (!rows.length) return;
    const cols = Math.max(1, ...rows.map((r) => r.length));
    const size = cols > 6 ? baseSize - 3 : baseSize - 1.5;
    const cw = maxW / cols;
    const pad = 4;
    const lh = size * 1.45;
    for (const r of rows) {
      const cellLines = r.map((c) => {
        const pieces = flatten(c.children, c.tag === 'th' ? { bold: true } : {});
        return wrap(pieces.filter((p) => !p.img), size, cw - pad * 2);
      });
      const nl = Math.max(1, ...cellLines.map((c) => c.length));
      const rh = nl * lh + pad * 2;
      if (y - rh < MARGIN) { if (!newPage()) return; }
      for (let i = 0; i < cols; i++) {
        const cx = x + i * cw;
        page.drawRectangle({ x: cx, y: y - rh, width: cw, height: rh, borderColor: rgb(0.65, 0.68, 0.72), borderWidth: 0.6 });
        const lines = cellLines[i] || [];
        lines.forEach((ln, li) => {
          let tx = cx + pad;
          for (const it of ln.items) { draw(it.t, tx, y - pad - size - li * lh, size, rgb(0.1, 0.1, 0.12), it.bold); tx += widthOf(it.t, size); }
        });
      }
      y -= rh;
    }
    y -= 8;
  }

  async function blocks(list, x, maxW, ctx = {}) {
    let run = [];
    const flush = async () => {
      if (!run.length) return;
      const pieces = flatten(run, ctx.bold ? { bold: true } : {});
      run = [];
      if (pieces.some((p) => (p.text && p.text.trim()) || p.img || p.br)) await paragraph(pieces, x, maxW, { bar: ctx.bar });
    };
    for (const n of list) {
      if (truncated) return;
      if (typeof n === 'string' || !BLOCK.has(n.tag)) { run.push(n); continue; }
      await flush();
      if (HEADING[n.tag]) {
        const size = HEADING[n.tag];
        if (!page || y - size * 3 < MARGIN) { if (!newPage()) return; }
        y -= size * 0.4;
        await paragraph(flatten(n.children), x, maxW, { size, bold: true, bar: ctx.bar, gap: 4 });
      } else if (n.tag === 'p' || n.tag === 'dd' || n.tag === 'dt') {
        await paragraph(flatten(n.children), x, maxW, { bar: ctx.bar });
      } else if (n.tag === 'line') { await paragraph(flatten(n.children), x, maxW, { gap: 0 }); }
      else if (n.tag === 'ul' || n.tag === 'ol') {
        let k = Number(n.attrs.start) || 1;
        for (const li of n.children) {
          if (typeof li === 'string' || li.tag !== 'li') continue;
          const marker = n.tag === 'ol' ? k++ + '.' : '•';
          const inl = li.children.filter((c) => typeof c === 'string' || !['ul', 'ol'].includes(c.tag));
          const nested = li.children.filter((c) => typeof c !== 'string' && ['ul', 'ol'].includes(c.tag));
          if (!page || y - baseSize * 2 < MARGIN) { if (!newPage()) return; }
          await paragraph(flatten(inl), x + 18, maxW - 18, { marker, gap: 2 });
          for (const nl of nested) await blocks([nl], x + 18, maxW - 18, ctx);
        }
        y -= 4;
      } else if (n.tag === 'li') { await blocks([{ tag: 'ul', attrs: {}, children: [n] }], x, maxW, ctx); }
      else if (n.tag === 'blockquote') { await blocks(n.children, x + 16, maxW - 16, { ...ctx, bar: true }); }
      else if (n.tag === 'pre') {
        if (!page) { if (!newPage()) return; }
        await paragraph([{ text: cleanForPdf(textOf(n).replace(/\r\n?/g, '\n').replace(/\n$/, '')) }], x, maxW, { size: baseSize - 1.5, pre: true, bg: true });
      } else if (n.tag === 'hr') {
        if (!page || y - 12 < MARGIN) { if (!newPage()) return; }
        page.drawLine({ start: { x, y: y - 4 }, end: { x: x + maxW, y: y - 4 }, thickness: 0.8, color: rgb(0.7, 0.72, 0.76) });
        y -= 14;
      } else if (n.tag === 'table') { if (!page && !newPage()) return; await table(n, x, maxW); }
      else if (['thead', 'tbody', 'tfoot', 'tr'].includes(n.tag)) { await table({ children: [n] }, x, maxW); }
      else await blocks(n.children, x, maxW, ctx); // div, section, body 등: 안쪽을 그대로
    }
    await flush();
  }

  newPage();
  await blocks(nodes, L, R - L);
  if (!pages) newPage();
  const bytes = await doc.save();
  return { bytes, pages: doc.getPageCount(), truncated };
}

// 글만 있는 문서(txt): 줄마다 하나(빈 줄은 간격). 'line' 은 단락 간격 없는 한 줄 블록이다.
export function textToTree(text) {
  const nodes = [];
  const t = String(text).replace(/\r\n?/g, '\n');
  for (const ln of t.split('\n')) nodes.push({ tag: 'line', attrs: {}, children: [ln === '' ? ' ' : ln] });
  return nodes;
}

// 그림(PNG) 쪽들 -> PDF. pages: [{ png: Uint8Array, w, h }] (w, h 는 그림 크기). 쪽 방향은 그림 모양에 맞추고 여백 안에 맞춘다.
export async function imagesToPdf(pages, { title = '' } = {}) {
  const doc = await PDFDocument.create();
  if (title) doc.setTitle(cleanForPdf(title).slice(0, 200));
  doc.setProducer('AllDoc');
  for (const p of pages) {
    const img = await doc.embedPng(p.png);
    const landscape = p.w > p.h;
    const pw = landscape ? A4.h : A4.w;
    const ph = landscape ? A4.w : A4.h;
    const m = 28;
    const k = Math.min((pw - m * 2) / p.w, (ph - m * 2) / p.h);
    const w = p.w * k;
    const h = p.h * k;
    const page = doc.addPage([pw, ph]);
    page.drawImage(img, { x: (pw - w) / 2, y: ph - m - h, width: w, height: h });
  }
  return { bytes: await doc.save(), pages: doc.getPageCount() };
}
// 쪽 전체를 채우는 그림들 -> PDF. pages: [{ svg, w, h }](px, 96dpi). 한 쪽씩 그려 메모리를 아낀다
// 53단계: 쪽에 texts [{ t, x, y, w, h }](px) 가 있으면 그림 위에 보이지 않는 글자를 얹어 선택하고 검색할 수 있게 한다
export async function fullPagesToPdf(pages, draw, { title = '', fontBytes = null } = {}) {
  const doc = await PDFDocument.create();
  if (title) doc.setTitle(cleanForPdf(title).slice(0, 200));
  doc.setProducer('AllDoc');
  let font = null;
  for (const p of pages) {
    if (!font && fontBytes && p.texts && p.texts.length) { doc.registerFontkit(fontkit); font = await doc.embedFont(fontBytes, { subset: true }); } // 보이지 않는 글자라 글자 모양이 빠져도 된다
    const size = [p.w * 0.75, p.h * 0.75];
    const pic = await draw(p);
    const img = pic[0] === 0xff ? await doc.embedJpg(pic) : await doc.embedPng(pic);
    const page = doc.addPage(size);
    page.drawImage(img, { x: 0, y: 0, width: size[0], height: size[1] });
    if (font) for (const { t, x, y, w, h } of p.texts || []) {
      const text = cleanForPdf(t).replace(/[\r\n]+/g, ' ');
      if (!text.trim() || !(h > 0) || !(w > 0)) continue;
      const pt = h * 0.75 * 0.83; // 줄 높이 1.2 배 기준의 글자 크기
      const natural = font.widthOfTextAtSize(text, pt);
      const hs = natural > 0 ? Math.max(5, Math.min(1000, (75 * w) / natural)) : 100;
      page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible), PDFOperator.of('Tz', [PDFNumber.of(Math.round(hs * 100) / 100)]));
      page.drawText(text, { x: x * 0.75, y: size[1] - (y + h * 0.8) * 0.75, size: pt, font });
      page.pushOperators(popGraphicsState());
    }
    await img.embed();
  }
  return { bytes: await doc.save(), pages: pages.length };
}
