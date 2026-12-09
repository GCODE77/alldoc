// 라이선스 원문 모음 파일 생성 (한 번 실행해서 src/assets/licenses 에 저장한 결과물을 커밋 대상으로 둔다).
// 사용: node tests/spike/collect_licenses.cjs <npm pack 해제 폴더(x_이름/package)들이 있는 폴더>
// ExcelJS 브라우저 번들에 들어간 패키지 목록은 소스맵(dist/exceljs.min.js.map) 기준이다. 설치되지 않은 패키지의 버전은
// 번들에 쓰인 버전이 아니라 조회 시점의 최신 배포본이다(미확인).
const fs = require('fs');
const path = require('path');
const packDir = process.argv[2];
const OUT = path.resolve('src/assets/licenses');

function readLicense(pkgDir) {
  const f = fs.readdirSync(pkgDir).find((x) => /^(license|licence|copying)/i.test(x));
  return f ? fs.readFileSync(path.join(pkgDir, f), 'utf8').trim() : null;
}
function meta(pkgDir) {
  const j = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  const lic = j.license || JSON.stringify(j.licenses);
  const au = typeof j.author === 'string' ? j.author : j.author && j.author.name;
  return { name: j.name, version: j.version, license: lic, author: au, repo: (j.repository && (j.repository.url || j.repository)) || '' };
}
function section(pkgDir, note) {
  const m = meta(pkgDir);
  const text = readLicense(pkgDir);
  let s = '==== ' + m.name + ' ' + m.version + ' | ' + m.license + (note ? ' | ' + note : '') + '\n';
  s += text ? text + '\n' : '(패키지에 라이선스 파일이 없다. package.json 표기: license ' + m.license + (m.author ? ', author ' + m.author : '') + (m.repo ? ', repository ' + m.repo : '') + ')\n';
  return s + '\n';
}

// 1) ExcelJS 번들
const map = JSON.parse(fs.readFileSync('node_modules/exceljs/dist/exceljs.min.js.map', 'utf8'));
const names = new Set();
for (const x of map.sources) {
  const r = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(x.replace(/\\/g, '/'));
  if (r) names.add(r[1]);
}
let out = 'ExcelJS 4.4.0 브라우저 번들(dist/exceljs.min.js)에 포함된 패키지 ' + names.size + '개의 라이선스 원문 모음.\n';
out += '목록은 번들 소스맵 기준이다. 이 프로젝트에 설치된 패키지는 설치된 버전, 설치되지 않은 패키지(번들 도구 패키지)는 조회 시점 최신 배포본의 라이선스 파일이며 번들에 쓰인 정확한 버전은 미확인이다.\n';
out += 'jszip 은 MIT OR GPL-3.0-or-later 이중 라이선스 중 MIT 를 선택한다.\n\n';
let n = 0;
for (const p of [...names].sort()) {
  const cand = [path.join('node_modules/exceljs/node_modules', p), path.join('node_modules', p), packDir && path.join(packDir, 'x_' + p, 'package')].filter(Boolean);
  const dir = cand.find((d) => fs.existsSync(path.join(d, 'package.json')));
  if (!dir) { out += '==== ' + p + ' (라이선스 원문을 구하지 못함)\n\n'; continue; }
  out += section(dir, dir.includes('x_') ? '버전 미확인(최신 배포본 기준)' : '');
  n++;
}
// ExcelJS 자신
out = section('node_modules/exceljs', '') + out;
fs.writeFileSync(path.join(OUT, 'exceljs-bundle.LICENSE'), out);
console.log('exceljs-bundle.LICENSE', names.size, '개 중 원문 확보', n);

// 2) fast-formula-parser 와 번들되는 의존 패키지
let o2 = 'fast-formula-parser 1.0.19 와 번들에 들어가는 의존 패키지(bahttext, bessel, chevrotain, jstat, regexp-to-ast)의 라이선스 원문 모음.\n';
o2 += 'fast-formula-parser 안의 ssf 폴더(SheetJS SSF 계열, Apache-2.0)는 패키지 안에 포함되어 있으며 해당 폴더의 LICENSE 를 함께 수록한다.\n\n';
for (const p of ['fast-formula-parser', 'bahttext', 'bessel', 'chevrotain', 'jstat', 'regexp-to-ast']) o2 += section(path.join('node_modules', p), '');
// ssf 폴더는 SheetJS SSF(Apache-2.0)이며 폴더에 라이선스 파일이 없다. 파일 머리말의 저작권 표기와 SheetJS 의 Apache-2.0 원문(xlsx 패키지 LICENSE)을 수록한다.
o2 += '==== fast-formula-parser/ssf | ssf.js (C) 2013-present SheetJS, Apache-2.0 (폴더에 라이선스 파일이 없어 같은 저작권자의 xlsx 패키지 LICENSE 원문을 수록)' + String.fromCharCode(10) + fs.readFileSync('node_modules/xlsx/LICENSE', 'utf8') + String.fromCharCode(10);
fs.writeFileSync(path.join(OUT, 'formula-parser-bundle.LICENSE'), o2);
console.log('formula-parser-bundle.LICENSE 작성');
