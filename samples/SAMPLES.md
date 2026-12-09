# samples/SAMPLES.md 샘플 목록 (0단계)

생성: `samples/make_samples.py` (python 표준 라이브러리만 사용, 실행 `npm run samples`). 모두 직접 생성한 파일이며 외부 문서와 개인정보는 없다. 시험 결과는 reports/stage0.md.

| 파일 | 형식 | 생성 방법 | 기대 내용 | 기대 편집 결과 / 판정 |
|---|---|---|---|---|
| txt/en_ascii.txt | TXT | 직접 작성 | 영문 3줄 | 열기, 수정, 저장, 재열기 내용 일치 |
| txt/ko_utf8.txt | TXT | 직접 작성 | 한글 UTF-8 3줄 | 위와 같음 |
| txt/ko_long_utf8.txt | TXT | 스크립트 생성 | 한글 5000줄(약 310KB) | 위와 같음 |
| txt/ko_cp949.txt | TXT | cp949 인코딩 | ko_utf8과 같은 문장 | 읽기 성공, 저장은 UTF-8 안내 |
| txt/ko_crlf_bom.txt | TXT | BOM + CRLF | ko_utf8과 같은 문장 | BOM 제거, CRLF 유지 |
| txt/empty.txt | TXT | 빈 파일 | 0 바이트 | 열기 성공, 저장 시 0 바이트 |
| mismatch/fake_pdf.txt | 불일치 | PDF 시그니처를 .txt 이름으로 | PDF 내용 | 열기 거절 (확장자 .txt, 내용 PDF) |
| mismatch/fake_xlsx.pdf | 불일치 | xl/workbook.xml 포함 zip을 .pdf 이름으로 | xlsx 내용 | 열기 거절 |
| mismatch/fake_pptx.xlsx | 불일치 | ppt/presentation.xml 포함 zip을 .xlsx 이름으로 | pptx 내용 | 열기 거절 |
| mismatch/fake_hwp.hwpx | 불일치 | OLE 시그니처를 .hwpx 이름으로 | OLE 내용 | 열기 거절 |
| mismatch/binary_noise.txt | 불일치 | 난수 바이트(고정 시드)를 .txt 이름으로 | 바이너리 | 열기 거절 |
| detect_ok/ok.pdf, ok.xlsx, ok.pptx, ok.hwpx, ok.hwp | 형식 판별 전용 | 시그니처와 zip 구조만 갖춘 최소 파일 | 실제 문서가 아님 | 형식 판별 통과, 자리 표시 화면 표시 |

주의: detect_ok 파일은 뷰어 시험용 실제 문서가 아니다. 실제 PDF, xlsx, pptx 샘플은 1단계 이후 단계에서 만들고, 실제 한글 HWPX와 HWP 샘플은 오너 제공이 필요하다(미확보, 3단계 착수 조건).

## 1단계 PDF 샘플 (samples/pdf, 생성: `npm run samples:pdf` = samples/make_pdf_samples.mjs)

| 파일 | 내용 | 기대 |
|---|---|---|
| ko_text.pdf | 1쪽, 한글 본문 21줄(나눔고딕 전체 임베딩) | 열기 성공, 4종 편집 저장 재열기 일치 |
| en_text.pdf | 1쪽, 영문 본문(Helvetica, 글꼴 비임베디드) | 위와 같음 |
| image_only.pdf | 1쪽, 글자 없이 그림만(스캔 문서 모양) | 위와 같음 |
| pages25.pdf | 25쪽 | 위와 같음, 편집 항목은 1쪽부터 4쪽에 나눠 넣음 |
| landscape.pdf | 1쪽, 가로 842x595 | 위와 같음 |
| large_20mb.pdf | 1쪽, 압축되지 않는 난수 그림 포함, 21,955,074 바이트 | P1 첫 쪽 10초 이내 |

깨진 PDF 3종(머리말만, 잘림, 쓰레기 데이터)은 시험 코드(tests/browser/stage1.js)가 즉석에서 만든다.

## 2단계 xlsx 샘플 (samples/xlsx, 생성: `npm run samples:xlsx` = samples/make_xlsx_samples.mjs)

기대값은 생성 시점에 samples/xlsx/expected.json 에 기록한다(original은 처음 값, edits는 시험이 화면에서 할 편집, after는 편집 후 기대값이며 수식 영향 셀 값은 손으로 계산해 적음). 시험은 저장 결과를 앱과 무관한 tests/lib/verify_xlsx.js(JSZip과 XML 직접 해석)로 읽어 셀 단위로 대조한다.

| 파일 | 내용 | 편집 | 기대 |
|---|---|---|---|
| simple_table.xlsx | 시트 표, 헤더 1줄과 데이터 10줄 | B3 를 77, A12 를 메론 | 열기, 저장, 재열기 일치 |
| korean_sheet.xlsx | 시트 이름 "매출 현황"(공백 포함)과 "비고" | B3, 비고 A2 | 위와 같음 |
| formulas.xlsx | 20개 함수 수식 1건씩(F1부터 F20)과 5단 체인(H1부터 H5), 캐시 값 포함 | A1 을 100 | 영향 셀 11개가 재계산 값과 일치 |
| multi_sheet.xlsx | 시트 3개, 시트 간 참조 수식 | 입력 A2 를 10 | 합계 15, 입력 B1 30 |
| merged.xlsx | 병합 2건(A1:D1, A3:A4), 채움색 | C2 를 99 | 병합과 채움색 유지 |
| numfmt_date.xlsx | 사용자 숫자 서식, 퍼센트, 날짜 yyyy-mm-dd, 통화 | A1, E1 | 값 일치, 서식 유지 |
| features.xlsx | 서식 보존 비교용: 글꼴, 채움, 테두리, 틀 고정, 조건부 서식, 유효성, 메모, 이름 정의, 차트(직접 끼워 넣음) | B2 를 15 | 보존 항목 표(reports/stage2.md) |
| large_5mb.xlsx | 30,500행 x 7열 난수(고정 시드), 5,319,590 바이트 | 마지막 행 편집 | P2 열기 시간, 마지막 행 표시 |

깨진 xlsx(잘림, 난수, 내용이 깨진 zip, 시트 없음)는 시험 코드가 즉석에서 만든다.

## 4단계 pptx 샘플 (samples/pptx, 생성: `npm run samples:pptx` = samples/make_pptx_samples.mjs, PptxGenJS 사용)

기대값(expected.json)은 생성 입력에서 기록한다(슬라이드 수, 이미지 수, 슬라이드별 문단, 수정 목록, 수정 후 문단). 저장 결과 해석은 앱과 다른 방법인 tests/lib/verify_pptx.js 가 한다. 모두 PptxGenJS가 만든 파일이며 실제 PowerPoint로 만든 파일이 아니다(실제 파일 샘플은 미확보, 한계로 기록).

| 파일 | 내용 | 수정 |
|---|---|---|
| text_only.pptx | 3장, 글자만(제목, 글머리 목록, 본문) | 1장 둘째 문단을 "Q4 report & outlook <final>", 2장 셋째 문단을 한글로 |
| with_images.pptx | 2장, PNG 3개(1장에 2개, 2장에 1개) | 2장 캡션 |
| with_table.pptx | 2장, 3x3 표 | 표 칸 2개 |
| korean_many.pptx | 5장, 맑은 고딕 한글 다수(긴 문장 줄바꿈 포함) | 1장 제목, 5장 문구(& 포함) |
| slides12.pptx | 12장 | 1장 본문, 12장 제목 |

깨진 pptx(잘림, 난수, 시트 없는 구조, 구조 없는 zip)는 시험 코드가 즉석에서 만든다.

## 9단계 마크다운·HTML 샘플 (samples/md, samples/html, 손으로 만든 합성 파일)

| 파일 | 내용 |
|---|---|
| md/basic.md | 제목, 목록, 코드 블록, 표(정렬), 인용, 수평선, 링크 |
| md/korean_crlf.md | 한글, CRLF, 표 |
| md/malicious.md | 원시 script/onerror, javascript: 링크, data:text/html 링크, 외부·상대 그림, data:image 그림 |
| html/simple.html | 간단한 한글 문서 |
| html/styled_table.html | CRLF, style, 표, data:image 그림 |
| html/malicious.html | script(head/body/svg), onload/onerror, meta refresh, base, javascript: 링크(엔티티 우회 포함), 폼, iframe, 외부 그림·배경 |

## 10단계 EPUB 샘플 (samples/epub, 생성: `node scripts/make_epub_samples.mjs`, 모두 직접 지어 쓴 합성 파일)

글은 모두 이 저장소를 위해 새로 쓴 한국어/영어 문장이고 그림은 코드로 만든 작은 PNG 다(저작권·출처 문제 없음, 구텐베르크 등 외부 책은 넣지 않음). expected.json 에 장 수, 목차 수, 첫 장 문단이 있다.

| 파일 | 내용 | 시험 |
|---|---|---|
| epub/nav3_ko.epub | EPUB3, nav.xhtml, 한글 4장, 목차 5개(2장 아래 하위 항목), 2장은 XHTML 1.1 DOCTYPE 와 &nbsp; &mdash; 엔티티, em, br, 3장은 &amp; &lt; &gt;, 책 CSS 포함 | 열기, 목차, 수정 저장 |
| epub/ncx2_en.epub | EPUB2, toc.ncx 만(nav 없음), 영어 3장, 목차 4개(중첩), 파일 이름에 공백(href 는 %20) | 열기, 목차, 수정 저장 |
| epub/image3.epub | EPUB3, 표지 그림과 본문 그림(figure), 3장, 장 사이 링크 | 그림 blob 변환, 수정 저장 |
| epub/hostile.epub | script, onclick, javascript: 링크, 외부 그림, iframe, svg 안 script, style 속성, head 의 style/link/script, 장 사이 링크(#조각) | 화면에서 실행·외부 요청 0건 |

압축폭탄 epub(0으로 채운 64MB 장, 항목 3500개, 거짓 선언)은 tests/epub.test.js 가 즉석에서 만들어 assertZipSafe 가 거절하는지 본다.
