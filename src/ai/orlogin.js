// 42A OpenRouter 로그인으로 연결(OAuth PKCE). 키를 복사하지 않아도 이 기기용 키를 받아 저장한다.
// 웹: 새 탭에서 로그인하면 이 앱 주소로 돌아온다. 안드로이드·PC 앱: 화면에 나온 코드를 붙여 넣는다.
// 문서 글은 보내지 않는다. 주소는 이미 허용된 openrouter.ai 뿐이다. DOM 에 의존하지 않는다.
import { AiError } from './aicore.js';
import { t } from '../common/i18n.js';

export const K_PENDING = 'alldoc.ai.orlogin';
const TTL = 10 * 60 * 1000; // 코드 유효 시간(공급자 안내 기준 10분)
const b64url = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

// 반환: 로그인 주소. verifier 와 state 는 저장소에 잠깐 둔다. callback 이 없으면 코드를 화면에 보여 주는 방식.
export async function startLogin(storage, { callback = '', now = Date.now() } = {}) {
  const verifier = rand();
  const state = rand();
  const u = new URL('https://openrouter.ai/auth');
  if (callback) u.searchParams.set('callback_url', callback);
  u.searchParams.set('code_challenge', b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))));
  u.searchParams.set('code_challenge_method', 'S256');
  u.searchParams.set('state', state);
  u.searchParams.set('key_label', 'AllDoc');
  storage.setItem(K_PENDING, JSON.stringify({ verifier, state, at: now }));
  return u.toString();
}

function readPending(storage, now) {
  let p = null;
  try { p = JSON.parse(storage.getItem(K_PENDING) || 'null'); } catch { /* 깨진 값은 없는 것으로 */ }
  if (!p || typeof p.verifier !== 'string' || !(now - p.at >= 0 && now - p.at < TTL)) return null;
  return p;
}

// 돌아온 주소가 우리 로그인 응답인지. 반환 { code, state } 또는 null
export function readCallback(search) {
  const q = new URLSearchParams(search);
  return q.get('orlogin') === '1' && (q.get('code') || q.get('error')) ? { code: q.get('code') || '', state: q.get('state') || '' } : null;
}

// 코드를 키로 바꾼다. 웹으로 돌아온 경우 state 도 맞아야 한다(needState).
export async function finishLogin(storage, { code, state = '', needState = false, fetchImpl, now = Date.now() }) {
  const p = readPending(storage, now);
  if (!p) throw new AiError('login', t('로그인 시간이 지났거나 시작한 기록이 없습니다. "로그인으로 연결"을 다시 눌러 주세요.'));
  if (needState && state !== p.state) throw new AiError('login', t('로그인 확인 값이 맞지 않아 연결하지 않았습니다. 다시 해 주세요.'));
  const c = String(code || '').trim();
  if (!c || c.length > 2000 || /\s/.test(c)) throw new AiError('login', t('로그인을 마치지 못했습니다. 코드를 다시 확인해 주세요.'));
  let res;
  try {
    res = await fetchImpl('https://openrouter.ai/api/v1/auth/keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: c, code_verifier: p.verifier, code_challenge_method: 'S256' }) });
  } catch { throw new AiError('network', t('인터넷 연결 또는 서버에 닿지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.')); }
  let d = null;
  try { d = await res.json(); } catch { /* 아래에서 안내 */ }
  if (!res.ok || !d || typeof d.key !== 'string' || !d.key) throw new AiError('login', t('로그인을 마치지 못했습니다. 코드를 다시 확인해 주세요.'));
  storage.removeItem(K_PENDING);
  return d.key;
}
