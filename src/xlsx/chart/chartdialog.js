// 45단계: 차트 넣기 창. 확인하면 { type, title, block }, 취소하면 null
// 46단계: cur { type, title, own } 를 주면 고치기 창. 범위를 비워 두면 block 은 null(지금 범위 그대로)
import { t } from '../../common/i18n.js';
import { parseBlock } from './chartxml.js';

export const typeName = (k) => ({ col: t('세로 막대'), bar: t('가로 막대'), line: t('꺾은선'), pie: t('원') })[k] || k;
export function askChart(initial, cur) {
  const head = cur ? t('차트 고치기') : t('차트 넣기');
  return new Promise((resolve) => {
    document.getElementById('chart-dialog')?.remove();
    const mk = (tag, p = {}, text) => { const e = Object.assign(document.createElement(tag), p); if (text != null) e.textContent = text; return e; };
    const ov = mk('div', { id: 'chart-dialog', className: 'overlay' });
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-label', head);
    const sheet = mk('section', { className: 'sheet update-sheet' });
    const field = (label, input) => { const l = mk('label', { className: 'tm' }, label); input.className = 'dlg-input'; l.appendChild(input); return l; };
    const type = mk('select', { id: 'chart-type' });
    for (const k of ['col', 'bar', 'line', 'pie']) type.appendChild(mk('option', { value: k }, typeName(k)));
    if (cur && [...type.options].some((o) => o.value === cur.type)) type.value = cur.type;
    const range = mk('input', { type: 'text', id: 'chart-range', value: initial, autocomplete: 'off', spellcheck: false });
    const title = mk('input', { type: 'text', id: 'chart-title', autocomplete: 'off', maxLength: 200, value: cur ? cur.title : '' });
    const err = mk('p', { className: 'ai-error' });
    err.setAttribute('role', 'alert');
    const row = mk('div', { className: 'update-actions' });
    const ok = mk('button', { type: 'button', id: 'chart-ok', className: 'primary' }, cur ? t('고치기') : t('넣기'));
    const cancel = mk('button', { type: 'button', id: 'chart-cancel' }, t('취소'));
    const done = (v) => { ov.remove(); resolve(v); };
    const submit = () => { const block = parseBlock(range.value); if (!block && !(cur && !range.value.trim())) { err.textContent = t('범위를 A1:C5 처럼 적어 주세요.'); return; } done({ type: type.value, title: title.value.trim(), block }); };
    ok.addEventListener('click', submit);
    cancel.addEventListener('click', () => done(null));
    ov.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') done(null); else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); submit(); } });
    row.append(ok, cancel);
    sheet.append(mk('h2', {}, head), field(t('종류'), type), field(t('범위'), range), mk('p', { className: 'tm' }, t('첫 줄은 계열 이름, 첫 열은 항목 이름으로 씁니다.')), field(t('제목(없어도 됩니다)'), title));
    if (cur && !initial) sheet.append(mk('p', { className: 'tm' }, t('이 차트의 범위는 한 덩어리가 아닙니다. 비워 두면 지금 범위를 그대로 씁니다.')));
    if (cur && cur.own) sheet.append(mk('p', { className: 'tm' }, t('파일에 있던 차트입니다. 고치면 색과 글꼴 같은 꾸밈이 이 앱의 기본 모양으로 바뀝니다.')));
    sheet.append(err, row);
    ov.appendChild(sheet);
    document.body.appendChild(ov);
    type.focus();
  });
}
