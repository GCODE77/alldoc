// 34A단계: .json 은 텍스트 편집기로 열고 .json 으로 저장한다. 리본에 "정렬(보기 좋게)"과 "형식 검사"를 더한다.
import { mountTxt } from './txtview.js';
import { t } from '../common/i18n.js';

// 순수 함수(시험용). 큰 정수(안전 범위 밖)는 다시 쓰면 값이 바뀌므로 정렬을 거절한다.
export function checkJson(text) {
  try {
    JSON.parse(String(text).replace(/^﻿/, ''));
    return { ok: true };
  } catch (e) {
    return { ok: false, message: String((e && e.message) || e) };
  }
}
export function prettyJson(text) {
  const src = String(text).replace(/^﻿/, '');
  const v = JSON.parse(src);
  // 문자열 밖의 16자리 이상 정수는 정밀도를 잃는다
  const noStrings = src.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  if (/(?<![\d.eE])-?\d{16,}/.test(noStrings)) throw Object.assign(new Error('big int'), { userMessage: t('아주 큰 숫자가 있어 정렬하면 값이 바뀔 수 있으므로 정렬하지 않았습니다.') });
  return JSON.stringify(v, null, 2) + '\n';
}

export function mountJson(container, ctx) {
  const v = mountTxt(container, ctx);
  const say = (m, err) => (ctx.toast ? ctx.toast(m, err) : null);
  const first = checkJson(v.getText());
  if (!first.ok && v.getText().trim()) say(t('JSON 형식이 올바르지 않습니다: {msg}', { msg: first.message }), true);
  const baseRibbon = v.ribbon;
  v.ribbon = () => [
    ...baseRibbon(),
    { tab: t('홈'), group: 'JSON', items: [
      { label: t('정렬(보기 좋게)'), icon: '{ }', run: () => {
        try {
          v.setText(prettyJson(v.getText()));
          say(t('JSON 을 보기 좋게 정렬했습니다.'));
        } catch (e) {
          say((e && e.userMessage) || t('JSON 형식이 올바르지 않습니다: {msg}', { msg: (e && e.message) || '' }), true);
        }
      } },
      { label: t('형식 검사'), icon: '✓', run: () => {
        const r = checkJson(v.getText());
        say(r.ok ? t('올바른 JSON 입니다.') : t('JSON 형식이 올바르지 않습니다: {msg}', { msg: r.message }), !r.ok);
      } },
    ] },
  ];
  const inner = v.getSave.bind(v);
  v.getSave = () => ({ ...inner(), mime: 'application/json' });
  return v;
}
