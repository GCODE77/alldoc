// 37B: 정규식 찾기의 시간 제한. 아주 느린 정규식(재앙적 되추적)은 주 스레드에서 멈출 수 없으므로
// 같은 출처의 blob Worker 안에서 찾고, 시간이 넘으면 Worker 를 끝낸다(CSP worker-src 'self' blob: 안).
// Worker 를 만들 수 없는 환경(Node 시험 등)은 바로 찾는다(시간 제한 없음, timedOut 은 항상 false).

// Worker 안에서 도는 코드(문자열로 두어 빌드 압축에 영향받지 않게 한다)
export const WORKER_SRC = `self.onmessage = function (ev) {
  var d = ev.data, list = [], m, re;
  try { re = new RegExp(d.body, d.flags); } catch (e) { self.postMessage({ list: [], error: String((e && e.message) || e) }); return; }
  while (list.length < d.limit && (m = re.exec(d.src))) {
    if (!m[0].length) { re.lastIndex += 1; continue; }
    var g = null;
    if (d.groups) { g = []; for (var i = 0; i < m.length; i++) g.push(m[i]); }
    list.push({ at: m.index, len: m[0].length, groups: g });
  }
  self.postMessage({ list: list, error: null });
};`;

export const DEFAULT_TIMEOUT_MS = 2000;

function defaultCreateWorker() {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return null;
  const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
  try {
    const w = new Worker(url);
    const term = w.terminate.bind(w);
    w.terminate = () => { term(); URL.revokeObjectURL(url); };
    return w;
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
}

// 정규식 본문과 깃발로 찾기. 돌려주는 값 Promise<{ list, error, timedOut }>.
// createWorker(): { postMessage, onmessage, onerror, terminate } 또는 null. syncScan(): Worker 가 없을 때 쓸 바로 찾기.
export function scanWithDeadline({ src, body, flags, limit, groups }, { timeoutMs = DEFAULT_TIMEOUT_MS, createWorker = defaultCreateWorker, syncScan } = {}) {
  let w = null;
  try { w = createWorker(); } catch { w = null; }
  if (!w) return Promise.resolve({ ...syncScan(), timedOut: false });
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); try { w.terminate(); } catch { /* 이미 끝남 */ } resolve(r); };
    const timer = setTimeout(() => finish({ list: [], error: null, timedOut: true }), timeoutMs);
    w.onmessage = (ev) => { const d = ev.data || {}; finish({ list: Array.isArray(d.list) ? d.list : [], error: d.error || null, timedOut: false }); };
    w.onerror = () => finish({ ...syncScanSafe(syncScan), timedOut: false });
    w.postMessage({ src, body, flags, limit, groups });
  });
}
function syncScanSafe(fn) { try { return fn(); } catch (e) { return { list: [], error: String((e && e.message) || e) }; } }
