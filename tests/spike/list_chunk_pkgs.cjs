// 빌드 결과(소스맵 포함)의 청크별로 들어간 node_modules 패키지를 나열한다(라이선스 고지 누락 검사용).
// 사용: npx vite build --sourcemap --outDir dist_tmp && node tests/spike/list_chunk_pkgs.cjs dist_tmp
const fs = require('fs');
const dir = (process.argv[2] || 'dist_tmp') + '/assets/';
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js.map'))) {
  const m = JSON.parse(fs.readFileSync(dir + f, 'utf8'));
  const s = new Map();
  for (const x of m.sources) {
    const r = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(x.replace(/\\/g, '/'));
    if (r) s.set(r[1], (s.get(r[1]) || 0) + 1);
  }
  console.log(f, '소스', m.sources.length, '패키지', s.size);
  console.log([...s.keys()].sort().join(' '));
}
