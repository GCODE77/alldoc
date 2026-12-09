# 13단계 화이트보드(.excalidraw) 구현 보고

작성: Sonnet 구현자 / 2026-12-10 / 커밋·푸시·APK 빌드 안 함, samples_private 건드리지 않음

## 결과
* `npm test`: 346개 중 346 통과 (기존 316 + 신규 30, tests/whiteboard.test.js)
* `npm run build` 성공, `npm run check:licenses` 통과. 새 의존성 없음(roughjs 는 넣지 않음: 1차는 단순 선)

## 구현
* `src/whiteboard/wbmodel.js` (DOM 없음): JSON 읽기(UTF-8만, BOM·들여쓰기·CRLF 기억, 16MB·요소 2만개 상한, 최상위가 객체이고 type 이 "excalidraw", elements 가 배열이어야 함, 아니면 사용자 문구로 거절). 원본 객체를 그대로 들고 있고 건드린 요소만 바꾼다. 저장은 `JSON.stringify(data)` 라 appState, files, source, version, 모르는 최상위 필드와 지운 요소(isDeleted)·모르는 요소가 그대로 나간다. 바뀐 요소만 version+1, versionNonce 새 값, updated 갱신. 고치지 않은 요소는 객체 그대로라 깊은 비교 동일.
  * 요소 수 정의: isDeleted 가 true 가 아닌 요소 전부(글, 도형 안 글, 그림·틀·모르는 종류 포함).
  * 글 고치기: text 요소, 또는 안에 글이 든 도형·화살표(containerId 로 묶인 text). text, originalText, width, height(추정치) 갱신.
  * 이동: 도형 안 글이 같이 움직이고(글을 끌면 도형이 움직임), 같은 가장 바깥 groupIds 는 함께 움직인다. startBinding/endBinding 으로 묶인 화살표(움직이지 않는 것)는 binding 정보를 유지한 채 묶인 쪽 끝점만 따라간다(양끝이 다 묶여 함께 움직이면 통째 이동, 중간 점은 그대로, width/height 재계산). 단, 화살표가 도형 경계에 붙는 정확한 위치 재계산(focus/gap)은 하지 않는다(끝점을 같은 거리만큼 평행 이동).
  * 펜: freedraw 요소 추가(x,y=첫 점, points 는 상대 좌표, points[0]=[0,0], 1.5 미만 간격 점은 줄임, 최대 3000점, 점 하나는 두 점으로).
  * 삭제: 배열에서 빼지 않고 isDeleted:true(안 글 포함). 이 도형에 묶였던 화살표는 해당 binding 을 null 로 비운다(Excalidraw 와 같은 동작). 이미 지워진 요소는 다시 지울 수 없음.
  * 되돌리기: 편집 한 번당 "바뀌기 전 요소 복사본 + 추가 시작 위치"를 쌓는 방식, 최대 100단계(요구 20 이상). 저장 시점의 깊이를 기억해 저장 상태로 돌아오면 변경 없음으로 표시, 100단계를 넘어 잊은 뒤에는 항상 변경 있음.
* `src/whiteboard/wbsvg.js`: svgsafe 의 svgEl 만 사용. rectangle(roundness 있으면 둥글게), ellipse, diamond, line(polygon 이면 닫고 채움), arrow(머리 arrow, triangle, bar, dot/circle, 모르는 머리는 열린 V, 양쪽 머리), text(여러 줄, fontSize, textAlign, lineHeight, 글꼴 3·8번은 monospace 그 밖은 sans-serif), freedraw(points 경로), 도형 안 글(도형 가운데, verticalAlign top/bottom 반영)과 화살표 글(선 길이의 가운데). 색은 safeColor("transparent" 허용), 선 모양 dashed/dotted, opacity, angle 은 회전 변환으로 반영. 채우기 무늬(hachure 등)는 모두 단색 채우기. 좌표·크기는 ±20000 으로 제한하고 NaN·무한대는 0 으로 바꿔 엄청 큰 숫자가 SVG 를 깨지 않게 한다.
  * image/frame/magicframe/embeddable/iframe/모르는 종류: 회색 점선 상자 + 라벨(저장 때는 손대지 않음). 그림은 files 맵의 mimeType 이 image/png|jpeg|webp|gif 이고 dataURL 이 `data:image/(png|jpeg|webp|gif);base64,<base64>`(8MB 이하)일 때만 그린다.
  * `src/common/svgsafe.js` 에 `svgImage`/`safeImageData` 추가: 이 한 함수만 image 요소와 href 를 만든다(외부 URL, svg, javascript:, 그 밖의 data: 는 null -> 회색 상자). 일반 svgEl 은 여전히 image 와 href 를 거부한다.
* `src/whiteboard/wbview.js`: 마인드맵·drawio 와 같은 계약(onShow 에서 그리고 onHide 에서 SVG 비움, 휴면 시 편집 상태는 모델에 보존). 단추(선택·이동, 펜, 되돌리기, 축소, 확대, 화면에 맞추기) 전부 높이 44px 이상(실측 44), 글 고치기 / 삭제(askConfirm). pointer events: 요소 위에서 끌면 이동(5px 문턱, 끄는 동안 해당 요소 조각에 translate 미리보기, 놓을 때 모델 반영), 탭하면 선택, 빈 곳 탭은 선택 해제, 펜 모드는 장면 좌표로 점을 모아 놓을 때 한 획으로 추가. 터치: 요소 위는 `touch-action:none`(끌기), 빈 곳은 pan-x pan-y(스크롤), 펜 모드는 전체 none(그리면서 페이지·탭 스크롤과 충돌 안 함). pointercancel 이면 미리보기를 되돌림. 핀치 줌은 넣지 않고 확대·축소 단추만.
* 연결: detect.js(확장자 excalidraw, `.excalidraw.json` 은 extOf 가 excalidraw 로 돌려줌, 내용은 첫 글자 `{` 확인), viewers.js(지연 로드), fileio.js makeEditedName(`보드.excalidraw.json` -> `보드_edited_..._.excalidraw.json` 로 확장자 유지), main.js 안내문, index.html accept(`.excalidraw`, `.json`; `.json` 일반 파일은 열 때 "지원하지 않는 형식"으로 거절), manifest.webmanifest, AndroidManifest.xml(mime application/vnd.excalidraw+json, VIEW·SEND), style.css.

## 샘플과 시험
* `scripts/make_whiteboard_samples.mjs` -> `samples/whiteboard/` 5개 + expected.json, samples/SAMPLES.md 갱신: basic_shapes(요소 7, 지운 2), bound_arrows(11, 안 글·화살표 binding·화살표 글·그룹·customData), freedraw.excalidraw.json(한 줄 JSON), unknown_elements(그림·틀·삽입·모르는 종류), hostile(script 글, url( 색, 외부 그림 URL, svg 그림, 1e300 좌표 등).
* 시험 30개: 샘플 5개 x 3(요소 수와 종류별 수, 수정 없이 저장하면 문자열까지 동일, SVG 가 허용 요소만 쓰고 요소마다 하나 그려짐), .excalidraw.json 판별과 저장 이름, 거절 사례, BOM·CRLF 유지, 글 고치기(떠 있는 글, 도형 안 글, 화살표 글) 후 저장·다시 열기와 고치지 않은 요소 동일, 이동(안 글, 화살표 끝점, binding 유지, 그룹, 글을 끌면 도형 이동), 펜 추가, 삭제(안 글, binding 해제, 배열 유지, 요소 수 감소), 지운·모르는 요소 보존, 되돌리기 25단계 전부와 100단계 상한, 저장 후 dirty 판정, 그리기 위치(안 글 가운데, 회색 상자 5개, data png 만 image), 그림 주소 검사, 악성 샘플 SVG(허용 밖 요소, on*, href, url(, javascript:, NaN 0개), 소스에 innerHTML 등 없음.

## 실제 브라우저 확인 (개발 서버 5180, Claude 브라우저, 375px 폭)
* bound_arrows: 가로 넘침 없음(scrollWidth 375), 도형·화살표·안 글·마름모 안 두 줄 글 정상, 단추 높이 44px.
* 마우스 드래그(실제 입력)로 타원을 끌었더니 안 글이 같이 움직이고 화살표 끝이 따라옴, 탭 표시가 변경 있음으로 바뀜.
* 글 고치기(끝 단계 -> 마지막 단계), 펜 모드(터치 유형 pointer 이벤트 합성)로 손그림 추가, 도형 선택 후 삭제 -> 앱 안 확인창 -> 지우기, 저장: `application/vnd.excalidraw+json` 11,639바이트, 요소 12개 중 gr1 만 isDeleted, freedraw 1개, 안 글 변경, 이동한 도형 version 4, 화살표 points 갱신, 최상위 필드(custom 포함) 유지, 저장 후 탭 변경 표시 해제.
* hostile.excalidraw: SVG 46개 요소 중 허용 밖 요소·on*·href·style·url(·javascript: 0개, `__pwn` 없음, 다른 탭이 열려 있을 때 숨은 탭의 SVG 는 비워짐(보이는 SVG 1개).

## 한계와 주의
* 지원하지 않음: 손그림 느낌(roughjs), 원본 글꼴(Virgil 등, 글 크기는 추정치라 줄 바꿈 폭이 다를 수 있음), 곡선 선(roundness 가 있어도 꺾은선), 채우기 무늬, 회전한 요소 안의 정확한 판정, 새 도형·화살표 추가(펜만), 크기 조절, 여러 개 선택, 핀치 줌, 펜 색·굵기 선택(진한 회색 2px 고정).
* 화살표가 묶인 도형을 움직일 때 끝점은 같은 거리만큼 평행 이동할 뿐 도형 경계에 다시 맞추지 않는다. binding(focus, gap)은 그대로 둔다. Excalidraw 에서 열면 자체 규칙으로 다시 계산될 수 있다.
* 화살표를 직접 끌어도 binding 은 끊지 않는다(원문 보존 우선, Excalidraw 는 끊음).
* 같은 gruopIds 처리는 가장 바깥 그룹 기준이며 중첩 그룹의 안쪽 그룹만 따로 움직이는 동작은 없음.
* 큰 숫자: JSON 에서 1e999 처럼 무한대로 읽히는 값은 저장 때 null 이 된다(JSON 표현 한계). 정밀도를 넘는 정수는 읽는 시점의 값으로 저장된다.
* 실제 Excalidraw 가 만든 파일과 오너 개인 파일은 시험하지 않았다(합성 샘플만). 실제 Android WebView 터치와 서비스 워커 빌드본 화면은 확인하지 않았다(개발 서버만). 실제 터치 입력은 합성 pointer 이벤트로 시험했다.
* 압축 변형(.excalidrawlib, 이미지 포함 .excalidraw.png/.svg)은 열지 않는다.
