// t() 를 가리는 지역 변수 점검(간단한 줄 단위 검사). i18n 을 불러오는 src 파일에서 t 라는 이름의 선언이 있으면 알려 준다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PATS = [
  /\b(?:const|let|var)\s+t\b/,
  /\b(?:const|let|var)\s+\{[^}]*\bt\b[^}]*\}\s*=/,
  /\b(?:const|let|var)\s+\[[^\]]*\bt\b[^\]]*\]\s*=/,
  /\(\s*(?:[\w.,\s={}[\]]*,\s*)?t\s*(?:=[^,)]*)?(?:,[^()]*)?\)\s*=>/,
  /\bt\s*=>/,
  /function\s*\w*\s*\([^)]*\bt\b(?!\s*\()[^)]*\)/,
  /catch\s*\(\s*t\s*\)/,
  /for\s*\(\s*(?:const|let|var)\s+t\b/,
  /^\s*(?:async\s+)?\w+\s*\([^)]*\bt\b(?!\s*\()[^)]*\)\s*\{/,
];
const IMPORT_T = /import\s*\{[^}]*\bt\b[^}]*\}\s*from\s*'[^']*i18n/;

function walk(d, out) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'assets' && e.name !== 'locales') walk(p, out);
    } else if (p.endsWith('.js')) out.push(p);
  }
  return out;
}

export function findShadows() {
  const hits = [];
  for (const f of walk(path.join(ROOT, 'src'), [])) {
    const s = fs.readFileSync(f, 'utf8');
    if (!IMPORT_T.test(s)) continue;
    const lines = s.split('\n');
    // 문자열(t('...') 의 글자)은 지우되 t 호출 자체는 보이게 둔다
    const code = lines.map((line) => line.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, (m, off, all) => (/(^|[^\w.$])t\($/.test(all.slice(0, off)) ? "'x'" : "''")).replace(/\/\/.*$/, ''));
    const indent = (l) => l.length - l.trimStart().length;
    const CALL = /(^|[^\w.$])t\(/;
    lines.forEach((line, i) => {
      if (!PATS.some((p) => p.test(code[i]))) return;
      // 가려진 범위(선언한 줄과 그 아래 같거나 더 깊은 들여쓰기 줄)에서 t( 를 부르면 문제다
      const n = indent(line);
      const decl = /^\s*(?:const|let|var)\s/.test(line);
      let bad = CALL.test(code[i].replace(/^[^]*?(\bt\b\s*(=>|\)|=|,|of\b))/, ''));
      for (let j = i + 1; j < lines.length && !bad; j++) {
        if (lines[j].trim() && (decl ? indent(lines[j]) < n : indent(lines[j]) <= n)) break;
        if (CALL.test(code[j])) bad = true;
      }
      if (bad) hits.push(path.relative(ROOT, f).split(path.sep).join('/') + ':' + (i + 1) + ': ' + line.trim().slice(0, 140));
    });
  }
  return hits;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const h = findShadows();
  console.log(h.join('\n') || 'no shadows');
}
