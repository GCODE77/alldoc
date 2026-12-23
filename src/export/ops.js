// 23단계 내보내기 실행부(브라우저). 무거운 코드(pdf-lib, mammoth)는 이 파일을 처음 쓸 때만 내려받는다(group.js 가 동적으로 부른다).
// 모든 결과는 env.deliver(이름, 바이트, mime, 보관함 형식)로 내려받기 + 보관함 사본이 된다.
import { t, getLang } from '../common/i18n.js';
import fontUrl from '../assets/fonts/NanumGothic-Regular.ttf?url';
import { renderMarkdown } from '../md/mdsafe.js';
import { makeEditedName } from '../common/fileio.js';
import { exportName, finalizeSvg, buildHtmlDocument, htmlToTree, bodyNodes, htmlToMd, safeHtmlToMd, stripHtml, csvBytes } from './core.js';
import { treeToPdf, textToTree, imagesToPdf, fullPagesToPdf } from './pdfdoc.js';
import { pageToPng, svgToPng } from './raster.js';
import { treeToDom, rowsToTable, printContent, printScreen, printAvailable } from './print.js';

const enc = (s) => new TextEncoder().encode(s);
const baseOf = (tab) => exportName(tab.name, 'x').replace(/\.x$/, '');

let fontCache = null;
async function loadFont() {
  if (!fontCache) {
    const r = await fetch(fontUrl);
    if (!r.ok) throw new Error(t('폰트를 불러오지 못했습니다'));
    fontCache = new Uint8Array(await r.arrayBuffer());
  }
  return fontCache;
}

// 글자 문서(txt, md, html, docx)의 내용: { text } 또는 { html(허용 목록 통과) , md?, raw? }
async function textSource(tab) {
  const v = tab.viewer;
  if (tab.type === 'docx') {
    const { docxToSafeHtml } = await import('./docx.js');
    const { bytes } = await v.getSave();
    return { html: await docxToSafeHtml(bytes) };
  }
  if (typeof v.getText !== 'function') throw new Error(t('이 문서의 글을 읽지 못했습니다.'));
  const text = v.getText();
  if (tab.type === 'md') {
    const r = renderMarkdown(text);
    if (r.tooLarge) throw new Error(t('문서가 너무 커서(2MB 초과) 내보내지 못했습니다.'));
    return { html: r.html, md: text };
  }
  if (tab.type === 'html') return { html: stripHtml(text), raw: text };
  return { text };
}
const toTree = (src) => (src.text !== undefined ? textToTree(src.text) : bodyNodes(htmlToTree(src.html)));

function svgOf(tab) {
  const s = tab.viewer && typeof tab.viewer.exportSvg === 'function' ? tab.viewer.exportSvg() : null;
  if (!s) throw new Error(t('내보낼 그림이 아직 없습니다. 그림이 화면에 나온 뒤에 다시 눌러 주세요.'));
  try {
    return finalizeSvg(s);
  } catch {
    throw new Error(t('그림을 안전하게 내보낼 수 없어 중단했습니다.'));
  }
}

function sheetRows(tab) {
  if (!tab.viewer || typeof tab.viewer.getSheetRows !== 'function') throw new Error(t('시트 내용을 읽지 못했습니다.'));
  return tab.viewer.getSheetRows();
}
function rowsToTree(rows) {
  const cell = (v) => ({ tag: 'td', attrs: {}, children: [String(v ?? '')] });
  return [{ tag: 'table', attrs: {}, children: rows.map((r) => ({ tag: 'tr', attrs: {}, children: r.map(cell) })) }];
}

async function makePdf(tab, env) {
  const v = tab.viewer;
  if (typeof v.exportSvg === 'function') {
    const { png, w, h } = await svgToPng(svgOf(tab), { scale: 2.5 });
    return imagesToPdf([{ png, w, h }], { title: tab.name });
  }
  // 51단계: 엑셀은 화면 모양 그대로 쪽 그림으로. 너무 길거나 이 기기에서 그리지 못하면 아래의 글자 표로
  if (tab.type === 'xlsx' && typeof v.getPrintSheet === 'function') {
    try {
      const pages = v.getPrintSheet({ pages: 300 });
      if (pages && pages.length > 60) env.toast(t('{n}쪽이라 시간이 걸립니다. 잠시 기다려 주세요.', { n: pages.length }));
      if (pages) return await fullPagesToPdf(pages, (p) => pageToPng(p, pages.length > 60 ? { k: 1.5, jpeg: true } : {}), { title: tab.name, fontBytes: await loadFont().catch(() => null) });
    } catch (e) { console.warn('sheet pdf', e); }
  }
  const fontBytes = await loadFont();
  if (tab.type === 'xlsx' || tab.type === 'csv' || tab.type === 'tsv') return treeToPdf(rowsToTree(sheetRows(tab).rows), { fontBytes, title: tab.name, baseSize: 10 });
  return treeToPdf(toTree(await textSource(tab)), { fontBytes, title: tab.name });
}

async function doPrint(tab, env) {
  const v = tab.viewer;
  const title = baseOf(tab);
  const canPrint = printAvailable() && !env.isNative;
  if (!canPrint) {
    // Capacitor(안드로이드 앱)처럼 인쇄창을 열 수 없는 곳: 쪽을 직접 만들 수 있는 형식은 PDF 로 내려받는다
    if (tab.type === 'pdf') {
      const { bytes } = await v.getSave();
      await env.deliver(exportName(tab.name, 'pdf'), bytes, 'application/pdf', 'pdf');
      env.toast(t('이 기기에서는 인쇄창을 열 수 없어 PDF 로 저장했습니다. PDF 앱에서 인쇄해 주세요.'));
      return;
    }
    if (tab.type === 'pptx' || tab.type === 'hwp' || tab.type === 'hwpx' || tab.type === 'epub') throw new Error(t('이 기기에서는 이 형식을 인쇄할 수 없습니다.'));
    const r = await makePdf(tab, env);
    await env.deliver(exportName(tab.name, 'pdf'), r.bytes, 'application/pdf', 'pdf');
    env.toast(t('이 기기에서는 인쇄창을 열 수 없어 PDF 로 저장했습니다. PDF 앱에서 인쇄해 주세요.'));
    return;
  }
  if (tab.type === 'pptx' || tab.type === 'hwp' || tab.type === 'hwpx' || tab.type === 'epub') {
    await printScreen(title);
    return;
  }
  if (tab.type === 'pdf') {
    if (typeof v.printPages !== 'function') throw new Error(t('이 PDF 를 인쇄할 수 없습니다.'));
    const pages = await v.printPages();
    const urls = [];
    const box = document.createElement('div');
    for (const p of pages) {
      const u = URL.createObjectURL(p.blob);
      urls.push(u);
      const img = document.createElement('img');
      img.className = 'pr-page';
      img.src = u;
      img.alt = '';
      box.appendChild(img);
    }
    await printContent(box, { title, urls, cls: 'print-pages' });
    return;
  }
  if (typeof v.exportSvg === 'function') {
    const svg = svgOf(tab);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const img = document.createElement('img');
    img.className = 'pr-svg';
    img.src = url;
    img.alt = tab.name;
    await printContent(img, { title, urls: [url], cls: 'print-svg' });
    return;
  }
  if (tab.type === 'xlsx' || tab.type === 'csv' || tab.type === 'tsv') {
    const node = typeof v.getPrintSheet === 'function' ? v.getPrintSheet() : null; // 50단계: 모양 그대로. 너무 크면 글자 표로
    await printContent(node || rowsToTable(sheetRows(tab).rows), node ? { title, cls: 'print-sheet' } : { title });
    return;
  }
  const src = await textSource(tab);
  if (src.text !== undefined) {
    const pre = document.createElement('pre');
    pre.className = 'pr-pre';
    pre.textContent = src.text;
    await printContent(pre, { title });
  } else {
    await printContent(treeToDom(toTree(src)), { title });
  }
}

export async function doExport(kind, tab, env) {
  if (!tab || !tab.viewer) throw new Error(t('열린 문서가 없습니다.'));
  switch (kind) {
    case 'print': return doPrint(tab, env);
    case 'pdf': {
      const r = await makePdf(tab, env);
      await env.deliver(exportName(tab.name, 'pdf'), r.bytes, 'application/pdf', 'pdf');
      if (r.truncated) env.toast(t('문서가 길어 처음 {n}쪽까지만 PDF 로 만들었습니다.', { n: r.pages }), true);
      return;
    }
    case 'png': {
      const { png } = await svgToPng(svgOf(tab), { scale: 2 });
      await env.deliver(exportName(tab.name, 'png'), png, 'image/png', 'png');
      return;
    }
    case 'svg': {
      await env.deliver(exportName(tab.name, 'svg'), enc(svgOf(tab)), 'image/svg+xml', 'svg');
      return;
    }
    case 'html': {
      const src = await textSource(tab);
      if (src.html === undefined) throw new Error(t('이 문서는 HTML 로 내보낼 수 없습니다.'));
      const doc = buildHtmlDocument({ title: baseOf(tab), bodyHtml: src.html, lang: getLang() });
      await env.deliver(exportName(tab.name, 'html'), enc(doc), 'text/html;charset=utf-8', 'html');
      return;
    }
    case 'md': {
      const src = await textSource(tab);
      let md;
      if (tab.type === 'html') md = htmlToMd(src.raw);
      else if (tab.type === 'docx') md = safeHtmlToMd(src.html);
      else throw new Error(t('이 문서는 마크다운으로 내보낼 수 없습니다.'));
      await env.deliver(exportName(tab.name, 'md'), enc(md), 'text/markdown;charset=utf-8', 'md');
      return;
    }
    case 'hwp':
    case 'hwpx': {
      if (typeof tab.viewer.exportAs !== 'function') throw new Error(t('이 문서는 저장할 수 없습니다'));
      const r = await tab.viewer.exportAs(kind);
      if (!r) return; // 잃는 내용 안내에서 취소
      await env.deliver(makeEditedName(exportName(tab.name, kind)), r.bytes, r.mime, kind);
      return;
    }
    case 'csv': {
      const sh = sheetRows(tab);
      await env.deliver(exportName(tab.name, 'csv', sh.name), csvBytes(sh.rows), 'text/csv;charset=utf-8', 'txt');
      return;
    }
    default: throw new Error('unknown export ' + kind);
  }
}
