// 50단계: 도형 안의 글 고치기, 52단계: 도형 넣기와 색(DOM 은 창에서만). 문단마다 첫 글자의 서식을 이어받는다
import { t } from '../../common/i18n.js';
import { escapeText } from '../../mindmap/xmlmini.js';

export const textOfLook = (look) => look.paras.map((p) => p.runs.map((r) => r.t).join('')).join('\n');
// 새 글을 넣은 XML. 글을 담을 수 없는 선이면 null
export function setShapeText(xml, text) {
  if (!xml.startsWith('<xdr:sp')) return null;
  const clean = String(text).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').slice(0, 20000);
  let x = /<xdr:txBody>/.test(xml) ? xml : xml.replace(/<\/xdr:sp>$/, () => '<xdr:txBody><a:bodyPr/><a:lstStyle/><a:p/></xdr:txBody></xdr:sp>');
  const old = [...x.matchAll(/<a:p(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/a:p>)/g)].map((m) => {
    const b = m[1] || '';
    const r = /<a:(rPr|endParaRPr)\b([^>]*?)(\/>|>([\s\S]*?)<\/a:\1>)/.exec(b);
    return { p: (/<a:pPr\b[^>]*\/>|<a:pPr\b[\s\S]*?<\/a:pPr>/.exec(b) || [''])[0], attrs: r ? r[2].replace(/\/$/, '') : '', in: (r && r[4]) || '' };
  });
  const firstRun = old.find((o) => o.attrs || o.in) || { attrs: '', in: '' };
  const paras = clean.split('\n').map((line, i) => {
    const o = old[Math.min(i, old.length - 1)] || { p: '', attrs: '', in: '' };
    const s = o.attrs || o.in ? o : firstRun;
    const pr = (tag) => (s.in ? '<a:' + tag + s.attrs + '>' + s.in + '</a:' + tag + '>' : '<a:' + tag + s.attrs + '/>');
    return '<a:p>' + o.p + (line ? '<a:r>' + pr('rPr') + '<a:t>' + escapeText(line) + '</a:t></a:r>' : pr('endParaRPr')) + '</a:p>';
  }).join('');
  const a = x.search(/<a:p[\s/>]/);
  const b = x.indexOf('</xdr:txBody>');
  if (a < 0 || b < a) return null;
  x = x.slice(0, a) + paras + x.slice(b);
  // 다른 칸의 글을 보여 주던 도형은 이제 적은 글을 보여 준다
  return x.replace(/\stextlink="[^"]*"/, ' textlink=""');
}
// 53단계: 글자 크기(pt)와 색을 도형의 글 전체에 준다. 주지 않은 것은 그대로
export function styleShapeText(xml, { size, color }) {
  if (size === undefined && !color) return xml;
  return xml.replace(/<xdr:txBody>[\s\S]*<\/xdr:txBody>/, (body) => body
    .replace(/<a:(r|fld)(\s[^>]*)?>(?!\s*<a:rPr\b)/g, (m) => m + '<a:rPr/>')
    .replace(/<a:p>(<a:pPr\b[^>]*\/>|<a:pPr\b[\s\S]*?<\/a:pPr>)?<\/a:p>|<a:p\/>/g, (_, p) => '<a:p>' + (p || '') + '<a:endParaRPr/></a:p>')
    .replace(/<a:(rPr|endParaRPr)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:\1>)/g, (_, tag, attrs, kids = '') => {
      const at = size === undefined ? attrs : attrs.replace(/\ssz="[^"]*"/, '') + ' sz="' + Math.round(size * 100) + '"';
      let k = kids;
      if (color) {
        const ln = (/^\s*(?:<a:ln\b[^>]*\/>|<a:ln\b[\s\S]*?<\/a:ln>)/.exec(k) || [''])[0];
        k = ln + '<a:solidFill><a:srgbClr val="' + color.slice(1).toUpperCase() + '"/></a:solidFill>' + k.slice(ln.length).replace(/^\s*<a:(noFill|solidFill|gradFill|blipFill|pattFill|grpFill)\b(?:[^>]*\/>|[\s\S]*?<\/a:\1>)/, '');
      }
      return '<a:' + tag + at + (k ? '>' + k + '</a:' + tag + '>' : '/>');
    }));
}
// 모양 바꾸기. 선은 화살표만 붙이고 뗀다
export function setShapeKind(xml, kind) {
  if (!kind) return xml;
  if (xml.startsWith('<xdr:cxnSp')) {
    const bare = xml.replace(/<a:(?:head|tail)End\b[^>]*\/>/g, '');
    if (kind === 'line') return bare;
    return bare.replace(/<a:ln\b([^>]*?)\/>/, '<a:ln$1></a:ln>').replace(/<\/a:ln>/, '<a:tailEnd type="triangle"/></a:ln>');
  }
  return xml.replace(/<a:(prst|cust)Geom\b(?:[^>]*\/>|[\s\S]*?<\/a:\1Geom>)/, '<a:prstGeom prst="' + kind + '"><a:avLst/></a:prstGeom>');
}
export function firstText(look) {
  const r = look.paras.flatMap((p) => p.runs).find((x) => x.size);
  return { size: r ? r.size : 11, color: r ? r.color : '#000000' };
}
// 창 하나로 넣기와 고치기를 한다. cur: 고칠 때 { text(선이면 null), fill, line, width }.
// 돌려주는 값: { kind, text, fill, line, width }. size, color(글자)와 고칠 때 손대지 않은 것은 undefined. 취소하면 null
const HEX = /^#[0-9a-f]{6}$/i;
const LINES = ['line', 'arrow'];
export function askShape(cur) {
  const kinds = { rect: t('네모'), roundRect: t('둥근 네모'), ellipse: t('동그라미'), triangle: t('세모'), diamond: t('마름모'), rightArrow: t('오른쪽 화살표'), leftArrow: t('왼쪽 화살표'), upArrow: t('위쪽 화살표'), downArrow: t('아래쪽 화살표'), star5: t('별'), textBox: t('글상자'), line: t('선'), arrow: t('화살표 선') };
  const head = cur ? t('도형 고치기') : t('도형 넣기');
  return new Promise((resolve) => {
    document.getElementById('shape-dialog')?.remove();
    const mk = (tag, p = {}, text) => { const e = Object.assign(document.createElement(tag), p); if (text != null) e.textContent = text; return e; };
    const ov = mk('div', { id: 'shape-dialog', className: 'overlay' });
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-label', head);
    const sheet = mk('section', { className: 'sheet update-sheet' });
    const field = (label, input) => { const l = mk('label', { className: 'tm' }, label); input.className = 'dlg-input'; l.append(input); return l; };
    const kind = mk('select', { id: 'shape-kind' });
    for (const [k, name] of Object.entries(kinds)) kind.append(mk('option', { value: k }, name));
    const area = mk('textarea', { id: 'shape-text', rows: 4, value: (cur && cur.text) || '', maxLength: 20000 });
    const textRow = field(t('도형의 글'), area);
    const color = (id, label, value, dflt) => {
      const row = mk('div', { className: 'shape-color' });
      const input = mk('input', { type: 'color', id, value: HEX.test(value || '') ? value.toLowerCase() : dflt });
      input.setAttribute('aria-label', label);
      const none = mk('input', { type: 'checkbox', id: id + '-none', checked: !value });
      const l = mk('label', { className: 'tm' });
      l.append(none, ' ' + t('색 없음'));
      let touched = false;
      input.addEventListener('input', () => { touched = true; none.checked = false; });
      none.addEventListener('change', () => { touched = true; });
      row.append(mk('span', { className: 'tm' }, label), input, l);
      return { row, set(v) { if (!touched) { none.checked = !v; if (v) input.value = v; } }, get: (own) => ((cur || own) && !touched ? undefined : none.checked ? '' : input.value) };
    };
    const fill = color('shape-fill', t('채우기 색'), cur ? cur.fill : '#2f80ed', '#2f80ed');
    const line = color('shape-line', t('선 색'), cur ? cur.line : '#1b4f9c', '#1b4f9c');
    const size = mk('input', { type: 'number', id: 'shape-size', min: '1', max: '400', step: '1', value: String(cur ? cur.size : 11) });
    const wasSize = size.value;
    const ink = color('shape-ink', t('글자 색'), cur ? cur.color : '#ffffff', '#000000');
    ink.row.lastChild.remove(); // 글자에는 "색 없음"이 없다
    const width = mk('input', { type: 'number', id: 'shape-width', min: '0.25', max: '20', step: '0.25', value: String(cur ? Math.round(cur.width * 100) / 100 || 1 : 1) });
    const was = width.value;
    const row = mk('div', { className: 'update-actions' });
    const ok = mk('button', { type: 'button', id: 'shape-ok', className: 'primary' }, cur ? t('고치기') : t('넣기'));
    const cancel = mk('button', { type: 'button', id: 'shape-cancel' }, t('취소'));
    const done = (v) => { ov.remove(); resolve(v); };
    const sizeRow = field(t('글자 크기') + ' (pt)', size);
    const onKind = () => { const ln = cur ? cur.text == null : LINES.includes(kind.value); textRow.hidden = fill.row.hidden = sizeRow.hidden = ink.row.hidden = ln; if (!cur) { const box = kind.value === 'textBox'; fill.set(box ? '#ffffff' : '#2f80ed'); line.set(box ? '#7f7f7f' : '#1b4f9c'); ink.set(box ? '#000000' : '#ffffff'); } };
    kind.addEventListener('change', onKind);
    ok.addEventListener('click', () => {
      const w = Math.min(20, Math.max(0.25, Number(width.value) || 1));
      const s = Math.min(400, Math.max(1, Number(size.value) || 11));
      done({ kind: cur && kind.value === wasKind ? undefined : kind.value, size: sizeRow.hidden || size.value === wasSize ? undefined : s, color: ink.row.hidden ? undefined : ink.get(true), text: textRow.hidden ? null : area.value, fill: fill.row.hidden ? undefined : fill.get(), line: line.get(), width: cur && width.value === was ? undefined : w });
    });
    cancel.addEventListener('click', () => done(null));
    ov.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') done(null); });
    row.append(ok, cancel);
    sheet.append(mk('h2', {}, head));
    if (cur) {
      const ln = cur.text == null;
      for (const o of [...kind.options]) if (o.value === 'textBox' || LINES.includes(o.value) !== ln) o.remove();
      if (![...kind.options].some((o) => o.value === cur.geom)) kind.prepend(mk('option', { value: '' }, t('지금 모양 그대로')));
      kind.value = [...kind.options].some((o) => o.value === cur.geom) ? cur.geom : '';
    }
    const wasKind = cur ? kind.value : null;
    sheet.append(field(t('모양'), kind), textRow, sizeRow, ink.row, fill.row, line.row, field(t('선 굵기') + ' (pt)', width));
    if (cur && cur.text != null) sheet.append(mk('p', { className: 'tm' }, t('한 문단 안에서 글자마다 달랐던 서식은 그 문단의 첫 글자 서식으로 맞춰집니다.')));
    sheet.append(row);
    ov.append(sheet);
    document.body.append(ov);
    onKind();
    (cur ? (cur.text == null ? line.row.querySelector('input') : area) : kind).focus();
  });
}
