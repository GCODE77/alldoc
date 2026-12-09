// ExcelJS 브라우저 번들(dist/exceljs.min.js)에 들어간 node_modules 패키지 목록을 소스맵에서 뽑는다(라이선스 고지용).
const fs = require('fs');
const m = JSON.parse(fs.readFileSync('node_modules/exceljs/dist/'+(process.argv[2]||'exceljs.min.js')+'.map', 'utf8'));
const s = new Map();
for (const x of m.sources) {
  const r = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(x.replace(/\\/g, '/'));
  if (r) s.set(r[1], (s.get(r[1]) || 0) + 1);
}
console.log('소스 파일', m.sources.length, '패키지', s.size);
for (const p of [...s.keys()].sort()) {
  let lic = '?', ver = '?';
  try { const j = JSON.parse(fs.readFileSync('node_modules/exceljs/node_modules/' + p + '/package.json', 'utf8')); ver = j.version; lic = j.license; } catch (e) {
    try { const j = JSON.parse(fs.readFileSync('node_modules/' + p + '/package.json', 'utf8')); ver = j.version; lic = j.license || JSON.stringify(j.licenses); } catch (e2) { /* 없음 */ }
  }
  console.log(p, ver, lic, s.get(p) + '파일');
}
