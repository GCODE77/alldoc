# reports/stage1_spike.md 1단계 저장 방식 확정 스파이크 (1-A)

실행일 2026-12-09, 담당 김순자(sonnet). 재현: `node tests/spike/spike_pdfjs.mjs` (샘플은 `npm run samples:pdf`로 생성)

## 시험 대상

pdfjs-dist 6.5.438 (Node legacy 빌드). pdf.js 내장 편집 저장 경로인 `annotationStorage` + `saveDocument()`를 직접 호출해 FreeText, Highlight, Ink 저장을 시험했다. 시험 PDF는 한글 본문 샘플 samples/pdf/ko_text.pdf.

## 결과 (스크립트 출력 그대로 요약)

| 항목 | 결과 |
|---|---|
| 편집기 종류 열거 | FREETEXT 3, HIGHLIGHT 9, STAMP 13, INK 15, POPUP 16, SIGNATURE 101, COMMENT 102 (SIGNATURE 존재 확인) |
| annotationStorage에 FreeText, Highlight, Ink 값 넣기 | 모두 성공 (첫 Ink 시도는 paths 형식이 달라 "paths.lines is not iterable" 오류, 형식을 고쳐 재시도해 성공. 실패 기록) |
| saveDocument | 성공 (13218 바이트) |
| 저장 후 getAnnotations | FreeText(내용 "한글 텍스트 abc" 보존, **hasAppearance false**), Highlight(hasAppearance true), Ink(hasAppearance true) |
| 한글 FreeText가 페이지 글자로 추출되는가 | 아니오 (getTextContent에 없음) |
| FreeText 글꼴 | 저장 바이트에서 Helvetica 참조 확인 |

## 판정

1. 한글 텍스트를 pdf.js 방식(FreeText)으로 저장하면 외형 스트림이 없고 글꼴이 Helvetica라 한글 글자 표시를 보장할 수 없고, 글자 추출도 되지 않는다. 오너 지시(저장 후 다시 열어 글자가 실제로 보이는지, 텍스트 추출 일치)를 충족하지 못한다. 근거 수치는 위 표.
2. 따라서 방식은 pdf.js는 보기만, 저장은 pdf-lib(한글 글꼴 임베딩)로 확정한다(research.md 결정 24).
3. 형광펜은 pdf.js 저장도 성공했으나, 한 가지 방식으로 통일하기 위해 pdf-lib로 Highlight 주석을 직접 쓴다(외형 스트림 포함).

## 시험하지 못한 것 (미확인)

* 브라우저에서 pdf.js 편집기 UI(PDFViewer 임베드)를 실제로 조작하는 시험은 하지 않았다. 위 결과는 저장 경로(annotationStorage, saveDocument)만 시험한 것이다.
* 서명(SIGNATURE 101, STAMP 13) 저장: 스탬프 저장에 브라우저의 이미지 객체가 필요해 Node에서 시험할 수 없었다. 서명 편집기 UI를 pdfjs-dist로 임베드해 쓸 수 있는지는 모른다. 서명은 자체 서명판(손가락 그리기)과 pdf-lib 이미지 삽입으로 구현했다(plan.md 1-B에 정해 둔 대안).
* FreeText 외형이 없는 파일을 다른 PDF 앱이 어떻게 보여 주는지는 확인하지 못했다(pdf.js의 hasAppearance 값만 확인).
