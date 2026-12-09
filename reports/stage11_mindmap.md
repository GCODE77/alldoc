# 11단계 마인드맵(.xmind, .mm, .opml) 구현 보고

작성: Sonnet 구현자 / 2026-12-10 / 커밋·푸시·APK 빌드 안 함, samples_private 건드리지 않음

## 결과
* `npm test`: 290개 중 290 통과 (기존 250 + 신규 40, tests/mindmap.test.js)
* `npm run build` 성공(mindmap 뷰어는 지연 로드 청크 약 30KB, 첫 화면 번들 영향 없음), `npm run check:licenses` 통과. 새 의존성 없음(jszip 기존) -> 라이선스 화면·THIRD_PARTY_NOTICES 변경 없음

## 구현
* `src/mindmap/xmlmini.js`: 작은 XML 읽기·쓰기. DOMParser 대신 직접 만든 이유: node 시험에서 DOM 이 없고(epub 때와 같은 이유), 원문 보존 저장이 쉽다. 속성마다 원문(공백·따옴표 포함)을 들고 있어 바뀐 속성과 넣은 요소만 달라진다(주석, CDATA, CRLF, BOM, 작은따옴표 그대로). DOCTYPE/ENTITY 거부, 알 수 없는 엔티티·닫히지 않은 태그·루트 2개·속성 중복·중첩 300 초과 거부, 기본 5개+숫자 참조+흔한 HTML 엔티티(nbsp 등)만 풀기.
* `src/mindmap/mmmodel.js`: 세 형식을 공통 가지 트리로.
  * xmind: content.json 우선(없을 때만 content.xml, 보기만 + 안내 문구). 시트 여러 개, attached 와 detached(떠 있는 주제) 표시, branch=folded 는 접힌 채 시작. 글 수정은 topic.title, 추가는 새 topic(`id` 무작위 26자, class=topic), 삭제는 배열에서 제거. 모르는 필드는 원본 JSON 객체 그대로 유지. 저장은 content.json 만 교체하고 나머지 항목은 원본 압축 방식을 유지해 압축된 바이트까지 동일(epub 과 같은 방식). 순서·날짜 유지.
  * mm: TEXT 속성 수정, node 요소 추가(ID 부여)·삭제. TEXT 없이 richcontent(NODE)만 있는 노드는 글을 읽어 보여 주되 글자 수정은 잠금(가지 추가·삭제는 가능). COLOR, BACKGROUND_COLOR, FOLDED 반영. 루트가 둘 이상이면 가상 루트.
  * opml: text(없으면 title) 속성 수정, outline 추가·삭제, 가상 루트(head title)는 글 수정·삭제 불가이나 최상위 항목 추가 가능.
  * 8MB 초과 구조 파일, UTF-8 아닌 바이트는 사용자 문구로 거절. 선언 인코딩이 UTF-8 이 아니면 보기만.
* `src/mindmap/mmlayout.js`: 왼쪽 루트, 가지는 오른쪽으로 펼치는 트리 배치. 글 폭은 추정값(한글 1em, 영문 0.58em)이라 숨은 탭에서도 같은 결과. 최대 5줄 + 말줄임.
* `src/mindmap/mmsvg.js`: svgsafe.js 의 svgEl(createElementNS+setAttribute+textContent)만 사용. 색은 safeColor 를 거쳐 url( 등은 기본색, 요소는 svg g path rect circle text tspan 만.
* `src/mindmap/mmview.js`: 정보 줄, 안내, 시트 선택(여러 시트일 때), 축소/확대/화면에 맞추기/모두 펼치기·접기(전부 44px 이상), 스크롤로 이동하는 SVG 영역, 가지 접기·펼치기 단추(넓은 터치 영역), 선택한 가지 글상자 + 글 고치기 / 가지 추가 / 형제 추가 / 삭제(앱 안 확인창). 새 가지는 "새 가지"로 들어가 선택되고 글상자에 포커스. 뷰어 계약: onShow 에서 그리고 onHide 에서 SVG 를 비운다(휴면, 편집 상태는 모델에 보존). 가지 700개 초과 시 둘째 단계부터 접어서 시작(보기 상태만, 파일 불변).
* 연결: detect.js(확장자 xmind/mm/opml, xmind 내용 판별: content.json 또는 mimetype 없는 content.xml+META-INF/manifest.xml, odt 와 구분), viewers.js(지연 로드), main.js(xmind zip 관문, 첫 화면 안내문), ui.js(`askConfirm` 추가), index.html accept, manifest.webmanifest share_target, AndroidManifest.xml(VIEW, SEND 에 xmind, x-freemind, x-opml mime), style.css, samples/SAMPLES.md, scripts/make_mindmap_samples.mjs.

## 샘플(samples/mindmap, 합성) 9개 + expected.json
basic_ko.xmind, multi_sheet.xmind(시트 3), legacy_xml.xmind(보기만), hostile.xmind, freemind_ko.mm, freeplane_en.mm, hostile.mm, outline_ko.opml, feeds_en.opml. 가지 수 정의는 samples/SAMPLES.md 에 명시(xmind: attached+detached 포함, summary 제외 / mm: richcontent 노드 포함 / opml: outline 전부).

## 시험(40개)
* 샘플 9개: 형식 판별, 가지 수(시트별 합), 루트 글, 최대 깊이, 읽기 전용 여부가 expected.json 과 일치
* 수정·자식 추가·형제 추가·삭제 -> 저장 -> 다시 열기 -> 트리 동일(편집 가능 샘플 6개 전부), 다시 저장해도 안정, 새 가지 글 고치기와 하위가 있는 가지 통째 삭제
* xmind: content.json 외 모든 항목의 압축된 바이트·압축 방식·순서 동일(2개 샘플), 편집을 되돌리면 JSON 깊은 비교가 원본과 동일(id, 관계선, 마커, 노트, 확장, 시트 필드 보존), 새 id 무작위·중복 없음, detached 형제는 detached 에 삽입, 구형 content.xml 보기만, content.json 과 content.xml 이 같이 있으면 content.json 우선
* mm/opml: 수정 없이 저장하면 바이트 동일(BOM, CRLF, 작은따옴표, 주석), 수정했다 되돌리면 원문 동일하고 다른 줄은 한 줄만 달라짐, 모르는 속성·요소(ID, CREATED, icon, edge, hook, attribute, LINK, richcontent, _note, xmlUrl) 보존, richcontent 잠금, 특수문자(& < > " ' 줄바꿈) 왕복
* 안전: DOCTYPE/엔티티 폭발, 알 수 없는 엔티티, 닫히지 않은 태그, 중첩 400, 다른 형식 파일, 비 UTF-8, 9MB 입력 거절. 악성 xmind·mm: SVG 에 허용 밖 요소, on* 속성, href/style 속성, url(/javascript:/data: 값 0개, 악성 글은 textContent 로만 들어감, 정상 색(#ff0000)은 유지. 소스에 innerHTML 등 없음 검사
* 배치(겹침 없음, 접기), 글 줄 나누기, detect(xmind 판별, 확장자 불일치 거절, epub 판별 유지)

## 실제 브라우저 확인 (개발 서버 5180, Claude 브라우저)
* basic_ko.xmind: 22개 중 접힌 가지 아래 4개를 뺀 18개 표시, 가지를 눌러 선택 -> 글 고치기(Enter) -> 가지 추가 -> 삭제(확인창) -> 저장: 탭 ● 표시 후 해제, `application/vnd.xmind.workbook` 1359바이트 zip 생성(항목 4개 모두 존재), 단추 높이 44px 실측
* hostile.mm: 전역 변수 `__pwn` 0, 인라인 script 0, SVG 요소 26개 중 허용 밖 요소·on*·url( 속성 0, 악성 글은 글자로 표시
* multi_sheet.xmind: 시트 3개 선택 목록, 2번 시트 9개 가지 표시. 다른 탭으로 갔다 돌아와도 SVG 크기 정상(숨은 탭에는 SVG 0개, 보일 때 다시 그림)
* legacy_xml.xmind: 안내 문구, 편집 단추 4개 모두 비활성. outline_ko.opml: OPML 안내, 10개 노드(가상 루트 포함). 375px 폭에서 가로 넘침 없음

## 한계와 주의
* DOMParser 를 쓰지 않고 직접 만든 XML 읽기를 썼다(위 이유). 그 대신 DOCTYPE 거부와 엔티티 제한을 직접 구현했다. 실제 Android WebView 에서는 확인하지 않음.
* xmind: summary 주제, 관계선, 경계, 노트, 라벨, 마커, 이미지는 그림에 그리지 않고(보존만 함) 가지 수에도 세지 않는다. 가지 색은 style.properties 의 svg:fill, fo:color 만 반영. 저장 시 JSON 은 다시 직렬화되어(들여쓰기 여부만 유지) 공백·숫자 표기가 원문과 같지 않을 수 있다.
* mm 의 서식 글(richcontent) 노드는 글자 수정 불가. opml 은 개요 형식이라 가지 모양으로만 그린다. 가지 모양은 왼쪽 루트 한 방향이고 POSITION(left/right)은 무시한다. 위치 이동(드래그), 가지 순서 바꾸기, 새로 만들기는 이번 범위 밖.
* 실제 XMind·FreeMind 프로그램이 만든 파일과 오너 개인 파일은 시험하지 않았다(합성 샘플만). 서비스 워커 사전 캐시와 빌드본 화면은 확인하지 않음(개발 서버만).
* 이 환경에서 셸·파이썬으로 쓴 `\t`, `\n`, `\uXXXX` 문자열이 실제 문자로 바뀌는 일이 있어 파일을 다시 확인해 고쳤다(최종 파일은 시험으로 확인).
