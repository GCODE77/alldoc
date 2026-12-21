// 38A 워드 화면 기능(브라우저 전용): 그룹 크기 대화상자(안 도형 같은 비율), 모든 도형 좌우·상하 뒤집기.
// 저장 형식은 shapes.js(a:xfrm flipH/flipV) 가 맡는다.
import { shapeCss, scaleKids } from './shapes.js';
import { dialog } from './commands.js';
import { t } from '../common/i18n.js';

const attrsOf = (sp) => { const a = {}; for (const x of sp.attributes) if (/^data-/.test(x.name)) a[x.name] = x.value; return a; };
const setAttrs = (sp, a) => { for (const [k, v] of Object.entries(a)) { if (v === null) sp.removeAttribute(k); else sp.setAttribute(k, v); } sp.setAttribute('style', shapeCss(attrsOf(sp))); };

// 뒤집기 값 바꾸기: 'h' 또는 'v' 를 켜고 끈다. 결과 '', 'h', 'v', 'hv'
export function toggleFlip(cur, dir) {
  const f = String(cur || '');
  const h = f.includes('h') !== (dir === 'h');
  const v = f.includes('v') !== (dir === 'v');
  return (h ? 'h' : '') + (v ? 'v' : '');
}

export function installStage38(ed, C, ctx) {
  const sel = () => (C.hasShape() ? ed.selShape : null);
  const isGroup = (sp) => !!sp && sp.getAttribute('data-shp') === 'group';

  // 그룹 크기(숫자): 안 도형도 같은 비율로
  const size0 = C.shapeSize;
  C.shapeSize = async () => {
    const sp = sel();
    if (!isGroup(sp)) return size0();
    const w0 = Number(sp.getAttribute('data-w')) || 0;
    const h0 = Number(sp.getAttribute('data-h')) || 0;
    const v = await dialog(t('그룹 크기'), [
      { id: 'w', label: t('너비(px)'), type: 'number', value: String(w0), min: 8, max: 2000, step: 1 },
      { id: 'h', label: t('높이(px)'), type: 'number', value: String(h0), min: 8, max: 2000, step: 1 },
    ], { note: t('그룹 안 도형도 같은 비율로 늘거나 줄어듭니다.') });
    if (!v || !sp.isConnected) return;
    const w = Math.round(Number(v.w));
    const hh = Math.round(Number(v.h));
    if (!(w >= 8 && w <= 2000 && hh >= 8 && hh <= 2000) || !(w0 > 0 && h0 > 0)) { ctx.toast(t('크기 값이 올바르지 않습니다.'), true); return; }
    ed.checkpoint();
    const kids = [...sp.children].filter((c) => c.hasAttribute('data-shp'));
    const scaled = scaleKids(kids.map(attrsOf), w / w0, hh / h0);
    setAttrs(sp, { 'data-w': String(w), 'data-h': String(hh) });
    kids.forEach((c, i) => setAttrs(c, { 'data-x': scaled[i]['data-x'], 'data-y': scaled[i]['data-y'], 'data-w': scaled[i]['data-w'], 'data-h': scaled[i]['data-h'] }));
    ed.changed();
    ctx.sync();
  };

  // 좌우·상하 뒤집기(모든 도형과 39A 부터 그룹). 글은 뒤집지 않는다(워드와 같음)
  C.canFlip = () => !!sel();
  C.flipShape = (dir) => {
    const sp = sel();
    if (!sp) { ctx.toast(t('뒤집을 도형을 먼저 눌러 고르세요.'), true); return; }
    ed.checkpoint();
    const f = toggleFlip(sp.getAttribute('data-flip'), dir);
    setAttrs(sp, { 'data-flip': f || null });
    // 39A: 그룹이면 안 도형을 거울 위치에 다시 그린다(안 도형의 저장 값은 그대로, 그룹 xfrm 에 flipH/flipV)
    if (isGroup(sp)) for (const c of sp.children) if (c.hasAttribute('data-shp')) setAttrs(c, { 'data-gf': f || null });
    ed.changed();
    ctx.sync();
  };
  return () => {};
}
