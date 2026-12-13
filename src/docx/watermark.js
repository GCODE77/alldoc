// 35A 글자 워터마크: 머리글 파트 안의 VML 글자 도형(워드가 쓰는 PowerPlusWaterMarkObject 형식)을 찾고, 넣고, 뺀다.
// 머리글 XML 글자열을 직접 다룬다(DOM 없음, 노드 시험).
const V_NS = 'urn:schemas-microsoft-com:vml';
const O_NS = 'urn:schemas-microsoft-com:office:office';
const MARK = 'PowerPlusWaterMarkObject';
const PIC_MARK = 'WordPictureWatermark';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
const escA = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// { text, start, end, run } 또는 null
export function findWatermark(xml) {
  if (typeof xml !== 'string') return null;
  const ia = xml.indexOf(MARK);
  const ib = xml.indexOf(PIC_MARK);
  const i = ia < 0 ? ib : ib < 0 ? ia : Math.min(ia, ib);
  if (i < 0) return null;
  let start = -1;
  const re = /<w:r[\s>]/g;
  let m;
  while ((m = re.exec(xml)) && m.index < i) start = m.index;
  const close = xml.indexOf('</w:r>', i);
  if (start < 0 || close < 0) return null;
  const end = close + 6;
  const run = xml.slice(start, end);
  const sm = /<v:textpath\b[^>]*?\bstring="([^"]*)"/.exec(run);
  const im = /<v:imagedata\b[^>]*?\br:id="([^"]*)"/.exec(run);
  if (im && !sm) return { text: '', image: unesc(im[1]), washout: /\bgain="/.test(run), start, end, run };
  return { text: sm ? unesc(sm[1]) : '', start, end, run };
}

export function removeWatermark(xml) {
  const w = findWatermark(xml);
  return w ? xml.slice(0, w.start) + xml.slice(w.end) : xml;
}

const SHAPETYPE = '<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas><v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/><v:textpath on="t" fitshape="t"/><v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype>';

export function watermarkRun(text, { font = '맑은 고딕', color = 'silver' } = {}) {
  const n = [...String(text)].length;
  const w = Math.min(480, Math.max(200, n * 110));
  const hgt = Math.round(w / Math.max(2, n) * 0.9);
  return '<w:r><w:rPr><w:noProof/></w:rPr><w:pict>' + SHAPETYPE +
    '<v:shape id="' + MARK + '1" o:spid="_x0000_s2049" type="#_x0000_t136" style="position:absolute;margin-left:0;margin-top:0;width:' + w + 'pt;height:' + Math.min(160, Math.max(60, hgt)) + 'pt;rotation:315;z-index:-251657216;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" o:allowincell="f" fillcolor="' + escA(color) + '" stroked="f">' +
    '<v:fill opacity=".5"/><v:textpath style="font-family:&quot;' + escA(font) + '&quot;;font-size:1pt" string="' + escA(text) + '"/></v:shape></w:pict></w:r>';
}

// 머리글 XML 의 첫 문단에 워터마크 w:r 을 넣는다(있던 것은 먼저 뺀다). runXml 을 주면 그것을 그대로 넣는다.
export function addWatermark(xml, text, runXml) {
  let x = removeWatermark(xml);
  const run = runXml || watermarkRun(text);
  // 루트에 v, o 이름공간
  const rm = /<(w:hdr|w:ftr)\b[^>]*>/.exec(x);
  if (rm) {
    let tag = rm[0];
    if (!/\sxmlns:v=/.test(tag)) tag = tag.replace(/>$/, ' xmlns:v="' + V_NS + '">').replace(/\/>$/, '/>');
    if (!/\sxmlns:o=/.test(tag)) tag = tag.replace(/>$/, ' xmlns:o="' + O_NS + '">');
    if (/\br:id=/.test(run) && !/\sxmlns:r=/.test(tag)) tag = tag.replace(/>$/, ' xmlns:r="' + R_NS + '">');
    x = x.slice(0, rm.index) + tag + x.slice(rm.index + rm[0].length);
  }
  const pm = /<w:p(\s[^>]*)?(\/?)>/.exec(x);
  if (!pm) return x.replace(/<\/w:(hdr|ftr)>\s*$/, (c) => '<w:p>' + run + '</w:p>' + c);
  if (pm[2] === '/') return x.slice(0, pm.index) + '<w:p' + (pm[1] || '') + '>' + run + '</w:p>' + x.slice(pm.index + pm[0].length);
  let at = pm.index + pm[0].length;
  if (x.startsWith('<w:pPr', at)) {
    if (/^<w:pPr[^>]*\/>/.test(x.slice(at))) at += /^<w:pPr[^>]*\/>/.exec(x.slice(at))[0].length;
    else at = x.indexOf('</w:pPr>', at) + 8;
  }
  return x.slice(0, at) + run + x.slice(at);
}

// 36A 그림 워터마크(워드의 WordPictureWatermark 형식, VML 그림). rid: 머리글 파트 관계 번호. wPt/hPt: 크기(pt).
// washout: 흐리게(워드 "희미하게"와 같은 gain/blacklevel 값)
const SHAPETYPE75 = '<v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f"><v:stroke joinstyle="miter"/><v:formulas><v:f eqn="if lineDrawn pixelLineWidth 0"/><v:f eqn="sum @0 1 0"/><v:f eqn="sum 0 0 @1"/><v:f eqn="prod @2 1 2"/><v:f eqn="prod @3 21600 pixelWidth"/><v:f eqn="prod @3 21600 pixelHeight"/><v:f eqn="sum @0 0 1"/><v:f eqn="prod @6 1 2"/><v:f eqn="prod @7 21600 pixelWidth"/><v:f eqn="sum @8 21600 0"/><v:f eqn="prod @7 21600 pixelHeight"/><v:f eqn="sum @10 21600 0"/></v:formulas><v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/><o:lock v:ext="edit" aspectratio="t"/></v:shapetype>';

export function pictureWatermarkRun(rid, wPt, hPt, washout = true) {
  const w = Math.max(10, Math.min(1000, Math.round(Number(wPt) || 300)));
  const hh = Math.max(10, Math.min(1000, Math.round(Number(hPt) || 200)));
  return '<w:r><w:rPr><w:noProof/></w:rPr><w:pict>' + SHAPETYPE75 +
    '<v:shape id="' + PIC_MARK + '1" o:spid="_x0000_s2050" type="#_x0000_t75" style="position:absolute;margin-left:0;margin-top:0;width:' + w + 'pt;height:' + hh + 'pt;z-index:-251656192;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" o:allowincell="f">' +
    '<v:imagedata r:id="' + escA(rid) + '" o:title=""' + (washout ? ' gain="19661f" blacklevel="22938f"' : '') + '/></v:shape></w:pict></w:r>';
}

// 그림 원래 크기(px) -> 쪽 안에 들어갈 워터마크 크기(pt). 가장 긴 변이 maxPt 를 넘지 않게
export function fitPicture(wPx, hPx, maxPt = 400) {
  const w = Math.max(1, Number(wPx) || 1) * 0.75;
  const hh = Math.max(1, Number(hPx) || 1) * 0.75;
  const k = Math.min(1, maxPt / Math.max(w, hh));
  return { w: Math.max(10, Math.round(w * k)), h: Math.max(10, Math.round(hh * k)) };
}
