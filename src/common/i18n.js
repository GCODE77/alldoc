// 화면 언어(19단계). 문구 키는 한국어 원문이다(gettext 방식): t(한국어 원문) -> 영어 모드에서는 en 사전의 값.
// 값에 {이름} 자리표시자를 쓰고 t(key, { 이름: 값 }) 로 채운다. 한국어 모드에서는 키 자체가 문구다.
// 언어를 바꾸면 화면을 다시 불러온다(모듈 맨 위에서 만드는 문구도 새 언어로 만들어지게).
// node 시험에서는 언제나 ko 로 시작한다(브라우저에서만 기기 언어를 본다).
import ko from './locales/ko.js';
import en from './locales/en.js';

export const LANG_KEY = 'alldoc-lang';
const DICTS = { ko, en };

function readSetting() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(LANG_KEY) : null;
    return v === 'ko' || v === 'en' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

// 'ko-KR' -> ko, 그 밖의 언어 -> en(한국어가 아니면 영어). 기기 언어를 알 수 없으면 ko.
export function langFromNavigator(nav) {
  const list = nav && (nav.languages && nav.languages.length ? nav.languages : [nav.language]);
  const first = String((list && list[0]) || '').toLowerCase();
  if (!first) return 'ko';
  return first.startsWith('ko') ? 'ko' : 'en';
}

export function resolveLang(setting, nav) {
  if (setting === 'ko' || setting === 'en') return setting;
  return langFromNavigator(nav);
}

let lang = 'ko';
let setting = 'auto';
function init() {
  setting = readSetting();
  const inBrowser = typeof document !== 'undefined';
  lang = setting === 'auto' ? (inBrowser ? langFromNavigator(globalThis.navigator) : 'ko') : setting;
  if (inBrowser && document.documentElement) document.documentElement.lang = lang;
}
init();

export function getLang() { return lang; }
export function getLangSetting() { return setting; }

// 시험용: 사전 단위로 언어를 직접 바꾼다(저장하지 않는다).
export function _forceLang(l) {
  lang = l === 'en' ? 'en' : 'ko';
  if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = lang;
}

// 설정 저장('auto' | 'ko' | 'en'). 적용은 화면을 다시 불러온 뒤(호출한 쪽이 reload 한다).
export function setLangSetting(v) {
  try {
    if (v === 'ko' || v === 'en') localStorage.setItem(LANG_KEY, v);
    else localStorage.removeItem(LANG_KEY);
  } catch { /* 저장 실패는 무시 */ }
}

export function fill(s, params) {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
}

export function t(key, params) {
  const dict = DICTS[lang];
  const s = dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
  return fill(s, params);
}

// 두 언어의 같은 키를 모두 돌려준다(버튼 아이콘처럼 어느 언어 글자든 알아봐야 할 때)
export function allForms(key) {
  return [key, DICTS.en[key]].filter(Boolean);
}
// 화면에 보이는 글자(어느 언어든) -> 그 글자가 되는 한국어 키 목록(영어가 같은 키가 여럿일 수 있다). 없으면 빈 목록.
let reverse = null;
export function keysOfText(text) {
  if (!reverse) {
    reverse = new Map();
    for (const [k, v] of Object.entries(DICTS.en)) {
      if (!reverse.has(v)) reverse.set(v, []);
      reverse.get(v).push(k);
    }
  }
  return reverse.get(text) || [];
}

// 추출 표시: 문구를 나중에 t() 로 번역할 표나 상수 안에 둘 때 N_(원문) 으로 감싼다(값은 그대로, 사전 추출 대상이 된다).
export const N_ = (s) => s;
