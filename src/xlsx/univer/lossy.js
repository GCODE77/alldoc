// 원본 xlsx 에서 이 편집기가 저장 때 보존하지 못하는 요소를 미리 찾는다(DOM 없음).
// 저장은 "Univer 문서 -> 새 xlsx" 방식이라, 변환하지 못한 부분은 사라진다. 그래서 열 때 한 번 훑어서 저장 전에 알려 준다.
import JSZip from 'jszip';
import { listZipEntries } from '../../common/detect.js';

const MAX_SCAN_BYTES = 3_000_000; // 이보다 큰 시트 XML 은 본문 검사를 건너뛴다(이름 목록 검사만)

const count = (names, re) => names.filter((n) => re.test(n)).length;

// 돌려주는 값: [{ code, n }] (n 은 개수, 모르면 0)
export async function scanLossy(bytes) {
  const out = [];
  const names = listZipEntries(bytes);
  if (!names) return out;
  const add = (code, n) => { if (n > 0 || n === 0) out.push({ code, n }); };
  const charts = count(names, /^xl\/charts\/(chart|chartEx)\d+\.xml$/);
  if (charts) add('charts', charts);
  const media = count(names, /^xl\/media\/[^/]+$/);
  if (media) add('images', media);
  const pivots = count(names, /^xl\/pivotTables\/pivotTable\d+\.xml$/);
  if (pivots) add('pivots', pivots);
  if (names.some((n) => /^xl\/(slicers|timelines)\//.test(n))) add('slicers', 0);
  if (names.includes('xl/vbaProject.bin')) add('macros', 0);
  const ext = count(names, /^xl\/externalLinks\/externalLink\d+\.xml$/);
  if (ext) add('externalLinks', ext);
  if (names.some((n) => /^xl\/threadedComments\//.test(n))) add('threadedComments', 0);
  if (names.some((n) => /^xl\/ctrlProps\//.test(n))) add('formControls', 0);
  if (names.some((n) => /^xl\/embeddings\//.test(n))) add('embedded', 0);
  if (names.some((n) => /^xl\/richData\//.test(n))) add('cellImages', 0);
  if (names.some((n) => /^xl\/tables\/table\d+\.xml$/.test(n))) add('tables', count(names, /^xl\/tables\/table\d+\.xml$/));
  // 본문 검사: 도형/글상자(drawing), 스파크라인, 시트 보호
  const needBody = names.some((n) => /^xl\/(drawings\/drawing\d+|worksheets\/sheet\d+)\.xml$/.test(n));
  if (needBody) {
    let zip = null;
    try { zip = await JSZip.loadAsync(bytes); } catch { zip = null; }
    if (zip) {
      let shapes = 0; let spark = 0; let prot = 0; let wbProt = false;
      for (const n of names) {
        if (!/^xl\/(drawings\/drawing\d+|worksheets\/sheet\d+|workbook)\.xml$/.test(n)) continue;
        const f = zip.file(n);
        if (!f) continue;
        const size = (f._data && f._data.uncompressedSize) || 0;
        if (size > MAX_SCAN_BYTES) continue;
        let xml = '';
        try { xml = await f.async('string'); } catch { continue; }
        if (n.startsWith('xl/drawings/')) shapes += (xml.match(/<xdr:(sp|cxnSp)[ >/]/g) || []).length;
        else if (n === 'xl/workbook.xml') wbProt = /<workbookProtection\s[^>]*\block\w+="(?:1|true)"/.test(xml); // openpyxl 은 보호가 없어도 빈 요소를 적는다
        else {
          spark += (xml.match(/<x14:sparklineGroup[ >]/g) || []).length;
          if (/<sheetProtection\s[^>]*\bsheet="(?:1|true)"/.test(xml)) prot++;
        }
      }
      if (shapes) add('shapes', shapes);
      if (spark) add('sparklines', spark);
      if (prot || wbProt) add('protection', prot);
    }
  }
  return out;
}
