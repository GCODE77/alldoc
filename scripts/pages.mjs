// GitHub Pages 용 빌드와 로컬 미리보기. 사용: node scripts/pages.mjs build | preview
// 빌드는 BASE_PATH=/alldoc/ 로 dist-pages 에 만든다(APK 용 dist 는 건드리지 않음). 미리보기는 같은 폴더를 127.0.0.1:5181 의 하위 경로로 서비스한다.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env, BASE_PATH: process.env.BASE_PATH || '/alldoc/', OUT_DIR: process.env.OUT_DIR || 'dist-pages' };
const vite = path.join(root, 'node_modules/vite/bin/vite.js');
const mode = process.argv[2];
if (mode === 'build') {
  let r = spawnSync(process.execPath, [path.join(root, 'scripts/prepare_assets.mjs')], { cwd: root, stdio: 'inherit', env });
  if (r.status) process.exit(r.status);
  r = spawnSync(process.execPath, ['--max-old-space-size=6144', vite, 'build'], { cwd: root, stdio: 'inherit', env });
  process.exit(r.status ?? 1);
} else if (mode === 'preview') {
  const r = spawnSync(process.execPath, [vite, 'preview', root], { cwd: root, stdio: 'inherit', env });
  process.exit(r.status ?? 1);
} else {
  console.error('build 또는 preview 를 지정하세요');
  process.exit(2);
}
