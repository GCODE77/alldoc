// 40A 한글 저장: 열린 rhwp 문서를 HWP 또는 HWPX 바이트로 만든다(원래 형식과 달라도 된다). DOM 에 의존하지 않는다.
// 만든 파일을 다시 열어 형식, 구역 수, 구역별 문단 수, 본문 글자, 표 등 개체 수가 같을 때만 돌려준다.
import { t } from '../common/i18n.js';
import { stripRhwpExtras } from './hwpzip.js';

export const HWP_MIME = { hwp: 'application/x-hwp', hwpx: 'application/hwp+zip' };

// 저장 전후 비교용 요약. 쪽 수는 형식에 따라 조금 달라질 수 있어 넣지 않는다.
export function fingerprint(doc) {
  const secs = [];
  for (let s = 0; s < doc.getSectionCount(); s++) {
    const paras = [];
    for (let p = 0; p < doc.getParagraphCount(s); p++) {
      const n = doc.getParagraphLength(s, p);
      paras.push(n > 0 ? doc.getTextRange(s, p, 0, n) : '');
    }
    secs.push(paras);
  }
  const ctrls = {};
  for (const c of JSON.parse(doc.getControls())) {
    const id = String(c.ctrlId).trim();
    if (id === 'secd' || id === 'cold') continue; // 구역, 단 정의는 저장할 때 정리될 수 있다
    ctrls[id] = (ctrls[id] || 0) + 1;
  }
  return JSON.stringify([secs, Object.entries(ctrls).sort()]);
}

export async function writeHwp(mod, doc, to, originalBytes) {
  if (to !== 'hwp' && to !== 'hwpx') throw new Error('format');
  const from = doc.getSourceFormat();
  const r = to === 'hwp' ? doc.exportHwpWithReport() : doc.exportHwpxWithReport();
  let out;
  let losses = 0;
  try {
    losses = Number(JSON.parse(r.contentLoss()).count) || 0;
    out = r.takeBytes();
  } finally {
    r.free();
  }
  if (to === 'hwpx') out = await stripRhwpExtras(out, from === 'hwpx' ? originalBytes : null);
  let chk = null;
  try {
    chk = new mod.HwpDocument(out);
    if (chk.getSourceFormat() !== to || chk.getSectionCount() !== doc.getSectionCount() || chk.pageCount() < 1) throw new Error('verify');
    // 다른 형식으로 바꿀 때는 글과 개체까지 비교한다
    if (to !== from && fingerprint(chk) !== fingerprint(doc)) throw new Error('verify');
  } catch {
    throw new Error(to === from
      ? t('저장한 파일을 다시 읽어 확인하지 못했습니다. 저장하지 않았습니다.')
      : t('{fmt} 형식으로 바꾸면 내용이 달라져 저장하지 않았습니다. 원래 형식으로 저장해 주세요.', { fmt: to.toUpperCase() }));
  } finally {
    try { if (chk) chk.free(); } catch { /* 무시 */ }
  }
  return { bytes: out, mime: HWP_MIME[to], losses };
}
