// 업데이트 확인의 순수 논리(화면과 네트워크 없음). node 시험 가능.
// 안드로이드 앱이 GitHub 릴리즈 최신 정보를 받아 새 버전이면 설치 파일 주소를 고른다.
export const RELEASE_API = 'https://api.github.com/repos/GCODE77/alldoc/releases/latest';
// 앱이 여는 것을 허용하는 설치 파일 주소의 앞부분(그 밖의 주소는 응답에 있어도 무시한다)
export const DOWNLOAD_PREFIX = 'https://github.com/GCODE77/alldoc/releases/download/';
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

// "v1.2.3" 또는 "1.2.3" 만 받는다(접미사, 4자리 이상, 음수 등은 null)
export function parseVersion(s) {
  const m = typeof s === 'string' ? s.trim().match(/^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function isNewer(remote, local) {
  const a = parseVersion(remote), b = parseVersion(local);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

// release: GitHub API 응답 객체. 새 버전이고 안전한 .apk 자산이 있으면 { version, url }, 아니면 null
// kind: 'apk'(기본, 안드로이드) 또는 'exe'(PC 앱, 자산 이름 AllDoc-Setup-X.Y.Z.exe)
export const ASSET_MATCH = { apk: (n) => /\.apk$/i.test(n), exe: (n) => /^AllDoc-Setup-[0-9.]+\.exe$/i.test(n) };
export function pickUpdate(release, localVersion, kind = 'apk') {
  if (!release || typeof release !== 'object' || release.draft === true || release.prerelease === true) return null;
  const v = parseVersion(release.tag_name);
  if (!v || !isNewer(release.tag_name, localVersion)) return null;
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const match = ASSET_MATCH[kind] || ASSET_MATCH.apk;
  const apk = assets.find((a) => a && typeof a.name === 'string' && match(a.name) && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith(DOWNLOAD_PREFIX));
  if (!apk) return null;
  return { version: v.join('.'), url: apk.browser_download_url };
}

// 하루 1회 제한: last 는 마지막 확인 시각(ms) 또는 null
export function shouldCheck(last, now = Date.now()) {
  const n = Number(last);
  return !Number.isFinite(n) || n <= 0 || now - n >= CHECK_INTERVAL_MS || n > now;
}

// 의존성을 넘겨 시험 가능하게 한 확인 함수. 실패와 오프라인은 조용히 null.
export async function checkForUpdate({ fetchFn, localVersion, getLast, setLast, now = Date.now(), timeoutMs = 8000, kind = 'apk' }) {
  if (!shouldCheck(getLast(), now)) return null;
  let res;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    res = await fetchFn(RELEASE_API, { headers: { Accept: 'application/vnd.github+json' }, signal: ctl && ctl.signal, cache: 'no-store' });
  } catch {
    return null; // 오프라인 등: 기록하지 않아 다음 시작 때 다시 시도
  } finally {
    if (timer) clearTimeout(timer);
  }
  setLast(now); // 응답을 받았으면(성공이든 아니든) 오늘은 다시 묻지 않는다
  if (!res || !res.ok) return null;
  let data;
  try {
    data = await res.json();
  } catch {
    return null;
  }
  return pickUpdate(data, localVersion, kind);
}
