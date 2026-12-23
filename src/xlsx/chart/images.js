// 47단계: xlsx 의 그림(시트 위에 떠 있는 것) 읽기와 다시 쓰기(DOM 없음). 화면은 Univer 의 그림 개체를 그대로 쓴다.
// 그림 하나: { sheet, from, to 또는 size(px), mime, src(data URL), angle, flipX, flipY, crop {l,t,r,b 비율}, anchorType, keep }
// box {x,y,w,h 비율} 이 있으면 묶음 속 그림이라 자리의 그 부분에 놓는다(48단계). 묶음은 풀린다. link: 그림에 걸린 웹, 메일, 문서 안 링크
// keep 은 테두리, 모양, 색 바꾸기처럼 화면에는 안 나와도 저장 때 돌려놓을 XML 조각이다. 다른 부품을 가리키는 것은 뺀다.
import JSZip from 'jszip';
import { EMU, readRels, resolvePart, sheetPaths } from './chartxml.js';
import { placeAt, placeOf } from './place.js';

export const MAX_IMAGE_BYTES = 40_000_000;
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif', 'image/bmp': 'bmp' };
export const ANCHOR = { twoCell: '1', oneCell: '0', absolute: '2' };
// 확장자가 아니라 내용으로 형식을 정한다. 브라우저가 못 그리는 형식(emf, wmf, tiff)은 null
export function sniff(b) {
  const h = (...x) => x.every((v, i) => b[i] === v);
  return h(0x89, 0x50, 0x4e, 0x47) ? 'image/png' : h(0xff, 0xd8, 0xff) ? 'image/jpeg' : h(0x47, 0x49, 0x46, 0x38) ? 'image/gif' : h(0x42, 0x4d) ? 'image/bmp' : null;
}
export const attr = (s, k) => (new RegExp('\\s' + k + '="([^"]*)"').exec(s || '') || [])[1];
export const inner = (s, tag) => (new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>').exec(s) || [])[1] || '';
const clean = (s) => { const x = s.replace(/<a:extLst>[\s\S]*?<\/a:extLst>/g, ''); return /\br:\w+=|<(?!\/?a:)/.test(x) ? '' : x; };
export const quarter = (a) => { const x = ((a % 180) + 180) % 180; return x >= 45 && x < 135; }; // Excel 은 이만큼 돌린 그림의 자리를 가로세로 바꿔 적는다

// 그림에 걸린 링크 가운데 남길 것. 다른 파일이나 프로그램을 부르는 주소는 버린다
export const okLink = (r) => !!r && (r.ext ? /^(https?:\/\/|mailto:)/i.test(r.target) : /^#/.test(r.target));
// 묶음을 풀어 [{ xml, box, shape }] 로. shape 는 그림이 아닌 도형과 선(49단계). 돌리거나 뒤집은 묶음 속 그림은 box 가 null
export function flatten(x) {
  const out = [];
  const stack = [];
  const num = (s, k) => Number(attr(s, k)) || 0;
  for (const m of x.matchAll(/<xdr:grpSp>|<\/xdr:grpSp>|<xdr:grpSpPr\b[^>]*\/>|<xdr:grpSpPr\b[\s\S]*?<\/xdr:grpSpPr>|<xdr:pic\b[\s\S]*?<\/xdr:pic>|<xdr:sp\b[\s\S]*?<\/xdr:sp>|<xdr:cxnSp\b[\s\S]*?<\/xdr:cxnSp>/g)) {
    const s = m[0];
    const top = stack[stack.length - 1];
    if (s === '<xdr:grpSp>') { stack.push(null); continue; }
    if (s === '</xdr:grpSp>') { stack.pop(); continue; }
    const xf = (/<a:xfrm\b[^>]*>/.exec(s) || [])[0] || '';
    const xb = inner(s, 'a:xfrm'); // 크기는 여기서만 찾는다. 바깥에는 이름이 같은 확장 표시 <a:ext uri> 가 있다
    const tag = (t) => (new RegExp('<a:' + t + '\\b[^>]*>').exec(xb) || [])[0] || '';
    if (s.startsWith('<xdr:grpSpPr')) {
      const up = stack.length > 1 ? stack[stack.length - 2] : undefined;
      const [w, h] = [num(tag('chExt'), 'cx'), num(tag('chExt'), 'cy')];
      if (up === null || !w || !h || num(xf, 'rot') || /flip[HV]="(1|true)"/.test(xf)) continue;
      // 맨 바깥 묶음은 자리 전체(0~1)를 쓴다
      const b = up ? up({ x: num(tag('off'), 'x'), y: num(tag('off'), 'y'), w: num(tag('ext'), 'cx'), h: num(tag('ext'), 'cy') }) : { x: 0, y: 0, w: 1, h: 1 };
      const [ox, oy] = [num(tag('chOff'), 'x'), num(tag('chOff'), 'y')];
      stack[stack.length - 1] = (r) => ({ x: b.x + ((r.x - ox) * b.w) / w, y: b.y + ((r.y - oy) * b.h) / h, w: (r.w * b.w) / w, h: (r.h * b.h) / h });
      continue;
    }
    const shape = !s.startsWith('<xdr:pic');
    if (!stack.length) { out.push({ xml: s, shape }); continue; }
    const box = top && tag('ext') ? top({ x: num(tag('off'), 'x'), y: num(tag('off'), 'y'), w: num(tag('ext'), 'cx'), h: num(tag('ext'), 'cy') }) : null;
    out.push({ xml: s, shape, box: box && (shape ? box.w >= 0 && box.h >= 0 : box.w > 0 && box.h > 0) ? box : null });
  }
  return out;
}

// 돌려주는 값: { images, lost }. lost 는 읽지 못해 저장하면 사라질 그림 수
export async function readImages(bytes, sidOf) {
  const zip = await JSZip.loadAsync(bytes);
  const images = [];
  const media = Object.keys(zip.files).filter((n) => /^xl\/media\/[^/]+$/.test(n));
  if (!media.length) return { images, lost: 0, lostLinks: 0 };
  const seen = new Map();
  const used = new Set();
  let total = 0;
  const missed = [];
  let lostLinks = 0;
  const load = async (p) => {
    if (!seen.has(p)) {
      const f = zip.file(p);
      const b = f && total + ((f._data && f._data.uncompressedSize) || 0) <= MAX_IMAGE_BYTES ? await f.async('uint8array') : null;
      const mime = b && sniff(b);
      if (mime) total += b.length;
      seen.set(p, mime ? { mime, src: 'data:' + mime + ';base64,' + (await f.async('base64')) } : null);
    }
    return seen.get(p);
  };
  for (const [sheet, path] of await sheetPaths(zip)) {
    if (!path || !sidOf(sheet)) continue;
    for (const d of (await readRels(zip, path)).filter((r) => r.type === 'drawing' && !r.ext)) {
      const dp = resolvePart(path, d.target);
      const f = zip.file(dp);
      if (!f) continue;
      const rels = await readRels(zip, dp);
      const partOf = (id) => { const r = rels.find((x) => x.id === id && x.type === 'image' && !x.ext); return r ? resolvePart(dp, r.target) : null; };
      for (const m of (await f.async('string')).matchAll(/<xdr:(twoCell|oneCell|absolute)Anchor\b([^>]*)>([\s\S]*?)<\/xdr:\1Anchor>/g)) {
        const [, kind, head, x] = m;
        for (const { xml, box, shape } of flatten(x)) {
          if (shape) continue;
          const part = partOf(attr((/<a:blip\b[^>]*>/.exec(xml) || [])[0], 'r:embed'));
          // 대체 표시(AlternateContent) 속 그림, 연결만 된 그림은 다루지 않는다
          const img = part && box !== null && !/<mc:AlternateContent/.test(x) ? await load(part) : null;
          if (!img) { if (part) missed.push(part); continue; }
          const pos = (tag) => { const b = inner(x, 'xdr:' + tag); const g = (k) => Number(inner(b, 'xdr:' + k)) || 0; return { column: g('col'), columnOffset: g('colOff') / EMU, row: g('row'), rowOffset: g('rowOff') / EMU }; };
          const ext = /<xdr:ext\b[^>]*>/.exec(x.slice(0, x.search(/<xdr:(pic|grpSp)\b/)));
          const at = /<xdr:pos\b[^>]*>/.exec(x);
          const px = (s, k) => (Number(attr(s && s[0], k)) || 0) / EMU;
          const sp = inner(xml, 'xdr:spPr');
          const xf = (/<a:xfrm\b[^>]*>/.exec(sp) || [])[0];
          const cut = (/<a:srcRect\b[^>]*>/.exec(xml) || [])[0];
          const pc = (k) => (Number(attr(cut, k)) || 0) / 100000;
          const crop = { l: pc('l'), t: pc('t'), r: pc('r'), b: pc('b') };
          const c = (/<xdr:cNvPr\b[^>]*>/.exec(xml) || [])[0];
          const flag = (k) => /^(1|true)$/.test(attr(xf, k) || '');
          const hl = (/<a:hlinkClick\b[^>]*>/.exec(inner(xml, 'xdr:nvPicPr')) || [])[0];
          const lr = hl && rels.find((q) => q.id === attr(hl, 'r:id') && q.type === 'hyperlink');
          if (hl && !okLink(lr)) lostLinks++;
          images.push({
            sheet, ...img, ...(box ? { box } : {}),
            ...(kind === 'twoCell' ? { from: pos('from'), to: pos('to') } : { from: kind === 'oneCell' ? pos('from') : null, at: kind === 'absolute' ? [px(at, 'x'), px(at, 'y')] : null, size: [px(ext, 'cx'), px(ext, 'cy')] }),
            angle: (Number(attr(xf, 'rot')) || 0) / 60000, flipX: flag('flipH'), flipY: flag('flipV'),
            crop: crop.l + crop.r < 1 && crop.t + crop.b < 1 && (crop.l || crop.t || crop.r || crop.b) ? crop : null,
            anchorType: ANCHOR[kind === 'twoCell' ? attr(head, 'editAs') || 'twoCell' : kind],
            hidden: /^(1|true)$/.test(attr(c, 'hidden') || ''),
            keep: { ...(okLink(lr) ? { link: { target: lr.target, ext: lr.ext, tip: attr(hl, 'tooltip') || '' } } : {}), name: attr(c, 'name') || '', descr: attr(c, 'descr') || '', blip: clean(inner(xml, 'a:blip')), sp: clean(sp.replace(/<a:xfrm\b[\s\S]*?<\/a:xfrm>|<a:xfrm\b[^>]*\/>/, '')) },
          });
          used.add(part);
        }
      }
    }
  }
  return { images, lostLinks, lost: media.filter((p) => !used.has(p)).length + missed.filter((p) => used.has(p)).length };
}

// 가운데를 지키며 가로세로를 바꾼 자리
export function swap(sh, from, to) {
  const { left, top, width, height } = placeOf(sh, from, to, 1).transform;
  return placeAt(sh, Math.max(0, left + (width - height) / 2), Math.max(0, top + (height - width) / 2), height, width, 1);
}
// 읽은 그림 -> Univer 그림 개체의 나머지 칸(번호는 부르는 쪽이 붙인다)
export function toDrawing(sh, im) {
  let p;
  if (im.size) {
    const o = im.from ? placeOf(sh, im.from, im.from).transform : { left: im.at[0], top: im.at[1] };
    p = placeAt(sh, o.left, o.top, Math.max(1, im.size[0]), Math.max(1, im.size[1]), 1);
  } else p = placeOf(sh, im.from, im.to, 1);
  if (im.box) { const b = p.transform; p = placeAt(sh, b.left + im.box.x * b.width, b.top + im.box.y * b.height, im.box.w * b.width, im.box.h * b.height, 1); }
  else if (quarter(im.angle)) p = swap(sh, p.sheetTransform.from, p.sheetTransform.to);
  const turn = { angle: im.angle, flipX: im.flipX, flipY: im.flipY, skewX: 0, skewY: 0 };
  const sheetTransform = { ...p.sheetTransform, ...turn };
  const transform = { ...p.transform, ...turn };
  const d = { drawingType: 0, imageSourceType: 'BASE64', source: im.src, anchorType: im.anchorType, sheetTransform, axisAlignSheetTransform: sheetTransform, transform, data: { keep: im.keep } };
  if (im.crop) {
    // Univer 는 잘린 만큼을 화면 크기의 px 로 적는다
    const w = transform.width / (1 - im.crop.l - im.crop.r); const h = transform.height / (1 - im.crop.t - im.crop.b);
    d.srcRect = { left: im.crop.l * w, right: im.crop.r * w, top: im.crop.t * h, bottom: im.crop.b * h };
  }
  return d;
}
// Univer 그림 개체 -> 저장할 그림. 담을 수 없는 형식이면 null
export function fromDrawing(sh, d) {
  const m = /^data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(d.source || '');
  const type = m && (m[1] === 'image/jpg' ? 'image/jpeg' : m[1]);
  if (!m || !EXT[type] || !d.sheetTransform) return null;
  const t = d.transform || {};
  const angle = t.angle || 0;
  let { from, to } = d.sheetTransform;
  if (quarter(angle)) ({ from, to } = swap(sh, from, to).sheetTransform);
  let crop = null;
  if (d.srcRect && t.width && t.height) {
    const { left = 0, right = 0, top = 0, bottom = 0 } = d.srcRect;
    const w = t.width + left + right; const h = t.height + top + bottom;
    if (w > 0 && h > 0) crop = { l: left / w, r: right / w, t: top / h, b: bottom / h };
  }
  return { from, to, ext: EXT[type], base64: m[2], angle, flipX: !!t.flipX, flipY: !!t.flipY, crop, editAs: Object.keys(ANCHOR).find((k) => ANCHOR[k] === (d.anchorType || '0')), keep: (d.data && d.data.keep) || {} };
}
export function picXml(im, id, rid, linkId = '') {
  const { name = '', descr = '', blip = '', sp = '', link } = im.keep; // XML 에서 읽은 그대로라 이미 이스케이프되어 있다
  const n = (v) => Math.round(v * 100000);
  const c = im.crop && ['l', 't', 'r', 'b'].filter((k) => n(im.crop[k])).map((k) => ' ' + k + '="' + n(im.crop[k]) + '"').join('');
  const rot = Math.round((((im.angle % 360) + 360) % 360) * 60000);
  const xf = '<a:xfrm' + (rot ? ' rot="' + rot + '"' : '') + (im.flipX ? ' flipH="1"' : '') + (im.flipY ? ' flipV="1"' : '') + '><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm>';
  return '<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="' + id + '" name="' + (name || 'Picture ' + id) + '"' + (descr ? ' descr="' + descr + '"' : '') + (im.hidden ? ' hidden="1"' : '') + (link && linkId ? '><a:hlinkClick xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="' + linkId + '"' + (link.tip ? ' tooltip="' + link.tip + '"' : '') + '/></xdr:cNvPr>' : '/>') + '<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="' + rid + '">' + blip + '</a:blip>' + (c ? '<a:srcRect' + c + '/>' : '') + '<a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr>' + xf + (sp || '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>') + '</xdr:spPr></xdr:pic>';
}
