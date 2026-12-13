# 34A단계 결과: 확장자 지원 확대

## 한눈에 보기

| 형식 | 열기 | 저장 | 방식 |
|---|---|---|---|
| .xls (구형 엑셀) | 됨 | .xlsx 로 저장(저장 전에 알림) | SheetJS CE 0.20.3 으로 읽어 xlsx 로 바꾼 뒤 기존 엑셀 편집기(Univer)로 연다 |
| .json | 됨 | .json 그대로 | 텍스트 편집기. 리본 "홈 > JSON"에 "정렬(보기 좋게)", "형식 검사" |
| .dio | 됨 | .dio 그대로 | .drawio 와 같은 처리 |
| .drawio.svg | 됨 | 같은 형식(.drawio.svg) | content 속성의 mxfile 을 꺼내 편집, 저장 때 지금 페이지 그림을 다시 그려 XML 을 넣는다 |
| .drawio.png | 됨 | 같은 형식(.drawio.png) | tEXt/zTXt/iTXt 조각(mxfile, mxGraphModel)에서 꺼내 편집, 저장 때 그림을 다시 만들고 tEXt(mxfile) 조각을 넣는다 |
| .vsdx (비지오) | 가져오기 | .drawio 로 저장(알림) | 도형 위치·크기·글, 연결선 |
| .twd (씽크와이즈 0407) | 가져오기 | .xmind 로 저장(알림) | 이음오피스 thinkwise.ts 를 옮김 |
| .whiteboard | 가져오기 | .excalidraw 로 저장(알림) | board.json 을 우리 화이트보드(Excalidraw JSON)로 바꿈 |
| XMind 8 (content.xml) | 원래 보기 전용으로 열렸음, 이제 편집 가능 | 새 xmind 형식(알림) | 새 형식(content.json)으로 바꿔 연다 |

## SheetJS 선택

* npm 의 xlsx@0.18.5 는 쓰지 않았다(CVE-2023-30533 등).
* 저장소에 이미 있던 `vendor/xlsx-0.20.3.tgz`(SheetJS 공식 배포본, 개발 의존성이었음)를 배포 의존성으로 옮겼다. 라이선스 원문(Apache-2.0)을 `node_modules/xlsx/LICENSE` 에서 확인해 `src/assets/licenses/sheetjs.LICENSE` 로 수록했다.
* `src/common/sheetjs.js` 한 곳에서만 불러오고 동적 import 한다. 빌드 결과 `sheetjs-*.js` 는 서비스 워커의 지연 전용 목록에만 있고 미리 캐시에는 없음을 확인했다.
* 씽크와이즈의 OLE 읽기도 SheetJS 안의 CFB 를 쓴다(새 의존성 없음).

## 잃는 것(저장 전에 알림)

* xls: 값, 수식, 시트 이름만 옮긴다. 서식, 차트, 매크로, 그림은 옮기지 않는다. BIFF5 이하의 한글 코드 페이지(949) 글은 깨질 수 있다(코드 페이지 표를 넣지 않음).
* drawio.svg/png: 다시 그린 그림은 이 앱의 단순 그리기 모양이다(원래 drawio 가 그린 그림과 다르게 보일 수 있음). 그림에는 지금 보고 있는 페이지만 들어간다. 도형 정보(XML)는 모든 페이지가 들어간다. 고치지 않으면 저장 단추가 켜지지 않는다(다운로드는 가능).
* vsdx: 모양은 사각형, 타원(이름에 Circle/Ellipse), 마름모(Decision/Diamond)뿐. 색·선 서식, 글 서식, 그림·삽입 개체는 옮기지 않는다. 마스터에서 물려받는 크기는 읽지 않아 기본 크기(1 x 0.75인치)가 된다. 묶음은 풀어서 옮긴다.
* twd: 글과 가지 구조, 좌우 배치만. 색, 그림, 서식, 메모는 옮기지 않는다. 0407 이외 판은 열지 않는다.
* whiteboard: 표는 글만 모은 상자, 스티커는 이름 글 상자, 링크는 제목·주소 글상자, 꺾인·곡선 연결선은 직선, 별·삼각형 외 도형(말풍선, 블록 화살표)은 사각형, 서식 있는 글은 글자만. .whiteboard 로 다시 저장하는 것은 만들지 않았다(잃는 것이 많아 원본 형식으로 되돌리면 손상으로 보일 수 있음).
* XMind 8: 제목, 가지(붙은·떠 있는), 접힘, 메모(글)만. 스타일, 표식, 관계선, 그림은 옮기지 않는다.

## 연결한 곳

* 판별: `src/common/detect.js`(EXT_MAP, `extOf` 가 `.drawio.svg`·`.drawio.png` 를 두 단계 확장자로 처리, vsdx·whiteboard zip 판별, PNG 서명)
* 뷰어: `src/common/viewers.js`(xls, json, drawiosvg, drawiopng, vsdx, twd, whiteboard, xmind 는 구형 확인 후 변환)
* 바꿔 저장: 뷰어가 `saveName`/`saveType` 을 내주면 `src/main.js` 가 탭 이름·형식을 새 것으로 두고, 보관함의 원본 항목은 덮어쓰지 않는다(첫 저장 때 새 항목). 공통 도우미 `src/common/convertopen.js`.
* 저장 이름: `src/common/fileio.js` 의 `_edited` 이름이 `.drawio.svg`/`.drawio.png` 를 지킨다.
* 파일 고르기 `index.html`, PC 앱 `desktop/main.cjs`(일반 svg/png 는 `.drawio.svg`/`.drawio.png` 만), `desktop/electron-builder.json`(xls, dio, vsdx, twd, whiteboard 연결), 안드로이드 `AndroidManifest.xml`(application/vnd.ms-excel, application/json, visio MIME). 일반 PNG·SVG 를 안드로이드 연결 프로그램에 넣지는 않았다(모든 그림에 앱이 뜨는 것을 피함).
* 보관함 형식 표시: `src/library/libcore.js`
* 라이선스: `THIRD_PARTY_NOTICES.md`, `src/common/licenses/index.js`(SheetJS, thinkwise.js 옮긴 코드)
* 영어: `src/common/locales/en/stage34a.js`

## 시험

* `tests/stage34a_formats.test.js` 15건 통과. 샘플은 모두 시험 안에서 합성(합성 BIFF8, PNG, SVG, vsdx zip, 0407 형식 twd, whiteboard zip, 기존 합성 샘플 `samples/mindmap/legacy_xml.xmind`).
* 기존 시험 `tests/whiteboard.test.js` 의 ".json 은 열리지 않는다" 한 줄을 ".json 은 텍스트로 열린다"로 바꿨다(이번 단계의 의도된 변경).
* `npm test` 681건 모두 통과, i18n 누락 0 남음 0, 가려짐 없음, `npm run check:licenses` 통과.
* `npm run build`: 기본 메모리로는 메모리 부족(heap out of memory)으로 실패했고 `NODE_OPTIONS=--max-old-space-size=8192` 로는 성공했다. 이 단계 전에도 실패했는지는 미확인(같은 시기에 다른 작업이 의존성을 더하고 있었음).

## 미확인

* 실제 xls 파일의 수식 읽기: SheetJS CE 의 BIFF8 쓰기가 수식을 쓰지 않아 합성 파일로는 값만 시험했다.
* 실제 draw.io 프로그램이 만든 .drawio.png/.drawio.svg, 그리고 우리가 저장한 파일을 draw.io 가 다시 여는지: 형식 설명대로 만들었으나 실제 프로그램으로 확인하지 않았다.
* 실제 비지오 파일, 실제 씽크와이즈 0407 파일, 실제 이음오피스 .whiteboard 파일로는 확인하지 않았다(합성 파일만). twd 합성 파일은 옮긴 코드의 읽는 규칙에 맞춰 만든 것이라 실제 파일의 다양성을 보장하지 않는다.
* 화면(브라우저)에서 각 형식을 열어 본 확인은 하지 않았다(파일 업로더 자동화 불가).
