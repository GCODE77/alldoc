// PC 앱(Electron) 빌드/실행. 사용: node scripts/desktop.mjs dev|build  (npm run desktop:dev, desktop:build)
// DESKTOP_BUILD=1 이면 CSP connect-src 에 api.github.com(새 버전 확인)이 들어간다. 웹과 Pages 빌드에는 들어가지 않는다.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2];
const extra = process.argv.slice(3);
const run = (args, env = {}) => {
  const r = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status) process.exit(r.status);
};
if (mode !== 'dev' && mode !== 'build') {
  console.error('사용: node scripts/desktop.mjs dev|build');
  process.exit(2);
}
run([path.join(root, 'scripts/prepare_assets.mjs')]);
run(['--max-old-space-size=6144', path.join(root, 'node_modules/vite/bin/vite.js'), 'build'], { DESKTOP_BUILD: '1', BASE_PATH: '', OUT_DIR: 'dist-desktop' });
if (mode === 'dev') {
  run([path.join(root, 'node_modules/electron/cli.js'), '.', ...extra]);
} else {
  run([path.join(root, 'node_modules/electron-builder/cli.js'), '--win', 'nsis', '--x64', '--config', 'desktop/electron-builder.json', '--publish', 'never', ...extra]);
}
