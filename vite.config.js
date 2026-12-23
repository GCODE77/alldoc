import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pkg from './package.json' with { type: 'json' };

// 5단계: 빌드가 끝나면 dist 의 모든 파일(서비스 워커 자신 제외) 목록을 미리 캐시 목록으로 넣어 dist/sw.js 를 만든다.
// 형식별 청크(PDF, 엑셀, PPT), 글꼴, wasm, CMap 을 모두 설치 때 캐시하므로 오프라인에서 처음 쓰는 형식도 열린다.
function swPlugin() {
  let outDir = 'dist';
  // 12단계: mermaid 전용 조각(mermaid 를 처음 열 때만 필요한 청크와 그 자산)은 미리 캐시에서 뺀다(rhwp 와 같은 방식, 처음 쓸 때 받아 캐시).
  // 계산: 첫 화면(entry)에서 mermaid 가져오기 연결을 끊고 닿는 청크 = 공용. mermaid 쪽에서만 닿는 청크와 자산 = 지연 전용.
  let lazyOnly = new Set();
  return {
    name: 'doc-editor-sw',
    apply: 'build',
    configResolved(cfg) {
      outDir = path.resolve(cfg.root, cfg.build.outDir);
    },
    generateBundle(_o, bundle) {
      const chunks = Object.values(bundle).filter((c) => c.type === 'chunk');
      // 25단계: Univer(엑셀/CSV 편집기)도 같은 방식으로 지연 전용. 불러오는 쪽 = sheetview.js, 뿌리 = univer/host.js 를 담은 청크.
      const groups = [
        [/[\/]src[\/]diagram[\/]mermaidrender\.js$/, /node_modules[\/]mermaid[\/]/],
        [/[\/]src[\/]xlsx[\/]sheetview\.js$/, /[\/]src[\/]xlsx[\/]univer[\/]host\.js$/],
        // 26단계: 워드 편집기(docx 를 열 때만 필요한 청크)도 지연 전용
        [/[\/]src[\/]common[\/]viewers\.js$/, /[\/]src[\/]docx[\/]docxview\.js$/],
        // 27단계: 슬라이드 편집기(pptx)도 지연 전용
        [/[\/]src[\/]common[\/]viewers\.js$/, /[\/]src[\/]pptx[\/]pptxedit\.js$/],
        // 34A단계: SheetJS(구형 엑셀 .xls, 씽크와이즈 .twd 를 열 때만)도 지연 전용
        [/[\/]src[\/]xlsx[\/]xlsimport\.js$/, /[\/]src[\/]common[\/]sheetjs\.js$/],
        [/[\/]src[\/]mindmap[\/]thinkwise\.js$/, /[\/]src[\/]common[\/]sheetjs\.js$/],
      ];
      const roots = new Set();
      for (const [holderRe, rootRe] of groups) {
        const holder = chunks.find((c) => c.moduleIds.some((m) => holderRe.test(m)));
        if (!holder) continue;
        for (const f of holder.dynamicImports) if (chunks.some((c) => c.fileName === f && c.moduleIds.some((m) => rootRe.test(m)))) roots.add(f);
      }
      if (!roots.size) return;
      const byName = new Map(chunks.map((c) => [c.fileName, c]));
      const reach = (starts, blocked) => {
        const seen = new Set();
        const st = [...starts];
        while (st.length) {
          const f = st.pop();
          if (seen.has(f) || (blocked && blocked.has(f)) || !byName.has(f)) continue;
          seen.add(f);
          const c = byName.get(f);
          for (const x of [...c.imports, ...c.dynamicImports]) st.push(x);
        }
        return seen;
      };
      const shared = reach(chunks.filter((c) => c.isEntry).map((c) => c.fileName), roots);
      const lazy = reach([...roots]);
      lazyOnly = new Set([...lazy].filter((f) => !shared.has(f)));
      const usedByShared = new Set();
      for (const f of shared) {
        const m = byName.get(f).viteMetadata;
        for (const a of [...(m ? m.importedAssets : []), ...(m ? m.importedCss : [])]) usedByShared.add(a);
      }
      for (const f of lazy) {
        const m = byName.get(f).viteMetadata;
        for (const a of [...(m ? m.importedAssets : []), ...(m ? m.importedCss : [])]) if (!usedByShared.has(a)) lazyOnly.add(a);
      }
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
      // 34B: 글자 인식(OCR) 자산(public/tesseract, 약 12MB)은 처음 인식할 때 받아 캐시한다(미리 캐시 제외, 지연 목록에 넣음).
      for (const f of list) if (f.startsWith('tesseract/')) lazyOnly.add(f);
      // rhwp wasm(약 29MB)은 한글 파일을 처음 열 때 받아 캐시한다(서비스 워커 fetch 에서 저장). 설치 때 받는 양을 늘리지 않는다.
      const files = list.filter((f) => f !== 'sw.js' && !f.startsWith('_t/') && !/(^|\/)rhwp_bg[^/]*\.wasm$/.test(f) && !lazyOnly.has(f)).sort();
      const h = crypto.createHash('sha256');
      for (const f of files) { h.update(f + ':'); h.update(fs.readFileSync(path.join(outDir, f))); h.update(';'); }
      const tpl = fs.readFileSync(path.resolve('pwa/sw.template.js'), 'utf8');
      h.update(tpl);
      const version = h.digest('hex').slice(0, 12);
      const urls = ['./', ...files.map((f) => './' + f.split('/').map(encodeURIComponent).join('/'))];
      const lazyUrls = [...lazyOnly].sort().map((f) => './' + f.split('/').map(encodeURIComponent).join('/'));
      fs.writeFileSync(path.join(outDir, 'sw.js'), tpl.replaceAll('__VERSION__', version).replaceAll('__PRECACHE__', JSON.stringify(urls)).replaceAll('__LAZY__', JSON.stringify(lazyUrls)));
      const total = files.reduce((a, f) => a + fs.statSync(path.join(outDir, f)).size, 0);
      const lazyBytes = [...lazyOnly].reduce((a, f) => a + (fs.existsSync(path.join(outDir, f)) ? fs.statSync(path.join(outDir, f)).size : 0), 0);
      console.log('[sw] 미리 캐시 ' + files.length + '개, ' + total + ' 바이트, 버전 ' + version + ' / 지연 전용(mermaid, Univer)' + lazyOnly.size + '개, ' + lazyBytes + ' 바이트');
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
  // 안드로이드 앱 빌드(APK_BUILD=1)와 PC 앱 빌드(DESKTOP_BUILD=1)에만 새 버전 확인용 api.github.com 을 허용한다.
  // 16단계: 선택 기능 AI 도우미(사용자가 켜고 보낼 때마다 확인)를 위해 api.anthropic.com 을 허용한다.
  // 33단계(오너 승인 2026-12-13): AI 공급자 추가로 OpenAI, Gemini, OpenRouter, 이 컴퓨터의 Ollama(localhost:11434)만 더 허용한다.
  // 41단계(오너 지시 2026-12-22): 뮤즈(Meta) 연결로 api.meta.ai 를 더 허용한다.
  "connect-src 'self' data: blob: https://api.anthropic.com https://api.openai.com https://generativelanguage.googleapis.com https://openrouter.ai https://api.meta.ai http://localhost:11434 http://127.0.0.1:11434" + ((process.env.APK_BUILD === '1' || process.env.DESKTOP_BUILD === '1') ? ' https://api.github.com' : ''),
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
