// 39A 저장 정리: 그림 워터마크를 넣었다가 되돌리면 그림 파일(word/media/watermarkN.*)이 zip 에 남는다.
// 저장(zip 만들기) 직전에 꾸러미의 어떤 관계(.rels)도 가리키지 않는 그런 새 그림 파일만 뺀다. 원래 있던 파일은 건드리지 않는다. DOM 없음.

// rels 파일 경로와 Target -> zip 안 경로
export function resolveTarget(relsPath, target) {
  const tg = String(target || '').split('#')[0];
  if (!tg) return '';
  let parts;
  if (tg.startsWith('/')) parts = tg.slice(1).split('/');
  else {
    const dir = relsPath.replace(/_rels\/[^/]*$/, '');
    parts = (dir + tg).split('/');
  }
  const out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
}

// 모든 .rels 의 내부 대상 경로 모음(소문자)
export async function referencedParts(zip) {
  const set = new Set();
  for (const name of Object.keys(zip.files)) {
    if (!/\.rels$/i.test(name) || zip.files[name].dir) continue;
    const xml = await zip.file(name).async('string');
    const re = /<Relationship\b[^>]*>/g;
    let m;
    while ((m = re.exec(xml))) {
      const tag = m[0];
      if (/\bTargetMode\s*=\s*"External"/i.test(tag)) continue;
      const t = /\bTarget\s*=\s*"([^"]*)"/.exec(tag);
      if (t) set.add(resolveTarget(name, decodeURI(t[1].replace(/&amp;/g, '&'))).toLowerCase());
    }
  }
  return set;
}

export const isWatermarkMedia = (name) => /^word\/media\/watermark\d+\.(png|jpe?g|gif)$/i.test(name);

// 쓰이지 않는 새 워터마크 그림을 뺀다. 뺀 경로 목록을 돌려준다
export async function pruneWatermarkMedia(zip, origFiles, held = null) {
  const cand = Object.keys(zip.files).filter((n) => isWatermarkMedia(n) && !origFiles.has(n));
  if (!cand.length) return [];
  const refs = await referencedParts(zip);
  const gone = cand.filter((n) => !refs.has(n.toLowerCase()));
  for (const n of gone) { if (held) held[n] = zip.files[n]; zip.remove(n); }
  return gone;
}

export function installPkg39(pkg) {
  const zip = pkg.zip;
  const origFiles = new Set(Object.keys(zip.files));
  const origObj = { ...zip.files };
  // 저장한 뒤 되돌리면 원래 있던 머리글·관계 파트가 zip 에 고친 채 남는다. 되돌린 상태에서 그 파트를 고친 기록이 없으면
  // 원래 zip 항목(압축 바이트 그대로)으로 돌려놓는다. 그래야 남은 워터마크 그림을 가리키는 관계도 사라진다
  const restore0 = pkg.restoreState;
  if (restore0) {
    pkg.restoreState = (s) => {
      const before = [...(pkg.hfx ? pkg.hfx.keys() : []), ...(pkg.hrels ? pkg.hrels.keys() : [])];
      const r = restore0(s);
      if (r) {
        for (const p of before) {
          const still = (pkg.hfx && pkg.hfx.has(p)) || (pkg.hrels && pkg.hrels.has(p));
          if (!still && origFiles.has(p) && origObj[p]) zip.files[p] = origObj[p];
        }
      }
      return r;
    };
  }
  const gen0 = zip.generateAsync.bind(zip);
  // 저장 결과에서만 뺀다: 만든 뒤 zip 항목을 되돌려 두어, 다시 하기(Ctrl+Y)로 관계가 돌아와도 그림이 남아 있게 한다
  zip.generateAsync = async (...args) => {
    const held = {};
    const gone = await pruneWatermarkMedia(zip, origFiles, held);
    pkg.prunedMedia = gone;
    try { return await gen0(...args); } finally { for (const n of gone) if (!zip.files[n]) zip.files[n] = held[n]; }
  };
}
