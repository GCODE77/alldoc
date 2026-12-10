// src 아래 t('...') / N_('...') 문구 키를 모은다(시험과 i18n_sync 가 함께 쓴다).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIT = String.raw`'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|` + '`[^`$\\\\]*`';
const RE = new RegExp(String.raw`(?<![\w.$])(?:t|N_)\(\s*(${LIT})`, 'g');

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'assets' || e.name === 'locales') continue;
      walk(p, out);
    } else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

export function scanKeys() {
  const keys = new Map(); // key -> [files]
  for (const f of walk(path.join(ROOT, 'src'), [])) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(RE)) {
      let key;
      try { key = new Function('return ' + m[1])(); } catch { continue; }
      if (!keys.has(key)) keys.set(key, []);
      keys.get(key).push(path.relative(ROOT, f).split(path.sep).join('/'));
    }
  }
  // index.html 의 data-i18n="문구" / data-i18n-aria="문구"
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const m of html.matchAll(/data-i18n(?:-aria)?="([^"]+)"/g)) {
    if (!keys.has(m[1])) keys.set(m[1], []);
    keys.get(m[1]).push('index.html');
  }
  return keys;
}

// 문구가 아닌 키(한글이 전혀 없는 것)는 사전에 넣지 않는다.
export const needsEntry = (k) => /[가-힣]/.test(k);
