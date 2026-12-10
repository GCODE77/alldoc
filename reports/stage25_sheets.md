# 25단계: 엑셀 편집기를 Univer 로 교체 (결과 보고)

## 한 일
* 엑셀(.xlsx)/CSV/TSV 보기 화면을 Univer 0.25.1(Apache-2.0)로 교체. 한국어 UI(영어 선택 시 en-US), 클래식 리본(좁은 화면에서는 접힌 리본), 수식 입력줄, 시트 탭, 확대, 상태 표시줄 통계.
  * preset: core, filter, sort, conditional-formatting, data-validation, find-replace, note, drawing, table, hyper-link (개별 `@univerjs/preset-sheets-*` 만 사용. 유료 `@univerjs-pro/*` 를 끌어오는 `@univerjs/presets` 메타 패키지는 쓰지 않음).
* 변환(src/xlsx/univer/convert.js, 순수 함수, Node 시험 가능): xlsx(ExcelJS) <-> Univer 스냅숏. 값, 수식(공유 수식 포함), 서식(글꼴·채움·테두리·정렬·표시 형식·테마 색), 병합, 열 너비/행 높이, 숨김, 여러 시트, 틀 고정, 확대, 눈금선, 시트 색, 하이퍼링크, 메모, 데이터 유효성, 조건부 서식(셀 값/수식/텍스트 포함/색 눈금), 자동 필터, 이름 정의, 셀 안 부분 서식(굵게·색 등) 유지.
* 저장 전 경고(lossy.js): 원본 zip 을 훑어 차트, 그림, 도형, 피벗, 슬라이서, 매크로, 외부 링크, 스레드 댓글, 양식 컨트롤, 포함 개체, 표, 스파크라인, 시트 보호를 찾아 "저장하면 사라지는 내용" 안내와 저장 전 확인창을 띄움. 원본은 바뀌지 않고 `_edited` 이름으로 저장, 원본 백업.
* CSV/TSV(csv.js): 구분자(쉼표/세미콜론/탭), 줄바꿈, BOM, 따옴표 그대로 왕복. CP949 는 읽고 UTF-8(BOM)로 저장. 수식처럼 보이는 글은 수식으로 해석하지 않음. 수식 결과를 저장할 때만 CSV 주입 방지.
* 뷰어 계약 유지: 더티 표시(변경 명령만 계산, 선택/확대 변경은 제외) -> 자동 저장, 보관함 저장, 다운로드, 내보내기(인쇄/CSV), `getSheetRows`.
* 지연 로드: Univer 는 `sheetview.js` 안에서만 동적 import. 별도 청크(`host-*.js`, 로케일 조각 포함)이며 서비스 워커 미리 캐시에서 제외(vite.config.js 의 지연 전용 계산을 mermaid 와 Univer 두 묶음으로 일반화).
* 라이선스: `scripts/check_licenses.mjs` OVERRIDES 에 `@univerjs/telemetry@0.25.1`(license 필드 없음, 파일은 Apache-2.0) 한 건 추가. `src/assets/licenses/univer-bundle.LICENSE`(Apache-2.0 전문, 의존성 목록, 이음오피스 NOTICE 전문), 앱 "오픈소스 라이선스" 항목, THIRD_PARTY_NOTICES.md 에 Univer 행과 "가져온 코드" 문단(옮겨 온 파일: `src/xlsx/univer/createuniver.js`, 머리말에 원 저작권 표기 유지) 추가.

## 추가한 의존성(모두 정확한 버전 고정)
| 패키지 | 버전 | 라이선스 |
|---|---|---|
| @univerjs/core, engine-render, themes, preset-sheets-* 10개 등 | 0.25.1 | Apache-2.0 |
| react, react-dom (Univer 의 peer) | 19.2.4 | MIT |
| rxjs (Univer 의 peer) | 7.8.2 | Apache-2.0 |
| 그 밖의 전이 의존(radix-ui, numfmt, opentype.js, redi 등) | - | MIT/ISC/BSD-3/Apache-2.0 |

## 번들 크기
* Univer 청크 `host-*.js` 6,651 kB(gzip 1,856 kB) + CSS 88 kB + 한국어/영어 로케일 조각(각 약 320 kB, 필요한 언어만 받음). 처음 엑셀/CSV 를 열 때만 받는다.
* 첫 화면 청크: 라이선스 원문 추가(약 170 kB)로 `index-*.js` 765 -> 939 kB(gzip 194 -> 214 kB).
* 서비스 워커: 미리 캐시 233개 10.3 MB, 지연 전용 148개 15.1 MB(mermaid + Univer).

## 시험
* `npm test` 485/485 통과(이번 단계 새 시험 26개: `tests/xlsx_univer.test.js`). `npm run build` 통과. `check:licenses` 통과. i18n ko/en 908 일치, 섀도 없음.
* 샘플 xlsx 전부 열기 -> 스냅숏 -> 저장 -> 다시 열기 왕복에서 값/수식/병합/크기/서식/틀 고정이 같음(Node 시험 + 내장 브라우저에서 실제 Univer 거친 왕복 6개 파일 차이 0건).
* 내장 브라우저(개발 서버, 빌드본 미리보기): 한국어 리본 표시, 편집 시 저장 단추 활성, 조건부 서식/메모/유효성/이름 정의가 스냅숏에 반영, 필터·병합·틀 고정 저장 후 ExcelJS 로 다시 읽어 확인. 빌드본(CSP 그대로, 'unsafe-eval' 없음)에서 Univer 동작, CSP 위반 0건, 외부 주소 요청 0건(리소스 25개 모두 same-origin).
* 375px 폭에서 CSV 열기: 가로 넘침 없음, 접힌 리본, 수식줄/시트 탭/확대 동작.

## 못한 것, 한계
* 차트, 그림, 도형, 피벗, 슬라이서, 매크로, 스파크라인, 시트 보호, 표(table) 서식은 저장하면 사라진다(경고 후 저장). Univer drawing 의 그림을 저장에 반영하지 않음.
* 조건부 서식은 셀 값/수식/텍스트 포함/색 눈금만, 데이터 유효성은 목록/숫자/날짜/길이/사용자 지정만 다룬다. 아이콘 집합, 데이터 막대 등은 사라진다(안내함).
* 필터 조건 자체(숨겨진 행 결과)와 정렬 상태는 저장되지 않고 필터 범위만 저장.
* 셀 없는 숨김 행은 높이 정보가 없으면 ExcelJS 가 기록하지 않아 15pt 높이를 덧붙인다(보이는 결과 동일).
* Univer 는 0.25.1 고정(1.x 아님). 실제 Android 기기 WebView 확인은 못 함(내장 브라우저 375px 모바일 에뮬레이션만). 모바일 화면에서 앱 셸 위쪽이 차지해 시트 영역이 작다(약 390px 높이).
* AI getText/setText 는 이전에도 xlsx 에서 지원하지 않아 추가하지 않음.
* 대용량: 약 3만 행 변환 시험 통과(1.3초). 화면 렌더/메모리는 기기별 미확인.

## 위험
* Univer 청크가 크다(gzip 1.9 MB). 오프라인 첫 사용 시 한 번은 네트워크가 필요(설치 후 첫 사용 때 받아 캐시).
* ExcelJS 가 알지 못하는 확장(x14 조건부 서식 등)은 저장 때 사라질 수 있음. 경고에 포함되지 않는 항목이 있을 수 있어 원본 백업을 항상 남김.
* react 19 가 앱 전체 의존성에 들어옴(Univer 전용, 첫 화면에는 로드되지 않음).
