// 42C: Claude 데스크톱용 플러그인 파일(public/plugin/alldoc-writer.mcpb)을 만든다. predev, prebuild 의 prepare_assets 가 부른다.
// 앱의 문서 만들기 코드를 그대로 묶는다(esbuild 는 vite 가 이미 쓰는 것). 규격: MCPB manifest 0.3
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import JSZip from 'jszip';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
export async function buildPlugin(out = path.join(root, 'public/plugin/alldoc-writer.mcpb')) {
  const r = await build({ entryPoints: [path.join(root, 'plugin/server.mjs')], bundle: true, platform: 'node', format: 'cjs', target: 'node18', write: false, minify: true, legalComments: 'inline', charset: 'utf8', logLevel: 'error', define: { 'process.env.ALLDOC_VERSION': JSON.stringify(version) } });
  const manifest = {
    manifest_version: '0.3', name: 'alldoc-writer', display_name: '모두문서 글쓰기', version,
    description: 'AI가 쓴 글을 한글(hwpx), 워드(docx), 마크다운 파일로 만들어 고른 폴더에 저장합니다.',
    long_description: '한글이나 워드 문서로 써 달라고 말하면 완성된 파일을 만듭니다. 고른 폴더 안에서만 문서를 읽고 만들며, 있는 파일을 덮어쓰지 않습니다. 이 플러그인은 인터넷에 연결하지 않습니다. 읽은 글은 대화 중인 AI 에 전달됩니다.',
    author: { name: 'AllDoc' }, homepage: 'https://gcode77.github.io/alldoc/', icon: 'icon.png',
    server: { type: 'node', entry_point: 'server/index.js', mcp_config: { command: 'node', args: ['${__dirname}/server/index.js', '${user_config.folder}'] } },
    tools: [{ name: 'create_document', description: '한글, 워드, 마크다운 문서 만들기' }, { name: 'list_documents', description: '폴더의 문서 목록' }, { name: 'read_document', description: '문서의 글 읽기' }],
    prompts_generated: true,
    compatibility: { platforms: ['win32', 'darwin', 'linux'], runtimes: { node: '>=18.0.0' } },
    user_config: { folder: { type: 'directory', title: '문서를 저장할 폴더', description: '이 폴더 안에서만 문서를 읽고 만듭니다. 따로 새 폴더를 만들어 고르는 것을 권합니다.', required: true, default: '${HOME}/Documents' } },
  };
  const z = new JSZip();
  const date = new Date('2026-01-01T00:00:00Z'); // 같은 내용이면 같은 파일이 되게 한다
  const add = (n, d) => z.file(n, d, { date, createFolders: false });
  add('manifest.json', JSON.stringify(manifest, null, 2));
  add('server/index.js', r.outputFiles[0].text);
  const icon = fs.readdirSync(path.join(root, 'public/icons')).filter((f) => /512.*\.png$|192.*\.png$/.test(f)).sort((a, b) => /512/.test(b) - /512/.test(a))[0];
  if (icon) add('icon.png', fs.readFileSync(path.join(root, 'public/icons', icon))); else throw new Error('icon');
  add('THIRD_PARTY_NOTICES.md', fs.readFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md')));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const bytes = await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  fs.writeFileSync(out, bytes);
  return bytes.length;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log('플러그인', await buildPlugin(), '바이트 -> public/plugin');
