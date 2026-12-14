// 37A 워드 화면 기능(브라우저 전용): 커서가 있는 구역 알려 주기(쪽 설정·머리글/바닥글이 쓴다),
// 워터마크용 모든 구역 목록, 선 방향 뒤집기. 저장 형식은 pkg36.js, shapes.js 가 맡는다.
import { parseXml, serializeXml } from '../mindmap/xmlmini.js';
import { shapeCss } from './shapes.js';
import { t } from '../common/i18n.js';

const ser = (el) => serializeXml({ prolog: '', root: el, epilog: '' });

export function installStage37(ed, C, ctx) {
  const { pkg } = ed;
  const keep = (xml) => pkg.ctx.keep(xml);

  // 구역 하나 -> { el, commit? }. 마지막 구역은 본문 끝 sectPr(pkg.sect) 그 자체, 앞 구역은 구역 끝 문단 data-sx 의 사본
  const target = (s) => {
    if (!s.end) return { el: pkg.sect || null, commit: null, end: null };
    const el = parseXml(s.xml).root;
    return { el, end: s.end, commit: (e) => { const x = ser(e); if (x !== s.xml) { s.end.setAttribute('data-sx', keep(x)); s.xml = x; } } };
  };
  ed.sectTarget = () => {
    if (!ed.sections) return null;
    const list = ed.sections();
    const cur = ed.curSection();
    const index = Math.max(0, list.findIndex((x) => x.end === cur.end));
    const out = target(list[index]);
    out.index = index;
    out.count = list.length;
    // 38A: 앞 구역들(가까운 것부터). 자기 머리글이 없을 때 이어 쓰는 글을 찾는다
    out.prev = list.slice(0, index).map((x) => (x.end ? parseXml(x.xml).root : pkg.sect)).filter(Boolean).reverse();
    out.others = list.filter((_, i) => i !== index).map((x) => (x.end ? parseXml(x.xml).root : pkg.sect)).filter(Boolean);
    return out;
  };
  // 워터마크는 모든 구역 머리글에(pkg36 applyAll 이 쓴다)
  pkg.sectList = () => {
    if (!ed.sections) return [{ el: pkg.sect }];
    const list = ed.sections().map(target);
    let touched = false;
    for (const s of list) {
      if (!s.commit) continue;
      const c = s.commit;
      s.commit = (e) => { if (!touched) { ed.checkpoint(); touched = true; } c(e); ed.changed(); };
    }
    return list;
  };

  // 선 방향 뒤집기(왼쪽 위->오른쪽 아래 <-> 왼쪽 아래->오른쪽 위). 저장은 a:xfrm flipH
  const sel = () => (C.hasShape() ? ed.selShape : null);
  C.canFlipLine = () => { const sp = sel(); return !!sp && sp.getAttribute('data-shp') === 'line'; };
  C.flipLine = () => {
    const sp = sel();
    if (!sp || sp.getAttribute('data-shp') !== 'line') { ctx.toast(t('선을 먼저 눌러 고르세요.'), true); return; }
    ed.checkpoint();
    const f = sp.getAttribute('data-flip') || '';
    const reversed = f === 'h' || f === 'v';
    if (reversed) sp.removeAttribute('data-flip'); else sp.setAttribute('data-flip', 'h');
    const a = {};
    for (const x of sp.attributes) if (/^data-/.test(x.name)) a[x.name] = x.value;
    sp.setAttribute('style', shapeCss(a));
    ed.changed();
    ctx.sync();
  };

  return () => {
    pkg.sectList = null;
    ed.sectTarget = null;
  };
}
