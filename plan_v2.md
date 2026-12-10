# plan_v2.md 모두문서 2차 확장: 한 창에서 여러 문서(탭) + 새 형식 6종

## 승인 게이트 / 상태: 승인 (오너 사전 위임 2026-12-10, 반박 검토 반영)

작성 2026-12-10 / 작성 깐돌이(Opus 리드) / 근거: 이 문서 2절(조사), 기존 research.md·plan.md
오너 요청 원문 요지: "한글, 워드, 엑셀, 파워포인트, PDF, EPUB, 마크다운, Hamlet(→HTML로 해석), 마인드맵, 다이어그램, 화이트보드 파일을 한 창에 열고 고칠 수 있으면 좋겠다."

## 1. 범위

| 묶음 | 내용 | 이미 됨 / 새로 |
|---|---|---|
| A. 탭 | 여러 파일을 동시에 열어 탭으로 전환. 탭마다 저장 상태 따로 | 새로 |
| B. 마크다운 .md | 글 편집 + 미리보기 전환 | 새로 |
| C. HTML .html/.htm | 소스 편집 + 안전 미리보기(스크립트 실행 안 함) | 새로 |
| D. EPUB .epub | 장(chapter) 단위 읽기 + 본문 글자 수정·저장 | 새로 |
| E. 마인드맵 .xmind / .mm(FreeMind) / .opml | 가지 그림 보기 + 가지 글 수정·추가·삭제 | 새로 |
| F. 다이어그램 .drawio / .mmd(Mermaid) | 보기 + 도형 글 수정(drawio), 코드 수정+미리보기(Mermaid) | 새로 |
| G. 화이트보드 .excalidraw | 보기 + 글 수정, 도형 이동, 펜으로 그리기 추가 | 새로 |
| 기존 | 한글, 워드, 엑셀, PPT, PDF, 텍스트 | 이미 됨(탭 안으로 옮김) |

"Hamlet"은 HTML로 해석했다(Haskell 템플릿 Hamlet일 가능성은 낮음). 다르면 오너가 알려 준다.

## 2. 조사 결과와 결정 (라이선스 정책: MIT/Apache/BSD/ISC만, GPL·AGPL 금지)

| # | 주제 | 후보 | 결정 | 이유 |
|---|---|---|---|---|
| 42 | 탭 구조 | 기존 main.js 단일 `current` | 탭 배열 `tabs[]` 로 바꾸고 탭마다 컨테이너 유지(숨김) | 뷰어 mount 계약({canSave,getSave})을 그대로 재사용 |
| 43 | 동시 탭 수 | 무제한 / 제한 | 최대 6개. 한글(WASM)·PDF 는 메모리가 커서 합계 문서 크기 300MB 넘으면 새 탭 거부 안내 | 폰 메모리 보호 |
| 44 | 마크다운 | markdown-it (MIT), marked (MIT) | markdown-it + 기존 sanitize.js 통과 | 표준 준수, 플러그인 적음 |
| 45 | HTML 미리보기 | iframe sandbox | `sandbox=""`(스크립트·폼·외부이동 금지) + srcdoc, 외부 이미지 로드는 CSP로 차단 | 남의 HTML 실행 방지 |
| 46 | EPUB | epub.js (BSD-2) / 직접 | 직접: jszip(이미 있음) + OPF spine 파싱 + zipgate + sanitize | epub.js 는 유지보수 정체, 편집 미지원. 직접이 가볍다 |
| 47 | 마인드맵 | 외부 라이브러리 / 직접 SVG | 직접 SVG 트리 배치. .xmind(zip의 content.json, 구형 content.xml은 보기만), .mm(XML), .opml(XML) | 세 형식 모두 단순 트리 |
| 48 | drawio | drawio 뷰어(Apache, 수 MB) / 직접 | 직접: mxGraphModel(압축 시 base64+inflate) 파싱해 사각형·타원·선·글만 SVG로. 못 그리는 모양은 회색 상자+이름 | 무게. 원본 XML은 글(value)만 바꿔 보존 |
| 49 | Mermaid | mermaid (MIT, 약 2~3MB) | 지연 로드. 코드 편집+미리보기 | 직접 구현 불가 수준 |
| 50 | 화이트보드 | @excalidraw/excalidraw (MIT, React 포함 수 MB) / 직접 | 직접 SVG: rectangle/ellipse/diamond/line/arrow/text/freedraw 지원, 그 외 요소는 원본 보존 후 회색 표시 | React 추가 없이 가볍게. 손그림 느낌(roughjs, MIT)은 선택 |
| 51 | 저장 원칙 | 다시 쓰기 / 부분 수정 | 모든 새 형식: 원본 구조 보존, 바뀐 값만 교체(기존 HWPX·DOCX 방식과 같음) | 다른 앱 호환 |
| 52 | 크기 | — | 1차 웹 번들 증가 300KB 이하(gzip), mermaid 는 지연 로드 별도 | 첫 화면 속도 유지 |

## 3. 단계와 담당 (규칙: 리드 Opus 가 나누고 Sonnet 이 구현, 리드가 재검증)

| 단계 | 내용 | 담당 | 통과 기준(낮추지 않음) |
|---|---|---|---|
| 8 | 탭(A) | [Sonnet · high] | 6개 형식 동시 열기·전환 시 각 편집 내용 유지, 탭별 미저장 표시(●), 탭 닫기 시 저장/버리기/취소, 공유로 받은 파일은 새 탭, 기존 테스트 186 전부 통과, 360px 폭에서 탭 가로 스크롤 |
| 9 | 마크다운·HTML(B,C) | [Sonnet · medium] | 샘플 각 3개 열기·수정·저장·다시 열기 일치, HTML 미리보기에서 `<script>`·onerror·javascript: 실행 0건(시험으로 확인) |
| 10 | EPUB(D) | [Sonnet · high] | 공개 도메인 샘플 3개: 목차·장 이동, 1장 글 수정 후 저장한 파일을 다시 열어 그 글만 바뀜(다른 항목 바이트 동일), mimetype 항목 맨 앞·무압축 유지, 압축폭탄 거부 |
| 11 | 마인드맵(E) | [Sonnet · high] | 형식별 샘플 2개 이상: 가지 수 원본과 일치, 글 수정·가지 추가·삭제 후 저장→다시 열기 일치 |
| 12 | 다이어그램(F) | [Sonnet · high] | drawio 샘플 3개(압축/비압축 포함) 보기, 글 수정 저장 후 다른 셀 XML 동일; Mermaid 3개 미리보기 |
| 13 | 화이트보드(G) | [Sonnet · high] | 샘플 3개: 요소 수 일치, 글 수정·이동·펜 그리기 저장 후 다시 열기 일치, 모르는 요소 보존 |
| 14 | 통합 검증·릴리즈 | 리드 [Opus · high] | npm test 전부 통과, 브라우저로 형식별 화면 확인, APK 서명 SHA-1 이전과 동일, 각 단계 끝마다 릴리즈(v1.6.0~) |

샘플은 모두 직접 만든 합성 파일 또는 공개 도메인(EPUB: 구텐베르크 등)만 저장소에 넣는다. 오너 개인 파일은 samples_private/ 에만.

## 3-1. 이음오피스(ieumoffice.com) 대조 (2026-12-10 오너 제공 링크)

* 요청한 형식 목록은 이음오피스 홈페이지에 나온 목록과 같다. 따라서 "Hamlet"은 HTML이 맞다.
* 이음오피스는 탭으로 문서를 연다. 우리도 탭으로 연다(8단계).
* 이음오피스는 처음 덮어쓸 때 원본을 .bak으로 남긴다. 우리는 폰에서 "수정본" 새 이름으로 저장하므로 원본이 이미 보존된다. 따라서 추가하지 않는다.
* 오너 지시(2026-12-10): "여기 사이트 참조해서 우리도 같은 기능 다 만들어라". 아래 기능을 범위에 추가한다.

| 단계 | 기능 | 방식 | 통과 기준 |
|---|---|---|---|
| 15 | PDF → 한글(HWPX) 변환 | pdf.js로 글자와 위치를 뽑아 문단·줄 단위로 HWPX를 만든다. 이미지는 1차 범위에서 제외한다 | 합성 PDF 3개를 변환하면 글자 누락 0건이고, 결과 파일을 우리 앱에서 다시 열 수 있다 |
| 16 | AI 편집 창 | 오너가 켜야만 동작한다. 사용자가 자기 API 키(Claude 등)를 넣는다. 보낼 때마다 "이 문서 내용이 AI 회사로 전송됩니다" 확인을 받는다. 고친 내용은 미리 보고 적용하거나 되돌린다. 자주 쓰는 지시는 "스킬"로 저장한다 | 키가 없으면 전송 0건(시험으로 확인), 적용 후 되돌리면 원문과 같다, 키는 기기에만 저장하고 저장소·로그에 남지 않는다 |
| 17 | 새로 만들기 | 빈 발표 자료(pptx), HTML 페이지, 마인드맵, 마크다운 문서를 템플릿에서 만든다 | 형식마다 만든 파일을 저장한 뒤 다시 열 수 있다 |
| 18 | PC 앱 (오너 지시 2026-12-10 "PC 버전도 만들어도 좋을듯") | Electron(MIT) + electron-builder(MIT)로 기존 웹 빌드를 감싼 Windows 설치 파일(AllDoc-Setup-vX.exe)을 만든다. 파일 연결(.hwp 등 더블클릭으로 열기), 탭, GitHub 릴리즈 기반 업데이트 알림(electron-updater, MIT). Tauri는 Rust 도구 설치 부담으로 보류. Mac·Linux 설치 파일은 이후 | Windows 11에서 설치·실행·파일 열기·저장 동작, 서명 없는 설치 파일은 SmartScreen 경고가 뜬다는 안내 포함, 의존성 라이선스 검사 통과 |
| 19 | 화면 언어 | 한국어와 영어 2개부터 시작한다(이음오피스는 22개) | 영어로 바꾸면 화면에 한국어가 남지 않는다 |

* 할 수 없는 것:
  * iPhone·iPad 앱: Mac과 Apple 개발자 계정이 있어야 빌드하고 배포할 수 있는데, 이 PC는 Windows다. 대신 iPhone 사파리에서 웹 주소로 쓰거나 "홈 화면에 추가"로 쓰도록 안내한다.
  * 터미널 명령과 MCP 연동: PC용 개발자 기능이라 폰 앱과 맞지 않는다. 별도 과제로 남긴다.

## 4. 위험

* 탭 리팩터링이 기존 저장·공유·업데이트 흐름을 깨뜨릴 수 있음 → 8단계를 먼저, 회귀 시험 강화.
* drawio·excalidraw 는 기능이 매우 많아 "모든 그림 똑같이"는 불가. 1차는 기본 도형·글만, 나머지는 보존+회색 표시로 명시한다.
* 구형 .xmind(XML, 2018 이전)는 보기만.
* 폰 메모리: 탭 제한(43)으로 대응, 실기기 미확인.

## 5. 변경 기록
* 2026-12-10 초안.

## 6. 반박 검토 반영 (reports/plan_v2_review.md, Sonnet 검토 25건: 높음 7, 중간 13, 낮음 5)

| 검토 | 반영 |
|---|---|
| H1 mermaid 12.x가 elkjs(EPL/GPL)에 의존 | mermaid는 **11.13.x로 고정**한다. 빌드 후 번들에 elkjs가 없는지 검사하는 시험을 넣는다 |
| H2 라이선스 사실 미기재 | 0단계(신규)에서 의존성 전체 라이선스를 자동 검사한다(`scripts/check_licenses.mjs`, 정책 밖이면 실패). dompurify를 쓰면 Apache-2.0 선택을 기록한다. markdown-it의 argparse는 CLI 전용이라 번들에 없음을 확인한다 |
| H3 mermaid 보안 | `securityLevel:'strict'`, `maxTextSize`, `maxEdges`를 설정한다. `%%{init}%%` 지시문은 제거한다. 출력 SVG를 SVG 전용 정화기에 한 번 더 통과시킨다. 악성 샘플 시험을 넣는다 |
| H4 사전 캐시 크기 | mermaid 조각은 rhwp처럼 precache에서 빼고 처음 쓸 때 받는다. 수치 상한: 첫 화면 번들 증가 ≤300KB(gzip), precache 증가 ≤1.5MB, APK 증가 ≤5MB |
| H5 숨긴 탭에서 측정 오류 | 뷰어 계약에 `onShow`/`onHide`/`dispose`를 추가한다. SVG 그리기는 보이는 탭에서만 한다. 탭 6개 상한과 크기 합 상한은 유지한다 |
| H6 HTML 미리보기 | srcdoc 안에 `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">`를 넣는다. `meta refresh`와 `base` 태그를 제거한다. 실제 브라우저(미리보기 창)에서 위반 이벤트와 네트워크 기록으로 실행 0건·외부 요청 0건을 확인한다 |
| H7 SVG 주입 | 공통 `src/common/svgsafe.js`를 둔다. createElementNS와 textContent만 쓴다. 색은 `#hex`와 이름 허용목록만 받고 `url(`은 거부한다. drawio `html=1` 라벨은 평문으로 바꾼다. 악성 샘플을 자동 시험한다 |
| 형식 오류 | drawio 압축은 base64→raw inflate→URL 디코드 순서다. xmind는 content.json을 우선한다. EPUB은 nav.xhtml과 toc.ncx 둘 다 지원하고, 이미지는 zip에서 꺼내 blob/data URL로 바꾼다. Excalidraw는 isDeleted 제외, containerId 묶인 글, 화살표 binding을 보존한다. 마크다운 미리보기는 pre/code/hr/table을 허용하는 전용 허용목록을 쓴다 |
| 순서 | 0단계(라이선스 검사기, svgsafe, 공통 악성 샘플)를 8단계 앞에 둔다 |

중간·낮음 18건은 각 단계 담당에게 검토 문서를 그대로 넘겨 처리하게 하고, 리드가 단계 끝에서 확인한다.
상태: 반박 검토 반영 완료. 오너 사전 위임에 따라 진행한다.

> 2026-12-10: 소유자 승인 — PC 설치 파일에 한해 Chromium의 LGPL 구성요소 예외 허용(THIRD_PARTY_NOTICES.md 참조).
