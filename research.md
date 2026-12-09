# research.md 통합 문서 편집기 (가칭)

작성: 김순자 (조사·계획 문서 담당)
작성일: 2026-12-09
상태: 초안, 적대적 검증 전, 오너 승인 전
조사 방법: 라이브러리 정보는 2026-12-09에 GitHub API, npm 레지스트리, 공식 문서 페이지에서 직접 읽은 값이다. 읽지 못한 값은 "미확인"으로 적었다. 코드는 쓰지 않았다.

## 1. 프로젝트 정의 및 사용 목적

폰에서 PDF, 한글(HWP/HWPX), PPT(pptx), 엑셀(xlsx), TXT 파일을 하나의 앱으로 열어 보고 편집하는 앱이다. 1차는 웹(PWA), 이후 다른 사람에게 배포할 안드로이드 APK(Capacitor로 웹 코드를 감싸는 방식 예정)다. 서버 없이 기기 안(브라우저)에서만 처리하여 문서가 외부로 나가지 않게 한다.

## 2. 핵심 요구사항 (오너 승인 범위)

| 형식 | 보기 | 편집 | 저장 | 제외 |
|---|---|---|---|---|
| PDF | 예 | 메모, 형광펜, 서명, 텍스트 추가 | 예 | 원문 글자 수정 |
| xlsx | 예 | 셀, 수식 편집 | 예 | 차트와 복잡 서식은 일부 손실 허용 |
| HWPX | 예 | 텍스트 편집 | 예 | 복잡한 서식 편집 |
| HWP(구형 바이너리) | 예 | 없음 | 없음 | 편집과 저장 전부 |
| pptx | 예 | 슬라이드 글자 수정 | 예 | 도형, 레이아웃, 애니메이션 편집 |
| TXT 등 텍스트 | 예 | 예 | 예 | 없음 (팀장 브리프의 오너 승인 목표 범위 목록에 "TXT 등 텍스트도 기본 지원"으로 포함. 리뷰어는 이 출처를 알지 못했음) |

공통 요구: 서버 없는 로컬 처리, 폰 화면 터치 조작, PWA 오프라인 동작.

## 3. 확정된 의사결정 목록

"확정"은 오너가 이미 승인한 사항이거나 본 조사에서 근거가 확인된 사항만 둔다. 나머지는 "미확정"이다.

| 번호 | 결정 사항 | 근거 | 상태 |
|---|---|---|---|
| 1 | 1차 산출물은 웹(PWA), 이후 APK는 별도 후속 승인 | 오너 지시 | 확정 |
| 2 | 서버 없이 기기 안(브라우저)에서 처리, 문서 외부 전송 없음 | 오너 지시 | 확정 |
| 3 | 목표 범위는 2절 표와 같다 (HWP는 보기만, PDF 원문 글자 수정 제외) | 오너 승인 | 확정 |
| 4 | APK는 Capacitor로 웹 코드를 감싸는 방식을 예정안으로 한다 | 오너 지시 (예정) | 확정(예정안) |
| 5 | 구현은 plan.md 승인 게이트 통과 후에만 시작 | 운영 규칙 7.3절 | 확정 |
| 6 | PDF 보기는 pdf.js 사용 | Apache-2.0, 2026-12-08까지 활발히 갱신(GitHub API), 54262 스타 | 확정(제안) |
| 7 | PDF 주석 저장은 pdf.js 내장 편집기 saveDocument 우선 검토, 부족하면 pdf-lib 병행. 1단계 첫 작업을 저장 방식 확정 스파이크로 둔다 | pdf.js 편집 모드 4종과 saveDocument는 2차 자료(검색 요약)로만 확인. pdf.js 공식 FAQ는 주석 일부 유형 추가만 언급하고 저장 API는 설명하지 않음(2026-12-09 확인). 서명: Firefox 137부터 내장 뷰어에 서명 추가(입력, 그리기, 이미지)가 있고 법적 효력 없는 단순 주석이라는 안내를 검색 결과로 확인(support.mozilla.org 페이지는 직접 열었으나 본문이 로드되지 않아 1차 확인 실패). pdfjs-dist 라이브러리로 임베드했을 때 서명 편집기를 쓸 수 있는지, saveDocument로 저장되는지는 모름 | 확정 (결정 24로 구체화, 스파이크 결과 반영) |
| 8 | PDF에 한글 텍스트를 넣을 때는 pdf-lib + @pdf-lib/fontkit + 한글 TTF 임베딩 | pdf-lib 공식 문서에 fontkit 등록과 embedFont 방법이 있음 (한글 지원 자체는 실물 테스트 필요) | 확정 (결정 25로 구체화) |
| 9 | xlsx 읽기와 쓰기는 SheetJS 커뮤니티판을 CDN tgz로 설치하는 안을 1순위로 한다 | npm 레지스트리 최신이 0.18.5로 오래됨, 공식 문서는 cdn.sheetjs.com 0.20.3을 안내 | 미확정 |
| 10 | 엑셀 서식 보존이 필요하면 ExcelJS 대안과 비교 시험 후 최종 선택 | ExcelJS MIT, 마지막 push 2025-01-21 | 미확정 |
| 11 | 수식 재계산 엔진은 필수 구성요소다. SheetJS 커뮤니티판은 수식 결과를 계산하지 않는다 | SheetJS 공식 문서 "This library will not automatically compute formula results!", 계산기는 Pro 제공(https://docs.sheetjs.com/docs/csf/features/formulae, 2026-12-09 직접 확인) | 확정 |
| 11a | 엔진 1순위는 fast-formula-parser(MIT)로 하되 2단계 앞 스파이크에서 plan.md가 고정한 20개 함수 목록 20/20 통과를 확인한 뒤 확정한다 | MIT, 마지막 push 2025-09-10, README는 280개 함수 지원을 주장(직접 검증 전). 셀 의존 그래프는 라이브러리가 만들지 않고 DepParser로 참조 목록만 제공, 순환 참조 처리는 README에 언급 없음(2026-12-09 GitHub README 확인) | 미확정 |
| 11b | HyperFormula는 사용 불가 | 저장소 LICENSE.txt가 "This software is proprietary and is licensed, not sold."이며 유효한 라이선스 계약 없이는 사용 불가(raw.githubusercontent.com LICENSE.txt, GitHub API 라이선스 NOASSERTION, 2026-12-09 직접 확인). 과거 버전의 라이선스는 이번에 확인하지 않았으므로 모름 | 확정 |
| 12 | HWPX는 JSZip(또는 대체 zip 라이브러리)으로 열어 XML을 직접 편집하는 방식을 기본으로 하고, 렌더링은 rhwp 후보와 비교 | HWPX는 ZIP+XML(OWPML, KS X 6101 계열) 구조라는 점은 다수 자료로 확인 | 미확정 |
| 13 | HWP(구형) 보기는 rhwp를 1순위로 시험하고 hwp.js는 rhwp 불가 시 대체 후보로 낮춘다 | rhwp는 HWP 5.0 읽기 지원(README), hwp.js는 npm 0.0.3, 열린 PR 정체 징후(리뷰 지적, 저장소 보관 처리는 아님). 둘 다 MIT/Apache-2.0 | 미확정 |
| 14 | pptx는 보기와 글자 수정을 분리해 구현한다. 보기는 렌더링 라이브러리 후보, 글자 수정은 zip 안 slide XML 직접 수정 | PptxGenJS는 생성용, 기존 파일 편집 목적이 아님 (README 설명 기준, 편집 불가 여부는 직접 시험 필요) | 미확정 |
| 15 | 소프트웨어 라이선스는 MIT, Apache-2.0, BSD, ISC만 허용한다. 폰트 파일에 한해 OFL-1.1을 별도 허용 항목으로 둔다. GPL/AGPL 계열과 독점 라이선스는 오너 승인 없이 넣지 않는다 | 상용 배포 시 소스 공개 의무 위험. 폰트는 코드가 아니라 OFL이 일반적이라는 점은 팀장 지시로 반영, 개별 폰트의 실제 라이선스는 0단계에서 파일로 확인 | 확정(제안) |
| 16 | 기술 스택은 Vite + 바닐라 JS(또는 가벼운 프레임워크) 제안, 근거는 plan.md 참고 | 제안일 뿐 미검증 | 미확정 |
| 17 | 한글 폰트는 앱에 번들 가능한 오픈 라이선스(OFL-1.1 포함) 폰트를 쓰고, 0단계 선행 결정으로 확정한다 | 폰트 파일 라이선스는 이번에 직접 확인하지 못함(Google Fonts Noto Sans KR 페이지에서도 라이선스 문구를 읽지 못함). PDF 한글 임베딩, pptx와 HWP 렌더링, PWA 캐시 용량이 모두 폰트에 의존 | 확정 (결정 20으로 구체화) |
| 18 | 열기는 파일 선택기를 기본으로 하고 저장은 다운로드 방식을 기본으로 한다. 공유로 열기(Web Share Target 등) 포함 여부는 0단계에서 시험해 결정 | 폰 사용 흐름 요구. 안드로이드 크롬의 지원 범위는 이번에 확인하지 못함 | 미확정 |
| 19 | 앱 안 오픈소스 라이선스 고지 화면과 THIRD_PARTY_NOTICES를 배포 산출물에 포함한다 | Apache-2.0과 MIT의 고지 의무, rhwp README의 한컴 무관 상표 고지 | 확정(제안) |
| 20 | 한글 폰트는 NanumGothic Regular(나눔고딕, OFL-1.1)로 확정한다. 파일은 src/assets/fonts/NanumGothic-Regular.ttf (2054744 바이트, SHA-256 76f45ef4a6bcff344c837c95a7dcc26e017e38b5846d5ae0cdcb5b86be2e2d31) | google/fonts 저장소 ofl/nanumgothic의 OFL.txt 원문을 2026-12-09 직접 내려받아 "SIL OPEN FONT LICENSE Version 1.1" 문구와 저작권 "Copyright (c) 2010, NHN Corporation"을 확인(src/assets/fonts/OFL-NanumGothic.txt). 같은 저장소의 Noto Sans KR은 가변 폰트 10414588 바이트로 용량이 커서 채택하지 않았고 라이선스 원문 확인도 하지 않음. 폰트 파일을 수정하지 않는 조건. 서브셋 등 수정 배포 시 Reserved Font Name 조항 재확인 필요 | 확정 |
| 21 | 스택은 Vite 7.3.8 + 바닐라 JS(ES 모듈), 테스트는 Node 내장 test runner(node --test) | 팀장 지시(가장 가볍고 Capacitor 이식 쉬움). 0단계 빌드와 시험 통과(reports/stage0.md) | 확정 |
| 22 | TXT CP949는 읽기를 지원하고 저장은 UTF-8(BOM 없음)로 하며 화면에 안내한다. 줄바꿈은 원본(LF 또는 CRLF)을 유지 | tests/txt.test.js 통과(2026-12-09) | 확정 |
| 23 | 공유로 열기(Web Share Target) 포함 여부는 PWA 뼈대가 생기는 5단계에서 시험해 결정한다 | 시험에 설치된 PWA와 manifest가 필요해 0단계 뼈대로는 시험 불가. 안드로이드 크롬 지원 범위는 여전히 미확인 | 5단계에서 시험(결정 36 참조) |
| 24 | PDF는 pdf.js(pdfjs-dist 6.5.438)로 보기만 하고, 편집 항목은 자체 화면 층에 보관했다가 pdf-lib로 저장한다. pdf.js 내장 주석 편집기와 saveDocument는 쓰지 않는다 | 스파이크(tests/spike/spike_pdfjs.mjs, reports/stage1_spike.md, 2026-12-09 직접 실행): saveDocument는 FreeText, Highlight, Ink 저장에 성공했으나 한글 FreeText는 외형 스트림이 없고(hasAppearance false) 기본 글꼴이 Helvetica이며 페이지 글자 추출에도 나오지 않아 한글 글자 표시와 추출 요구를 만족하지 못함. 편집기 종류 열거에 SIGNATURE(101)가 있음은 확인했으나 임베드 시 서명 편집기 UI와 서명 저장은 이번에 시험하지 못함(스탬프 저장에 브라우저 이미지 객체가 필요, Node에서 불가) | 확정 |
| 25 | 한글 글자는 나눔고딕을 pdf-lib로 전체 임베딩(subset:false)한다. pdf-lib의 subset:true는 사용 금지 | 2026-12-09 렌더링 캡처로 확인: subset:true로 저장하면 글자 추출은 정상인데 화면에는 일부 글자 모양이 빠진다(캡처 스크린샷, 글자 밀도 비율 0.54). 전체 임베딩은 저장 PDF가 약 0.75MB 늘고 렌더링 정상(비율 0.93). 이전 결정 8의 "서브셋 여부 미확인"을 해소 | 확정 |
| 26 | 형광펜은 Highlight 주석(외형 스트림 포함), 메모는 Text 주석(내용 UTF-16, 외형 스트림 포함), 서명은 손가락으로 그린 투명 PNG 이미지, 글자는 페이지 내용으로 저장한다 | tests/pdf_save.test.js와 브라우저 점검에서 pdf.js로 다시 열어 종류별 개수, 위치, 내용 일치 확인(샘플 5개) | 확정 |
| 27 | 새 번들 구성요소: pdfjs-dist 6.5.438(Apache-2.0), pdf-lib 1.17.1(MIT), @pdf-lib/fontkit 1.1.1(MIT, 라이선스 파일이 패키지에 없어 원본 foliojs/fontkit LICENSE를 수록), @pdf-lib/standard-fonts 1.0.0(MIT), @pdf-lib/upng 1.0.1(MIT), pako 1.0.11((MIT AND Zlib)), tslib 1.14.1(0BSD) | npm 메타와 패키지 LICENSE 파일을 직접 확인(npm ls --omit=dev --all, 2026-12-09). pdfjs-dist의 wasm, 표준 글꼴, cmaps 폴더 안 자산(LICENSE_FOXIT, LICENSE_LIBERATION 등 별도 라이선스 파일 존재)은 이번 단계에서 번들하지 않았고 라이선스 원문도 읽지 않음 | 확정(번들 범위), 자산 라이선스는 미확인 |
| 28 | 수식 엔진: fast-formula-parser 1.0.19(MIT)를 쓰고 MIN, MAX, COUNTA, MATCH 4개는 우리가 직접 구현해 보탠다. 의존 그래프, 연쇄 재계산, 순환 감지도 직접 만든다(src/xlsx/calc.js, extra_funcs.js) | 2026-12-09 스파이크: fast-formula-parser 16/20(위 4개 미구현), hot-formula-parser 4.0.0 14/20, xlsx-calc 0.9.2 15/20, @sheetxl/formulas 1.0.7은 파서 없는 함수 라이브러리. 2026-12-09 오너 결정: fast-formula-parser에 4개를 직접 구현해 보태고 기준(고정 20개 20/20)은 완화하지 않는다. 직접 구현 4개는 엑셀 동작(빈 셀과 문자 처리, MATCH 0/1/-1)으로 경계 사례 17건 시험. 결과 reports/stage2_engine.md |
| 29 | xlsx 읽기와 저장: ExcelJS 4.4.0(MIT)로 확정. SheetJS CE 0.20.3은 서식 보존 비교에만 쓰고 앱에는 넣지 않는다 | 같은 샘플로 열고 저장한 뒤 독립 XML 해석으로 보존 항목 16개를 센 결과 ExcelJS 손실 1개(차트), SheetJS 손실 7개(글꼴, 채움, 테두리, 틀 고정, 조건부 서식, 유효성, 차트). 셀 값과 수식 보존은 둘 다 121/121. 대용량 5MB 읽기 Node 기준 ExcelJS 847ms, SheetJS 1099ms. 번들 부담은 ExcelJS 브라우저 번들이 크고(xlsx 청크 1,249.98KB, gzip 364.96KB) 안에 패키지 66개(브라우저 흉내 암호 모듈 포함)가 들어가는 것. xlsx-js-style 등 SheetJS 스타일 포크는 시험하지 않음(미확인) |
| 30 | 저장 방식: 바뀐 셀만 ExcelJS 통합문서에 다시 써서 저장하고, 저장 파일에 fullCalcOnLoad 를 켜 엑셀이 열 때 전체 다시 계산하게 한다 | 편집하지 않은 셀과 서식은 읽은 그대로 유지하기 위함. 목록 밖 함수 수식은 수식만 저장하고 값은 비워 둔다 |
| 31 | 새 번들 구성요소: ExcelJS 4.4.0 브라우저 번들(포함 패키지 66개, jszip 은 MIT 선택), fast-formula-parser 1.0.19와 의존 5개(MIT, Apache-2.0). 개발용: xlsx 0.20.3(vendor 폴더 tgz), jszip 3.10.2 | 라이선스 원문은 src/assets/licenses/exceljs-bundle.LICENSE, formula-parser-bundle.LICENSE 와 앱 라이선스 화면, THIRD_PARTY_NOTICES.md 에 수록. 설치되지 않은 번들 도구 패키지 42개는 최신 배포본 기준 원문이며 번들에 쓰인 정확한 버전은 미확인 |
| 32 | pptx 보기 렌더러: PptxViewJS 1.2.0(MIT)을 채택한다. pptx-preview는 채택하지 않는다. slide XML 직접 그리기는 검토만 하고 만들지 않았다 | PptxViewJS: npm 메타에 저장소 주소가 없어 GitHub 저장소 gptsci/pptxviewjs 를 직접 열어 MIT 라이선스 표시와 src, test 폴더 공개를 확인했고 npm 배포 파일 LICENSE도 MIT다. 자체 샘플 5종에서 글자, 이미지, 표, 한글이 모두 그려졌다(재열기 포함 10건 중 그리기 실패 0, 캡처 확인). pptx-preview: 저장소 주소를 확인하지 못해 계획의 "소스 공개 확인 전에는 채택 안 함" 규칙에 따라 시험하지 않았다. 직접 해석 방식은 PptxViewJS가 합격 기준을 충족해 필요가 없었다. 단점: 번들이 크고(pptx 청크 996,255바이트) 차트 렌더링용 chart.js가 정적으로 함께 들어온다 |
| 33 | pptx 글자 수정: zip 안 slide XML의 문단(a:p) 글자를 직접 고친다(JSZip, src/pptx/pptxmodel.js). 문단 단위로 첫 글자 조각(a:r)의 서식을 유지하고 나머지 조각은 지운다. 저장 때 수정한 슬라이드 XML만 바꾸고 나머지 항목(이미지 포함)은 바이트 그대로 유지한다 | 슬라이드 수, 이미지 수 보존과 비수정 파일 바이트 동일을 시험으로 확인. 한계: 문단 안 여러 서식은 통일됨, 문단 안 줄바꿈 입력은 공백으로 바뀜, 슬라이드 밖(마스터, 노트)과 차트, 도식 안 글자는 편집 대상 아님 |
| 34 | 새 번들 구성요소: PptxViewJS 1.2.0, chart.js 4.6.3(MIT), @kurkle/color 0.6.6(MIT), jszip 3.10.2(MIT 선택). 개발용: pptxgenjs 4.0.1(MIT, 샘플 생성) | 원문은 src/assets/licenses/pptx-bundle.LICENSE, 앱 라이선스 화면, THIRD_PARTY_NOTICES.md |
| 35 | PWA 구성: manifest(share_target 포함), 직접 만든 서비스 워커(pwa/sw.template.js, 빌드 때 vite 플러그인이 dist/sw.js 생성), 설치 때 dist 전체(203개, 9.25MB)를 미리 캐시, 새 라이브러리 없음. 오프라인 첫 화면과 형식별 청크 모두 설치 때 받는다 | 지연 캐시는 오프라인에서 처음 쓰는 형식이 안 열리는 위험이 있어 전량 미리 캐시를 택함(P5 용량 9.25MB 기록). 시험 중 실제 결함 발견: 캐시 일치 때 Vary 헤더 때문에 JS, CSS가 안 불러짐, ignoreVary 로 수정 후 재시험 통과(reports/stage5.md) | 확정 |
| 36 | 공유로 열기(Web Share Target) 포함: manifest share_target(POST, multipart, pdf, xlsx, pptx, txt), 서비스 워커가 받아 캐시에 임시 보관 후 앱이 꺼내 열고 지운다. 브라우저에서 같은 형식의 POST를 보내는 시험은 통과(오프라인 포함). 안드로이드 공유 시트에서 실제로 뜨는지는 미확인(폰 수동 확인 필요) | 결정 23 종결. hwp, hwpx 는 3단계 보류라 accept 에 넣지 않음 | 확정(폰 확인 미확인) |
| 37 | pdf.js 글꼴 자산 번들: CMap 169개, Foxit 표준 글꼴 10개, wasm 3개(openjpeg, jbig2, qcms)를 public/pdfjs 에 복사(scripts/prepare_assets.mjs). Liberation 글꼴 4개(GPL-2.0 + 글꼴 예외)는 GPL 정책상 제외, quickjs 와 nowasm 대체 스크립트는 쓰지 않아 제외. 라이선스 원문 직접 읽음(Adobe CMap BSD 계열, Foxit/PDFium BSD 3조항, openjpeg BSD 2조항, jbig2 Apache-2.0 및 PDFium BSD, qcms MIT, Mozilla 래퍼 Apache-2.0, BSD, MIT) | 1단계 미해결 4번 종결. Liberation 제외 결과: 글꼴 없는 PDF의 Arial 글자는 기기 기본 글꼴로 보임(Foxit이 Helvetica 계열 담당) | 확정 |
| 38 | APK는 Capacitor 6.2.4(@capacitor/core, android, cli)로 dist를 감싼다. 7(7.6.11)과 8(8.6.3)은 소스상 Java 21 필요(VERSION_21), 6.2.4는 Java 17 | 2026-12-09 각 메이저 @capacitor/android 의 capacitor/build.gradle 을 직접 열어 확인. 이 PC는 JDK 17만 있어 새 JDK 설치 없이 되는 6을 선택. 6의 보안 수정 지원 기간은 미확인 | 확정(7 이상 이전은 오너 결정) |
| 39 | 안드로이드 파일 입출력: 직접 만든 Capacitor 플러그인 DocBridge. 받기는 VIEW, SEND 인텐트의 content 주소를 캐시로 복사(50MB 상한, file 주소 거절)해 웹이 기존 openFile 로 열고, 저장은 MediaStore 다운로드 폴더에 조각 쓰기와 공유 시트 | 저장소 권한 없이 동작하려고 minSdk 29. 웹 share-target 출처 규칙과 별개 경로(앱에서는 서비스 워커 미등록). 실기 실행은 미확인 | 확정(실기 확인 미확인) |
| 40 | release 서명: 새 키스토어를 프로젝트 밖 _keys\docedit 에 두고 gradle 이 그 폴더의 properties 를 읽는다. 비밀번호는 그 폴더 txt에만. INTERNET 권한은 실기 확인 전까지 유지 | 비밀번호가 저장소와 보고에 남지 않게 함. 권한 제거 가능 여부와 Capacitor 주입 스크립트와 CSP 상호작용은 실기 미확인 | 확정 |
| 41 | docx 보기는 mammoth 1.13.1(BSD-2-Clause)로 한다. 비교 후보 docx-preview 0.4.1(Apache-2.0)은 채택하지 않고 비교용 개발 의존성으로만 둔다. 편집은 word/document.xml 의 w:t 를 직접 고치고(PPT, HWPX 와 같은 방식) 바뀐 가운데 부분만 건드려 서식 섞인 문단의 안 고친 조각 서식을 보존한다 | 같은 샘플 5개(한글 글꼴과 머리글 바닥글, 표, 이미지, 서식 혼합, 60문단)를 340px 폭에 그려 비교(tests/browser/docx_compare.js). 글자 포함 확인은 docx-preview 머리글 바닥글 포함 5/5, mammoth 3/5(머리글과 바닥글을 변환하지 않음). 표는 docx-preview 가 566px 로 넘쳐 가로 스크롤, mammoth 는 340px 안에 맞음(둘 다 1/1). 이미지 둘 다 1/1. 360 폭 가독성은 docx-preview 가 쪽 여백이 그대로라 본문 열이 좁게 찌그러지고(캡처 확인) mammoth 는 재배치되어 읽기 쉬움. 한글 글꼴은 둘 다 앱 번들 글꼴로 표시. 처리 시간은 둘 다 샘플당 10~35ms. 이 샘플은 docx 라이브러리가 만든 파일이라 실제 워드 파일 호환은 미확인 | 확정(제안). 머리글과 바닥글을 못 보는 한계는 화면에 안내 |

## 4. 선행 프로젝트에서 가져올 요소

같은 상위 폴더(C:\Users\GLORY\Documents\프로그램 제작)의 폴더 이름과 확인한 파일만 적는다.

| 선행 프로젝트 | 확인한 내용 | 가져올 수 있는 요소 | 미확인 |
|---|---|---|---|
| EV6AutoLock | Gradle 기반 안드로이드 프로젝트 구조(build.gradle.kts, settings.gradle.kts, app 폴더), APK 파일 존재, 서명 키 백업 폴더(_signing-backup), PlayProtect 신청서 문서 존재. README상 갤럭시 S24 Ultra에서 테스트 | APK 빌드와 서명, 배포 관련 절차 경험 | Capacitor 사용 여부는 확인 못함(README 첫 부분에는 언급 없음). 빌드 도구 버전, JDK 버전 미확인 |
| 통합홈캠 | Gradle 기반 안드로이드 프로젝트 구조, APK 파일, 브랜드 호환성 보고서와 조사 문서 다수. 보고서 머리글에 "팀장이 갤럭시 폰에서 직접 확인한 내용만" 쓰는 방식이 있음 | 문서화 방식(미확인은 "모름"으로 표기), 안드로이드 빌드 경험 | Capacitor 사용 여부 미확인, 빌드 환경 버전 미확인 |

참고: 두 프로젝트 모두 네이티브(Gradle) 형태로 보이며, Capacitor 빌드 경험은 확인되지 않았다. 따라서 Capacitor APK는 선행 경험을 그대로 재사용할 수 있다고 가정하지 않는다.

## 5. 사용할 데이터와 출처

### 5.1 형식별 후보 라이브러리 조사 결과

조회일 2026-12-09. "최근 유지보수"는 GitHub pushed_at 또는 npm 최신 버전 기준이며, 릴리스 날짜와 다를 수 있다.

#### PDF

| 후보 | 라이선스 | 버전, 최근 유지보수 | 가능한 기능 | 상용 배포 판정 |
|---|---|---|---|---|
| pdf.js (pdfjs-dist) | Apache-2.0 | npm 6.5.438, GitHub push 2026-12-08 | 렌더링, 텍스트 레이어, 주석 편집 모드(자유텍스트, 형광펜, 스탬프, 잉크), saveDocument로 저장(2차 자료) | 문제 없음 |
| pdf-lib | MIT | npm 1.17.1, 릴리스 2021-11-06, 저장소 push 2024-07-17, 열린 이슈 321건 | 기존 PDF 수정, 텍스트와 이미지와 도형 그리기, 페이지 추가와 삭제와 병합, 폼 채우기, 커스텀 폰트 임베딩 | 문제 없음, 단 유지보수 느림 |
| @pdf-lib/fontkit | MIT | npm 1.1.1 | pdf-lib에서 TTF 등 커스텀 폰트 임베딩에 필수 | 문제 없음 |

* pdf-lib 한글 폰트 방법(공식 문서 확인): fontkit 설치, pdfDoc.registerFontkit(fontkit), 폰트 바이트를 embedFont에 전달, drawText의 font 옵션으로 사용. 폰트 서브셋 여부와 표준 폰트의 한글 불가 여부는 공식 페이지에서 확인하지 못했다. 한글 TTF 실제 임베딩 시험이 필요하다.
* pdf.js 서명 편집기: Firefox 137의 내장 뷰어(pdf.js 기반)에 서명 추가 기능이 있다는 것을 검색 결과로 확인했다(법적 효력 없는 단순 주석). pdfjs-dist로 임베드했을 때 같은 기능을 쓸 수 있는지는 모른다. 대안은 이미지(손글씨 캔버스)를 스탬프나 pdf-lib 이미지로 넣는 방식이며, 1단계 스파이크에서 시험한다.
* pdf.js와 pdf-lib 모두 암호화된 PDF 처리 범위는 미확인.

#### 엑셀 xlsx

| 후보 | 라이선스 | 버전, 최근 유지보수 | 가능한 기능 | 상용 배포 판정 |
|---|---|---|---|---|
| SheetJS 커뮤니티판 | Apache-2.0 | 공식 문서상 최신 0.20.3, npm 레지스트리는 0.18.5에 멈춤(문서가 "알려진 레지스트리 버그"라 설명). GitHub 미러 push 2024-04-18, 새 저장소는 git.sheetjs.com | xlsx 읽기와 쓰기, 수식 문자열 읽기와 쓰기 | 문제 없음, 단 설치는 cdn.sheetjs.com tgz 또는 vendor 보관이 안전 |
| xlsx-js-style | Apache-2.0 | npm 1.2.0 | SheetJS에 기본 셀 서식(정렬, 테두리, 채우기, 글꼴, 숫자서식) 추가한 비공식 포크 | 문제 없음, 비공식이라 유지보수 상태 별도 확인 필요 |
| ExcelJS | MIT | npm 4.4.0, GitHub push 2025-01-21 | xlsx 읽기와 쓰기, 서식 다수 보존, 브라우저용 번들 제공 | 문제 없음 |
| fast-formula-parser | MIT | npm 1.0.19, GitHub push 2025-09-10, 스타 525 | 엑셀 수식 파싱과 계산. README는 280개 함수 지원을 주장(직접 검증 전). 셀 값은 onCell, onRange 콜백으로 공급. 외부 참조 등 일부 미지원 명시. 후속 패키지 @sheetxl/formulas가 있다고 README가 소개(미평가) | 문제 없음. 의존 그래프와 순환 참조 처리는 우리가 구현해야 함 |
| HyperFormula | 독점(proprietary). GitHub API 라이선스는 NOASSERTION | npm 4.0.0, GitHub push 2026-12-09 | 수식 엔진 | 사용 불가. 유효한 라이선스 계약 없이는 사용, 복사, 수정, 배포 불가(LICENSE.txt 직접 확인) |

* SheetJS 커뮤니티판의 서식 한계: 공식 이슈 트래커의 메인테이너 답변으로, 커뮤니티판은 스타일을 지원하지 않고(읽을 때 기존 서식 유지는 Pro 제공) 시기는 미정이라고 한다(2차 검색 요약). 따라서 SheetJS로 읽고 쓰면 서식 손실이 생길 수 있다. 오너 범위는 "복잡 서식 일부 손실 허용"이지만, 손실 정도는 샘플로 측정해야 한다.
* SheetJS 커뮤니티판은 수식 결과를 계산하지 않는다(공식 문서 직접 확인). 수식 재계산 엔진은 필수이며 확정 방안은 plan.md 2단계에 있다.

#### 한글 HWP / HWPX

| 후보 | 라이선스 | 버전, 최근 유지보수 | 가능한 기능 | 상용 배포 판정 |
|---|---|---|---|---|
| rhwp (edwardkim/rhwp), npm @rhwp/core 및 @rhwp/editor | MIT | @rhwp/core 0.9.2, GitHub push 2026-12-09, 스타 4217 | README 기준: HWP 5.0 읽기, HWPX 읽기, HWP 편집 저장, HWPX 의미 보존 저장, 웹 에디터(텍스트 입력, 서식, 표), SVG 렌더링. Rust+WASM | 문제 없음. 단 한컴과 무관한 독립 프로젝트라는 상표 고지 있음 |
| hwp.js (hahnlee/hwp.js) | Apache-2.0 | npm 0.0.3, GitHub push 2025-01-10 | HWP 뷰어와 파서(HWP 5.x로 추정). HWPX 지원 언급은 확인 못함, 쓰기는 미확인 | 문제 없음, 기능 범위 불확실 |
| hwp-rs (hahnlee) | 미확인 | 미확인 | WASM 바인딩은 진행 중이라는 2차 자료 | 미확인 |
| HWPX 직접 처리 | 해당 없음 | 해당 없음 | ZIP 안 mimetype, Contents/header.xml, Contents/section0.xml 등, BinData 구조(2차 자료로 확인). 본문 글자는 section XML, 서식 규칙은 header.xml | 라이선스 문제 없음. 서식 번호가 어긋나면 오류 없이 서식이 사라진다는 주의 사항이 있음 |

* rhwp 주의: npm @rhwp/core 풀린 크기가 약 35MB(91개 파일)다(압축 후 크기는 미확인). 폰과 PWA 오프라인 캐시, APK 용량에 영향이 크다. 사용하는 쪽에서 measureTextWidth 전역 함수를 제공해야 하며 폰트 라이선스 표시는 README 본문에서 확인하지 못했다. 손실 저장은 경고 후 차단한다는 설명이 있다.
* rhwp가 목표인 HWPX 텍스트 편집 저장과 HWP 보기만이라는 범위를 모두 충족하는지는 실제 샘플 시험 전에는 알 수 없다. 오너 범위(HWP는 보기만)보다 rhwp 기능이 넓으므로, 쓰지 않는 기능은 노출하지 않는다.
* HWPX 표준 판본(KS X 6101의 2018 또는 2024)은 확정하지 못했다.
* 배포용(DRM) HWP는 일부 변환기에서 미지원이라는 보고가 있으며(hwp2md), 본 프로젝트 대응 방침은 미확정.

#### PPT pptx

| 후보 | 라이선스 | 버전, 최근 유지보수 | 가능한 기능 | 상용 배포 판정 |
|---|---|---|---|---|
| pptx-preview | ISC (npm 메타) | npm 1.0.7, 저장소 위치 미확인, 주간 다운로드 약 9200건(2차) | pptx 미리보기(ArrayBuffer 입력). 의존성: jszip, echarts, lodash, uuid, tslib | ISC라 허용 범위. 단 2차 자료에 "소스는 작성자에게 요청" 취지의 문구가 있어 저장소 공개 여부와 지속성을 직접 확인해야 함 |
| PptxViewJS (pptxviewjs) | MIT | npm 1.2.0, 의존성 없음(jszip, chart.js는 선택 피어) | pptx를 Canvas로 렌더링하는 뷰어 | 문제 없음, 유지보수 상태 미확인 |
| pptx-viewer (mdurbar) | MIT(2차) | 미확인 | 도형, 텍스트, 이미지, 기본 스타일 렌더링 | 미확인 |
| PptxGenJS | MIT | GitHub push 2025-11-28 | 슬라이드 생성용(저장소 설명은 "Build PowerPoint presentations"). 기존 pptx 열기 기능은 확인 못함 | 라이선스 문제 없음, 편집 용도로는 부적합으로 판단하나 직접 시험 전 |
| hom/pptxjs | MIT | push 2024-11-02 | 포크, 기능 미확인 | 미확인 |
| 직접 처리 (zip + slide XML) | 해당 없음 | 해당 없음 | 슬라이드 XML의 a:t 텍스트 수정 후 재압축 | 문제 없음, 구현 책임은 우리 쪽 |

* 오너 범위는 슬라이드 글자 수정이므로, 렌더링은 라이브러리, 글자 수정은 직접 XML 수정 방식이 현실적이라고 판단하나 시험 전이다.
* 렌더링 정확도(한글 폰트, 표, 이미지)는 어느 후보도 확인하지 못했다.

#### 공통

| 후보 | 라이선스 | 버전 | 비고 |
|---|---|---|---|
| JSZip | (MIT OR GPL-3.0-or-later) 이중 | npm 3.10.2 | 상용 배포 시 반드시 MIT 쪽 선택임을 문서에 명시. GPL 표시 때문에 라이선스 점검 도구가 경고할 수 있음 |
| fflate 등 대체 zip | 미확인 | 미확인 | JSZip 대체 후보, 이번에 조사하지 못함 |
| Capacitor | 미확인 | 7 계열 요구사항: Node 20 이상, Android Studio Ladybug 2024.2.1 이상, JDK 21(공식 7.0 업그레이드 문서 기준, 검색 요약). 8 계열은 Node 22와 API 24 이상(2차) | 현재 최신 메이저와 요구사항은 APK 단계 승인 시 재확인 |

### 5.2 상용 배포 라이선스 요약

| 구분 | 항목 | 비고 |
|---|---|---|
| 허용 | pdf.js(Apache-2.0), pdf-lib(MIT), fontkit(MIT), SheetJS CE(Apache-2.0), ExcelJS(MIT), rhwp(MIT), hwp.js(Apache-2.0), pptx-preview(ISC), PptxViewJS(MIT), PptxGenJS(MIT), fast-formula-parser(MIT), fflate(MIT, npm 0.8.4 확인) | 저작권과 라이선스 고지문 포함 필요. 앱 내 고지 화면과 THIRD_PARTY_NOTICES 산출물은 plan.md 0단계와 6단계 |
| 폰트 한정 허용 | OFL-1.1 | 폰트 파일에만 적용, 선정 폰트의 실제 라이선스 파일은 0단계에서 확인 |
| 주의 | JSZip (MIT OR GPL-3.0-or-later) | MIT 선택, 문서화 |
| 사용 불가 | HyperFormula (독점 라이선스, 2026-12-09 확인) | 유효한 라이선스 계약 없이 사용 불가 |
| 미조사 | GPL/AGPL 계열 문서 라이브러리 전반 | 본 조사에서 후보로 올리지 않음 |

### 5.3 테스트 데이터

외부 문서는 쓰지 않는다. 직접 생성 가능한 형식 위주로 샘플을 만든다(plan.md 0단계 참고). HWP 구형 바이너리는 직접 생성 수단이 확인되지 않았다. 한글 프로그램 보유 여부와 샘플 확보 방법은 오너 확인이 필요하다.

## 6. 기술적 제약 및 의존성

* 서버 없이 처리해야 하므로 모든 라이브러리는 브라우저에서 동작해야 한다. WASM(rhwp)은 로드 시간과 메모리 영향이 있다. 폰 실기 성능은 미측정.
* 대용량 파일 처리 한계(폰 메모리)는 미측정이다. 목표 파일 크기 상한은 오너 확인이 필요하다.
* PWA 오프라인: 서비스 워커와 HTTPS(또는 localhost) 필요. 라이브러리와 폰트를 모두 앱에 포함해야 하므로 용량이 커진다(rhwp 35MB 포함 시).
* 한글 폰트: 렌더링과 PDF 임베딩에 모두 필요. 한글 폰트 파일은 용량이 크다(수 MB 규모로 추정, 실측 필요).
* 파일 열기와 저장: 브라우저 File API, 저장은 다운로드 방식 기본. 폰 브라우저별 File System Access API 지원은 미확인. APK에서는 Capacitor 파일 플러그인 필요 여부가 미확인.
* 편집 저장 시 원본 충실도 손실(엑셀 서식, pptx 도형, HWPX 서식)을 사용자에게 경고해야 한다.
* PDF 서명의 법적 효력은 다루지 않는다(손글씨 이미지 삽입 수준으로 한정).
* APK 단계 의존성: Capacitor 요구 JDK와 Android Studio 버전, 서명 키 관리. 별도 후속 승인.

## 7. 추가 확인이 필요한 사항

1. 샘플 HWP/HWPX 파일을 오너가 제공할 수 있는지, 한글 프로그램으로 직접 만들 수 있는지.
2. 파일 크기 상한과 대상 폰(기종, 안드로이드 버전, 브라우저). 선행 프로젝트는 갤럭시 S24 Ultra에서 테스트했다는 기록이 있으나 이번 프로젝트의 대상 기기는 미확정.
3. 앱 배포 대상(지인 배포인지 스토어 등록인지)에 따른 라이선스 고지 방식.
4. fast-formula-parser가 고정 함수 20개를 모두 통과하는지, 순환 참조 처리 방식(스파이크로 확인).
5. pdfjs-dist 임베드 시 서명 편집기 사용 가능 여부와 saveDocument 한글 주석 처리.
6. SheetJS 커뮤니티판 xlsx 서식 손실 실측.
7. rhwp: HWPX 편집 저장의 실제 품질, 35MB 용량의 압축 후 크기, 폰트 번들 라이선스.
8. pptx-preview 소스 공개 여부와 유지보수 지속성, PptxViewJS 렌더링 품질.
9. 한글 폰트 후보와 라이선스(번들 가능 여부).
10. HWP 암호 또는 배포용 문서 처리 방침.
11. 오너가 원하는 UI 형태(탭 방식, 하나의 화면에서 파일 종류별 뷰어 전환 등).

## 8. 불확실한 내용 및 미확인 사항

* 아래 항목은 이번에 직접 확인하지 못했거나 2차 자료(검색 요약)에만 의존했다.
* pdf.js 주석 편집 4종과 saveDocument: 검색 요약(nutrient.io 블로그, tessl 문서)에만 의존. 공식 문서 직접 확인 안 함.
* pdf.js 서명 편집 기능: Firefox 내장 뷰어에는 있다는 검색 결과만 확인(1차 페이지 본문은 로드 실패). pdfjs-dist 임베드 가능 여부와 saveDocument 저장 여부는 모른다.
* pdf-lib 한글 폰트 서브셋과 한글 표준 폰트 한계: 공식 페이지에서 확인 못함.
* SheetJS 스타일 한계: 이슈 트래커 요약(2차). 이미지와 차트 보존 여부 미확인. (수식 재계산 없음은 공식 문서로 확인 완료)
* fast-formula-parser: 280개 함수는 README 주장이며 직접 검증 전. 순환 참조 처리와 연쇄 재계산 구현 방식은 스파이크에서 확인.
* fflate: 라이선스(MIT)는 npm 메타로 확인했으나 JSZip 대체로서의 기능 비교는 미수행.
* ExcelJS 서식 보존 범위 미확인, 브라우저 번들 크기 미확인.
* hwp.js: HWPX 지원 여부, 쓰기 여부 미확인. hwp-rs 라이선스 미확인.
* rhwp: README 기능은 문서상 주장이며 직접 실행해 확인하지 않았다. HWPX 편집 저장 품질 미검증. 폰트 라이선스 미확인.
* pptx-preview: GitHub 저장소 위치와 소스 공개 여부 미확인(조회한 dream-num/pptx-preview 주소는 404). 한글과 표 렌더링 품질 미확인.
* PptxViewJS, pptx-viewer, hom/pptxjs: 유지보수와 품질 미확인.
* PptxGenJS가 기존 파일을 읽어 편집할 수 있는지: 저장소 설명상 생성용이지만 직접 확인하지 못했다.
* JSZip 외 zip 라이브러리, 서비스 워커 캐시 용량 한계, Capacitor 최신 메이저 요구사항은 미조사다.
* 선행 프로젝트 두 곳의 Capacitor 사용 여부, 빌드 도구 버전 미확인.
* HWPX 표준 판본(KS X 6101 2018 또는 2024) 미확정.
* 폰 실기 성능(메모리, 속도)은 전혀 측정하지 않았다.
