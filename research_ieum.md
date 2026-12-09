# research_ieum.md 이음오피스 분석과 모두문서(AllDoc) 도입 제안

작성: 이말자 / 2026-12-10. 우리 소스는 수정하지 않았다. 대상 저장소는 읽기만 했고 빌드, 실행, 설치 스크립트는 돌리지 않았다.

표기 규칙: [사실]은 파일이나 URL에서 직접 읽은 것, [추정]은 읽은 내용에서 추론한 것, [미확인]은 확인하지 못한 것이다.

## 0. 조사 방법과 근거 위치

* 복제한 위치(scratchpad, 임시): `C:\Users\GLORY\AppData\Local\Temp\claude\s\820289784680\scratchpad\ieum\` 아래 `ieumoffice`(커밋 2026-12-10 02:35 기준 main, git clone depth 1), `ieumoffice-android`(단일 커밋 a5d792d, 2026-10-22). pblsketch/rhwp 포크는 복제가 끝나지 않아 읽지 못했고, 대신 `gh api` 로 비교만 했다(7절 참고).
* 아래 근거 경로는 `ieumoffice/` 또는 `ieumoffice-android/` 로 시작하는 저장소 상대 경로다. 웹에서는 `https://github.com/pblsketch/ieumoffice/blob/main/<경로>`, `https://github.com/osh1993/ieumoffice-android/blob/main/<경로>` 로 열린다.
* 우리 현황 근거: `HANDOFF.md`, `progress.md`, `reports\stage3.md`, `THIRD_PARTY_NOTICES.md`, `src\hwp\hwpview.js`, `node_modules\@rhwp\core\rhwp.d.ts`.
* 외부 조회: `gh api`(저장소 메타, 릴리스, PR 검색), `npm view`(라이선스와 용량 메타데이터만). 패키지는 설치하지 않았다.
* 저장소 현황 [사실]: ieumoffice 는 Apache-2.0, 별 1,037개, 마지막 푸시 2026-12-09, 최신 릴리스 v0.13.9(Windows, Mac, Linux 설치 파일뿐이고 안드로이드 APK 자산은 없음). ieumoffice-android 는 Apache-2.0, 별 1개, 커밋 1개(2026-10-22), 마지막 푸시 2026-10-22. 원본 GenOffice(genspark-ai/genoffice)는 Apache-2.0, 별 13,762개, 푸시 2026-12-09.

## 1. 이음오피스 구조 요약

### 1.1 세 갈래의 제품 [사실]
| 갈래 | 형태 | 비고 | 근거 |
|---|---|---|---|
| ieumoffice 데스크톱 | Electron 앱(Windows, Mac, Linux) | 편집기 11종 + AI 창. GenOffice 포크 | `ieumoffice/docs/architecture.md`, `ieumoffice/README.md` |
| ieumoffice 안의 apps/mobile | Tauri 2 Mobile(Android, iOS), Rust 백엔드 + 웹뷰 | 휴대폰과 태블릿. 한글, PDF, 엑셀, 워드, 마크다운, HTML, PPT(읽기), EPUB 등 | `ieumoffice/apps/mobile/AGENTS.md`, `ieumoffice/docs/plans/mobile-scope.md` |
| ieumoffice-android | Capacitor 6.2.1 + 웹뷰, 태블릿용 | 한글, 마크다운, 마인드맵, Excalidraw 그림만 있다. 워드, 엑셀, PPT, PDF 없음. 인터넷 권한 없음(매니페스트에 uses-permission 없음 확인). 빌드하려면 형제 폴더의 원본 저장소가 필요해서 단독으로 빌드되지 않음 | `ieumoffice-android/README.md`, `ieumoffice-android/package.json`, `ieumoffice-android/android/app/src/main/AndroidManifest.xml` |

우리와 같은 프레임워크(Capacitor 6)는 ieumoffice-android 뿐이지만 범위가 한글 중심이라 우리에게 직접 줄 것은 적다. 가장 풍부한 것은 ieumoffice 본 저장소의 packages와 apps/mobile 이다.

### 1.2 형식별 엔진과 라이선스 [사실, 근거는 각 package.json 과 package-lock.json]
| 형식 | 데스크톱 구성 | 핵심 라이브러리와 라이선스 | 편집 범위 | 근거 |
|---|---|---|---|---|
| 워드 docx | apps/docs. 편집기는 Tiptap 3.31.0(MIT), 파일 읽기 쓰기는 자체 엔진 `@genoffice/docx-engine` | docx-engine Apache-2.0(약 43,700줄, 의존: jszip, fast-xml-parser MIT, utif2 MIT, zip-gate, pptx-engine 일부). 쪽 나눔은 자체 구현(`apps/docs/src/renderer/pagination-*.ts`). 글꼴 Carlito, Caladea, Liberation(OFL-1.1과 Apache-2.0) 동봉 | 본문, 글자 문단 서식, 표, 목록, 그림, 머리말 꼬리말, 각주, 필드, 차트, 수식, 변경 추적, 메모, 문서 비교, 메일 병합, 보호 해제 등 | `ieumoffice/packages/docx-engine/AGENTS.md`, `ieumoffice/apps/docs/src/renderer/`, `ieumoffice/apps/docs/src/renderer/fonts/README.md` |
| 엑셀 xlsx | apps/sheets. 격자는 Univer 0.25.1, 파일은 Rust 사이드카 `xlsx-engine` + TS `xlsx-gateway` | Univer 패키지 46개 Apache-2.0(하위 nanoid, icons 2개는 MIT. telemetry는 package-lock에 라이선스 칸이 비어 있으나 npm 메타는 Apache-2.0). xlsx-engine 크레이트는 Apache-2.0이며 calamine, IronCalc, zip, quick-xml 사용. xlsx-gateway Apache-2.0(jszip, fast-xml-parser, numfmt MIT, zod) | 값 수식, 행 열 삽입 삭제와 참조 이동, 시트 관리, 서식, 조건부 서식, 유효성, 표, 피벗, 차트 도형 그림, 메모, 보호, 페이지 설정. 저장은 바뀐 zip 항목만 좁게 패치 | `ieumoffice/apps/sheets/AGENTS.md`, `ieumoffice/packages/xlsx-gateway/AGENTS.md`, `ieumoffice/apps/sheets/native/xlsx-engine/Cargo.toml` |
| PPT pptx | apps/slides. 캔버스는 Konva 9(MIT), 모델은 `pptx-engine`, 그리기 계산 `pptx-render`, 편집 계약 `pptx-ops` | 모두 Apache-2.0(각 약 27,700줄, 11,500줄, 5,500줄). opentype.js MIT, bidi-js MIT | 요소 이동 크기 서식, 글자, 슬라이드 추가 복제 병합, 표 차트 그림 미디어 삽입, 애니메이션, 노트, 마스터 편집. 변경 없는 요소는 원본 XML 조각 그대로 저장 | `ieumoffice/packages/pptx-engine/AGENTS.md`, `pptx-render/AGENTS.md`, `pptx-ops/AGENTS.md` |
| PDF | apps/pdf. 보기 pdf.js, 저장 pdf-lib, 글자 편집과 영구 가림은 PDFium wasm | pdfjs-dist 6.2.108 Apache-2.0(우리는 6.5.438), pdf-lib 1.17.1 MIT, @embedpdf/pdfium 2.15.1 MIT, @neslinesli93/qpdf-wasm 0.3.0 ISC, node-forge 1.4.0(BSD-3-Clause OR GPL-2.0, BSD 선택). pdf-ops 패키지 Apache-2.0 | 주석(형광펜 밑줄 취소선 메모 그리기), 양식, 서명(손글씨와 인증서), 기존 글자 편집, 영구 가림, 이미지 편집, 쪽 정리 병합 분할 추출 회전, 이미지로 PDF, 용량 줄이기, 암호 걸기 풀기, 복구, OCR(데스크톱) | `ieumoffice/apps/pdf/AGENTS.md`, `ieumoffice/packages/pdf-ops/AGENTS.md` |
| 한글 hwp hwpx | apps/hwp. 엔진 `vendor/rhwp-core`(rhwp v0.9.1 + 패치 63개, wasm 28,187,704 B), 편집 화면은 rhwp 의 rhwp-studio 를 빌드 때 상위 태그에서 받아 패치해 iframe 으로 띄움 | rhwp MIT(Edward Kim). cfb 1.2.2 Apache-2.0, @noble/ciphers MIT, @xmldom/xmldom MIT, canvaskit-wasm BSD-3(데스크톱만, 모바일은 Canvas2D 강제), hwp5-wasm(자체 Rust 크레이트, Apache-2.0, wasm 279,174 B) | 열기 편집 저장(hwp 와 hwpx 둘 다), 표 칸 편집, 서식, 메모, 각주, 쪽 번호, 한컴식 단축키, 한자 변환, 암호 문서, 변경 추적 문서, 문서 점검(행정문서 규칙) | `ieumoffice/apps/hwp/AGENTS.md`, `ieumoffice/vendor/rhwp-core/package.json`, `ieumoffice/vendor/rhwp-core/README.md`, `ieumoffice/packages/hwp5-wasm/AGENTS.md` |
| 그 밖 | 마크다운(Tiptap), HTML, 마인드맵(mind-elixir MIT), EPUB, draw.io 다이어그램, 화이트보드(Rust WASM) | | 오너 범위 밖이라 조사하지 않음 | `ieumoffice/docs/architecture.md` |

### 1.3 모바일(Tauri)에서 이음이 실제로 해 본 것 [사실, 근거 `ieumoffice/docs/tracking/findings.md`, `ieumoffice/docs/plans/mobile-scope.md`]
* 워드: 읽기 보기, 흐름 편집(본문, 글자 문단 서식, 목록, 표 행 열, 그림 삽입, 실행 취소), 원래 형식 저장, 복구 사본. 머리말 꼬리말, 각주, 필드, 차트, 수식, 글상자, 중첩 표는 읽기만 하고 저장에서 보존. 압축 입력 한도 32MiB. 확인 환경은 Android 에뮬레이터와 Windows Chromium. iOS 실제 기기는 미확인.
* 엑셀: Univer 격자에 모바일 UI 플러그인 사용(1판). 파일 읽기 쓰기는 Tauri 안의 Rust 함수 호출이라 웹뷰 단독으로는 못 돈다.
* PDF: 보기, 주석, 양식, 서명, 쪽 작업, 글자 편집(PDFium wasm 을 웹 워커로 옮김).
* PPT: 읽기와 발표자 노트만. 편집은 2판 계획.
* 한글: rhwp-studio 를 Canvas2D 로 강제 부팅하고, 따로 만든 흐름 보기와 표 시트로 보강.
* 실기기 확인은 갤럭시 S24+ 에서 마크다운과 텍스트 열기뿐이다(2026-12-04 기록). 한글, 워드, 엑셀, PDF 의 실기기 성능은 확인한 기록이 없다. 한글 타자 지연은 Android 에뮬레이터에서 키 하나에 쪽 다시 그리기 약 190ms 로 측정돼 있고 원인은 rhwp-studio 의 다시 그리기라고 적혀 있다(findings.md 245행 부근).

## 2. 의존성 라이선스 점검 (GPL, AGPL 여부)

[사실] ieumoffice package-lock.json 전체(패키지 약 1,260개)를 집계한 결과다.

| 라이선스 표기 | 개수 | 우리 정책 판정 |
|---|---|---|
| MIT 904, Apache-2.0 139, ISC 98, BSD-3 33, BSD-2 15, 0BSD 2, MIT-0 2, CC0-1.0 1, Unlicense 1 | 허용군 | 적합 |
| BlueOak-1.0.0 10 | 이음 허용 목록에 있음. 우리 정책에는 없음 | 도입하면 오너 결정 필요(해당 패키지는 tar, minimatch 등 개발 도구 쪽) |
| (MIT OR GPL-3.0-or-later) jszip 1 | 듀얼 | MIT 선택. 우리도 이미 MIT 로 선택 중 |
| (BSD-3-Clause OR GPL-2.0) node-forge 1 | 듀얼 | BSD-3 선택. PDF 인증서 서명을 도입할 때만 해당 |
| (MPL-2.0 OR Apache-2.0) dompurify 1 | 듀얼 | Apache-2.0 선택 |
| WTFPL 계열 3(sanitize-filename, truncate-utf8-bytes, utf8-byte-length) | 듀얼이거나 단독 | WTFPL 단독은 우리 정책에 없음. 해당 패키지를 가져올 일은 없음 |
| Python-2.0(argparse), CC-BY-4.0(caniuse-lite) | 개발 도구 | 번들에 들어가지 않음 |
| (none) 51 | 대부분 내부 워크스페이스(@genoffice/*), 나머지는 @rhwp/core(MIT, 로컬 링크), @univerjs/telemetry(npm 메타 Apache-2.0), khroma(미확인) | khroma 는 라이선스 칸이 비어 있어 미확인(다이어그램 쪽 의존으로 추정) |

* GPL 또는 AGPL 단독 라이선스 의존성은 package-lock 에 없다 [사실].
* 데스크톱 설치 파일에 동봉되는 Python 런타임의 numpy 휠이 GCC 런타임 라이브러리(GPL-3.0-or-later WITH GCC-exception-3.1)를 번들한다고 NOTICE 에 적혀 있다 [사실, `ieumoffice/NOTICE`]. 데스크톱 전용이고 우리가 가져올 대상이 아니다.
* 안드로이드 쪽: Google ML Kit(문서 스캐너, 한국어 글자 인식)는 독점 SDK 바이너리라고 NOTICE 가 밝힌다 [사실]. 우리 정책(MIT, Apache, BSD, ISC만)과 서버 없음 원칙에서 제외해야 한다. 사용 지표를 Google 로 보내며 끌 수 없다고 README 개인정보 절에 적혀 있다.
* Rust 크레이트: 모바일 `deny.toml` 허용 목록에 MPL-2.0(Tauri 빌드 보조 크레이트, 약한 파일 단위 카피레프트), OpenSSL, Unicode-3.0 등이 있다 [사실]. 네이티브 전용이라 우리와 무관.
* 이음 자체 허용 목록(`ieumoffice/tools/license-allowlist.mjs`)은 우리보다 넓다(BlueOak, CC0, CC-BY-4.0, Zlib, Unlicense, Python-2.0, Unicode-3.0 포함). 우리 THIRD_PARTY_NOTICES 는 이미 0BSD(tslib)와 Zlib(pako)를 받아들이고 있어 선례는 있으나, 이음 코드나 데이터를 가져올 때는 항목별로 허용 목록과 대조해야 한다.
* 동봉 데이터와 글꼴 [사실, `ieumoffice/NOTICE`]: Unicode UCD 데이터(Unicode-3.0, PDF 글자 편집의 부수 환산표), libhangul 한자 사전(BSD-3-Clause, 한자 변환), Pretendard와 Noto Serif KR 등(OFL-1.1), frontend-slides와 design-diversity 슬라이드 템플릿(MIT), anthropics/skills 의 docx pptx xlsx pdf 스킬(Apache-2.0), hangeul-gosu(MIT). 우리 정책에 맞는 것은 글꼴과 libhangul 이고, 슬라이드 템플릿과 스킬은 우리 기능과 무관하다.
* 이음 저장소 안에 GPL 코드를 직접 포함한 흔적은 찾지 못했다. 다만 전 파일을 검사한 것은 아니다 [미확인: 소스 트리 안에 라이선스 표기 없는 파일].

## 3. 우리보다 나은 점

### 3.1 한글 (HWP, HWPX)
* 우리 현재 [사실, `src\hwp\hwpview.js`, `reports\stage3.md`]: 쪽을 rhwp 가 만든 SVG 로 보여 주고, HWPX 본문 문단의 글자만 목록에서 골라 수정한다. 표 안 글자, 그림, 서식은 수정 제외. HWP(구형)는 보기만. 저장은 HWPX(exportHwpx)뿐. 샘플은 HWP 1개, HWPX 1개만 시험했다.
* 이음 방식: (1) 편집 화면은 rhwp 의 웹 편집기 rhwp-studio 를 그대로 쓰고(WYSIWYG, 표 칸 편집, 서식, 메모), 그 위에 자체 플러그인과 소스 패치 약 4,490줄(`ieumoffice/apps/hwp/scripts/rhwp-patches.mjs`)을 얹는다. (2) HWP 와 HWPX 둘 다 저장하며, HWP 저장 때 엔진이 빠뜨리는 바탕쪽과 메모, 탭 폭, 필드 종류를 따로 되살린다(`apps/hwp/src/main/section-tails.ts` 473줄, `tab-widths.ts` 604줄, `field-kinds.ts` 148줄). (3) 암호 걸린 hwp, hwpx 열기(AES, PBKDF2, `hwpx-password.ts` 238줄, `hwp5-password.ts` 169줄). (4) 변경 추적 문서를 지금 내용으로 열기. (5) 저장 전 원본 사본(.bak) 보관.
* 이음 모바일의 한글 보강 [사실, `ieumoffice/apps/mobile/AGENTS.md`]: 작은 화면에서 A4 쪽은 읽기 어렵다는 판단으로 엔진의 HTML 내보내기(exportSelectionHtml, exportControlHtml)로 화면 폭에 다시 흘리는 흐름 보기와 흐름 안 편집(`editors/hwpFlow.ts` 2,087줄, `flowEditing.ts` 1,585줄)을 따로 만들었다. 표는 시트 형태의 편집창(`HwpTableSheet.tsx`)으로 고친다. 편집기의 오른쪽 단추 메뉴는 모바일에서 막는다. 한 번에 열 수 있는 문서는 1개(웹뷰 메모리 부족 방지).
* 이음이 rhwp 에 얹은 패치 63개의 성격 [사실, `ieumoffice/vendor/rhwp-core/README.md` 와 `patches/`]: 대부분은 조판 보정(표와 개체 흐름, 각주 영역, 쪽 시작 위치, 다단, 한글 2024 인쇄 결과와 맞추기)이고, 편집 API 추가(쪽 번호 위치, 칸 하나 크기 바꾸기, 다단 구분선, 스타일 이동, 도형 복제, 표 안의 표를 칸 경로로 고치는 API, 개체 캡션 목록), 속도(편집 때 캔버스 측정 요청 줄이기, 서식 일괄 배치), 저장 보정(HWPX 그림 압축의 gzip 꼬리 제거, 접두사 정규화, 표 저장 검증)이 섞여 있다. 일부는 상위 rhwp 에 PR 로 들어갔다(예: PR 9569 gzip 꼬리, 8269 메모 API 가 merged. 9754 와 9885 는 closed). 어떤 패치가 0.9.2 에 이미 들어 있는지는 [미확인]이다.
* 우리 0.9.2 wasm 로 확인한 것 [사실, `node_modules\@rhwp\core\rhwp.d.ts`]: 이음이 0.9.1 에 패치로 얹던 표 칸 경로 API(`insertTableRowByPath` 등 ByPath 계열 179곳), 메모 API(`getMemoList`), 각주 모양(`getFootnoteShape`), 표 칸 글자 API(`getTextInCell`, `insertTextInCell`, `deleteTextInCell`), 글자 서식(`applyCharFormat`, `applyCharFormatInCell`), 표 행 열 삽입 삭제와 병합(`insertTableRow`, `deleteTableRow`, `mergeTableCells`)은 이미 들어 있다. 반대로 `resizeTableCell`, `setPageNumberPos`, `setColumnSeparator`, `duplicateFloatingControl`, `listObjectCaptions`, `getParagraphHeadText`, `moveStyle` 은 0.9.2 에 없다(이음 전용 패치). 즉 우리가 표 안 글자 수정과 기본 서식을 넣는 것은 엔진을 바꾸지 않고 화면 쪽 코드만으로 가능해 보인다 [추정: 실제 동작과 저장 후 재열기는 시험 전].
* 한계 [사실]: ieumoffice-android 는 편집 화면을 태블릿 기준으로 두고 "휴대폰에서는 편집기 화면이 좁다"고 적었다(README 알려진 한계). 저장은 안드로이드 저장소(SAF)에 한 번에 덮어쓰므로 쓰는 도중 앱이 죽으면 파일이 깨질 수 있다고 적었다. 인쇄와 PDF 내보내기는 없다.

### 3.2 워드 (docx)
5절에 따로 정리한다. 요약: 이음은 docx 를 열고 고치고 원래 형식으로 저장한다. 우리는 지원하지 않는다.

### 3.3 엑셀 (xlsx)
* 우리 현재 [사실, `HANDOFF.md`]: ExcelJS 읽기 저장(서식 16개 중 15개 유지), fast-formula-parser 수식 엔진(MIN, MAX, COUNTA, MATCH 직접 구현), 자체 표 화면.
* 이음 방식: Univer 격자 + OOXML 좁은 패치 저장. 파트를 파싱해서 통째로 다시 쓰지 않고, 바뀐 셀과 행의 XML 문자열만 치환한다. 저장 뒤에 계획에 없는 zip 항목의 해시가 달라졌으면 저장을 중단한다(`assertOnlyTouchedEntriesChanged`). 이해하지 못하는 구조는 추측해서 쓰지 않고 거부한다. 이 방식이 ExcelJS 의 "읽고 전부 다시 쓰기"보다 서식 보존에 유리할 가능성이 있다 [추정, 근거 `ieumoffice/packages/xlsx-gateway/AGENTS.md`].
* 모바일에서는 파일 읽기가 Rust 함수 호출이어서 Capacitor 웹뷰로 옮길 수 없다. Rust 를 wasm 으로 빌드한 사례는 이음 저장소에서 xlsx 에 대해서는 찾지 못했다 [미확인].

### 3.4 PPT (pptx)
* 우리 현재: PptxViewJS 보기 + slide XML 직접 글자 수정.
* 이음 방식: pptx-engine 이 변경 표시가 없는 요소는 원본 XML 조각을 그대로 내보내고, 바뀐 요소만 다시 쓴다. 우리의 "slide XML 직접 글자 수정"과 같은 계통이지만 도형 이동, 서식, 슬라이드 추가까지 범위가 넓다. 모바일 PPT 편집은 이음도 2판으로 미뤘다. 모바일 읽기에는 pptx-engine 을 쓰되 `node:crypto`, `node:zlib`, `node:fs` 를 대역(shim)으로 바꿔 끼운다 [사실, `ieumoffice/apps/mobile/AGENTS.md` 186행 부근].

### 3.5 PDF
* 우리 현재: pdf.js 보기, pdf-lib 저장(텍스트, 형광펜, 메모, 서명). 원문 글자 수정은 plan.md 에서 범위 제외.
* 이음이 더 하는 것: 쪽 정리(병합, 분할, 추출, 회전, 삭제, 복사 붙여넣기), 이미지로 PDF, 용량 줄이기, 암호 걸기 풀기(qpdf wasm), 파일 복구, 양식 입력, 기존 글자 편집과 영구 가림(PDFium wasm), 주석 한꺼번에 지우기와 굽기. 이 가운데 pdf-ops 패키지는 바이트를 받아 바이트를 돌려주는 순수 TS 함수 모음이고 Node 내장 모듈, 전역 Buffer, 네트워크를 쓰지 않는다는 점이 시험으로 강제된다(`ieumoffice/packages/pdf-ops/AGENTS.md`, `tests/no-node.test.ts`) [사실].

### 3.6 UI 흐름과 모바일 대응 [사실, `ieumoffice/apps/mobile/AGENTS.md`, `docs/plans/mobile-scope.md`]
* 한 번에 문서 1개만 연다(웹뷰 메모리 부족 방지). 미저장 상태에서 다른 문서로 넘어가려 하면 확인창.
* 자동 복구 사본(약 30초마다)과, 한글 문서를 처음 덮어쓰기 전 원본 백업. 백업 실패 시 저장하지 않는다.
* 편집은 "보기 우선 열기 후 편집 버튼" 흐름, 하단 시트(바텀시트) 도구, 키보드 위 수식 입력줄과 보조 키(엑셀), 길게 누르기 500ms, 두 번 누르기 300ms와 24px 안, 누르기 10px와 350ms 안 같은 손짓 판정값(`grid/gestureJudge.ts`, 실기기를 보고 고칠 값이라고 명시됨).
* 디자인 토큰만 쓰는 규칙(`--m-*`), 터치 크기와 간격, 글자 크기는 rem(OS 글자 크기 따름), 작은 화면(840px 미만)과 큰 화면 구분.
* 저장 도중 파일이 깨지지 않게 임시에 쓰고 열어 본 뒤 대상에 옮기는 순서(데스크톱), 저장 결과를 다시 열어 검증, 실패 사유 기록.
* 우리 쪽 대응 [사실, `HANDOFF.md`]: 우리는 원본을 덮어쓰지 않고 `_edited_날짜` 새 파일로 저장한다(plan.md 2절 5항). 360x800 기계 측정(U1 에서 U5)은 이미 갖췄다. 복구 사본과 단일 문서 정책은 문서상 없다 [미확인: 코드에 있는지 확인하지 않음].

## 4. 가져올 후보 표

난이도: 상중하. 용량은 현재 APK 21,572,769 B, dist 38MB(`release\모두문서.apk`, dist 측정) 대비 증가 추정. 웹뷰 열은 "안드로이드 웹뷰와 모바일 브라우저에서 동작 가능한가"에 대한 판단이다.

| 번호 | 항목 | 이음오피스 방식 | 우리 현재 | 난이도 | 용량 영향 | 라이선스 적합 | 웹뷰 동작 | 추천도 |
|---|---|---|---|---|---|---|---|---|
| 1 | HWPX 표 칸 글자 수정과 기본 글자 서식 | 편집기가 표 칸을 직접 편집. 모바일은 표 시트(`HwpTableSheet.tsx` 371줄, `hwpTableModel.ts` 194줄)로 칸별 편집. 엔진은 칸 경로 API | 본문 문단 글자만. 표 안, 서식 제외 | 중 | 거의 없음(엔진 이미 포함, 화면 코드 수 KB에서 수십 KB 추정) | 적합. 코드를 복사하지 않고 우리가 구현하면 NOTICE 의무 없음. 복사하면 Apache-2.0 의무(4절) | 가능(rhwp wasm 이 이미 폰에서 동작 설계. 우리 폰 실기는 미확인) | 상 |
| 2 | PDF 쪽 관리 도구(병합, 분할, 추출, 회전, 삭제, 이미지로 PDF, 양면 맞추기) | pdf-ops: bytes 입력 bytes 출력 순수 TS, pdf-lib 기반, Node 의존 없음이 시험으로 강제. 모바일은 웹 워커에서 실행 | pdf-lib 저장은 있고 쪽 관리 없음 | 하 | 작음(pdf-lib 이미 포함, 코드 수십 KB 추정) | 적합(Apache-2.0 코드는 출처 표기 후 복사 가능, 또는 pdf-lib 로 직접 구현) | 가능(Node 미사용 시험 존재, 모바일에서 같은 코드 사용 [사실]) | 상 |
| 3 | 워드 docx 보기와 본문 글자 수정(단계 도입) | 이음은 Tiptap + docx-engine 전체 편집. 5절 참고 | 없음 | 하(보기), 중(글자 수정), 상(이음 편집기 이식) | 보기 라이브러리 단독은 npm 풀린 크기 약 0.98MB(docx-preview, 번들 후 미측정). 지연 로딩 시 첫 화면 영향 없음 | 적합(docx-preview Apache-2.0, mammoth BSD-2, docx-engine Apache-2.0) | 보기 라이브러리는 브라우저용(추정, 실행 전). 이음 모바일 편집은 Android 에뮬레이터에서 확인 | 상(보기와 글자 수정까지) |
| 4 | 한글 흐름 보기(화면 폭에 다시 흘리기) | rhwp 의 `exportSelectionHtml` 등으로 문단과 표를 HTML 로 내보내 폭에 맞춰 표시. 흐름 안에서 글자 편집(`flowEditing.ts`) | A4 쪽 SVG 를 그림으로 보고 확대 버튼 | 중에서 상 | 코드 수십에서 100KB 대 추정(이음 구현 약 4,100줄), wasm 은 이미 포함 | 적합(재구현 또는 Apache-2.0 복사). 해당 API 는 0.9.2 d.ts 에 있음 [사실] | 가능(이음 모바일 기능. 폰 실기 속도는 이음도 미확인) | 상 |
| 5 | 압축 폭탄 방지 관문(zip-gate)과 열기 한도 | 파트별 실제로 풀어 선언 크기 초과 검사, 항목 수와 합계 한도(docx 항목 10,000, 파트 512MiB, 합계 1.5GiB 등) | 파일 50MB 상한과 시그니처 판별만 [사실]. zip 폭탄 방어는 문서상 없음 [미확인] | 하 | 495줄, 수 KB 추정 | 적합(Apache-2.0) | 가능(Node 미사용 규칙 [사실]) | 상 |
| 6 | 한컴 고지문 추가 | NOTICE 에 "본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다." 수록 | 상표 고지만 있고 이 문장 없음 [사실, 우리 파일 3곳을 문자열 검색] | 하 | 없음 | 필수 성격(이음 NOTICE 는 한컴이 요구한 것이라고 적었다. 한컴 원문 조건은 [미확인]) | 해당 없음 | 상(즉시 조치) |
| 7 | 암호 걸린 hwp, hwpx 열기 | 순수 JS 로 복호(AES-256-CBC, PBKDF2, HWP5 는 AES-128 CFB). `@noble/ciphers`, `@noble/hashes`(MIT), `cfb` | 암호 문서는 열지 못함 오류만 | 중 | 작음(noble 수십 KB 추정) | 적합 | 가능(순수 JS, 이음 모바일은 Rust 로 옮겼으나 원본은 Node 모듈) | 중 |
| 8 | PDF 기존 글자 편집 | PDFium wasm(@embedpdf/pdfium MIT, npm 풀린 크기 약 7.55MB)을 이용해 글자 객체를 수정. 글꼴 찾기와 부분 집합화 | 추가 텍스트만. 원문 수정은 범위 제외 결정 | 상 | 큼(wasm 수 MB, 지연 로딩 필요) | 적합(MIT). 부수 데이터 Unicode-3.0 은 우리 정책 밖이라 오너 결정 필요 | 이음 모바일 문서상 "완료"로 표시, 폰 성능과 글꼴 처리는 [미확인]. 데스크톱 구현(`apps/pdf/src/main/text-edit.ts`)은 node:fs 와 시스템 글꼴을 써서 그대로는 못 옮김 [사실] | 중에서 하(범위 결정 선행) |
| 9 | PDF 양식(AcroForm) 입력, 주석 한꺼번에 지우기와 굽기 | `FormLayer.tsx`, `annot-strip.ts`, `annot-flatten.ts` | 없음 | 중 | 작음 | 적합 | 가능 추정(구현 방식은 읽지 않음 [미확인]) | 중 |
| 10 | PDF 암호 걸기와 풀기 | qpdf wasm(ISC, npm 풀린 크기 약 1.38MB) | 없음 | 중 | 중(1.4MB 안팎, 지연 로딩) | 적합(ISC) | 가능(이음 모바일 워커에서 사용 [사실]) | 중 |
| 11 | 한글 저장 보정(HWP 저장 지원) | 바탕쪽과 메모, 탭 폭, 필드 종류를 저장 때 복원, hwp5-wasm(Rust, 279KB)으로 OLE 컨테이너 재작성 | HWP 는 보기만(저장 안 함) | 상 | 중(hwp5-wasm 279KB + TS 약 1,200줄) | 적합(Apache-2.0) | 가능(wasm 과 순수 TS. 단 이음 안드로이드판은 shim 으로 Node 모듈 대체) | 하(HWP 저장은 손실 위험이 커서 보류 권고) |
| 12 | rhwp-studio 전체 편집기 도입 | 상위 태그에서 studio 를 빌드해 iframe 으로 사용, 소스 패치와 플러그인 | 자체 최소 UI | 상 | 큼(studio 번들 크기 [미확인], wasm 은 이미 포함) | 적합(MIT) | 태블릿은 가능(ieumoffice-android). 휴대폰은 좁고 타자 지연 측정 있음. 이음 모바일은 별도 보강 코드로 해결 | 하(태블릿 한정이면 중) |
| 13 | 안드로이드 문서 접근(SAF) 플러그인: 영구 권한, 최근 문서, 같은 파일에 저장 | `DocumentsPlugin.java` 422줄(ACTION_OPEN_DOCUMENT, takePersistableUriPermission, openOutputStream "wt") | Downloads 에 새 파일 저장과 공유 시트, 원본 덮어쓰기 없음 | 중 | 없음 | 적합(Apache-2.0 복사 또는 직접 작성) | 안드로이드 전용 네이티브 코드(Capacitor 플러그인). 웹뷰 단독 아님 | 중(원본 덮어쓰기는 우리 정책 2절 5항과 충돌하므로 오너 결정 선행) |
| 14 | 번들 글꼴: Liberation 2.1.5(OFL-1.1), Carlito, Caladea, Pretendard | 데스크톱 docs 에 동봉(woff2 6.2MB, ttf 4.6MB 합계) | 나눔고딕 1종. Liberation 미번들로 일부 글자가 기기 기본 글꼴 [사실, HANDOFF.md 6절] | 하 | 중에서 큼(필요한 파일만 고르면 수 MB. 한글 글자는 포함 안 됨) | 적합(OFL-1.1. 이음 동봉본 LiberationSans-Regular.ttf 의 이름 표에 OFL 1.1 과 버전 2.1.5가 적힘 [사실]) | 가능 | 중 |
| 15 | 복구 사본(자동 저장)과 문서 1개만 열기 정책 | 약 30초마다 복구 사본, 미저장 전환 확인창 | 문서상 없음 [미확인] | 중 | 없음 | 아이디어 차용이라 의무 없음 | 가능(웹 코드) | 중 |
| 16 | 엑셀 저장을 OOXML 좁은 패치 방식으로 | xlsx-gateway(약 29,600줄), 바뀐 항목만 치환 | ExcelJS 전체 재작성, 서식 15/16 보존 | 상 | 중(jszip 이미 포함, 코드 수백 KB 추정) | 적합 | 순수 TS 이나 일부 파일이 `node:*` 를 씀. 읽기는 Rust 사이드카라 읽기까지 대체하려면 별도 구현 필요 | 하(손실 재현 확인 후 재검토) |
| 17 | Univer 격자 | 데스크톱과 모바일 모두 사용, 모바일 UI 플러그인 | 자체 표 화면 | 상 | 큼(@univerjs/core 풀린 크기 약 4.57MB(npm 최신 1.6.3 기준), 프리셋 합치면 더 큼, 번들 후 미측정) | 적합(본 패키지 Apache-2.0) | 가능 추정(이음 모바일 1판, 실기기 확인은 문서상 미완) | 하 |
| 18 | PPT 캔버스 편집(Konva) | apps/slides | PptxViewJS 보기 + 글자 수정 | 상 | 큼 | 적합 | 데스크톱 Electron 앱 코드가 대부분. 이음도 모바일 PPT 편집은 2판 계획 | 하 |
| 19 | docx 를 hwp 로 변환 | docx2hwp: rhwp 편집 API 로 빈 문서에 쓰기 | 없음 | 상 | 코드 약 2,700줄 | 적합 | 가능 추정 | 하(docx 지원 선행) |
| 20 | 한자 변환 | libhangul 사전(BSD-3-Clause)을 빌드 때 줄여 사용 | 없음 | 중 | 사전 크기 [미확인] | 적합(BSD-3, 바이너리 배포 시 고지 필요) | 가능 | 하 |
| 21 | AI 창, 웹 검색, 문서 점검 외 서버성 기능 | Claude 구독 CLI, API 키, OpenRouter, 검색 서비스, 업데이트 조회 | 서버 없음 원칙 | 해당 없음 | 해당 없음 | 기능 자체가 외부 전송 | 데스크톱 전용 또는 인터넷 필요 | 제외 |
| 22 | Google ML Kit 문서 스캔과 글자 인식 | 안드로이드 모바일 앱 | 없음 | 해당 없음 | 해당 없음 | 독점 SDK, 사용 지표 전송. 우리 정책 위반 | 안드로이드 네이티브 전용 | 제외 |
| 23 | hangeul-gosu(HWPX AI 제작 스킬, MIT) | Python 엔진과 Claude 스킬 | 없음 | 해당 없음 | 해당 없음 | MIT 이나 Python 과 AI 기반 | 웹뷰에서 동작 안 함 | 제외 |

표의 용량은 번들 후 실측이 아니라 npm 메타데이터와 줄 수에서 한 추정이다. 실제 도입 전에 형식별 동적 import 상태에서 빌드 크기를 측정해야 한다 [미확인].

## 5. 워드(docx) 지원 가능성 평가

### 5.1 이음이 하는 것 [사실]
* 엔진: `ieumoffice/packages/docx-engine`. 본문 최상위 요소를 블록 트리로 읽고 블록마다 원본 XML 조각과 순번을 붙인다. 저장은 바뀐 블록만 원본 XML 문자열에 끼워 넣고, 건드리지 않은 블록은 파싱과 재직렬화 없이 원본 부분 문자열을 그대로 복사한다. 바뀐 것이 없으면 원본 바이트를 그대로 돌려준다. 열 때 한도는 파트 10,000개, 파트당 512 MiB, 합계 1.5 GiB이고 zip64와 암호화 항목은 거부한다. 파싱하지 못한 문단은 원본을 지닌 passthrough 블록으로 보존한다.
* 편집기: Tiptap 3.31.0(MIT) 위에 자체 스키마(`apps/docs/src/renderer/editor/extensions.ts` 7,483줄, `convert.ts` 4,283줄). editor 폴더 전체 약 36,300줄, 렌더러 전체 약 28,600줄을 별도로 가진다.
* 모바일: `apps/mobile/src/renderer/editors/docx/` 약 4,300줄이 위 apps/docs 렌더러 코드를 상대 경로로 직접 가져다 쓴다(예: `../../../../../../docs/src/renderer/editor/extensions`). 즉 모바일 워드 편집기는 데스크톱 편집기 코드를 통째로 의존하고 있어 독립 모듈로 떼어 쓰기 어렵다.
* 모바일 요구 사항: `DecompressionStream('deflate-raw')` 를 제공하지 않는 웹뷰에서는 읽기 보기를 쓸 수 없다고 안내하도록 해 두었다(`findings.md` 1611행 부근). 우리 안드로이드 웹뷰가 이를 지원하는지는 [미확인].
* 의존: docx-engine 은 차트, 사용자 도형, SmartArt 처리에 pptx-engine 의 하위 경로(chart-workbook, custgeom, dgm-hier)를 가져다 쓴다. 따라서 docx-engine 을 가져오면 pptx-engine 일부도 따라온다.

### 5.2 우리 앱에 넣는 선택지 [판단]
| 선택지 | 내용 | 난이도 | 라이선스 | 웹뷰 동작 | 판단 |
|---|---|---|---|---|---|
| A. 보기 전용 | docx-preview(Apache-2.0, 0.4.1)나 mammoth(BSD-2-Clause, 1.13.1)로 화면에 표시. 둘 다 이음에는 없고 npm 메타데이터로 라이선스만 확인했다 | 하 | 적합 | 브라우저 라이브러리라 가능할 것으로 추정, 한글 문서 품질은 [미확인] | 가장 먼저. mammoth 는 의미 단위 HTML 변환이라 쪽 모양이 사라지고, docx-preview 는 쪽 모양 재현을 목표로 한다고 알려져 있으나 이 조사에서 실행해 보지 않았다 |
| B. 본문 문단 글자 수정 + 저장 | 우리 PPT, HWPX 와 같은 방식. JSZip(이미 번들) 으로 word/document.xml 을 열어 w:p 단위로 글자를 바꾸고 나머지 파트는 그대로 두어 저장 | 중 | 적합(우리 코드) | 가능 | A 다음 단계. 한 문단이 여러 w:r 로 쪼개지는 문제가 핵심이다. 이음 엔진은 같은 문제를 `patchParagraphTexts`(바뀐 문단의 w:t 만 수정, 어긋나면 항목을 다시 만듦)로 다룬다. 참고용으로 읽을 가치가 있다 |
| C. 이음 docx-engine 만 도입 | 읽기 모델과 저장 로직을 가져오고 편집 화면은 우리가 단순하게 구성 | 상 | 적합(Apache-2.0, NOTICE 의무) | 순수 TS 라 가능(Node 미사용 규칙 [사실]). 번들 크기 [미확인] | 4만 줄을 이해하고 유지해야 해 부담이 크다. B 에서 한계가 확인된 뒤 재검토 |
| D. 이음 모바일 워드 편집기 이식 | Tiptap 스키마와 도구 막대까지 | 매우 상 | 적합 | 이음은 Tauri 환경에서 확인. 우리는 새로 통합해야 함 | 권하지 않음. 이식 대상이 약 6만 4천 줄(editor 36.3k + 렌더러 28.6k)이고 React, Tauri 호스트와 얽혀 있다 |

### 5.3 권고
1. A(보기)를 먼저 넣어 오너의 "워드도" 요구를 가장 낮은 비용으로 충족한다. 형식별 동적 import 구조(우리 viewers.js)에 맞춰 지연 로딩한다.
2. 한글 글꼴 정책: 우리 앱은 나눔고딕 1종이다. 쪽 모양 재현과 영문 Calibri, Times 계열 대체를 위해 14번 항목(Liberation, Carlito 등 OFL 글꼴)을 함께 검토한다.
3. B(본문 글자 수정)는 A 의 렌더링 품질을 폰에서 확인한 뒤 결정한다. 저장은 우리 정책대로 새 파일(_edited_날짜)로 하고, 표 안 글자, 서식, 변경 추적 문서는 제외 또는 읽기 전용으로 두고 안내한다(이음 모바일도 변경 추적과 편집 보호 문서는 읽기 전용으로 연다 [사실]).
4. 이음 방식에서 가져올 아이디어: 건드리지 않은 부분은 원본 바이트를 그대로 둔다. 암호화 docx 는 열지 않고 안내만 한다. 열기 한도(zip-gate)를 먼저 둔다.

## 6. Apache-2.0 코드를 가져올 때 지킬 것

근거: Apache License 2.0 원문 4절(재배포), 6절(상표), `ieumoffice/LICENSE`, `ieumoffice/NOTICE`. 이 절은 법률 자문이 아니라 라이선스 조문과 이음 NOTICE 를 읽은 실무 정리다. 최종 판단이 필요하면 [미확인]으로 남겨 오너 결정을 받는다.

1. 라이선스 사본 동봉(4절 a호): 가져온 코드를 포함해 배포하는 모든 형태(웹 배포본, APK)에 Apache License 2.0 전문을 함께 둔다. 우리 앱은 이미 라이선스 화면(`src\common\licenses\index.js`)과 `src\assets\licenses\*` 구조가 있으므로 `ieumoffice.Apache-2.0.LICENSE` 같은 파일을 추가하고 화면에 연결한다.
2. 바꾼 파일에 변경 표시(4절 b호): 가져와서 고친 파일마다 눈에 띄는 주석으로 "이 파일은 아무개가 몇 월 며칠에 이렇게 바꿨다"를 남긴다. 이음 소스 파일에는 파일별 저작권 머리말이 없다(docx-engine 59개 파일 모두 Copyright 와 SPDX 문자열 없음, 확인함 [사실]). 그러므로 우리가 복사하는 파일 머리에 다음 틀을 직접 넣는다.
   ```
   Original: https://github.com/pblsketch/ieumoffice (path, commit 해시)
   Copyright 2026 Mainfunc, Inc. (GenOffice), modified by the IeumOffice contributors
   Licensed under the Apache License, Version 2.0
   Modified 2026-MM-DD for AllDoc: (바꾼 내용 한 줄)
   ```
3. 기존 고지 유지(4절 c호): 복사한 원본에 이미 있는 저작권, 특허, 상표, 출처 문구는 지우지 않는다.
4. NOTICE 처리(4절 d호): 원본에 NOTICE 파일이 있으므로 파생물을 배포할 때 그 안의 출처 고지를 우리 NOTICE 문서나 화면에 옮겨 적어야 한다. 최소한 다음을 옮긴다. (가) "GenOffice, Copyright 2026 Mainfunc, Inc. This product includes software developed at Mainfunc, Inc." (나) "IeumOffice(https://github.com/pblsketch/ieumoffice)는 GenOffice(https://github.com/genspark-ai/genoffice)를 수정한 판이고 수정분도 Apache-2.0" 문단과 "제휴, 후원, 승인 관계 없음" 문장. (다) 가져온 부분이 쓰는 제3자 항목만 선별해 옮긴다(예: 글꼴을 가져오면 해당 글꼴의 OFL 고지, 한자 사전을 가져오면 libhangul 의 BSD-3 고지 전문). NOTICE 내용은 정보 제공용이며 라이선스를 바꾸지 않고, 우리 고지를 덧붙이는 것은 허용된다.
5. 상표(6절): 이음오피스, IeumOffice, GenOffice, Genspark 의 이름과 로고는 쓰지 않는다. 이음 NOTICE 도 같은 취지를 적고 있다. 이음의 아이콘, 로고, AI 단추 그림은 이음이 만든 독자 구성물이므로 복사하지 않는다. 우리가 "이음오피스 기반"이라고 쓰는 것은 출처 표기로만 한다.
6. 특허(3절): 기여자가 주는 특허 사용권은 우리가 특허 소송을 걸면 종료된다. 일반 개인 프로젝트에는 영향이 거의 없으나 알아 둔다.
7. 우리 저장소 라이선스: GCODE77/alldoc 은 현재 라이선스가 비어 있다 [사실, GitHub API license null]. Apache 코드는 그 파일 범위에서 Apache-2.0 을 유지해야 하고, 우리가 쓴 부분은 다른 조건으로 줄 수 있다(Apache 4절은 수정분에 다른 조건을 허용한다). 복사한 코드는 `src/vendor/ieum/` 같은 한 폴더에 모으고 폴더 안에 LICENSE 와 NOTICE 를 두며, 저장소 전체 라이선스를 정하는 것은 오너 결정으로 남긴다.
8. 파일마다 출처 확인: 이음 저장소 안에는 Apache-2.0 이 아닌 것이 섞여 있다. vendor/rhwp-core(MIT), vendor/drawio(draw.io), 스킬 폴더(anthropics/skills Apache-2.0, 그 밖 MIT), 슬라이드 템플릿(MIT), 한자 사전(BSD-3), 글꼴(OFL), `tools/ooxml-validate/schemas`(ISO와 ECMA 스키마, 개발 도구 전용). 복사 전에 해당 폴더의 LICENSE 나 README 를 읽는다.
9. 듀얼 라이선스 선택 기록: jszip 은 MIT, node-forge 는 BSD-3, dompurify 는 Apache-2.0 으로 선택한다고 THIRD_PARTY_NOTICES 에 기록한다(jszip 은 이미 기록됨).
10. OFL 글꼴: OFL 원문을 글꼴 옆에 두고, Reserved Font Name(Pretendard, Noto Serif KR 의 Source, Playfair Display 등)이 있는 글꼴은 수정하거나 부분 집합으로 만들면 이름을 바꿔야 한다. 이음은 부분 집합 글꼴을 GenOffice 접두 이름으로 다시 낸다. 우리는 NanumGothic 부분 집합 금지 결정(`THIRD_PARTY_NOTICES.md`)과 같은 기준을 적용한다.
11. 한컴 고지: rhwp 와 이음은 "본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다." 문장을 NOTICE 에 둔다(`ieumoffice/NOTICE`, rhwp README 531행 [사실]). 우리 `THIRD_PARTY_NOTICES.md`, `src\common\licenses\index.js`, `src\assets\licenses\rhwp.LICENSE` 에서 이 문장을 찾지 못했다. 이음 코드를 도입하지 않더라도 rhwp 를 쓰는 지금 시점에 추가를 권한다.
12. 도입 기록: 가져온 파일 목록, 원본 경로, 커밋 해시, 가져온 날짜, 바꾼 내용을 한 파일(`docs/ieum_import.md` 같은 곳)에 남긴다. 이음이 `AGENTS.md` 의 "원본과 다른 점" 절로 하는 방식과 같다.

## 7. 라이선스 위험 정리

1. 직접 의존 GPL, AGPL: 없음 [사실, package-lock 집계]. 듀얼 라이선스 3건(jszip, node-forge, dompurify)은 허용 쪽을 선택하면 된다.
2. 우리 정책 밖 라이선스: BlueOak(개발 도구), Unicode-3.0(PDF 글자 편집용 데이터), CC-BY-4.0(개발 도구), WTFPL 단독 2건(개발 도구). 이 가운데 번들에 들어갈 수 있는 것은 Unicode-3.0 데이터뿐이고, PDF 글자 편집(8번)을 도입할 때만 문제가 된다.
3. 독점 바이너리: Google ML Kit(안드로이드 모바일 앱). 도입 금지.
4. 상표와 출처: 이음오피스와 GenOffice 이름 사용 금지, 한컴 고지문 누락(우리 현재 상태).
5. 이음 자체의 컴플라이언스 품질: 소스 파일에 파일별 저작권 머리말이 없고 NOTICE 에 의존한다. 우리는 복사 시 머리말을 직접 붙여야 한다.
6. 원본의 원본: GenOffice 가 Apache-2.0 이므로 이음은 파생물이다. 이음이 새로 쓴 부분(소유 코드)의 권리는 이음 기여자에게 있고 Apache-2.0 이다. 이음의 기여자 서명 방식이나 제3자 코드 혼입 여부는 [미확인].
7. 이음 코드의 품질과 법적 상태가 우리 책임으로 넘어온다: 복사한 코드에 문제가 있으면 우리가 고쳐야 한다. 업데이트를 따라가는 비용도 우리가 진다(이음은 원본 수정을 계속 받아오며 "원본과 다른 점" 문서를 관리한다).

## 8. 추천 상위 5

1. HWPX 표 칸 글자 수정과 기본 서식(4절 1번): 0.9.2 엔진에 칸 경로 API 가 이미 있어 추가 용량 없이 가능. 난이도 중.
2. PDF 쪽 관리 도구(4절 2번): 병합, 분할, 추출, 회전, 삭제. pdf-ops 를 참고해 pdf-lib 로 구현. 난이도 하.
3. 워드 docx 단계 도입(4절 3번, 5절): 보기 먼저, 이어서 본문 글자 수정. 이음 편집기 이식은 비권장.
4. 한글 흐름 보기(4절 4번): 폰 화면 폭에 맞춰 다시 흘리는 보기. 이음 모바일이 같은 엔진 API 로 구현해 둠.
5. zip 압축 폭탄 방지 관문(4절 5번): 작고 쉬우며 모든 zip 기반 형식(xlsx, pptx, docx, hwpx)에 효과가 있음.
즉시 조치: 한컴 고지문 추가(4절 6번).

## 9. 미확인 사항

* 폰 실기기에서 이음 한글, 워드, 엑셀, PDF 편집이 쓸 만한지(이음 문서에도 갤럭시 S24+ 실기 확인은 마크다운과 텍스트 열기뿐).
* 이음 방식 코드를 우리 Capacitor 웹뷰에 올렸을 때의 번들 크기, 메모리, 속도(번들을 만들어 보지 않음).
* rhwp 0.9.2 에 이음 패치 63개 가운데 몇 개가 이미 들어 있는지. 이음 패치의 조판 보정이 우리 샘플 문서에서 차이를 만드는지.
* rhwp-studio 빌드 결과물의 크기. pblsketch/rhwp 포크 내용(복제가 끝나지 않아 읽지 못함. gh api 로는 main 이 상위보다 8,136 커밋 뒤처져 있고 devel, memo-api 등 브랜치는 상위 PR 용으로 보인다는 것만 확인).
* docx-preview, mammoth 의 한글 문서 렌더링 품질과 폰 성능(라이선스만 확인).
* 우리 안드로이드 웹뷰가 `DecompressionStream('deflate-raw')` 를 지원하는지.
* 한컴이 요구하는 고지 문구의 원문 조건(이음 NOTICE 와 rhwp README 의 인용만 확인).
* 이음 저장소 전 파일의 라이선스 표기 일치 여부(전수 검사 안 함). khroma 패키지 라이선스.
* 우리 앱에 복구 사본, 단일 문서 정책, zip 폭탄 방어가 이미 있는지(코드를 읽지 않음).
* Univer 모바일 격자와 모바일 PDF 글자 편집의 실제 사용성, PDFium wasm 의 압축 후 크기.
* 이음 저장소의 향후 변경: 이 문서는 2026-12-10 시점 main 기준이다. 이음은 하루 단위로 푸시가 있다(마지막 푸시 2026-12-09).
