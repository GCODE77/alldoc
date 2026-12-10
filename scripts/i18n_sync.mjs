// 사용: node scripts/i18n_sync.mjs  -> ko.js 를 키 목록으로 다시 만들고, en 사전에 빠진/남는 키를 보여 준다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanKeys, needsEntry } from './i18n_scan.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const keys = [...scanKeys().keys()].filter(needsEntry).sort();
const body = keys.map((k) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(k) + ',').join('\n');
fs.writeFileSync(path.join(ROOT, 'src/common/locales/ko.js'), '// 한국어 사전: 키가 곧 문구다(생성 파일, scripts/i18n_sync.mjs 로 다시 만든다. 직접 고치지 않는다).\nexport default {\n' + body + '\n};\n');
const en = (await import('../src/common/locales/en.js?' + Date.now())).default;
const missing = keys.filter((k) => !(k in en));
const extra = Object.keys(en).filter((k) => !keys.includes(k));
console.log('keys', keys.length, 'en', Object.keys(en).length, 'missing', missing.length, 'extra', extra.length);
if (process.argv.includes('-v')) { for (const k of missing) console.log('MISSING ' + JSON.stringify(k)); for (const k of extra) console.log('EXTRA ' + JSON.stringify(k)); }
