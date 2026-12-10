// 홈 화면의 "새 워드", "새 엑셀": 빈 시작 문서를 만든다(DOM 비의존, node 시험 가능).
// 워드는 글자 수정만 지원하므로 고칠 수 있는 안내 문단 몇 개를 넣어 둔다. 엑셀은 빈 시트 하나.
import JSZip from 'jszip';
import { t } from '../common/i18n.js';
import { newDocName } from './templates.js';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function blankDocx() {
  const z = new JSZip();
  z.file('[Content_Types].xml', XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels', XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  const paras = [t('제목을 입력하세요'), t('여기에 내용을 적으세요.'), t('두 번째 문단입니다.'), t('세 번째 문단입니다.')];
  const body = paras.map((p, i) => '<w:p><w:r>' + (i === 0 ? '<w:rPr><w:b/><w:sz w:val="36"/></w:rPr>' : '') + '<w:t xml:space="preserve">' + esc(p) + '</w:t></w:r></w:p>').join('');
  z.file('word/document.xml', XML + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>');
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: DOCX_MIME });
}

export async function blankXlsx() {
  const ExcelJS = (await import('exceljs')).default; // 엑셀 조각과 함께 받는다(첫 화면 번들에 넣지 않는다)
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet(t('시트1'));
  const out = await wb.xlsx.writeBuffer();
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}

export const OFFICE_KINDS = {
  docx: { ext: 'docx', mime: DOCX_MIME, build: blankDocx },
  xlsx: { ext: 'xlsx', mime: XLSX_MIME, build: blankXlsx },
};

export async function buildOfficeDoc(kind, taken = []) {
  const k = OFFICE_KINDS[kind];
  if (!k) throw new Error('unknown kind: ' + kind);
  const bytes = await k.build();
  return { name: newDocName({ ext: k.ext }, taken), bytes, mime: k.mime };
}
