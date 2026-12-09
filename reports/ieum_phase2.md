# ieum_phase2.md 2차 묶음: 워드(docx) (v1.4.0)

작성: 김순자 / 2026-12-10. 커밋, 푸시 안 함. 개인정보 파일은 쓰지 않았다(샘플은 모두 생성 스크립트가 만든 합성 파일).

## 1. 보기 방식 결정 (research.md 결정표 41번)
같은 샘플 5개(한글 글꼴과 머리글 바닥글, 표, 이미지, 서식 혼합, 60문단)를 340px 폭에 그려 비교(tests/browser/docx_compare.js, 후보 docx-preview 0.4.1 Apache-2.0 대 mammoth 1.13.1 BSD-2-Clause).
| 항목 | docx-preview | mammoth |
|---|---|---|
| 기대 글자 포함(머리글 바닥글 포함 5개 항목) | 5/5 | 3/5(머리글과 바닥글을 변환하지 않음) |
| 표(1개) | 1/1, 폭 566px 로 넘쳐 가로 스크롤 | 1/1, 340px 안에 맞음 |
| 이미지(1개) | 1/1 | 1/1 |
| 360 폭 가독성(캡처 확인) | 쪽 여백이 그대로라 본문 열이 좁게 찌그러짐 | 재배치되어 읽기 쉬움 |
| 한글 글꼴 | 문서가 지정한 글꼴 이름을 쓰되 없으면 기기 글꼴 | 앱 번들 글꼴로 표시 |
| 처리 시간 | 샘플당 10~35ms | 샘플당 10~30ms |
* 결정: mammoth. 머리글과 바닥글을 못 보는 한계는 화면 안내에 적었다. docx-preview 는 번들에 넣지 않고 비교 시험용 개발 의존성으로만 둔다.
* 한계: 샘플은 docx 라이브러리(MIT)가 만든 합성 파일이라 실제 워드가 만든 파일(복잡한 서식, 글상자, 변경 추적)에서의 결과는 미확인.
* 라이선스 원문: mammoth, 의존 패키지 8개(@xmldom/xmldom, xmlbuilder, base64-js, dingbat-to-unicode, lop, option, underscore, bluebird)를 src/assets/licenses/mammoth-bundle.LICENSE 로 묶어 앱 라이선스 화면과 THIRD_PARTY_NOTICES.md 에 추가. 압축된 번들에서 의존 패키지 이름을 하나씩 확인하지 못해 설치된 의존 목록 전체를 수록했다.
* 안전: mammoth 가 만든 HTML 은 화면에 넣기 전에 허용 태그와 속성만 남기고(src/docx/sanitize.js) 링크는 http, https, mailto 만, 그림은 data:image 만 허용한다.

## 2. 편집 (src/docx/docxmodel.js, docxview.js)
* word/document.xml 의 바깥쪽 문단(w:p) 글자(w:t)를 직접 수정(PPT, HWPX 와 같은 방식). 표 칸 글자도 포함하고 목록에 "[표]"로 표시. 글상자 안 문단, 머리글, 바닥글, 각주는 수정 대상이 아니다.
* 바뀐 가운데 부분만 지우고 넣는다(HWPX 와 같은 replaceMiddle). 서식이 섞인 문단도 안 고친 조각의 서식과 조각 수가 그대로이고, 바꿔 쓴 글자는 그 자리 조각의 서식, 덧붙인 글자는 바로 앞 글자의 서식을 따른다. 화면 안내에 적음.
* 저장: 수정한 document.xml 만 바꿔 담는다. 수정하지 않은 항목은 풀린 내용이 원본과 같다(시험에서 전 항목 비교. 압축된 바이트 자체는 다시 압축되므로 같지 않을 수 있다).
* 화면: 문서 미리보기(최대 높이 45vh, 스크롤), 안내문, 문단 목록(앞 300개), 입력줄과 확인(테두리 강조)/취소. 저장은 기존 주 버튼과 토스트, 미저장 보호가 그대로 적용된다.
* 동적 import: docx 뷰어(약 221KB, gzip 73KB)는 워드 파일을 열 때만 받는다.

## 3. 연동
* 샘플 생성: scripts/make_docx_samples.mjs(docx 9.16.2 MIT, 개발 의존성) → samples/docx/ 5개.
* 형식 판별(detect): docx 확장자 추가, 지원 형식 문구 갱신(구형 .doc 은 지원하지 않는다고 안내). zip 관문: docx 포함.
* 공유 받기: manifest share_target 과 파일 선택기 accept 에 .docx 와 워드 MIME 추가. 안드로이드 VIEW, SEND 인텐트 필터에 워드 MIME 추가(aapt 로 두 필터 모두 확인).
* 첫 화면 형식 아이콘에 워드 추가(하늘 파랑 #0F9ED5, 한글 파랑 #3E63DD 와 구분, 이름표도 표시).

## 4. 검증
* npm test 182/182(기존 169 + docx 12 + 판별 1).
* 시험 내용: 5개 샘플 열기 수정 저장 재열기 문장 일치와 나머지 문단 동일, 문단 수와 XML 균형, 수정하지 않은 항목 동일, 서식 섞인 문단 조각 보존, 표 칸 수정, 글상자와 빈 문단 제외, 공백 보존 속성, 수정 없이 저장해도 모든 항목 내용 동일.
* 브라우저 360x800(개발 서버): 첫 화면, 워드 보기, 표 문서 모두 대비 위반 0, 14px 미만 0, 44px 미만 0. 수정, 저장 토스트, 저장 파일 재열기 일치 확인.
* 의도적 잘못된 입력: xlsx 를 .docx 이름으로 열기(불일치 오류), 끝이 잘린 docx(오류), 항목 3500개 docx 폭탄(zip 관문 거절), document.xml 없는 zip(단위 시험에서 오류 문구 확인).
* 버전 1.4.0, versionCode 10400. release\모두문서.apk 21,653,580 B, 서명자 1명 SHA-1 98ecec31..., Verifies. 인텐트 필터에 워드 MIME 확인(VIEW, SEND 각 1건).
* 개인정보: git status 에서 samples_private 무시 대상, 커밋 대상과 reports, samples, tests, src, scripts 에 private 이름 파일 없음.
* 미확인: 실제 워드 파일 호환, 폰 실기(파일 연결과 공유 포함), 구형 .doc, 암호 걸린 docx(zip 이 아니라 판별에서 거절됨).
