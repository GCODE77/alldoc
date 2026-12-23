// 47단계: xlsx 의 그림(시트 위에 떠 있는 것) 읽기와 다시 쓰기(DOM 없음). 화면은 Univer 의 그림 개체를 그대로 쓴다.
// 그림 하나: { sheet, from, to 또는 size(px), mime, src(data URL), angle, flipX, flipY, crop {l,t,r,b 비율}, anchorType, keep }
// keep 은 테두리, 모양, 색 바꾸기처럼 화면에는 안 나와도 저장 때 돌려놓을 XML 조각이다. 다른 부품을 가리키는 것은 뺀다.
import JSZip from 'jszip';
import { EMU, readRels, resolvePart, sheetPaths } from './chartxml.js';
import { placeAt, placeOf } from './place.js';

export const MAX_IMAGE_BYTES = 40_000_000;
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif', 'image/bmp': 'bmp' };
const ANCHOR = { twoCell: '1', oneCell: '0', absolute: '2' };
// 확장자가 아니라 내용으로 형식을 정한다. 브라우저가 못 그리는 형식(emf, wmf, tiff)은 null
export function sniff(b) {
  const h = (...x) => x.every((v, i) => b[i] === v);
  return h(0x89, 0x50, 0x4e, 0x47) ? 'image/png' : h(0xff, 0xd8, 0xff) ? 'image/jpeg' : h(0x47, 0x49, 0x46, 0x38) ? 'image/gif' : h(0x42, 0x4d) ? 'image/bmp' : null;
}
const attr = (s, k) => (new RegExp('\\s' + k + '="([^"]*)"').exec(s || '') || [])[1];
const inner = (s, tag) => (new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>').exec(s) || [])[1] || '';
const clean = (s) => { const x = s.replace(/<a:extLst>[\s\S]*?<\/a:extLst>/g, ''); return /\br:\w+=|<(?!\/?a:)/.test(x) ? '' : x; };
const quarter = (a) => { const x = ((a % 180) + 180) % 180; return x >= 45 && x < 135; }; // Excel 은 이만큼 돌린 그림의 자리를 가로세로 바꿔 적는다

// 돌려주는 값: { images, lost }. lost 는 읽지 못해 저장하면 사라질 그림 수
export async function readImages(bytes, sidOf) {
  const zip = await JSZip.loadAsync(bytes);
  const images = [];
  const media = Object.keys(zip.files).filter((n) => /^xl\/media\/[^/]+$/.test(n));
  if (!media.length) return { images, lost: 0 };
  const seen = new Map();
  const used = new Set();
  let total = 0;
  let missed = 0;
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
        const pics = x.match(/<xdr:pic\b[\s\S]*?<\/xdr:pic>/g);
        if (!pics) continue;
        const part = partOf(attr((/<a:blip\b[^>]*>/.exec(pics[0]) || [])[0], 'r:embed'));
        // 묶음 속 그림, 대체 표시(AlternateContent) 속 그림, 연결만 된 그림은 다루지 않는다
        const img = pics.length === 1 && part && !/<xdr:grpSp>|<mc:AlternateContent/.test(x) ? await load(part) : null;
        if (!img) { missed += pics.filter((q) => { const p = partOf(attr((/<a:blip\b[^>]*>/.exec(q) || [])[0], 'r:embed')); return p && seen.get(p); }).length; continue; }
        const pos = (tag) => { const b = inner(x, 'xdr:' + tag); const g = (k) => Number(inner(b, 'xdr:' + k)) || 0; return { column: g('col'), columnOffset: g('colOff') / EMU, row: g('row'), rowOffset: g('rowOff') / EMU }; };
        const ext = /<xdr:ext\b[^>]*>/.exec(x.slice(0, x.indexOf('<xdr:pic')));
        const at = /<xdr:pos\b[^>]*>/.exec(x);
        const px = (s, k) => (Number(attr(s && s[0], k)) || 0) / EMU;
        const sp = inner(pics[0], 'xdr:spPr');
        const xf = (/<a:xfrm\b[^>]*>/.exec(sp) || [])[0];
        const cut = (/<a:srcRect\b[^>]*>/.exec(pics[0]) || [])[0];
        const pc = (k) => (Number(attr(cut, k)) || 0) / 100000;
        const crop = { l: pc('l'), t: pc('t'), r: pc('r'), b: pc('b') };
        const c = (/<xdr:cNvPr\b[^>]*>/.exec(pics[0]) || [])[0];
        const flag = (k) => /^(1|true)$/.test(attr(xf, k) || '');
        images.push({
          sheet, ...img,
          ...(kind === 'twoCell' ? { from: pos('from'), to: pos('to') } : { from: kind === 'oneCell' ? pos('from') : null, at: kind === 'absolute' ? [px(at, 'x'), px(at, 'y')] : null, size: [px(ext, 'cx'), px(ext, 'cy')] }),
          angle: (Number(attr(xf, 'rot')) || 0) / 60000, flipX: flag('flipH'), flipY: flag('flipV'),
          crop: crop.l + crop.r < 1 && crop.t + crop.b < 1 && (crop.l || crop.t || crop.r || crop.b) ? crop : null,
          anchorType: ANCHOR[kind === 'twoCell' ? attr(head, 'editAs') || 'twoCell' : kind],
          keep: { name: attr(c, 'name') || '', descr: attr(c, 'descr') || '', blip: clean(inner(pics[0], 'a:blip')), sp: clean(sp.replace(/<a:xfrm\b[\s\S]*?<\/a:xfrm>|<a:xfrm\b[^>]*\/>/, '')) },
        });
        used.add(part);
      }
    }
  }
  return { images, lost: media.filter((p) => !used.has(p)).length + missed };
}

// 가운데를 지키며 가로세로를 바꾼 자리
function swap(sh, from, to) {
  const { left, top, width, height } = placeOf(sh, from, to).transform;
  return placeAt(sh, Math.max(0, left + (width - height) / 2), Math.max(0, top + (height - width) / 2), height, width);
}
// 읽은 그림 -> Univer 그림 개체의 나머지 칸(번호는 부르는 쪽이 붙인다)
export function toDrawing(sh, im) {
  let p;
  if (im.size) {
    const o = im.from ? placeOf(sh, im.from, im.from).transform : { left: im.at[0], top: im.at[1] };
    p = placeAt(sh, o.left, o.top, Math.max(1, im.size[0]), Math.max(1, im.size[1]));
  } else p = placeOf(sh, im.from, im.to);
  if (quarter(im.angle)) p = swap(sh, p.sheetTransform.from, p.sheetTransform.to);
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
export function picXml(im, id, rid) {
  const { name = '', descr = '', blip = '', sp = '' } = im.keep; // XML 에서 읽은 그대로라 이미 이스케이프되어 있다
  const n = (v) => Math.round(v * 100000);
  const c = im.crop && ['l', 't', 'r', 'b'].filter((k) => n(im.crop[k])).map((k) => ' ' + k + '="' + n(im.crop[k]) + '"').join('');
  const rot = Math.round((((im.angle % 360) + 360) % 360) * 60000);
  const xf = '<a:xfrm' + (rot ? ' rot="' + rot + '"' : '') + (im.flipX ? ' flipH="1"' : '') + (im.flipY ? ' flipV="1"' : '') + '><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm>';
  return '<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="' + id + '" name="' + (name || 'Picture ' + id) + '"' + (descr ? ' descr="' + descr + '"' : '') + '/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="' + rid + '">' + blip + '</a:blip>' + (c ? '<a:srcRect' + c + '/>' : '') + '<a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr>' + xf + (sp || '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>') + '</xdr:spPr></xdr:pic>';
}
