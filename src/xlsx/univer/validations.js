// 64단계: 입력 제한(데이터 유효성)을 시트 XML 에서 직접 읽고 쓴다(DOM 없음).
// ExcelJS 는 숫자·날짜 제한의 기준이 칸이나 수식이면 NaN 으로 바꾸고, 범위를 칸마다 쪼개 수식의 기준 칸을 잃고, 다른 시트의 목록(x14)은 버린다.
import JSZip from 'jszip';
import { decodeEntities, escapeAttr, escapeText } from '../../mindmap/xmlmini.js';
import { sheetPaths } from '../chart/chartxml.js';
import { clampRefs } from './limits.js';
import { timeText, timeValue } from './timerule.js';

const TYPES = ['list', 'whole', 'decimal', 'textLength', 'date', 'custom', 'time'];
const OPS = ['between', 'notBetween', 'equal', 'notEqual', 'greaterThan', 'lessThan', 'greaterThanOrEqual', 'lessThanOrEqual'];
const attr = (s, k) => { const m = new RegExp('\\s' + k + '="([^"]*)"').exec(s); return m ? decodeEntities(m[1]) : undefined; };
const on = (v) => v === '1' || v === 'true';
const num = (x) => x !== '' && Number.isFinite(Number(x));

// -> Map(시트 이름 -> [{ sqref, type, operator, formula1, formula2, ... }]). 수식은 '=' 로 시작한다. type 이 '' 면 앱이 다루지 않는 종류
export async function readValidations(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const out = new Map();
  for (const [sheet, path] of await sheetPaths(zip)) {
    const f = path && zip.file(path);
    const xml = f ? await f.async('string') : '';
    const list = [];
    for (const [, , a, body = ''] of xml.matchAll(/<((?:\w+:)?dataValidation)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g)) {
      const part = (n) => { const m = new RegExp('<(?:\\w+:)?' + n + '\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?' + n + '>').exec(body); return m ? decodeEntities(m[1].replace(/<[^>]*>/g, '')).trim() : ''; };
      const type = attr(a, 'type') || '';
      const value = (x) => {
        if (x === '') return '';
        if (type === 'list' && /^".*"$/s.test(x)) return x.slice(1, -1).replace(/""/g, '"');
        return type !== 'list' && type !== 'custom' && num(x) ? (type === 'time' && timeText(x)) || x : '=' + x.replace(/^=/, '');
      };
      const op = attr(a, 'operator');
      list.push({
        sqref: attr(a, 'sqref') || part('sqref'), type: TYPES.includes(type) ? type : '', operator: OPS.includes(op) ? op : 'between',
        formula1: value(part('formula1')), formula2: value(part('formula2')), allowBlank: on(attr(a, 'allowBlank')), errorStyle: attr(a, 'errorStyle'),
        showErrorMessage: on(attr(a, 'showErrorMessage')), showInputMessage: on(attr(a, 'showInputMessage')), error: attr(a, 'error'), errorTitle: attr(a, 'errorTitle'), prompt: attr(a, 'prompt'), promptTitle: attr(a, 'promptTitle'),
      });
    }
    if (list.length) out.set(sheet, list);
  }
  return out;
}

// 앱에서 고른 날짜(2026/01/05, 2026-01-05 09:30)는 엑셀 일련번호로
const serial = (s) => {
  const m = /^\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/.exec(s);
  return m ? String(Math.round((Date.UTC(m[1], m[2] - 1, m[3], m[4] || 0, m[5] || 0, m[6] || 0) / 86400000 + 25569) * 1e6) / 1e6) : null;
};
export function validationXml(dv, sqref) {
  if (!TYPES.includes(dv.type) || !sqref) return '';
  const text = (x) => {
    const s = x == null ? '' : String(x);
    if (s === '') return '';
    if (s[0] === '=') return clampRefs(s.slice(1));
    if (dv.type === 'list') return '"' + s.replace(/"/g, '""') + '"';
    if (dv.type === 'custom' || num(s)) return s;
    if (dv.type === 'time') { const t = timeValue(s); return t === null ? null : String(t); }
    return (dv.type === 'date' && serial(s)) || null;
  };
  const f1 = text(dv.formula1); const f2 = dv.type === 'list' || dv.type === 'custom' ? '' : text(dv.formula2);
  if (!f1 || f2 === null) return '';
  const flag = (k, v) => (v ? ' ' + k + '="1"' : '');
  const str = (k, v) => (v == null || v === '' ? '' : ' ' + k + '="' + escapeAttr(String(v)) + '"');
  const op = dv.type !== 'list' && dv.type !== 'custom' && dv.operator && dv.operator !== 'between' ? str('operator', dv.operator) : '';
  return '<dataValidation type="' + dv.type + '"' + (dv.errorStyle === 1 ? ' errorStyle="warning"' : dv.errorStyle === 2 ? ' errorStyle="information"' : '') + op + flag('allowBlank', dv.allowBlank !== false) + flag('showInputMessage', dv.showInputMessage) + flag('showErrorMessage', dv.showErrorMessage)
    + str('errorTitle', dv.errorTitle) + str('error', dv.error) + str('promptTitle', dv.promptTitle) + str('prompt', dv.prompt) + ' sqref="' + sqref + '"><formula1>' + escapeText(f1) + '</formula1>' + (f2 ? '<formula2>' + escapeText(f2) + '</formula2>' : '') + '</dataValidation>';
}
// ExcelJS 가 적은 자리에 우리 것을 넣는다. dvs: { sid: [규칙] }
export async function writeValidations(bytes, dvs, titleOf, rangeText) {
  const todo = Object.entries(dvs || {}).filter(([sid, l]) => titleOf(sid) && l && l.length);
  if (!todo.length) return bytes;
  const zip = await JSZip.loadAsync(bytes);
  const paths = await sheetPaths(zip);
  for (const [sid, list] of todo) {
    const f = zip.file(paths.get(titleOf(sid)) || '');
    if (!f) continue;
    const own = list.map((dv) => validationXml(dv, (dv.ranges || []).map(rangeText).filter(Boolean).join(' '))).filter(Boolean);
    const xml = await f.async('string');
    zip.file(f.name, xml.replace(/<dataValidations\b[\s\S]*?<\/dataValidations>/, () => (own.length ? '<dataValidations count="' + own.length + '">' + own.join('') + '</dataValidations>' : '')));
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
