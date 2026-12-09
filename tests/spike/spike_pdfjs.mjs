// 1단계 스파이크 A: pdfjs-dist 의 saveDocument(주석 저장)와 편집기 종류를 Node 에서 시험한다.
// 실행: node tests/spike/spike_pdfjs.mjs
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFileSync } from 'node:fs';
const out = {};
out.version = pdfjs.version;
out.editorTypes = pdfjs.AnnotationEditorType;
const data = new Uint8Array(readFileSync('samples/pdf/ko_text.pdf'));
const doc = await pdfjs.getDocument({ data: data.slice(), useSystemFonts: false, verbosity: 0 }).promise;
const st = doc.annotationStorage;
const tryAdd = (key, val) => { try { st.setValue(key, val); return 'set ok'; } catch (e) { return 'ERR ' + e.message; } };
out.set = {};
out.set.freetext = tryAdd('pdfjs_internal_editor_0', { annotationType: 3, color: [0, 0, 0], fontSize: 14, value: '한글 텍스트 abc', pageIndex: 0, rect: [100, 600, 260, 620], rotation: 0, structTreeParentId: null });
out.set.highlight = tryAdd('pdfjs_internal_editor_1', { annotationType: 9, color: [255, 255, 0], opacity: 0.4, thickness: 12, quadPoints: [100, 700, 300, 700, 100, 680, 300, 680], outlines: [[100, 700, 100, 680, 300, 680, 300, 700]], pageIndex: 0, rect: [100, 680, 300, 700], rotation: 0, structTreeParentId: null });
out.set.ink = tryAdd('pdfjs_internal_editor_2', { annotationType: 15, color: [0, 0, 255], thickness: 2, opacity: 1, paths: { lines: [[100, 500, 120, 520, 140, 520, 160, 500]], points: [[100, 500, 160, 500]] }, pageIndex: 0, rect: [100, 495, 160, 525], rotation: 0, structTreeParentId: null });
let saved;
try { saved = await doc.saveDocument(); out.save = 'ok ' + saved.length; } catch (e) { out.save = 'ERR ' + e.message; }
if (saved) {
  const d2 = await pdfjs.getDocument({ data: saved.slice(), verbosity: 0 }).promise;
  const p = await d2.getPage(1);
  const ann = await p.getAnnotations();
  out.annots = ann.map((a) => ({ subtype: a.subtype, rect: a.rect, contents: a.contentsObj && a.contentsObj.str, hasAP: a.hasAppearance }));
  const t = await p.getTextContent();
  out.textHasFreeText = t.items.some((i) => i.str.includes('한글 텍스트'));
  // FreeText 서식 스트림의 폰트 확인(원시 바이트에서 /Helvetica 참조 여부)
  const raw = Buffer.from(saved).toString('latin1');
  out.freeTextUsesHelvetica = /\/FreeText[\s\S]{0,2000}Helvetica|Helvetica[\s\S]{0,2000}\/FreeText/.test(raw);
}
console.log(JSON.stringify(out, null, 1));
