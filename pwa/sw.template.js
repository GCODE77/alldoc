// 서비스 워커 템플릿. 빌드 때 vite.config.js 의 플러그인이 버전과 캐시 목록 자리표시자를 채워 dist/sw.js 로 쓴다.
// 정책: 첫 설치 때 앱 화면, 형식별 청크(PDF, 엑셀, PPT), 글꼴, wasm, CMap 을 모두 자기 출처에서 캐시한다(오프라인 첫 사용 보장).
// 외부 출처 요청은 가로채지 않고 보내지도 않는다. 공유로 열기(Web Share Target) POST 는 여기서 받아 앱으로 넘긴다.
const VERSION = '__VERSION__';
const CACHE = 'doc-editor-' + VERSION;
const SHARE_CACHE = 'doc-editor-share';
const PRECACHE = __PRECACHE__;
// 설치 때 받지 않고 처음 쓸 때 받아 저장하는 파일(mermaid 조각). 상대 경로 목록.
const LAZY = new Set(__LAZY__);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(PRECACHE)),
  );
});

// 새 버전은 대기 상태로 두고, 화면의 "지금 업데이트" 를 누르면 그때 넘겨받는다(편집 중 문서 보호). 첫 설치는 대기 없이 바로 활성화된다.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('doc-editor-') && k !== CACHE && k !== SHARE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const self_origin = () => new URL(self.registration.scope).origin;
const app = (q) => new URL('./' + q, self.registration.scope).href;

// 공유 받기 한도. 앱의 일반 열기 한도(DEFAULT_MAX_BYTES, 50MB)와 같다.
const MAX_SHARE_BYTES = 50 * 1024 * 1024;

async function handleShare(request) {
  // 출처 검사. 실측(2026-12-09): 서비스 워커에서는 Sec-Fetch-Site 헤더가 보이지 않고(크로미움은 이 헤더를 서비스 워커 요청에 노출하지 않음),
  // 다른 출처 페이지가 제출한 POST 에는 Origin 헤더와 referrer 가 보인다. 그래서 두 가지로 거른다.
  //  1) Sec-Fetch-Site 가 보이는 환경이면 none(OS 공유 시트), same-origin(앱 자신) 외는 거절
  //  2) Origin 헤더가 있으면 앱 자신의 출처일 때만 허용(null 도 거절: 격리 iframe 으로 만들 수 있어 우회로가 됨), referrer 가 있으면 앱 출처일 때만 허용
  // OS 공유 시트가 Origin 이나 referrer 를 붙이는지는 폰에서 미확인. 붙이면 이 규칙이 정상 공유도 거절하므로 폰 확인 항목이다.
  const site = request.headers.get('Sec-Fetch-Site');
  const origin = request.headers.get('Origin');
  const me = self_origin();
  const refOk = !request.referrer || request.referrer === 'about:client' || request.referrer.startsWith(me + '/');
  if ((site && site !== 'none' && site !== 'same-origin') || (origin && origin !== me) || !refOk) return new Response('blocked', { status: 403 });
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_SHARE_BYTES + 1024 * 1024) return Response.redirect(app('?share=toobig'), 303);
  try {
    const form = await request.formData();
    const files = form.getAll('file').filter((x) => x && typeof x === 'object' && 'name' in x);
    if (!files.length) return Response.redirect(app('?share=empty'), 303);
    if (files.length > 1) return Response.redirect(app('?share=multi'), 303);
    const f = files[0];
    if (f.size > MAX_SHARE_BYTES) return Response.redirect(app('?share=toobig'), 303);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const cache = await caches.open(SHARE_CACHE);
    await cache.put(new URL('./shared/' + id, self.registration.scope).href, new Response(f, { headers: { 'X-File-Name': encodeURIComponent(f.name), 'X-Saved-At': String(Date.now()), 'Content-Type': 'application/octet-stream' } }));
    return Response.redirect(app('?shared=' + id), 303);
  } catch (e) {
    return Response.redirect(app('?share=error'), 303);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 외부 출처는 건드리지 않는다
  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(handleShare(req));
    return;
  }
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate') {
    event.respondWith(caches.match(new URL('./index.html', self.registration.scope).href, { ignoreVary: true }).then((r) => r || fetch(req)));
    return;
  }
  event.respondWith(
    caches.match(req, { ignoreVary: true }).then((r) => {
      if (r) return r;
      return fetch(req).then((res) => {
        // 설치 때 받지 않은 큰 한글 엔진(rhwp wasm)과 mermaid 조각은 처음 쓸 때 저장해 두고, 이후에는 오프라인에서도 쓴다
        const rel = './' + url.pathname.slice(new URL(self.registration.scope).pathname.length);
        if (res.ok && (/\/rhwp_bg[^/]*\.wasm$/.test(url.pathname) || LAZY.has(rel))) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    }),
  );
});
