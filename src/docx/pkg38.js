// 38A 꾸러미 상태 사진찍기/되돌리기: 되돌리기(Ctrl+Z)가 본문뿐 아니라 머리글/바닥글 파트, 구역 끝 sectPr,
// 관계 파일(document.xml.rels), [Content_Types].xml 까지 함께 되돌리게 한다. DOM 없음(노드 시험).
import { parseXml, serializeXml, getAttr, localName } from '../mindmap/xmlmini.js';

const ser = (el) => serializeXml({ prolog: '', root: el, epilog: '' });
const kids = (el, n) => el.children.filter((c) => c.type === 'el' && localName(c.name) === n);

export function installPkg38(pkg, H) {
  const { relsDoc, ctypes, rels } = H;
  const zip = pkg.zip;
  const origFiles = new Set(Object.keys(zip.files));
  pkg.saveCount = 0;
  const save0 = pkg.save;
  pkg.save = async (blocks) => { const r = await save0(blocks); pkg.saveCount++; return r; };

  let last = null;
  // 지금 상태. 바뀐 것이 없으면 앞서 찍은 것을 그대로 돌려준다(되돌리기 단계마다 같은 객체를 나눠 쓴다)
  pkg.snapState = () => {
    const s = {
      sect: pkg.sect ? ser(pkg.sect) : null,
      hf: { ...pkg.hf },
      hfPart: pkg.hfPart ? { ...pkg.hfPart } : null,
      hfx: pkg.hfx ? [...pkg.hfx] : [],
      hrels: pkg.hrels ? [...pkg.hrels] : [],
      relsXml: serializeXml(relsDoc),
      ctXml: ctypes ? serializeXml(ctypes) : null,
    };
    s.key = JSON.stringify(s);
    if (last && last.key === s.key) return last;
    s.dirtyPage = !!pkg.dirtyPage;
    s.relsDirty = !!pkg.relsDirty;
    s.ctDirty = !!pkg.ctDirty;
    s.saveCount = pkg.saveCount;
    last = s;
    return s;
  };

  pkg.restoreState = (s) => {
    if (!s) return false;
    const cur = pkg.snapState();
    if (cur.key === s.key) return false;
    const savedSince = s.saveCount !== pkg.saveCount;
    // 저장할 때 새로 단 그림·링크 관계는 캐시(imgRel, linkRels)가 그 번호를 쓰므로 남긴다
    const keepIds = new Set([...pkg.imgRel.values()].map((x) => x.rid).concat([...pkg.linkRels.values()]));
    const keepRels = kids(relsDoc.root, 'Relationship').filter((r) => keepIds.has(getAttr(r, 'Id')));
    const keepDefaults = ctypes ? kids(ctypes.root, 'Default') : [];
    const rd = parseXml(s.relsXml);
    relsDoc.prolog = rd.prolog; relsDoc.root = rd.root; relsDoc.epilog = rd.epilog;
    const have = new Set(kids(relsDoc.root, 'Relationship').map((r) => getAttr(r, 'Id')));
    let added = 0;
    for (const r of keepRels) if (!have.has(getAttr(r, 'Id'))) { relsDoc.root.selfClosing = false; relsDoc.root.children.push(r); added++; }
    rels.clear();
    for (const r of kids(relsDoc.root, 'Relationship')) rels.set(getAttr(r, 'Id'), { id: getAttr(r, 'Id'), type: getAttr(r, 'Type'), target: getAttr(r, 'Target'), mode: getAttr(r, 'TargetMode') || 'Internal' });
    if (ctypes && s.ctXml) {
      const cd = parseXml(s.ctXml);
      ctypes.prolog = cd.prolog; ctypes.root = cd.root; ctypes.epilog = cd.epilog;
      const exts = new Set(kids(ctypes.root, 'Default').map((d) => (getAttr(d, 'Extension') || '').toLowerCase()));
      for (const d of keepDefaults) if (!exts.has((getAttr(d, 'Extension') || '').toLowerCase())) { ctypes.root.selfClosing = false; ctypes.root.children.unshift(d); added++; }
    }
    // 되돌린 뒤에는 쓰이지 않는 새 머리글 파트: 이미 저장해서 zip 에 들어갔으면 뺀다(내용 형식 없는 파트가 남지 않게)
    const snapParts = new Set([...s.hfx.map((x) => x[0]), ...s.hrels.map((x) => x[0])]);
    for (const p of [...(pkg.hfx ? pkg.hfx.keys() : []), ...(pkg.hrels ? pkg.hrels.keys() : [])]) {
      if (!snapParts.has(p) && !origFiles.has(p) && zip.file(p)) zip.remove(p);
    }
    pkg.sect = s.sect ? parseXml(s.sect).root : null;
    pkg.hf = { ...s.hf };
    pkg.hfPart = s.hfPart ? { ...s.hfPart } : undefined;
    if (pkg.hfx) { pkg.hfx.clear(); for (const [k, v] of s.hfx) pkg.hfx.set(k, v); }
    if (pkg.hrels) { pkg.hrels.clear(); for (const [k, v] of s.hrels) pkg.hrels.set(k, v); }
    // 저장을 한 번 거쳤으면 zip 안 파일이 이미 바뀌었으므로 다음 저장에서 모두 다시 쓴다
    pkg.dirtyPage = s.dirtyPage || savedSince;
    pkg.relsDirty = s.relsDirty || savedSince || added > 0;
    pkg.ctDirty = s.ctDirty || savedSince || added > 0;
    last = null;
    return true;
  };
}
