# 17단계 새로 만들기 구현 보고

작성: Sonnet 구현자 / 2026-12-10 / 커밋·푸시·APK 빌드 안 함, samples_private 건드리지 않음

## 결과
* `npm test` 380개 중 380 통과(17단계 신규 8개 + 19단계 신규 8개 포함, 시작 364). `npm run build`, `npm run check:licenses` 통과. 새 의존성 없음(jszip 재사용).

## 구현
* `src/newdoc/templates.js`(DOM 없음): 템플릿 8종. 텍스트(.txt, 빈 글), 마크다운(.md, 제목+목록), HTML 페이지(.html, 스크립트 없는 깔끔한 문서), 마인드맵(.mm, 맨 위 "새 마인드맵" + 가지 3개), 발표 자료(.pptx, 3장: 제목/내용 1/내용 2), 한글(.hwpx, `pdf2hwpx.js` 의 `buildHwpx` 재사용), 화이트보드(.excalidraw, 빈 장면), 다이어그램(.drawio, 압축 없음, 상자 2개 + 화살표 1개). 문서 내용 글자도 `t()` 라서 영어 화면에서는 영어로 만들어진다.
* pptx: jszip 으로 직접 짠 최소 올바른 패키지(Content_Types, rels, presentation(16:9), slideMaster 1, slideLayout 1(빈 배치), theme 1(색 12, 글꼴, 서식 3벌), slide 3, docProps). 제목, 내용 글은 플레이스홀더가 아니라 명시 좌표의 글상자라서 레이아웃 상속 없이도 보인다.
* `src/newdoc/newui.js`: "＋ 새로 만들기" 시트(2열 단추 8개, Esc, 바깥 클릭으로 닫기). 진입점은 헤더 단추(`#btn-new`)와 첫 화면 큰 단추(`#btn-new-big`).
* `main.js`: `createNew(id)` -> `requestOpen(File, { isNew: true })` -> 평소 열기 검증(확장자와 내용 일치, zip 검사, 탭 한도)을 모두 거쳐 새 탭으로 열고 변경 있음(dirty=true) 표시. 탭 이름은 "새 문서.md", 같은 이름이 열려 있으면 "새 문서 (2).md". 새 문서의 첫 저장은 이름 그대로("새 문서.md"), 저장하면 isNew 가 풀려 다음부터는 평소 `_edited_` 이름. 닫을 때 저장 확인창은 기존 dirty 로직 그대로.

## 시험(tests/newdoc.test.js, 8개)
* 목록, 이름 규칙(중복 번호), 알 수 없는 템플릿 거절.
* 8종 모두 `validateFile` 통과, zip 계열은 `assertZipSafe` 통과.
* txt, md, html: 읽고 다시 써도 바이트 동일. mm: 열기, 가지 3개, 저장 -> 다시 열기 트리 동일, 가지 고친 뒤 저장해도 열림. pptx: 슬라이드 3장, 문단 글, 독립 해석기(tests/lib/verify_pptx.js)와 일치, 글 수정(`&`, `<` 포함) 저장 -> 다시 열기 일치. hwpx: mimetype 맨 앞, section0 글 = [제목, 빈 줄, 내용], content.hpf 제목. excalidraw: 요소 0, 저장 바이트 동일. drawio: 압축 아님, 상자 2 + 선 1, 저장 바이트 동일, 글 수정 후 다시 열기.

## 실제 브라우저 확인(개발 서버 5180, Claude_Browser)
* 8종 모두 시트에서 눌러 새 탭으로 열림(탭 "● 새 문서.xxx", 저장 단추 활성, 오류 없음), 각 뷰어의 정보 줄 정상(마인드맵 가지 4개, pptx 슬라이드 3장, hwpx 1쪽, 화이트보드 요소 0개, drawio 도형·선 3개).
* pptx: PPT 뷰어(PptxViewJS)가 3장짜리를 캔버스로 그림(1장 가운데 "발표 제목/부제목"), 글 수정("My Talk") 후 미리보기에 반영, 저장 단추가 다운로드 이름 `새 문서.pptx` 로 내려보냄.
* 닫기 확인창, 첫 화면 단추 모양(폰 폭) 확인.

## 한계
* **한컴 한글, PowerPoint, drawio, Excalidraw 같은 원래 프로그램에서 열어 보지는 못했다**(우리 뷰어와 모델로만 확인). 한컴이 엄격히 보는 pptx/hwpx 요소는 경고가 날 수 있다(15단계 hwpx 한계와 같음).
* pptx 는 레이아웃/마스터가 빈 상태라, PowerPoint 에서 "새 슬라이드"로 추가하면 제안되는 배치가 거의 없다. 마크다운 등은 글만 있는 시작 문서다.
* 저장 단추를 누르기 전까지 파일은 만들어지지 않는다. 앱을 닫으면 새 문서는 사라진다(dirty 라서 닫기 확인창이 뜬다).
