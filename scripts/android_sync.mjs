// APK 용 웹 빌드와 Capacitor 동기화. APK_BUILD=1 이면 CSP connect-src 에 api.github.com(새 버전 확인)이 들어간다. 웹과 Pages 빌드에는 들어가지 않는다. (AI 도우미용 공급자 주소 api.anthropic.com, api.openai.com, generativelanguage.googleapis.com, openrouter.ai, api.meta.ai, localhost:11434 는 웹/APK 모두 들어간다.)
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (args, env) => {
  const r = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status) process.exit(r.status);
};
run([path.join(root, 'scripts/prepare_assets.mjs')], {});
run(['--max-old-space-size=6144', path.join(root, 'node_modules/vite/bin/vite.js'), 'build'], { APK_BUILD: '1', BASE_PATH: '', OUT_DIR: 'dist' });
run([path.join(root, 'node_modules/@capacitor/cli/bin/capacitor'), 'sync', 'android'], {});
