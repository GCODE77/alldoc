# 15단계 PDF -> 한글(HWPX) 변환 구현 보고

작성: Sonnet 구현자 / 2026-12-10 / 커밋·푸시·APK 빌드 안 함, samples_private 건드리지 않음

## 결과
* `npm test`: 353개 중 353 통과 (기존 346 + 신규 7, tests/pdf2hwpx.test.js). `npm run build`, `npm run check:licenses` 통과. 새 의존성 없음(jszip 재사용).

## 구현
* `src/pdf/pdf2hwpx.js` (DOM 없음)
  * 추출: pdf.js getTextContent 조각을 y 로 줄 묶기(높이의 0.5배 이내 같은 줄), 줄 안은 x 순, 조각 사이 간격이 글자 높이의 0.25배 넘으면 공백. 줄 사이 간격이 본문 높이의 1.7배를 넘으면 새 문단. 2쪽부터 첫 문단에 pageBreak="1"(글자 없는 쪽은 빈 문단에 pageBreak).
  * 글자가 하나도 없으면(스캔본) userMessage 가 달린 오류: "이 PDF에는 옮길 글자가 없습니다. 스캔한 그림 PDF는 글자 인식(OCR)을 지원하지 않아 변환할 수 없습니다."
  * HWPX 작성: mimetype(맨 앞, STORE), version.xml, META-INF/container.xml, META-INF/manifest.xml, Contents/content.hpf, header.xml(글꼴 함초롬바탕, 맑은 고딕 7개 언어 묶음, charPr/paraPr/style 각 1개, borderFill 2개), section0.xml(hp:p/hp:run/hp:t, 첫 문단에 secPr = A4, 여백은 synth_table.hwpx 와 같은 값), settings.xml, Preview/PrvText.txt. 구조는 samples/hwpx/synth_table.hwpx 를 따랐고 rhwp 전용 항목(rhwp-byte-alpha 등)은 넣지 않음.
  * XML 이스케이프(& < > "), 제어문자·짝 없는 서로게이트 제거, 탭·줄바꿈은 공백.
* `src/pdf/pdfview.js`: 도구 막대에 "한글로 변환"(id pdf-to-hwpx-btn, 높이 44 실측). 진행 표시, 완료 시 안내("그림과 표 모양은 옮겨지지 않습니다")와 "변환 파일 저장" 단추(기존 exportFile), 오류는 붉은 안내. `src/main.js` makeHooks 에 `openAsTab` 추가(결과를 `이름_converted.hwpx` 로 새 탭 열기, 기존 열기 검증을 그대로 통과). `btnicons.js` 에 '한글로 변환': '🔁', style.css 소량.

## 시험
* ko_text, en_text, pages25: 변환 결과 글자(공백 제외)가 pdf.js 원문 글자와 정확히 일치(누락 0, 추가 0), 쪽 나눔 수 = 쪽 수 - 1, zip 첫 항목 mimetype·무압축(로컬 헤더 압축방식 0), 필수 항목 존재, 문단 id 중복 없음, 태그 짝, 글꼴 이름 포함.
* image_only: 안내 문구로 거절. 이스케이프·제어문자·빈 목록·이름 규칙.
* "다시 열기": rhwp WASM 은 node 에서 돌리지 않았고, node 에서는 section0.xml 파싱으로 확인. 실제 재열기는 브라우저에서 확인.

## 실제 브라우저 확인 (개발 서버 5180)
* ko_text.pdf 열고 "한글로 변환" 클릭 -> 새 탭 `ko_text_converted.hwpx` 열림, 한글 뷰어(rhwp)가 HWPX 1쪽으로 인식해 쪽 보기에 글자 정상 표시. 안내문과 저장 단추 표시.

## 한계와 주의
* **한컴 한글 프로그램에서 열리는지는 확인하지 않았다(미검증).** rhwp 뷰어에서만 확인. 한컴이 엄격히 보는 요소(linesegarray 생략, 최소 스타일 세트 등)는 실제 한글에서 경고가 날 수 있다. 오너 확인 필요.
* 글꼴 크기는 10pt 고정, 굵기·색·표·그림·머리말·다단 등 서식은 옮기지 않는다. 문단은 줄 간격 휴리스틱이라 목록·표가 있는 PDF 는 문단이 어긋날 수 있다. 줄 끝 하이픈 분리 단어를 합치지 않는다. 읽기 순서가 이상한 PDF(다단 등)는 y 순서대로 섞인다.
* OCR 미지원(글자 없는 PDF 는 안내만). 변환은 메인 스레드에서 진행해 매우 긴 PDF 는 잠시 느릴 수 있다. 개인 PDF, 실제 Android WebView 는 시험하지 않았다.
