# 19단계 영어 화면(한국어/English) 구현 보고

작성: Sonnet 구현자(+ 문자열 변환은 같은 모델의 포크 3개가 파일 그룹별로 병렬 수행, 리드가 합치고 점검) / 2026-12-10 / 커밋·푸시·APK 빌드 안 함, samples_private 건드리지 않음

## 결과
* `npm test` 380/380 통과(기존 364 + newdoc 8 + i18n 8). `npm run build`, `npm run check:licenses` 통과. 새 의존성 없음.
* 영어 모드 브라우저 점검(tests/browser/i18n_check.js): 화면 글자 3,534건(보이는 글자, aria-label, title, placeholder) 중 **한글 0건**.

## 방식
* `src/common/i18n.js`: `t(key, params)`. 키는 한국어 원문(gettext 방식), `{이름}` 자리표시자. 사전은 `locales/ko.js`(키=문구, 생성 파일)와 `locales/en.js`(`locales/en/{core,pdf,hwp,xlsx,office,graph}.js` 합침). 한국어 모드는 키를 그대로 쓰므로 기존 시험과 출력이 같다. 키 582개.
* 언어 결정: localStorage `alldoc-lang`('ko'|'en', 없으면 자동) > `navigator.languages[0]`(ko 로 시작하면 한국어, 그 밖은 영어, 모르면 한국어). 시작할 때 `<html lang>` 갱신. node 시험에서는 항상 ko(`_forceLang` 으로 시험).
* 설정: ⚙ 설정 시트 맨 위 "언어" 선택(자동/한국어/English). 바꾸면 화면을 다시 불러온다(모듈 맨 위에서 만든 문구도 새 언어가 되게). 저장하지 않은 문서가 있으면 바꾸지 않고 안내 토스트.
* 변환 범위: main.js, 모든 뷰어(pdf, xlsx, pptx, docx, epub, hwp, 마인드맵, drawio/mermaid, 화이트보드, md/html/txt), common(탭 한도 안내, 토스트, 확인창, 형식 판별 오류, zip 거절 문구, 업데이트 알림, 소스 보기), ai(aicore 오류 문구/모델 이름/기본 스킬, aiui 전부), 라이선스 화면(제목, 종류, 설명, 개인정보/상표 안내. 라이선스 원문 `pre` 는 제외), index.html(`data-i18n`, `data-i18n-aria` 속성을 시작할 때 현재 언어로 바꿈, `<title>` 포함), btnicons.
* btnicons: 아이콘 표는 한국어 키 그대로 두고, 영어 글자는 `keysOfText`(영어 -> 한국어 키 목록)로 찾아 같은 아이콘을 붙임. 설치 단추는 id(`update-install`)로 판별.
* 문서 내용, 샘플 글, 글꼴 이름(맑은 고딕, 함초롬바탕), 사용자 입력은 번역하지 않는다. 새로 만들기 문서의 시작 글은 번역한다. 내보내기 파일 이름 꼬리(`_추출_3쪽.pdf` 등)는 영어 모드에서 `_extract_3p.pdf` 등으로 만든다.
* AI 요청에 보내는 시스템 프롬프트(SYSTEM_PROMPT)는 한국어 그대로(화면 글자가 아님). 기본 스킬(맞춤법/요약/공손하게)의 이름과 지시는 번역.

## 시험
* `tests/i18n.test.js`(8개): ko 키 집합 = en 키 집합; src 에서 `t()`/`N_()`/`data-i18n` 으로 쓰는 키가 모두 사전에 있고 사전에 안 쓰는 키 없음(`scripts/i18n_scan.mjs`); en 값에 한글 없음, 비어 있지 않음, 자리표시자가 키와 같음; `t()` 의 ko/en/없는 키 동작; 기기 언어 판별과 설정 우선; `keysOfText`; 영어 모드의 템플릿 이름과 내용; **`t` 를 가리는 지역 변수 점검**(`scripts/i18n_shadow.mjs`, 아래 참고).
* 새 키를 추가한 뒤 `node scripts/i18n_sync.mjs -v` 로 ko.js 를 다시 만들고 빠진 키를 본다.
* `tests/browser/i18n_check.js`(개발 서버 화면에서 실행, 영어로 바꾼 뒤 `eval(await (await fetch('/tests/browser/i18n_check.js')).text())`): 첫 화면, 새로 만들기 시트, 설정, 라이선스(원문 제외), 샘플 16개(txt, md, html, pdf, xlsx, pptx, docx, epub, xmind, mm, opml, drawio, mmd, excalidraw, hwpx, hwp)를 열고 각 화면의 단추를 눌러 보며 다시 검사, 오류 화면 3종과 지원하지 않는 확장자, AI 도우미(가짜 키로 켜고 확인창에서 취소, 끝나면 끄고 키 삭제), 새로 만들기 8종과 닫기 확인창. 검사 제외: 문서 내용 영역(`#dx-preview`, `#ep-body`, `.xl-tab`, `.pp-item`, svg, canvas, iframe, textarea 등), 라이선스 원문, **언어 선택 목록(`#lang-select`: "한국어"처럼 언어 이름을 각 언어로 적는 것이 관례라서 남김)**.
* 처음 실행에서는 138건(문서 내용 영역을 아직 못 뺀 것 포함)이 나와 제외 목록을 다듬고 다시 돌려 0건. 그 과정에서 UI 문구가 번역되지 않은 곳은 없었다(전부 문서 내용). 점검 결과는 작은 폭(폰)에서 돌렸다.

## 이번에 잡은 버그(교훈)
* `common/ui.js` 의 `showToast` 안 지역 변수 `t` 가 `t()` 를 가려 저장 토스트가 "t is not a function" 으로 죽고(저장 후 변경 표시도 안 풀림), 호출부의 `.catch(() => {})` 에 삼켜졌다. 포크가 바꾼 파일에서도 같은 위험(wbsvg, mmsvg, mmmodel, drawiomodel 의 지역 `t`)이 있어 이름을 바꿨고, 이후를 막으려고 `scripts/i18n_shadow.mjs`(줄 단위 간이 검사)를 `npm test` 에 넣었다.

## 한계와 주의
* 영어 문장은 모델이 쓴 초안이다(전문 번역자 검수 없음). 한국어 맥락이 강한 말(예: 한글 HWP 관련 안내, 상표 안내)은 직역에 가깝다. 오너가 읽어 보고 고칠 곳은 `src/common/locales/en/*.js`.
* 언어를 바꾸면 화면을 다시 불러오므로 저장하지 않은 탭이 있으면 바꾸지 못한다(안내 토스트). 즉시 반영은 하지 않았다.
* 영어에서 숫자/날짜 형식, 복수형은 다루지 않았다("{n} documents" 처럼 고정 문구). 안드로이드 APK 실기기, 웹 빌드(dist) 화면의 영어 모드는 눈으로 확인하지 못했다(개발 서버만).
* pdf.js 가 그리는 글, rhwp 가 그리는 한글 문서처럼 라이브러리가 만드는 화면 글은 점검 대상이 문서 내용이라 제외했다. 외부 라이브러리 자체의 오류 문구(예: 형식이 깨진 mermaid 오류 원문)는 번역하지 않는다.
* 어느 한 줄 가려진 `t` 검사(`i18n_shadow`)는 간이 검사라 놓칠 수 있다. 런타임에서 `t is not a function` 이 나는지는 브라우저 점검 스크립트로도 드러난다(모든 뷰어를 열어 봄).
