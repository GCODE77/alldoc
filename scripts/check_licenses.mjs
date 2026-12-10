// 배포(production) 의존성 전체의 라이선스가 정책(MIT/Apache-2.0/BSD-2/BSD-3/ISC/0BSD/OFL)에 맞는지 검사한다.
// 정책 밖이면 종료 코드 1. 이중 라이선스(OR)는 허용 쪽이 하나라도 있으면 통과하고 선택한 쪽을 기록한다.
// 사용: node scripts/check_licenses.mjs [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const ALLOWED = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'OFL-1.1'];
const ALIAS = {
  'apache 2.0': 'Apache-2.0', 'apache-2': 'Apache-2.0', 'apache2': 'Apache-2.0', 'bsd': 'BSD-3-Clause',
  'bsd-2': 'BSD-2-Clause', 'bsd-3': 'BSD-3-Clause', 'bsd-3-clause-clear': 'BSD-3-Clause-Clear', 'ofl': 'OFL-1.1', 'ofl-1.0': 'OFL-1.0',
};
// 필드가 없거나 비표준이지만 사람이 직접 확인한 예외. 이유를 반드시 적는다.
// 정책 문구(MIT/Apache/BSD/ISC 등 관대한 허가형)의 취지에는 맞지만 허용 목록 표기와 다른 항목. 리드/오너 확인 대상이다.
// 키는 name@version. 버전이 바뀌면 예외가 사라져 다시 검사된다.
export const OVERRIDES = {
  'pako@1.0.11': { license: 'MIT', why: '표기 (MIT AND Zlib): Zlib 는 관대한 허가형. pdf-lib, jszip, fontkit 이 사용. 오너 확인 필요' },
  'argparse@3.0.4': { license: 'MIT', why: '표기 PSF-2.0: mammoth 와 markdown-it 의 CLI(bin) 전용 의존성이라 번들(dist)에 없음을 확인함(dist 검색 0건). 오너 확인 필요' },
  'big-integer@1.6.52': { license: 'MIT', why: '표기 Unlicense(퍼블릭 도메인 헌정): exceljs 의 unzipper 와 capacitor CLI 가 사용. 오너 확인 필요' },
  'graceful-fs@4.2.12': { license: 'MIT', why: '표기 BlueOak-1.0.0(관대한 허가형): Node 파일 도구, 브라우저 번들 아님. 오너 확인 필요' },
  'path-scurry@1.11.1': { license: 'MIT', why: '표기 BlueOak-1.0.0(관대한 허가형): @capacitor/cli 빌드 도구 전용, 앱에 포함되지 않음. 오너 확인 필요' },
  'chainsaw@0.1.0': { license: 'MIT', why: '표기 MIT/X11 는 MIT 와 같은 문구(X11 변형). exceljs unzipper 사용' },
  'khroma@2.1.0': { license: 'MIT', why: 'package.json 에 license 필드 없음. 패키지 안 license 파일이 MIT(Fabio Spampinato, Andrew Maney)임을 확인함. mermaid 11 이 사용. 오너 확인 필요' },
  '@univerjs/telemetry@0.25.1': { license: 'Apache-2.0', why: 'package.json 에 license 필드 없음. 패키지 안 LICENSE 파일과 소스 머리말이 Apache-2.0(DreamNum)임을 확인함. 내용은 서비스 식별자 선언뿐(네트워크 코드 없음). Univer 가 사용' },
  'robust-predicates@3.0.3': { license: 'MIT', why: '표기 Unlicense(퍼블릭 도메인 헌정): d3-delaunay 의 delaunator 가 사용하고 mermaid 11 의 d3 묶음에 포함. 오너 확인 필요' },
  'buffers@0.1.1': { license: 'MIT', why: 'package.json 에 license 필드 없음. 저장소 표기 MIT/X11(substack/node-buffers). exceljs unzipper 사용. 오너 확인 필요' },
};

function norm(id) {
  const t = String(id).trim().replace(/^\(|\)$/g, '').trim();
  return ALIAS[t.toLowerCase()] || t;
}

// SPDX 식을 평가: OR 은 하나만 허용돼도 통과(선택 기록), AND 는 모두 허용돼야 통과.
export function evalLicense(expr, allowed = ALLOWED) {
  const s = String(expr || '').trim();
  if (!s) return { ok: false, chosen: null, reason: '라이선스 표기 없음' };
  const orParts = s.replace(/[()]/g, ' ').split(/\s+OR\s+/i);
  const allowedSet = new Set(allowed);
  for (const part of orParts) {
    const ands = part.split(/\s+AND\s+/i).map(norm).filter(Boolean);
    if (ands.length && ands.every((x) => allowedSet.has(x))) {
      return { ok: true, chosen: ands.join(' AND '), reason: orParts.length > 1 ? 'OR 중 허용 쪽 선택' : '' };
    }
  }
  return { ok: false, chosen: null, reason: '정책 밖: ' + s };
}

function licenseOf(pkg) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => (typeof l === 'string' ? l : l.type)).filter(Boolean).join(' OR ');
  if (pkg.licenses && typeof pkg.licenses.type === 'string') return pkg.licenses.type;
  return '';
}

function resolveDir(fromDir, name) {
  let dir = fromDir;
  for (;;) {
    const cand = path.join(dir, 'node_modules', ...name.split('/'));
    if (fs.existsSync(path.join(cand, 'package.json'))) return cand;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

export function collect(root = ROOT) {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
  const seen = new Map(); // 실제 경로 -> 결과
  const missing = [];
  const queue = Object.keys(rootPkg.dependencies || {}).map((n) => ({ name: n, from: root, optional: false }));
  while (queue.length) {
    const { name, from, optional } = queue.shift();
    const dir = resolveDir(from, name);
    if (!dir) {
      if (!optional) missing.push(name);
      continue;
    }
    const real = fs.realpathSync(dir);
    if (seen.has(real)) continue;
    const pkg = JSON.parse(fs.readFileSync(path.join(real, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
    const key = pkg.name + '@' + pkg.version;
    const raw = OVERRIDES[key] ? OVERRIDES[key].license : licenseOf(pkg);
    const ev = evalLicense(raw);
    seen.set(real, { name: pkg.name, version: pkg.version, license: raw, ...ev, override: OVERRIDES[key]?.why || '' });
    for (const d of Object.keys(pkg.dependencies || {})) queue.push({ name: d, from: real, optional: false });
    for (const d of Object.keys(pkg.optionalDependencies || {})) queue.push({ name: d, from: real, optional: true });
  }
  return { results: [...seen.values()], missing };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { results, missing } = collect();
  const bad = results.filter((r) => !r.ok);
  const choices = results.filter((r) => r.ok && r.reason.startsWith('OR'));
  if (process.argv.includes('--json')) console.log(JSON.stringify({ results, missing }, null, 2));
  else {
    console.log('검사한 배포 의존성: ' + results.length + '개');
    for (const c of choices) console.log('  선택 기록: ' + c.name + '@' + c.version + ' (' + c.license + ') -> ' + c.chosen);
    for (const r of results.filter((x) => x.override)) console.log('  예외 기록: ' + r.name + '@' + r.version + ' - ' + r.override);
    for (const b of bad) console.error('  실패: ' + b.name + '@' + b.version + ' - ' + b.reason);
    for (const m of missing) console.error('  설치되지 않음(npm install 필요): ' + m);
  }
  if (bad.length || missing.length) process.exit(1);
  if (!process.argv.includes('--json')) console.log('라이선스 검사 통과');
}
