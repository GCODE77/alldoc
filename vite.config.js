import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pkg from './package.json' with { type: 'json' };

// 5단계: 빌드가 끝나면 dist 의 모든 파일(서비스 워커 자신 제외) 목록을 미리 캐시 목록으로 넣어 dist/sw.js 를 만든다.
// 형식별 청크(PDF, 엑셀, PPT), 글꼴, wasm, CMap 을 모두 설치 때 캐시하므로 오프라인에서 처음 쓰는 형식도 열린다.
function swPlugin() {
  let outDir = 'dist';
  return {
    name: 'doc-editor-sw',
    apply: 'build',
    configResolved(cfg) {
      outDir = path.resolve(cfg.root, cfg.build.outDir);
    },
    closeBundle() {
      const list = [];
      const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) walk(p);
          else list.push(path.relative(outDir, p).split(path.sep).join('/'));
        }
      };
      walk(outDir);
      // rhwp wasm(약 29MB)은 한글 파일을 처음 열 때 받아 캐시한다(서비스 워커 fetch 에서 저장). 설치 때 받는 양을 늘리지 않는다.
      const files = list.filter((f) => f !== 'sw.js' && !f.startsWith('_t/') && !/(^|\/)rhwp_bg[^/]*\.wasm$/.test(f)).sort();
      const h = crypto.createHash('sha256');
      for (const f of files) h.update(f + ':' + fs.statSync(path.join(outDir, f)).size + ';');
      const tpl = fs.readFileSync(path.resolve('pwa/sw.template.js'), 'utf8');
      h.update(tpl);
      const version = h.digest('hex').slice(0, 12);
      const urls = ['./', ...files.map((f) => './' + f.split('/').map(encodeURIComponent).join('/'))];
      fs.writeFileSync(path.join(outDir, 'sw.js'), tpl.replaceAll('__VERSION__', version).replaceAll('__PRECACHE__', JSON.stringify(urls)));
      const total = files.reduce((a, f) => a + fs.statSync(path.join(outDir, f)).size, 0);
      console.log('[sw] 미리 캐시 ' + files.length + '개, ' + total + ' 바이트, 버전 ' + version);
    },
  };
}

// 빌드본(dist)에만 CSP 메타 태그를 넣는다. 외부 출처 요청과 외부 스크립트를 일괄 차단한다.
// 개발 서버는 HMR 때문에 제외. wasm-unsafe-eval 은 pdf.js wasm(openjpeg, jbig2, qcms) 용이고 일반 eval 은 허용하지 않는다.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // 안드로이드 앱 빌드(APK_BUILD=1)에만 새 버전 확인용 api.github.com 을 허용한다. 웹 빌드는 외부 연결 없음.
  "connect-src 'self' data: blob:" + (process.env.APK_BUILD === '1' ? ' https://api.github.com' : ''),
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');
function cspPlugin() {
  return {
    name: 'doc-editor-csp',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: (html) => html.replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" />' + String.fromCharCode(10) + '    <meta http-equiv="Content-Security-Policy" content="' + CSP + '" />') },
  };
}

// 7단계 이후 배포 경로 분리: 환경 변수 BASE_PATH 가 없으면 './'(APK, 로컬 빌드), 있으면 그 경로(GitHub Pages 는 /alldoc/).
// OUT_DIR 로 출력 폴더도 바꿀 수 있다(Pages 시험 빌드가 APK 용 dist 를 덮지 않게).
// 0단계: 정적 산출물만 만든다. base './' 는 PWA, Capacitor 이식을 쉽게 하기 위함이다.
let BASE = process.env.BASE_PATH || './';
if (BASE !== './' && !BASE.endsWith('/')) BASE += '/';
export default defineConfig({
  base: BASE,
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [cspPlugin(), swPlugin()],
  server: { host: '127.0.0.1', port: Number(process.env.PORT) || 5180, strictPort: true },
  preview: { host: '127.0.0.1', port: 5181, strictPort: true },
  build: { outDir: process.env.OUT_DIR || 'dist', emptyOutDir: true },
});
